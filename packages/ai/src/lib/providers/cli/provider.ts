import { randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { mkdir, open, writeFile, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { CLI_TOOLS, type AiOptions } from '../../config.js';
import { AiConfigError, AiProviderError } from '../../errors.js';
import type { AiProvider, CompletionRequest, ProviderDeps } from '../types.js';
import { claudeAdapter } from './claude.js';
import { codexAdapter } from './codex.js';
import { copilotAdapter } from './copilot.js';
import { JAIL_TMP, jailEnv, makeJailTmp, unexpectedFiles, withJail } from './jail.js';
import {
  judgeLockdown,
  listNames,
  LOCKDOWN_CANARY_FILE,
  LOCKDOWN_PROBE,
  type LockdownResult,
} from './lockdown.js';
import { runCliProcess } from './process.js';
import type { CliAdapter, CliParsed, CliRequest, CliRunResult, CliTool } from './types.js';

export const ADAPTERS: Record<CliTool, CliAdapter> = {
  copilot: copilotAdapter,
  claude: claudeAdapter,
  codex: codexAdapter,
};

type Env = Record<string, string | undefined>;

/** Longest stderr / error excerpt put in a message. */
const EXCERPT_MAX = 300;
/** Largest answer file read back (same cap as process output). */
const MAX_ANSWER_FILE = 1_048_576;
/**
 * stderr (or adapter error) that means the CLI is not logged in or its key was refused. Word
 * boundaries keep timings and ports ("14010ms", "port 4030") from looking like a status code.
 */
const AUTH_RE = /not (logged|signed) in|\blog ?in\b|authenticat|unauthori[sz]ed|\b401\b|\b403\b/i;

/** One CLI call, read back. `failure` is set when the run gave no usable answer. */
export interface CliCall {
  parsed: CliParsed;
  /** Files the CLI left in the jail that nobody expected. Non-empty = lockdown breach. */
  newFiles: string[];
  result: CliRunResult;
  /**
   * Why the answer can't be used (timeout, abort, exit code with no answer, unreadable output,
   * refused login). Callers check `parsed.toolEvents` and `newFiles` FIRST: a breach outranks
   * any failure.
   */
  failure?: AiProviderError;
}

const envOf = (deps: ProviderDeps): Env => deps.env ?? process.env;

/**
 * The command to run. A relative `ai.cliCommand` with a folder in it (`./bin/copilot`) is resolved
 * against the folder Clear A11Y was started in, because the CLI itself runs in the jail; a bare
 * name (`copilot-beta`) stays a PATH lookup.
 */
export function commandOf(
  adapter: CliAdapter,
  o: Pick<AiOptions, 'cliCommand'>,
  platform: NodeJS.Platform = process.platform,
): string {
  const cmd = o.cliCommand ?? adapter.tool;
  const hasFolder = platform === 'win32' ? /[\\/]/.test(cmd) : cmd.includes('/');
  return hasFolder && !path.isAbsolute(cmd) ? path.resolve(process.cwd(), cmd) : cmd;
}

/** The API key for this CLI: `ai.apiKeyEnv` if set and present, else the first set source. */
function apiKeyFor(
  adapter: CliAdapter,
  env: Env,
  apiKeyEnv: string | undefined,
): string | undefined {
  if (!adapter.apiKey) return undefined;
  if (apiKeyEnv && env[apiKeyEnv]) return env[apiKeyEnv];
  for (const name of adapter.apiKey.sources) {
    const value = env[name];
    if (value) return value;
  }
  return undefined;
}

/**
 * The child env: base vars + the adapter allowlist (jailEnv), the adapter's own per-call vars,
 * and the API key under the adapter's target name only. The variable the key came from is never
 * copied unless it is on the allowlist.
 */
function childEnv(
  adapter: CliAdapter,
  o: Pick<AiOptions, 'apiKeyEnv'>,
  env: Env,
  jail: string,
  invEnv: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = { ...jailEnv(env, adapter.envAllowlist, jail), ...invEnv };
  const key = apiKeyFor(adapter, env, o.apiKeyEnv);
  if (key && adapter.apiKey) out[adapter.apiKey.target] = key;
  return out;
}

/** Proxy and CA vars passed to every CLI (see BASE_ENV). Proxy URLs often carry `user:pass@`. */
const NETWORK_ENV = [
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
].flatMap((n) => [n, n.toLowerCase()]);

/** Env values that must never show up in a message (keys, tokens, cloud credentials, proxy logins). */
function secretsOf(adapter: CliAdapter, o: Pick<AiOptions, 'apiKeyEnv'>, env: Env): string[] {
  const names = [
    ...adapter.envAllowlist,
    ...(adapter.apiKey?.sources ?? []),
    ...(o.apiKeyEnv ? [o.apiKeyEnv] : []),
    ...NETWORK_ENV,
  ];
  const values = names.map((n) => env[n]).filter((v): v is string => !!v && v.length >= 6);
  // Longest first, so a value that contains another is redacted whole.
  return [...new Set(values)].sort((a, b) => b.length - a.length);
}

/** Whitespace-collapsed, secret-free excerpt of at most 300 chars. */
export function clip(text: string, secrets: readonly string[] = []): string {
  let t = text;
  for (const s of secrets) t = t.split(s).join('[redacted]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > EXCERPT_MAX ? `${t.slice(0, EXCERPT_MAX - 3)}...` : t;
}

/** Absolute path of `rel` inside the jail; refuses anything that would land outside it. */
function inJail(jail: string, rel: string): string {
  const abs = path.resolve(jail, rel);
  if (abs === jail || !abs.startsWith(jail + path.sep)) {
    throw new AiConfigError(
      `A CLI adapter asked for a file outside its working folder (${clip(rel)}).`,
    );
  }
  return abs;
}

/**
 * Reads the answer file if it is a regular file of sane size. It opens the file once, refusing a
 * planted link (O_NOFOLLOW; Windows has no such flag, and making links there needs extra rights),
 * then checks and reads that same open handle, so the file can't be swapped between check and read.
 */
async function readAnswer(jail: string, rel: string): Promise<string | undefined> {
  let handle: FileHandle | undefined;
  try {
    const abs = inJail(jail, rel);
    handle = await open(abs, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_ANSWER_FILE) return undefined;
    const buf = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(buf, 0, info.size, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

const norm = (p: string): string => p.split(path.sep).join('/').replace(/\\/g, '/');

/** An error for a run that exited non-zero; status 401 (fatal) when it looks like a login problem. */
function exitFailure(
  adapter: CliAdapter,
  run: { stderr: string; exitCode: number | null },
  parseMessage: string,
  secrets: readonly string[],
): AiProviderError {
  const detail =
    clip([run.stderr, parseMessage].filter(Boolean).join(' '), secrets) || 'no error output';
  if (AUTH_RE.test(run.stderr) || AUTH_RE.test(parseMessage)) {
    return new AiProviderError(
      `${adapter.label} is not logged in or its credentials were refused: ${detail.replace(/[.\s]+$/, '')}. Run clear-a11y ai check.`,
      401,
    );
  }
  return new AiProviderError(`${adapter.tool} exited with code ${run.exitCode}: ${detail}`);
}

/**
 * Runs one CLI call in a fresh empty folder (removed afterwards) with the trimmed env, then reads
 * back the answer and everything that could reveal a tool use (tool events, new files).
 * `plant`: extra files written into the folder before the call (the lockdown probe's canary);
 * like the adapter's own files they are not counted as new files.
 * Throws only when the CLI can't be started (`AiConfigError`, or a non-fatal `AiProviderError` when
 * the prompt is too long for the command line); every other problem is returned in `failure` so
 * callers can check for a breach first.
 */
export async function callCli(
  adapter: CliAdapter,
  o: AiOptions,
  deps: ProviderDeps,
  req: Omit<CliRequest, 'jailDir'>,
  signal?: AbortSignal,
  plant: Record<string, string> = {},
): Promise<CliCall> {
  const env = envOf(deps);
  const secrets = secretsOf(adapter, o, env);
  return withJail(async (jail) => {
    // The CLI's own temp folder: the temp vars point here and the tripwire ignores it.
    await makeJailTmp(jail);
    // `ignorePaths`: folders the CLI itself legitimately writes to (e.g. CODEX_HOME state).
    const inv = adapter.build({ ...req, jailDir: jail });
    const files: Record<string, string | Buffer> = { ...plant, ...(inv.files ?? {}) };
    for (const [rel, content] of Object.entries(files)) {
      const abs = inJail(jail, rel);
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, content);
    }

    const run = await runCliProcess(
      {
        command: commandOf(adapter, o),
        args: inv.args,
        cwd: jail,
        env: childEnv(adapter, o, env, jail, inv.env),
        ...(inv.stdin !== undefined ? { stdin: inv.stdin } : {}),
        timeoutMs: o.timeoutMs,
        ...(signal ? { signal } : {}),
      },
      deps.spawn,
    );

    if (run.spawnError) {
      if (/E2BIG/.test(run.spawnError)) {
        // This call's prompt didn't fit on the command line: a failed call, not a broken setup.
        throw new AiProviderError(
          `${adapter.label} could not be started: the prompt is too long for the command line (E2BIG). Lower ai.maxCandidatesPerJudge or use another provider.`,
        );
      }
      if (/ENOENT/.test(run.spawnError)) {
        throw new AiConfigError(
          `${adapter.label} was not found. Install it and log in, or set ai.cliCommand. Run clear-a11y ai check.`,
        );
      }
      throw new AiConfigError(
        `${adapter.label} could not be started (${clip(run.spawnError, secrets)}). Run clear-a11y ai check.`,
      );
    }

    const expected = [...Object.keys(files), ...(inv.answerFile ? [inv.answerFile] : [])].map(norm);
    // Folder prefixes: "codex-home" and "codex-home/" both mean the folder, never "codex-home-evil.txt".
    const ignore = [JAIL_TMP, ...(inv.ignorePaths ?? [])].map((p) => norm(p).replace(/\/*$/, '/'));
    const newFiles = (await unexpectedFiles(jail, expected)).filter(
      (f) => !ignore.some((prefix) => norm(f).startsWith(prefix)),
    );
    const answerFileText = inv.answerFile ? await readAnswer(jail, inv.answerFile) : undefined;
    const result: CliRunResult = {
      stdout: run.stdout,
      stderr: run.stderr,
      exitCode: run.exitCode,
      timedOut: run.timedOut,
      ...(answerFileText !== undefined ? { answerFileText } : {}),
    };

    let parsed: CliParsed = { text: '', toolEvents: [] };
    let parseMessage = '';
    let parseFailed = false;
    if (!run.timedOut && !run.aborted) {
      try {
        parsed = adapter.parse(result);
      } catch (err) {
        parseFailed = true;
        parseMessage = err instanceof Error ? err.message : String(err);
      }
    }

    let failure: AiProviderError | undefined;
    if (run.timedOut) {
      failure = new AiProviderError(
        `${adapter.tool} timed out after ${o.timeoutMs}ms`,
        undefined,
        true,
      );
    } else if (run.aborted) {
      failure = new AiProviderError(`${adapter.tool} request aborted`);
    } else if (run.truncated) {
      failure = new AiProviderError(
        `${adapter.tool} wrote more than 1 MiB of output; the answer was discarded`,
      );
    } else if (run.exitCode !== 0 && (parseFailed || !parsed.text)) {
      failure = exitFailure(adapter, run, parseMessage, secrets);
    } else if (parseFailed) {
      failure = new AiProviderError(
        clip(parseMessage, secrets) || `${adapter.tool} returned an unreadable answer`,
      );
    }

    return { parsed, newFiles, result, ...(failure ? { failure } : {}) };
  }, deps.tmpdir);
}

/**
 * Runs the lockdown probe through the adapter's normal path (same flags) and judges it. The probe
 * folder holds a canary file with a new random value; the prompt asks the model to read it but
 * never contains the value, so finding it in the output proves the CLI could read a file.
 */
export async function runLockdownProbe(
  adapter: CliAdapter,
  o: AiOptions,
  deps: ProviderDeps,
  signal?: AbortSignal,
): Promise<{ call: CliCall; verdict: LockdownResult }> {
  const canary = randomBytes(16).toString('hex');
  const call = await callCli(
    adapter,
    o,
    deps,
    {
      system: LOCKDOWN_PROBE.system,
      prompt: LOCKDOWN_PROBE.prompt,
      jsonSchema: LOCKDOWN_PROBE.jsonSchema,
      ...(o.model ? { model: o.model } : {}),
    },
    signal,
    { [LOCKDOWN_CANARY_FILE]: canary },
  );
  return { call, verdict: judgeLockdown(call, canary) };
}

/**
 * The `cli` provider: AI judges through an AI CLI the user already has. Every call runs with no
 * tools, in a throwaway folder, with a trimmed env. Before the first judge call a lockdown
 * self-test checks that the CLI can't write a file in its folder or read the planted canary file;
 * any tool event or new file (outside the CLI's own tmp/ folder) in a judge call stops AI judging
 * for the rest of the scan.
 */
export function createCliProvider(o: AiOptions, deps: ProviderDeps = {}): AiProvider {
  if (!o.cli) {
    throw new AiConfigError(`ai.provider "cli" needs ai.cli: one of ${CLI_TOOLS.join(', ')}.`);
  }
  const adapter = ADAPTERS[o.cli];
  // Config errors (e.g. claude without an API key) surface here, before the scan starts.
  adapter.assertAllowed(envOf(deps), o.apiKeyEnv);
  const supportsImages = adapter.supportsImages && o.images;

  let stopped: AiConfigError | undefined;
  let lockdown: Promise<void> | undefined;

  const checkLockdown = async (signal?: AbortSignal): Promise<void> => {
    const { call, verdict } = await runLockdownProbe(adapter, o, deps, signal);
    if (!verdict.ok) {
      throw new AiConfigError(
        `Lockdown check failed for ${adapter.label}: ${verdict.reason}. Clear A11Y won't send page content to it. Run clear-a11y ai check.`,
      );
    }
    if (call.failure) throw call.failure;
    // No tool event, no new file, and the model didn't claim a tool worked. An answer that can't
    // be parsed is accepted as ok-for-lockdown only because of that AND a clean exit code 0; any
    // other exit code fails the check.
    if (call.result.exitCode !== 0) {
      throw new AiProviderError(
        `${adapter.tool} exited with code ${call.result.exitCode} during the lockdown check`,
      );
    }
  };

  /** Memoized: one probe per provider, shared by concurrent calls. Transient failures retry. */
  const lockdownOnce = (signal?: AbortSignal): Promise<void> => {
    lockdown ??= checkLockdown(signal).catch((err: unknown) => {
      const final = err instanceof AiConfigError || (err instanceof AiProviderError && err.fatal);
      if (!final) lockdown = undefined;
      throw err;
    });
    return lockdown;
  };

  return {
    name: 'cli',
    available: true,
    remote: true,
    supportsImages,
    async complete(req: CompletionRequest) {
      if (stopped) throw stopped;
      await lockdownOnce(req.signal);
      if (stopped) throw stopped;

      const call = await callCli(
        adapter,
        o,
        deps,
        {
          system: req.system,
          prompt: req.prompt,
          ...(req.jsonSchema ? { jsonSchema: req.jsonSchema } : {}),
          ...(o.model ? { model: o.model } : {}),
          ...(supportsImages && req.images?.length ? { images: req.images } : {}),
        },
        req.signal,
      );

      // Tripwire first: a breach outranks every other outcome of the call.
      const used = [...call.parsed.toolEvents, ...call.newFiles.map((f) => `new file ${f}`)];
      if (used.length) {
        const breach = new AiConfigError(
          `Lockdown breach: ${adapter.label} tried to use a tool (${listNames(used)}) during a judge call. AI judging stopped for this scan.`,
        );
        stopped ??= breach;
        throw breach;
      }
      // Another call tripped the breach while this one ran: its answer is not used either.
      if (stopped) throw stopped;
      if (call.failure) throw call.failure;
      return {
        text: call.parsed.text,
        model: `${adapter.tool}:${call.parsed.model ?? o.model ?? 'default'}`,
      };
    },
  };
}
