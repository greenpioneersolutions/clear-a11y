import { access, readFile, stat } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { toStorageState, writeTempStorageState, type CdpCookie } from './storage-state.js';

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
