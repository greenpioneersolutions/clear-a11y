import type { Dirent } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Env vars a CLI needs just to start. Proxy and CA vars stay on purpose: corporate networks need them to reach the vendor. */
export const BASE_ENV: readonly string[] = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SystemRoot',
  'SYSTEMROOT',
  'ComSpec',
  'PATHEXT',
  'LANG',
  'LC_ALL',
  'TERM',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_STATE_HOME',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
];

/**
 * Runs fn in a new empty dir under tmpdir (prefix "clear-a11y-cli-"); always removes it afterwards.
 * A failed removal never replaces fn's result or error: it is passed to `onCleanupError` (if given) and swallowed.
 */
export async function withJail<T>(
  fn: (dir: string) => Promise<T>,
  tmp: () => string = os.tmpdir,
  onCleanupError?: (err: unknown) => void,
): Promise<T> {
  const dir = await mkdtemp(path.join(tmp(), 'clear-a11y-cli-'));
  try {
    return await fn(dir);
  } finally {
    try {
      // Retries ride out Windows file locks held briefly by a just-killed process.
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (err) {
      try {
        onCleanupError?.(err);
      } catch {
        // a broken reporter must not hide fn's outcome either
      }
    }
  }
}

/**
 * The trimmed env: base vars needed to run at all + the adapter allowlist + TMPDIR/TEMP/TMP = jail.
 * On Windows names are matched ignoring case (env names are case-insensitive there and `{...process.env}`
 * keeps spellings like `Path`); the output uses the spelling from the list, once per name. Elsewhere the
 * match is exact.
 */
export function jailEnv(
  parent: Record<string, string | undefined>,
  allowlist: readonly string[],
  jailDir: string,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const env: Record<string, string> = {};
  const win = platform === 'win32';
  const byUpper = new Map<string, string>();
  if (win) {
    for (const [key, value] of Object.entries(parent)) {
      const upper = key.toUpperCase();
      if (value !== undefined && !byUpper.has(upper)) byUpper.set(upper, value);
    }
  }
  const taken = new Set<string>();
  for (const name of [...BASE_ENV, ...allowlist]) {
    if (!win) {
      const value = parent[name];
      if (value !== undefined) env[name] = value;
      continue;
    }
    const upper = name.toUpperCase();
    if (taken.has(upper)) continue; // e.g. SystemRoot and SYSTEMROOT are one variable on Windows
    const value = parent[name] ?? byUpper.get(upper);
    if (value !== undefined) {
      env[name] = value;
      taken.add(upper);
    }
  }
  if (win) {
    for (const key of Object.keys(env)) {
      if (['TMPDIR', 'TEMP', 'TMP'].includes(key.toUpperCase())) delete env[key];
    }
  }
  env['TMPDIR'] = jailDir;
  env['TEMP'] = jailDir;
  env['TMP'] = jailDir;
  return env;
}

/**
 * Everything in dir that is not in `expected` (top level and nested), as relative paths: new files,
 * new EMPTY folders (with a trailing "/", e.g. after `mkdir pwned`) and folders that can't be listed
 * (as "<unreadable: rel>", "." for dir itself). Never throws: a folder it can't read is reported, so
 * a CLI can't hide files behind `chmod 000`.
 */
export async function unexpectedFiles(dir: string, expected: readonly string[]): Promise<string[]> {
  const known = new Set(expected.map((p) => p.split(path.sep).join('/')));
  const found: string[] = [];
  const walk = async (rel: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(dir, rel), { withFileTypes: true });
    } catch {
      found.push(`<unreadable: ${rel || '.'}>`);
      return;
    }
    if (rel && entries.length === 0) found.push(`${rel}/`);
    for (const entry of entries) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(relPath);
      else if (!known.has(relPath)) found.push(relPath);
    }
  };
  await walk('');
  return found.sort();
}
