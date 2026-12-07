import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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

/** Writes to a new private temp dir (mode 0700, file 0600); returns the path and a cleanup that removes the dir. */
export async function writeTempStorageState(
  state: StorageState,
): Promise<{ path: string; cleanup(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-state-'));
  const path = join(dir, 'storage-state.json');
  try {
    await writeFile(path, JSON.stringify(state), { mode: 0o600 });
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
  return { path, cleanup: () => rm(dir, { recursive: true, force: true }) };
}
