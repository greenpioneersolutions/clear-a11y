import { isValidRepoName } from '@clear-a11y/core';
import type {
  AnalyticsConfig,
  CoverageScope,
  OptInFamily,
  RunEvent,
  RunEventSource,
  RunEventTargetType,
} from '@clear-a11y/core';
import {
  buildRunEvent,
  type RunEventContext,
  type RunEventInput,
  type RunNarrowing,
} from './event.js';
import { detectGitInfo, runGit, type GitRunner } from './git.js';

/** How long one send may take before it is abandoned. */
export const ANALYTICS_TIMEOUT_MS = 3000;

type FetchFn = (input: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status'>>;

/**
 * Why analytics are off for this run, or undefined when they are on. Off unless an endpoint is
 * configured, and always off when `DO_NOT_TRACK` is set to `1` or `true`.
 */
export function analyticsOffReason(
  settings: Pick<AnalyticsConfig, 'endpoint'> | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (!settings?.endpoint) return 'no analytics.endpoint configured';
  const dnt = env['DO_NOT_TRACK']?.trim().toLowerCase();
  if (dnt === '1' || dnt === 'true') return 'DO_NOT_TRACK is set';
  return undefined;
}

export interface SendRunEventOptions {
  endpoint: string;
  /** Bearer token for the server. */
  token?: string;
  timeoutMs?: number;
  fetch?: FetchFn;
}

export type SendOutcome = { ok: true; status: number } | { ok: false; reason: string };

function failureReason(err: unknown, timeoutMs: number): string {
  const e = err as { name?: string; cause?: { code?: string }; message?: string };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError')
    return `timed out after ${timeoutMs} ms`;
  if (e?.cause?.code) return `network error ${e.cause.code}`;
  return e?.message ? `network error: ${e.message}` : 'network error';
}

/**
 * POSTs one event as JSON. Never throws. Redirects are refused, so the token is only ever sent to
 * the configured endpoint.
 */
export async function sendRunEvent(
  event: RunEvent,
  options: SendRunEventOptions,
): Promise<SendOutcome> {
  const timeoutMs = options.timeoutMs ?? ANALYTICS_TIMEOUT_MS;
  const doFetch: FetchFn = options.fetch ?? ((input, init) => fetch(input, init));
  try {
    const res = await doFetch(options.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': `clear-a11y/${event.tool.version}`,
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: JSON.stringify(event),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok ? { ok: true, status: res.status } : { ok: false, reason: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, reason: failureReason(err, timeoutMs) };
  }
}

/** Sources whose coverage the user can know, so `analytics.scope` may override the caller's scope. */
const SCOPE_OVERRIDE_SOURCES: ReadonlySet<RunEventSource> = new Set(['cli', 'action', 'mcp']);

export interface ReportRunOptions {
  result: RunEventInput;
  target: RunEventTargetType;
  /** Which entry point produced the run. */
  source: RunEventSource;
  /**
   * Default `partial`. For `cli`, `action` and `mcp` runs that are not `narrowed`, `analytics.scope` in
   * the config wins over it; other sources ignore that setting because their coverage is not what
   * the config describes.
   */
  scope?: CoverageScope;
  /**
   * How the run was narrowed (`--engines`, engines off in the config, changed files, a story or
   * page cap, a lint-only repo scan...). Forces
   * `partial`, so a config `scope: full` can't claim coverage the run didn't have; `engines` also
   * sends no page hashes.
   */
  narrowed?: RunNarrowing;
  /** Opt-in rule families the run had on (`optInFromConfig(config)`); sent as `coverage.optIn`. */
  optIn?: readonly OptInFamily[];
  /** Repo name to use when `analytics.repo` is unset (before the git remote). */
  repo?: string;
  review?: RunEventContext['review'];
  fix?: RunEventContext['fix'];
  /** The resolved `analytics` config section. */
  analytics: AnalyticsConfig | undefined;
  /** Folder to read the git repo name and commit from: the scanned repo, or the current folder. */
  gitDir: string;
  env?: NodeJS.ProcessEnv;
  /** Gets the one-line failure notice (the CLI writes it to stderr). */
  warn?: (line: string) => void;
  timeoutMs?: number;
  fetch?: FetchFn;
  git?: GitRunner;
}

export type ReportRunOutcome =
  | { status: 'off'; reason: string }
  | { status: 'sent'; event: RunEvent }
  | { status: 'failed'; reason: string; event?: RunEvent };

/**
 * Sends the run event when analytics are configured (ADR 0004). Off by default: with no endpoint,
 * or with `DO_NOT_TRACK=1`, it returns before touching git or the network. A failure produces
 * one warning line and never throws, so it can't fail a scan.
 */
export async function reportRun(options: ReportRunOptions): Promise<ReportRunOutcome> {
  const env = options.env ?? process.env;
  const off = analyticsOffReason(options.analytics, env);
  if (off || !options.analytics) return { status: 'off', reason: off ?? 'off' };
  const { endpoint, repo, tokenEnv, pageHashes, pageHashSaltEnv, scope } = options.analytics;
  const fail = (reason: string, event?: RunEvent): ReportRunOutcome => {
    options.warn?.(`clear-a11y: analytics event not sent (${reason}). The scan is unaffected.\n`);
    return { status: 'failed', reason, ...(event ? { event } : {}) };
  };
  try {
    const token = tokenEnv ? env[tokenEnv]?.trim() : undefined;
    if (tokenEnv && !token) return fail(`environment variable ${tokenEnv} is empty`);
    const git = await detectGitInfo(options.gitDir, options.git ?? runGit);
    const name =
      repo ??
      (options.repo && isValidRepoName(options.repo) ? options.repo : undefined) ??
      git.name;
    let pageHashSalt: string | undefined;
    if (pageHashes && pageHashSaltEnv) {
      pageHashSalt = env[pageHashSaltEnv]?.trim() || undefined;
      if (!pageHashSalt) {
        options.warn?.(
          `clear-a11y: page hashes are off because environment variable ${pageHashSaltEnv} is empty.\n`,
        );
      }
    }
    const event = buildRunEvent(options.result, {
      target: options.target,
      source: options.source,
      scope:
        (SCOPE_OVERRIDE_SOURCES.has(options.source) && !options.narrowed ? scope : undefined) ??
        options.scope ??
        'partial',
      ...(options.narrowed ? { narrowed: options.narrowed } : {}),
      ...(options.optIn ? { optIn: options.optIn } : {}),
      ...(pageHashSalt ? { pageHashSalt } : {}),
      ...(options.review ? { review: options.review } : {}),
      ...(options.fix ? { fix: options.fix } : {}),
      ...(name ? { repo: name } : {}),
      ...(git.commit ? { commit: git.commit } : {}),
    });
    const sent = await sendRunEvent(event, {
      endpoint,
      ...(token ? { token } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    return sent.ok ? { status: 'sent', event } : fail(sent.reason, event);
  } catch (err) {
    return fail(
      (err instanceof Error ? err.message.split('\n')[0] : undefined) || 'unexpected error',
    );
  }
}
