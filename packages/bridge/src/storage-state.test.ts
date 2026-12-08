import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LEGACY_STATE_MAX_AGE_MS,
  processIsAlive,
  sweepStaleStorageState,
  toStorageState,
  writeTempStorageState,
  type CdpCookie,
} from './storage-state.js';

const cookie: CdpCookie = {
  name: 'sid',
  value: 'abc',
  domain: 'example.com',
  path: '/',
  expires: 1900000000,
  httpOnly: true,
  secure: true,
};

describe('toStorageState', () => {
  it('defaults sameSite to Lax and keeps httpOnly and secure', () => {
    const state = toStorageState([cookie], 'https://example.com', []);
    expect(state.cookies[0]).toMatchObject({ sameSite: 'Lax', httpOnly: true, secure: true });
  });

  it('keeps an explicit sameSite', () => {
    const state = toStorageState([{ ...cookie, sameSite: 'None' }], 'https://example.com', []);
    expect(state.cookies[0]?.sameSite).toBe('None');
  });

  it('gives session cookies expires -1', () => {
    const state = toStorageState(
      [{ ...cookie, session: true, expires: 0 }],
      'https://example.com',
      [],
    );
    expect(state.cookies[0]?.expires).toBe(-1);
  });

  it('normalizes the origin and carries localStorage', () => {
    const state = toStorageState([], 'https://example.com/some/path?q=1', [['k', 'v']]);
    expect(state.origins).toEqual([
      { origin: 'https://example.com', localStorage: [{ name: 'k', value: 'v' }] },
    ]);
  });

  it('gives empty arrays for empty inputs', () => {
    expect(toStorageState([], 'https://example.com', [])).toEqual({ cookies: [], origins: [] });
  });
});

describe('writeTempStorageState', () => {
  it('writes a private file and removes it on cleanup', async () => {
    const state = toStorageState([cookie], 'https://example.com', []);
    const tmp = await writeTempStorageState(state);
    expect(JSON.parse(await readFile(tmp.path, 'utf-8'))).toEqual(state);
    if (process.platform !== 'win32') {
      expect((await stat(tmp.path)).mode & 0o777).toBe(0o600);
    }
    await tmp.cleanup();
    await expect(access(tmp.path)).rejects.toThrow();
  });
});

describe('writeTempStorageState: dir name', () => {
  it('puts this process id in the dir name', async () => {
    const tmp = await writeTempStorageState(toStorageState([], 'https://example.com', []));
    expect(basename(dirname(tmp.path))).toMatch(
      new RegExp(`^clear-a11y-state-${String(process.pid)}-[A-Za-z0-9]{6}$`),
    );
    await tmp.cleanup();
  });
});

describe('sweepStaleStorageState', () => {
  let parent: string;
  const DEAD_PID = 999_999;
  const dead = (pid: number): boolean => pid !== DEAD_PID;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'sweep-test-'));
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  async function leftover(name: string): Promise<string> {
    const dir = join(parent, name);
    await mkdir(dir);
    await writeFile(join(dir, 'storage-state.json'), '{"cookies":[]}');
    return dir;
  }

  it('removes a dir whose bridge process is gone', async () => {
    await leftover(`clear-a11y-state-${String(DEAD_PID)}-abc123`);
    expect(await sweepStaleStorageState({ dir: parent, isAlive: dead })).toBe(1);
    expect(await readdir(parent)).toEqual([]);
  });

  it("keeps a running bridge's dir, and always this process's own", async () => {
    await leftover('clear-a11y-state-4242-abc123');
    const own = await writeTempStorageState(toStorageState([], 'https://example.com', []), parent);
    expect(await sweepStaleStorageState({ dir: parent, isAlive: () => true })).toBe(0);
    expect(await sweepStaleStorageState({ dir: parent, isAlive: () => false })).toBe(1);
    await expect(access(own.path)).resolves.toBeUndefined();
  });

  it('removes a legacy dir (no pid in the name) only once it is over an hour old', async () => {
    await leftover('clear-a11y-state-Ab12Cd');
    const mtime = (await stat(join(parent, 'clear-a11y-state-Ab12Cd'))).mtimeMs;
    const young = (): number => mtime + 60_000;
    const old = (): number => mtime + LEGACY_STATE_MAX_AGE_MS + 1;
    expect(await sweepStaleStorageState({ dir: parent, now: young })).toBe(0);
    expect(await sweepStaleStorageState({ dir: parent, now: old })).toBe(1);
    expect(await readdir(parent)).toEqual([]);
  });

  it('leaves files, unrelated dirs and names it does not recognize', async () => {
    await writeFile(join(parent, `clear-a11y-state-${String(DEAD_PID)}-abc123`), 'not a dir');
    await leftover('other-tool-123');
    await leftover('clear-a11y-state-not-a-temp-dir');
    const now = (): number => Date.now() + LEGACY_STATE_MAX_AGE_MS * 2;
    expect(await sweepStaleStorageState({ dir: parent, isAlive: dead, now })).toBe(0);
    expect((await readdir(parent)).sort()).toEqual([
      `clear-a11y-state-${String(DEAD_PID)}-abc123`,
      'clear-a11y-state-not-a-temp-dir',
      'other-tool-123',
    ]);
  });

  it.skipIf(process.platform === 'win32')('never follows a symlink', async () => {
    const target = await leftover('precious');
    await symlink(target, join(parent, `clear-a11y-state-${String(DEAD_PID)}-abc123`));
    expect(await sweepStaleStorageState({ dir: parent, isAlive: dead })).toBe(0);
    await expect(access(join(target, 'storage-state.json'))).resolves.toBeUndefined();
  });

  it('returns 0 when the temp dir cannot be read', async () => {
    expect(await sweepStaleStorageState({ dir: join(parent, 'missing') })).toBe(0);
  });
});

describe('processIsAlive', () => {
  it('is true for this process', () => {
    expect(processIsAlive(process.pid)).toBe(true);
  });
});
