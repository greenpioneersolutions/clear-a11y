import { IGNORED_DIRS } from '@clear-a11y/repo';

/** Editor and OS noise that never changes what a page renders. */
const NOISE = /(~|\.swp|\.swx|\.swo|\.tmp|\.temp|\.log|\.DS_Store|4913)$/i;

/** Removes trailing slashes in linear time (a `/\/+$/` regex backtracks on long runs of `/`). */
export function trimTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path[end - 1] === '/') end--;
  return path.slice(0, end);
}

/**
 * True when a change to this repo-relative POSIX path should trigger a re-scan: not inside
 * node_modules, build output, coverage, `.git` or any other dot-folder, not a dotfile (editor and
 * sed temp files, `.env`) and not an editor swap or log file. `extraIgnored` holds more repo-relative folders to skip (the report directory).
 */
export function isWatchedPath(path: string, extraIgnored: readonly string[] = []): boolean {
  const file = path.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (!file || file.startsWith('../') || file.startsWith('/')) return false;
  const parts = file.split('/');
  if (parts.slice(0, -1).some((p) => IGNORED_DIRS.has(p) || p.startsWith('.'))) return false;
  // Dotfiles: editor and sed temp files (.#x, .x.swp, .!123!x), .env, tool configs.
  if ((parts.at(-1) ?? '').startsWith('.') || NOISE.test(file)) return false;
  return !extraIgnored.some((dir) => {
    const d = trimTrailingSlashes(dir.replace(/\\/g, '/').replace(/^(\.\/)+/, ''));
    return d !== '' && d !== '.' && (file === d || file.startsWith(`${d}/`));
  });
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface ChangeBatcher {
  /** Records a changed file; the batch is delivered `delayMs` after the last change. */
  add(file: string): void;
  /** Files waiting to be delivered. */
  pending(): string[];
  close(): void;
}

/**
 * Debounces file-change events: an editor save often fires several events for one file, and a
 * branch switch fires hundreds. `onBatch` gets each distinct file once, sorted, after `delayMs`
 * without a new change.
 */
export function createChangeBatcher(
  delayMs: number,
  onBatch: (files: string[]) => void,
  timers: Timers = realTimers,
): ChangeBatcher {
  let files = new Set<string>();
  let handle: unknown;
  let closed = false;
  const fire = () => {
    handle = undefined;
    if (closed || !files.size) return;
    const batch = [...files].sort();
    files = new Set();
    onBatch(batch);
  };
  return {
    add(file) {
      if (closed) return;
      files.add(file);
      if (handle !== undefined) timers.clearTimeout(handle);
      handle = timers.setTimeout(fire, delayMs);
    },
    pending: () => [...files].sort(),
    close() {
      closed = true;
      if (handle !== undefined) timers.clearTimeout(handle);
      files.clear();
    },
  };
}
