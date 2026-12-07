import { DEFAULT_PORT, PINNED_EXTENSION_ID } from '@clear-a11y/bridge/protocol';
import { describe, expect, it } from 'vitest';
import { extensionIdFromKey, manifestKey } from '../../scripts/extension-id.mjs';
import {
  clearToken,
  isInteractiveAllowed,
  loadSettings,
  savePort,
  saveToken,
  setInteractiveOrigin,
  type StorageLike,
} from './settings.js';

function memoryStorage(): StorageLike {
  const data = new Map<string, unknown>();
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => data.has(k)).map((k) => [k, data.get(k)]));
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data.set(k, v);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
  };
}

describe('settings', () => {
  it('returns defaults when nothing is stored', async () => {
    expect(await loadSettings(memoryStorage())).toEqual({
      port: DEFAULT_PORT,
      interactiveOrigins: [],
    });
  });

  it('saves and clears the token', async () => {
    const s = memoryStorage();
    await saveToken('abc', s);
    expect((await loadSettings(s)).token).toBe('abc');
    await clearToken(s);
    expect((await loadSettings(s)).token).toBeUndefined();
  });

  it('saves a valid port and rejects ports outside 1-65535', async () => {
    const s = memoryStorage();
    await savePort(8080, s);
    expect((await loadSettings(s)).port).toBe(8080);
    await expect(savePort(0, s)).rejects.toThrow(RangeError);
    await expect(savePort(65536, s)).rejects.toThrow(RangeError);
    await expect(savePort(1.5, s)).rejects.toThrow(RangeError);
    expect((await loadSettings(s)).port).toBe(8080);
  });

  it('adds an interactive origin once and removes it', async () => {
    const s = memoryStorage();
    await setInteractiveOrigin('https://example.com', true, s);
    await setInteractiveOrigin('https://example.com', true, s);
    expect((await loadSettings(s)).interactiveOrigins).toEqual(['https://example.com']);
    expect(await isInteractiveAllowed('https://example.com', s)).toBe(true);
    await setInteractiveOrigin('https://example.com', false, s);
    expect((await loadSettings(s)).interactiveOrigins).toEqual([]);
    expect(await isInteractiveAllowed('https://example.com', s)).toBe(false);
  });

  it('normalizes origins with new URL(x).origin', async () => {
    const s = memoryStorage();
    await setInteractiveOrigin('https://Example.com/some/path?q=1#h', true, s);
    expect((await loadSettings(s)).interactiveOrigins).toEqual(['https://example.com']);
    expect(await isInteractiveAllowed('https://example.com/other', s)).toBe(true);
    expect(await isInteractiveAllowed('http://example.com', s)).toBe(false);
    expect(await isInteractiveAllowed('not a url', s)).toBe(false);
  });

  it('refuses opaque origins such as file: and data:', async () => {
    const s = memoryStorage();
    await expect(setInteractiveOrigin('file:///tmp/a.html', true, s)).rejects.toThrow();
    await expect(setInteractiveOrigin('data:text/html,hi', true, s)).rejects.toThrow();
    expect((await loadSettings(s)).interactiveOrigins).toEqual([]);
    expect(await isInteractiveAllowed('file:///tmp/a.html', s)).toBe(false);
  });
});

describe('extension ID', () => {
  it('maps a known key to the expected ID shape', () => {
    const id = extensionIdFromKey(Buffer.from('clear-a11y').toString('base64'));
    expect(id).toMatch(/^[a-p]{32}$/);
  });

  it('the manifest key produces the pinned ID the bridge allows', () => {
    expect(extensionIdFromKey(manifestKey())).toBe(PINNED_EXTENSION_ID);
  });
});
