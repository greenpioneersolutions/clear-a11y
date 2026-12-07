import { ScanResultSchema, type Finding } from '@clear-a11y/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabInfo } from '../shared/messages.js';
import type { SoloPage } from '../solo/api.js';
import type { ScriptInjectionLike, ScriptingLike } from './scripting.js';
import { isScannableUrl, runSoloScan, TOOL_NAME, UNSCANNABLE_MESSAGE } from './solo.js';

const TAB: TabInfo = { id: 3, url: 'https://shop.test/cart', title: 'Cart (tab title)' };

const FINDING: Finding = {
  id: 'f1',
  ruleId: 'static/image-alt',
  wcag: ['1.1.1'],
  tier: 'violation',
  confidence: 1,
  engine: 'engine-static',
  page: { url: TAB.url, state: 'default', viewport: '1280x720' },
  target: { selector: 'img.hero' },
  evidence: {},
  message: 'This image has no text alternative, so screen reader users miss it.',
};

/**
 * A fake chrome.scripting: `files` injections are recorded; `func` injections run the real function
 * here, against the globals stubbed below, as Chrome would in the page.
 */
function fakeScripting(): ScriptingLike & { calls: ScriptInjectionLike[] } {
  const calls: ScriptInjectionLike[] = [];
  return {
    calls,
    async executeScript(injection) {
      calls.push(injection);
      if (!injection.func) return [{ result: undefined }];
      const result: unknown = await injection.func(...((injection.args ?? []) as never[]));
      return [{ result }];
    },
  };
}

let scannedWith: SoloPage | undefined;

beforeEach(() => {
  scannedWith = undefined;
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 720);
  vi.stubGlobal('document', { title: 'Your cart' });
  vi.stubGlobal('__clearA11ySolo', {
    scan: async (page: SoloPage) => {
      scannedWith = page;
      return [FINDING];
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runSoloScan', () => {
  it('injects solo.js, scans in the ISOLATED world and builds a valid ScanResult', async () => {
    const scripting = fakeScripting();
    const times = [new Date('2026-12-06T10:00:00.000Z'), new Date('2026-12-06T10:00:02.000Z')];
    const result = await runSoloScan(TAB, scripting, { version: '0.1.0', now: () => times.shift() ?? new Date() });

    expect(scripting.calls[0]).toEqual({ target: { tabId: 3 }, world: 'ISOLATED', files: ['solo.js'] });
    expect(scripting.calls[1]).toMatchObject({
      target: { tabId: 3 },
      world: 'ISOLATED',
      args: [{ url: TAB.url, state: 'default' }],
    });
    expect(scannedWith).toEqual({ url: TAB.url, state: 'default', viewport: '1280x720' });

    expect(ScanResultSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      schemaVersion: 1,
      tool: { name: TOOL_NAME, version: '0.1.0' },
      startedAt: '2026-12-06T10:00:00.000Z',
      finishedAt: '2026-12-06T10:00:02.000Z',
      targets: [TAB.url],
      pages: [{ url: TAB.url, viewport: '1280x720', states: ['default'], title: 'Your cart' }],
      errors: [],
      summary: { total: 1, byTier: { violation: 1, likely: 0, 'needs-review': 0 } },
    });
    expect(result.findings).toEqual([FINDING]);
  });

  it('falls back to the tab title when the document has none', async () => {
    vi.stubGlobal('document', { title: '' });
    const result = await runSoloScan(TAB, fakeScripting());
    expect(result.pages[0]?.title).toBe('Cart (tab title)');
  });

  it.each(['chrome://extensions', 'https://chromewebstore.google.com/detail/x', 'file:///Users/me/a.html'])(
    'refuses %s before injecting anything',
    async (url) => {
      const scripting = fakeScripting();
      await expect(runSoloScan({ ...TAB, url }, scripting)).rejects.toThrow(UNSCANNABLE_MESSAGE);
      expect(scripting.calls).toEqual([]);
    },
  );

  it('fails clearly when the page returns findings it cannot read', async () => {
    vi.stubGlobal('__clearA11ySolo', { scan: async () => [{ nope: true }] });
    await expect(runSoloScan(TAB, fakeScripting())).rejects.toThrow(/could not read/);
  });

  it('fails clearly when the injected script returned nothing', async () => {
    const scripting: ScriptingLike = { executeScript: async () => [] };
    await expect(runSoloScan(TAB, scripting)).rejects.toThrow(/did not finish/);
  });
});

describe('isScannableUrl', () => {
  it('accepts http(s) pages and refuses browser, store and local file pages', () => {
    expect(isScannableUrl('https://example.com/')).toBe(true);
    expect(isScannableUrl('http://localhost:4173/')).toBe(true);
    expect(isScannableUrl('chrome://settings')).toBe(false);
    expect(isScannableUrl('chrome-extension://abc/panel.html')).toBe(false);
    expect(isScannableUrl('https://chrome.google.com/webstore/category')).toBe(false);
    expect(isScannableUrl('file:///tmp/a.html')).toBe(false);
    expect(isScannableUrl('not a url')).toBe(false);
  });
});
