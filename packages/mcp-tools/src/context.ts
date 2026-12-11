import { rm } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import {
  consoleLogger,
  launchBrowser,
  type BrowserSession,
  type EgressOptions,
  type Logger,
} from '@clear-a11y/browser';
import { resolveConfig, type AnalyticsConfig, type ClearA11yConfigInput } from '@clear-a11y/core';
import type { ReportRunOptions } from '@clear-a11y/runner';
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { ServerNotification, ServerRequest } from '@modelcontextprotocol/sdk/types.js';
import { InputError, parseAllowedOrigins } from './safety.js';
import { ScanStore } from './store.js';

export type ToolExtra = RequestHandlerExtra<ServerRequest, ServerNotification>;

/**
 * Settings for serving remote clients (the self-hosted server's /mcp endpoint). With these, only
 * the remote tools are offered (scan_url, keyboard_walk, get_findings, get_report), tool output
 * never shows server file paths, and every URL goes through `checkTarget` before the browser
 * opens it.
 */
export interface RemoteOptions {
  /** Throws (an `InputError` for a readable message) when a URL may not be scanned. */
  checkTarget(url: string): Promise<void>;
  /** Most pages a crawl may reach. */
  maxPages: number;
  /** Scans and walks running at once across all clients; more are refused. Default 1. */
  maxConcurrent?: number;
  /**
   * Browser egress policy: the shared browser is launched behind the egress guard, and every page
   * must land on an allowed target after redirects (see `startEgressGuard`, ADR 0012).
   */
  egress?: EgressOptions;
}

export interface ServerOptions {
  /** Base directory for scan artifacts and reports. Default `<cwd>/.clear-a11y/mcp`. */
  outDir?: string;
  /** Scans kept in memory. Default 20. */
  maxScans?: number;
  /** Origin allowlist patterns (see parseAllowedOrigins). Empty: any http(s) origin. */
  allowedOrigins?: string;
  /** Working directory that relative repo paths resolve against. */
  cwd?: string;
  /** Logger (must write to stderr: stdout is the protocol channel). */
  log?: Logger;
  /** Browser launcher (tests). */
  launch?: () => Promise<BrowserSession>;
  /** Serve remote clients (see RemoteOptions). Absent: the local (stdio) tool set. */
  remote?: RemoteOptions;
  /**
   * A Clear A11Y config (the stdio server's `--config <file>`), validated when the context is
   * created. Only two sections are used; the tools still scan with their own arguments:
   * - `analytics`: with `analytics.endpoint` set, scan_url, scan_repo, scan_app and retest each
   *   send one opt-in run event (ADR 0004, ADR 0031). Absent: no event is ever sent.
   * - `index`: where those tools add each stored scan to the project's scan index (RFC 0002),
   *   `index.path` relative to `cwd`. Absent: the default, `<cwd>/.clear-a11y/index.jsonl`.
   * Ignored with `remote`: the remote endpoint never sends run events and keeps no scan index.
   */
  config?: ClearA11yConfigInput;
  /** Environment for run events (`DO_NOT_TRACK`, the token and salt variables). Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** fetch for sending run events (tests). */
  fetch?: ReportRunOptions['fetch'];
}

export interface ServerContext {
  store: ScanStore;
  outDir: string;
  cwd: string;
  allowed: RegExp[];
  log: Logger;
  /** Set when serving remote clients. */
  remote?: RemoteOptions & { maxConcurrent: number };
  /** The `analytics` section of `ServerOptions.config`. Unset: run events are off (always when remote). */
  analytics?: AnalyticsConfig;
  /**
   * The scan index file (RFC 0002), resolved against `cwd`. Unset when `index.enabled` is false
   * and always when remote: stored scans are then not indexed.
   */
  indexPath?: string;
  /** Environment for run events. */
  env: NodeJS.ProcessEnv;
  /** fetch for run events (tests). */
  fetch?: ReportRunOptions['fetch'];
  /**
   * Runs browser work within the concurrency limit (remote: `maxConcurrent`, refusing more;
   * local: no limit).
   */
  limit<T>(work: () => Promise<T>): Promise<T>;
  /** Shared browser, launched on first use and reused across tool calls. */
  session(): Promise<BrowserSession>;
  close(): Promise<void>;
}

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

/** Reads options from the environment (CLEAR_A11Y_* variables), then applies explicit ones. */
export function optionsFromEnv(env: NodeJS.ProcessEnv = process.env): ServerOptions {
  const max = Number(env['CLEAR_A11Y_MCP_MAX_SCANS']);
  const level = env['CLEAR_A11Y_LOG_LEVEL'] as (typeof LOG_LEVELS)[number] | undefined;
  return {
    ...(env['CLEAR_A11Y_MCP_OUT_DIR'] ? { outDir: env['CLEAR_A11Y_MCP_OUT_DIR'] } : {}),
    ...(Number.isInteger(max) && max > 0 ? { maxScans: max } : {}),
    ...(env['CLEAR_A11Y_ALLOWED_ORIGINS']
      ? { allowedOrigins: env['CLEAR_A11Y_ALLOWED_ORIGINS'] }
      : {}),
    log: consoleLogger(level && LOG_LEVELS.includes(level) ? level : 'warn'),
  };
}

export function createContext(options: ServerOptions = {}): ServerContext {
  const context = buildContext(options);
  if (context.remote) {
    // Remote scans live on the server's disk only while the store remembers them.
    const add = context.store.add.bind(context.store);
    context.store.add = (scan) => {
      const evicted = add(scan);
      for (const old of evicted)
        void rm(old.dir, { recursive: true, force: true }).catch(() => undefined);
      return evicted;
    };
  }
  return context;
}

function buildContext(options: ServerOptions): ServerContext {
  const cwd = options.cwd ?? process.cwd();
  const outDir = options.outDir
    ? isAbsolute(options.outDir)
      ? options.outDir
      : resolve(cwd, options.outDir)
    : join(cwd, '.clear-a11y', 'mcp');
  const egress = options.remote?.egress;
  const launch = options.launch ?? (() => launchBrowser(egress ? { egress } : {}));
  let browser: Promise<BrowserSession> | undefined;
  const remote = options.remote ? { maxConcurrent: 1, ...options.remote } : undefined;
  let running = 0;
  // Run analytics come from the config file only, and never from a remote endpoint (ADR 0031).
  // The scan index is on by default for a local server, as for the CLI (RFC 0002).
  const config = remote ? undefined : resolveConfig(options.config ?? {});
  const analytics = options.config ? config?.analytics : undefined;
  const indexPath = config?.index.enabled ? resolve(cwd, config.index.path) : undefined;
  return {
    store: new ScanStore(options.maxScans ?? 20),
    outDir,
    cwd,
    allowed: parseAllowedOrigins(options.allowedOrigins),
    log: options.log ?? consoleLogger('warn'),
    ...(remote ? { remote } : {}),
    ...(analytics ? { analytics } : {}),
    ...(indexPath ? { indexPath } : {}),
    env: options.env ?? process.env,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    async limit(work) {
      if (remote && running >= remote.maxConcurrent)
        throw new InputError(
          `The server is already running ${running} scan(s), its limit. Try again when one finishes.`,
        );
      running++;
      try {
        return await work();
      } finally {
        running--;
      }
    },
    session() {
      if (!browser) {
        const launching: Promise<BrowserSession> = launch().then(
          (session) => {
            // If the browser crashes or is closed, launch a new one on the next tool call.
            session.browser?.on?.('disconnected', () => {
              if (browser === launching) browser = undefined;
            });
            return session;
          },
          (err: unknown) => {
            browser = undefined;
            throw err;
          },
        );
        browser = launching;
      }
      return browser;
    },
    async close() {
      const b = browser;
      browser = undefined;
      if (b) await (await b).close().catch(() => undefined);
    },
  };
}

/** Sends MCP progress notifications when the client asked for them (supplied a progress token). */
export function progressReporter(extra: ToolExtra | undefined) {
  const token = extra?._meta?.progressToken;
  let progress = 0;
  return (message: string, total?: number) => {
    if (token === undefined || !extra) return;
    progress++;
    extra
      .sendNotification({
        method: 'notifications/progress',
        params: { progressToken: token, progress, ...(total ? { total } : {}), message },
      })
      .catch(() => undefined);
  };
}
