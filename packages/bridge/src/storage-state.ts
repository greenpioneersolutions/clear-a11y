import { lstat, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A cookie as returned by CDP `Network.getCookies`. */
export interface CdpCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
  session?: boolean;
}

/** Playwright's storage-state file shape. */
export interface StorageState {
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'Strict' | 'Lax' | 'None';
  }>;
  origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
}

/** Builds a Playwright storage state from the tab's CDP cookies and its localStorage entries. */
export function toStorageState(
  cookies: readonly CdpCookie[],
  origin: string,
  localStorage: ReadonlyArray<readonly [string, string]>,
): StorageState {
  const entries = localStorage.map(([name, value]) => ({ name, value }));
  return {
    cookies: cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      expires: c.session ? -1 : c.expires,
      httpOnly: c.httpOnly,
      secure: c.secure,
      sameSite: c.sameSite ?? 'Lax',
    })),
    origins: entries.length ? [{ origin: new URL(origin).origin, localStorage: entries }] : [],
  };
}

/** Temp dirs are named `clear-a11y-state-<pid>-<random>`, so a later bridge can tell whose they are. */
export const STATE_DIR_PREFIX = 'clear-a11y-state-';
const STATE_DIR = /^clear-a11y-state-(\d+)-[A-Za-z0-9]{6}$/;
/** Dirs written before the name carried a pid. */
const LEGACY_STATE_DIR = /^clear-a11y-state-[A-Za-z0-9]{6}$/;
/** A legacy dir older than this cannot belong to a running scan (scans stop after 10 minutes). */
export const LEGACY_STATE_MAX_AGE_MS = 60 * 60_000;

/** Writes to a new private temp dir (mode 0700, file 0600); returns the path and a cleanup that removes the dir. */
export async function writeTempStorageState(
  state: StorageState,
  parent: string = tmpdir(),
): Promise<{ path: string; cleanup(): Promise<void> }> {
  const dir = await mkdtemp(join(parent, `${STATE_DIR_PREFIX}${String(process.pid)}-`));
  const path = join(dir, 'storage-state.json');
  try {
    await writeFile(path, JSON.stringify(state), { mode: 0o600 });
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
  return { path, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

export interface SweepOptions {
  /** Defaults to os.tmpdir(). */
  dir?: string;
  /** Whether a process is running. Defaults to a signal-0 probe. */
  isAlive?: (pid: number) => boolean;
  now?: () => number;
}

/** True while the process exists, including one owned by another user (EPERM). */
export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Removes storage-state dirs a crashed bridge left behind; they hold session cookies. A dir is removed
 * only if it is a real directory (not a symlink), owned by the current user, and either its pid is no
 * longer running or, for the older name without a pid, it is over an hour old. A running bridge's
 * in-flight file is never touched (this process counts as running). Returns how many dirs were removed.
 */
export async function sweepStaleStorageState(options: SweepOptions = {}): Promise<number> {
  const dir = options.dir ?? tmpdir();
  const isAlive = options.isAlive ?? processIsAlive;
  const now = options.now ?? Date.now;
  const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!name.startsWith(STATE_DIR_PREFIX)) continue;
    const path = join(dir, name);
    try {
      const info = await lstat(path);
      if (!info.isDirectory()) continue;
      if (uid !== undefined && info.uid !== uid) continue;
      const match = STATE_DIR.exec(name);
      let stale: boolean;
      if (match) {
        const pid = Number(match[1]);
        stale = pid !== process.pid && !isAlive(pid);
      } else {
        stale = LEGACY_STATE_DIR.test(name) && now() - info.mtimeMs > LEGACY_STATE_MAX_AGE_MS;
      }
      if (!stale) continue;
      await rm(path, { recursive: true, force: true });
      removed += 1;
    } catch {
      // Gone already, or not ours to remove: leave it.
    }
  }
  return removed;
}
