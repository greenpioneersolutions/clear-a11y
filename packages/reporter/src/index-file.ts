/**
 * Low-level, schema-free helpers for a JSON-lines file that several processes append to at once
 * (the scan index, `.clear-a11y/index.jsonl`; RFC 0002). Internal: the public `appendIndexEntry`
 * and `readIndex` are built on top of these.
 *
 * Writers take an exclusive lock file, `<path>.lock`, created with `open(..., 'wx')`, which is
 * atomic on POSIX and Windows. Readers don't lock: each append is a single `appendFile` call and a
 * rewrite replaces the file with `rename`, so a reader sees whole lines, except perhaps a torn last
 * line after a crash (or mid-append), which is skipped and counted.
 *
 * Only Node's `fs` is used, and nothing POSIX-only, so this works on Windows too.
 * Keep this file to erasable TypeScript syntax: a test runs it directly in child Node processes.
 */
import { randomBytes } from 'node:crypto';
import { appendFile, link, mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

export interface FileLockOptions {
  /** A lock file older than this (by mtime) is treated as abandoned and removed. Default 30 000 ms. */
  staleMs?: number;
  /** Give up and throw `FileLockTimeoutError` after waiting this long. Default 5 000 ms. */
  timeoutMs?: number;
  /** First retry delay; it doubles up to 100 ms, with jitter. Default 10 ms. */
  retryMs?: number;
  /** Clock in epoch ms, for stale checks and the timeout. Default `Date.now`. */
  now?: () => number;
  /** Waits between retries. Default a `setTimeout` promise. */
  sleep?: (ms: number) => Promise<void>;
}

/** Thrown when a lock can't be acquired within `timeoutMs` because another writer holds it. */
export class FileLockTimeoutError extends Error {
  readonly code = 'ELOCKTIMEOUT';
  readonly lockPath: string;
  readonly timeoutMs: number;

  constructor(lockPath: string, timeoutMs: number) {
    super(`Timed out after ${timeoutMs} ms waiting for the lock ${lockPath}.`);
    this.name = 'FileLockTimeoutError';
    this.lockPath = lockPath;
    this.timeoutMs = timeoutMs;
  }
}

export interface ReadJsonLinesResult {
  values: unknown[];
  /** Non-blank lines that didn't parse as JSON, such as a torn last line after a crash. */
  skipped: number;
}

export interface RewriteJsonLinesResult {
  kept: number;
  removed: number;
  /** Unparseable lines, dropped by the rewrite. */
  skipped: number;
}

const DEFAULT_STALE_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_RETRY_MS = 10;
const MAX_RETRY_MS = 100;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

/** Windows reports a file that is being deleted, or briefly held by another process, as EPERM/EACCES/EBUSY. */
function isTransientWindowsError(error: unknown): boolean {
  const code = errorCode(error);
  return (
    process.platform === 'win32' && (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY')
  );
}

function newToken(): string {
  return randomBytes(16).toString('hex');
}

async function readTokenOf(path: string): Promise<string | undefined> {
  try {
    const raw = await readFile(path, 'utf8');
    try {
      const parsed = JSON.parse(raw) as { token?: unknown };
      return typeof parsed.token === 'string' ? parsed.token : raw;
    } catch {
      return raw; // empty (just created, not yet written) or foreign content
    }
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
}

/** Creates the lock file atomically. Returns false if someone else holds it. */
async function tryCreateLock(lockPath: string, token: string, now: number): Promise<boolean> {
  let handle;
  try {
    handle = await open(lockPath, 'wx');
  } catch (error) {
    if (errorCode(error) === 'EEXIST' || isTransientWindowsError(error)) return false;
    throw error;
  }
  try {
    await handle.writeFile(JSON.stringify({ token, pid: process.pid, time: now }));
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
    throw error;
  }
  await handle.close();
  return true;
}

/**
 * Removes the lock at `lockPath` if it is still the stale one we looked at. The lock is first
 * renamed to a unique name, which only one contender can do; if what we moved turns out to be a
 * fresh lock that another process created in between, it is put back.
 */
async function removeStaleLock(lockPath: string, staleToken: string | undefined): Promise<void> {
  const aside = `${lockPath}.${newToken()}.stale`;
  try {
    await rename(lockPath, aside);
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || isTransientWindowsError(error)) return; // someone beat us to it
    throw error;
  }
  const moved = await readTokenOf(aside);
  if (moved !== staleToken) {
    // We moved a live lock. Put it back unless a new lock already took its place: `link` fails
    // with EEXIST instead of overwriting, unlike `rename`.
    await link(aside, lockPath).catch(() => undefined);
  }
  await unlink(aside).catch(() => undefined);
}

/**
 * Runs `fn` while holding an exclusive lock on `path` (the lock file is `<path>.lock`; the parent
 * directory is created if missing). Waits with a short backoff while another writer holds it,
 * takes over a lock older than `staleMs`, and throws `FileLockTimeoutError` after `timeoutMs`.
 * The lock is released afterwards, even if `fn` throws, but only if it still holds our token.
 *
 * `fn` should finish well within `staleMs`, or another writer may take the lock over.
 */
export async function withFileLock<T>(
  path: string,
  fn: () => Promise<T>,
  opts: FileLockOptions = {},
): Promise<T> {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryMs = opts.retryMs ?? DEFAULT_RETRY_MS;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? defaultSleep;

  const lockPath = `${path}.lock`;
  const token = newToken();
  await mkdir(dirname(path), { recursive: true });

  const started = now();
  for (let attempt = 0; ; attempt++) {
    if (await tryCreateLock(lockPath, token, now())) break;

    const seenToken = await readTokenOf(lockPath);
    let mtimeMs: number | undefined;
    try {
      mtimeMs = (await stat(lockPath)).mtimeMs;
    } catch (error) {
      if (errorCode(error) !== 'ENOENT' && !isTransientWindowsError(error)) throw error;
    }
    // If the lock vanished meanwhile, or we just cleared a stale one, retry almost at once.
    let retryNow = mtimeMs === undefined;
    if (mtimeMs !== undefined && now() - mtimeMs > staleMs) {
      await removeStaleLock(lockPath, seenToken);
      retryNow = true;
    }

    if (now() - started >= timeoutMs) throw new FileLockTimeoutError(lockPath, timeoutMs);
    const backoff = Math.min(retryMs * 2 ** Math.min(attempt, 10), MAX_RETRY_MS);
    await sleep(retryNow ? 0 : backoff / 2 + Math.random() * (backoff / 2));
  }

  try {
    return await fn();
  } finally {
    if ((await readTokenOf(lockPath).catch(() => undefined)) === token) {
      await unlink(lockPath).catch(() => undefined);
    }
  }
}

function toJsonLine(value: unknown): string {
  // JSON.stringify without indentation escapes newlines inside strings, so the output is one line.
  const line = JSON.stringify(value) as string | undefined;
  if (line === undefined) throw new TypeError('Value cannot be written as a JSON line.');
  return line;
}

/** True if the file is missing, empty, or ends with a newline. */
async function endsWithNewline(path: string): Promise<boolean> {
  let handle;
  try {
    handle = await open(path, 'r');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return true;
    throw error;
  }
  try {
    const { size } = await handle.stat();
    if (size === 0) return true;
    const last = Buffer.alloc(1);
    await handle.read(last, 0, 1, size - 1);
    return last[0] === 0x0a;
  } finally {
    await handle.close();
  }
}

/**
 * Appends `value` as one JSON line to `path` with a single `appendFile` call, holding the lock.
 * If the file ends in a torn line (a crash mid-write), a newline is written first so this entry
 * stays on a line of its own.
 */
export async function appendJsonLine(
  path: string,
  value: unknown,
  opts: FileLockOptions = {},
): Promise<void> {
  const line = toJsonLine(value);
  await withFileLock(
    path,
    async () => {
      const prefix = (await endsWithNewline(path)) ? '' : '\n';
      await appendFile(path, `${prefix}${line}\n`, 'utf8');
    },
    opts,
  );
}

interface ParsedLine {
  text: string;
  value: unknown;
}

function parseLines(raw: string): { lines: ParsedLine[]; skipped: number } {
  const lines: ParsedLine[] = [];
  let skipped = 0;
  for (const rawLine of raw.split('\n')) {
    const text = rawLine.trim();
    if (!text) continue;
    try {
      lines.push({ text, value: JSON.parse(text) as unknown });
    } catch {
      skipped++;
    }
  }
  return { lines, skipped };
}

async function readIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Reads every JSON line in `path`. A missing file reads as empty, blank lines are ignored, and
 * lines that don't parse are skipped and counted. Doesn't take the lock.
 */
export async function readJsonLines(path: string): Promise<ReadJsonLinesResult> {
  const raw = await readIfExists(path);
  if (raw === undefined) return { values: [], skipped: 0 };
  const { lines, skipped } = parseLines(raw);
  return { values: lines.map((l) => l.value), skipped };
}

/** `rename` over a file can fail briefly on Windows while another process has it open. */
async function renameWithRetry(from: string, to: string, sleep: (ms: number) => Promise<void>) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= 5 || !isTransientWindowsError(error)) throw error;
      await sleep(10 * 2 ** attempt);
    }
  }
}

/**
 * Rewrites `path` keeping only the values `keep` accepts, under the lock: the kept lines go to a
 * temp file in the same directory, which then replaces the original with `rename`. Unparseable
 * lines are dropped. A missing file is left missing.
 */
export async function rewriteJsonLines(
  path: string,
  keep: (value: unknown) => boolean,
  opts: FileLockOptions = {},
): Promise<RewriteJsonLinesResult> {
  return withFileLock(
    path,
    async () => {
      const raw = await readIfExists(path);
      if (raw === undefined) return { kept: 0, removed: 0, skipped: 0 };
      const { lines, skipped } = parseLines(raw);
      const kept = lines.filter((l) => keep(l.value));

      const temp = join(dirname(path), `.${basename(path)}.${newToken()}.tmp`);
      try {
        const handle = await open(temp, 'wx');
        try {
          await handle.writeFile(kept.map((l) => `${l.text}\n`).join(''), 'utf8');
          await handle.sync();
        } finally {
          await handle.close();
        }
        await renameWithRetry(temp, path, opts.sleep ?? defaultSleep);
      } catch (error) {
        await unlink(temp).catch(() => undefined);
        throw error;
      }
      return { kept: kept.length, removed: lines.length - kept.length, skipped };
    },
    opts,
  );
}
