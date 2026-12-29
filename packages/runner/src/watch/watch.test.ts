import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, resolveConfig, type Finding } from '@clear-a11y/core';
import type { BrowserSession } from '@clear-a11y/browser';
import type { PageScanResult, Scanner } from '../scan.js';
import { createChangeBatcher, isWatchedPath, trimTrailingSlashes, type Timers } from './changes.js';
import { assertLoopbackUrl, isLoopbackHost, WatchTargetError } from './loopback.js';
import { WatchState } from './state.js';
import { watchRepo, type FileWatcher, type WatchEvent } from './watch.js';

const BASE = 'http://127.0.0.1:5173/';
const finding = (url: string, selector: string): Finding =>
  createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-keyboard',
    page: { url },
    target: { selector },
    message: `No visible focus on ${selector}.`,
  });

/** A scanner whose pages return whatever `site[url]` holds right now. */
function fakeScanner(site: Record<string, string[]>) {
  const scanned: string[] = [];
  let closed = false;
  const scanner: Scanner = {
    config: resolveConfig({}),
    session: {} as BrowserSession,
    engines: [],
    async scanUrl(url): Promise<PageScanResult> {
      scanned.push(url);
      return {
        findings: (site[url] ?? []).map((s) => finding(url, s)),
        pages: [{ url, viewport: 'desktop', states: ['default'] }],
        errors: [],
      };
    },
    async scanFlowStep() {
      return { findings: [], pages: [], errors: [], enginesNotRun: [], skippedControls: [] };
    },
    async close() {
      closed = true;
    },
  };
  return { scanner, scanned, isClosed: () => closed };
}

/** A file watcher the test drives by hand. */
function fakeWatcher() {
  const listeners = new Map<string, (rel: string) => void>();
  const watcher: FileWatcher = (dir, onChange) => {
    listeners.set(dir, onChange);
    return () => listeners.delete(dir);
  };
  return { watcher, listeners };
}

async function repo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'clear-a11y-watch-'));
  await mkdir(join(root, 'src', 'checkout'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'app', private: true }));
  await writeFile(join(root, 'src', 'checkout', 'Checkout.tsx'), 'export {}');
  return root;
}

describe('isLoopbackHost / assertLoopbackUrl', () => {
  it.each(['localhost', 'app.localhost', '127.0.0.1', '127.8.9.1', '[::1]', '::ffff:127.0.0.1'])(
    'accepts %s',
    (h) => expect(isLoopbackHost(h)).toBe(true),
  );
  it.each(['example.com', '10.0.0.1', '192.168.1.2', '0.0.0.0', '::', 'localhost.evil.com'])(
    'refuses %s',
    (h) => expect(isLoopbackHost(h)).toBe(false),
  );
  it('validates the base URL', () => {
    expect(assertLoopbackUrl('http://localhost:3000')).toBe('http://localhost:3000/');
    expect(() => assertLoopbackUrl('https://staging.example.com/')).toThrow(/this machine/);
    expect(() => assertLoopbackUrl('file:///etc/passwd')).toThrow(/http/);
    expect(() => assertLoopbackUrl('http://u:p@localhost/')).toThrow(/credentials/);
    expect(() => assertLoopbackUrl('localhost:3000')).toThrow(WatchTargetError);
  });
});

describe('trimTrailingSlashes', () => {
  it('removes trailing slashes only, quickly even for long runs of slashes', () => {
    expect(trimTrailingSlashes('src/app///')).toBe('src/app');
    expect(trimTrailingSlashes('/')).toBe('');
    expect(trimTrailingSlashes('src/app')).toBe('src/app');
    const start = Date.now();
    expect(trimTrailingSlashes(`${'/'.repeat(100_000)}x`)).toBe(`${'/'.repeat(100_000)}x`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('isWatchedPath', () => {
  it.each([
    ['src/App.tsx', true],
    ['app/checkout/page.tsx', true],
    ['styles/site.css', true],
    ['node_modules/react/index.js', false],
    ['src/.cache/x.js', false],
    ['.git/index', false],
    ['dist/main.js', false],
    ['src/App.tsx.swp', false],
    ['src/.#App.tsx', false],
    ['public/.!17222!checkout.html', false],
    ['src/.env.local', false],
    ['.clear-a11y/watch/report.json', false],
    ['reports/report.json', false],
  ])('%s -> %s', (path, ok) => {
    expect(isWatchedPath(path, ['reports'])).toBe(ok);
  });
});

describe('createChangeBatcher', () => {
  it('delivers each file once after the quiet period', () => {
    const pending: (() => void)[] = [];
    const timers: Timers = {
      setTimeout: (fn) => pending.push(fn) - 1,
      clearTimeout: (h) => {
        pending[h as number] = () => undefined;
      },
    };
    const batches: string[][] = [];
    const b = createChangeBatcher(300, (f) => batches.push(f), timers);
    b.add('src/b.tsx');
    b.add('src/a.tsx');
    b.add('src/b.tsx');
    expect(b.pending()).toEqual(['src/a.tsx', 'src/b.tsx']);
    for (const fn of pending.splice(0)) fn();
    expect(batches).toEqual([['src/a.tsx', 'src/b.tsx']]);
    b.close();
    b.add('src/c.tsx');
    expect(b.pending()).toEqual([]);
  });
});

describe('WatchState', () => {
  it('replaces the entries of re-scanned URLs and gives a baseline of just those', () => {
    const state = new WatchState();
    const result = (urls: string[], selectors: string[]) => ({
      schemaVersion: 1 as const,
      tool: { name: 'clear-a11y', version: '0' },
      startedAt: '2026-12-04T10:00:00.000Z',
      finishedAt: '2026-12-04T10:00:01.000Z',
      targets: urls,
      pages: urls.map((url) => ({ url, viewport: 'desktop', states: ['default'] })),
      findings: urls.flatMap((u) => selectors.map((s) => finding(u, s))),
      errors: [],
      summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
    });
    expect(state.baselineFor(['/a'])).toBeUndefined();
    state.record(result(['/a', '/b'], ['#x']), ['/a', '/b']);
    state.record(result(['/a'], ['#y']), ['/a']);
    expect(state.baselineFor(['/a'])?.findings.map((f) => f.target.selector)).toEqual(['#y']);
    expect(state.snapshot()?.findings).toHaveLength(2);
    expect(state.snapshot()?.summary.total).toBe(2);
  });

  it("keeps every URL's incomplete opt-in families in the snapshot", () => {
    const state = new WatchState();
    const result = (url: string, incompleteFamilies?: ('ai' | 'pdf' | 'persona')[]) => ({
      schemaVersion: 1 as const,
      tool: { name: 'clear-a11y', version: '0' },
      startedAt: '2026-12-04T10:00:00.000Z',
      finishedAt: '2026-12-04T10:00:01.000Z',
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings: [],
      errors: [],
      summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
      ...(incompleteFamilies ? { incompleteFamilies } : {}),
    });
    state.record(result('/a'), ['/a']);
    expect(state.snapshot()).not.toHaveProperty('incompleteFamilies');
    state.record(result('/b', ['pdf', 'ai']), ['/b']);
    expect(state.snapshot()?.incompleteFamilies).toEqual(['ai', 'pdf']);
  });

  it("keeps each URL's page views cut short by a time budget, from its latest run", () => {
    const state = new WatchState();
    const cut = (url: string, engine: string) => ({
      url,
      state: 'default',
      viewport: 'desktop',
      engine,
      reason: 'time-budget' as const,
    });
    const result = (urls: string[], incompletePages?: ReturnType<typeof cut>[]) => ({
      schemaVersion: 1 as const,
      tool: { name: 'clear-a11y', version: '0' },
      startedAt: '2026-12-04T10:00:00.000Z',
      finishedAt: '2026-12-04T10:00:01.000Z',
      targets: urls,
      pages: urls.map((url) => ({ url, viewport: 'desktop', states: ['default'] })),
      findings: [],
      errors: [],
      summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
      ...(incompletePages ? { incompletePages } : {}),
    });
    state.record(result(['/a', '/b'], [cut('/b', 'engine-at'), cut('/a', 'engine-widgets')]), [
      '/a',
      '/b',
    ]);
    expect(state.baselineFor(['/a'])?.incompletePages).toEqual([cut('/a', 'engine-widgets')]);
    expect(state.snapshot()?.incompletePages).toEqual([
      cut('/a', 'engine-widgets'),
      cut('/b', 'engine-at'),
    ]);
    // A later run of /a that finished replaces /a's entry; /b keeps its own.
    state.record(result(['/a']), ['/a']);
    expect(state.baselineFor(['/a'])).not.toHaveProperty('incompletePages');
    expect(state.snapshot()?.incompletePages).toEqual([cut('/b', 'engine-at')]);
  });
});

describe('watchRepo', () => {
  it('refuses a dev server that is not on this machine, and needs a URL or --boot', async () => {
    const root = await repo();
    await expect(watchRepo({ root, url: 'https://staging.example.com/' })).rejects.toThrow(
      WatchTargetError,
    );
    await expect(watchRepo({ root })).rejects.toThrow(/--boot/);
  });

  it('scans every known route first, then only the routes a change maps to', async () => {
    const root = await repo();
    const site: Record<string, string[]> = {
      [`${BASE}`]: ['#home-link'],
      [`${BASE}checkout`]: ['#pay', '#coupon'],
    };
    const { scanner, scanned, isClosed } = fakeScanner(site);
    const { watcher, listeners } = fakeWatcher();
    const events: WatchEvent[] = [];
    const handle = await watchRepo({
      root,
      url: BASE,
      routes: { 'src/checkout/**': ['/checkout'] },
      debounceMs: 0,
      watcher,
      scanner: async () => scanner,
      onEvent: (e) => events.push(e),
    });
    await handle.idle();

    const ready = events.find((e) => e.type === 'ready');
    expect(ready).toMatchObject({ baseUrl: BASE, watching: ['src'], booted: false });
    expect(scanned.sort()).toEqual([BASE, `${BASE}checkout`]);
    const first = events.find((e) => e.type === 'scanned');
    expect(first?.type === 'scanned' && first.diff.baseline).toBeUndefined();
    expect(first?.type === 'scanned' && first.firstScan).toHaveLength(2);

    // The developer fixes the coupon field and breaks the pay button's label.
    site[`${BASE}checkout`] = ['#pay', '#pay-label'];
    scanned.length = 0;
    events.length = 0;
    listeners.get(join(root, 'src'))?.('checkout/Checkout.tsx');
    await new Promise((r) => setTimeout(r, 20));
    await handle.idle();

    expect(scanned).toEqual([`${BASE}checkout`]);
    const scanning = events.find((e) => e.type === 'scanning');
    expect(scanning).toMatchObject({
      files: ['src/checkout/Checkout.tsx'],
      urls: [`${BASE}checkout`],
    });
    const run = events.find((e) => e.type === 'scanned');
    if (run?.type !== 'scanned') throw new Error('expected a scanned event');
    expect(run.firstScan).toEqual([]);
    expect(run.diff.new.map((f) => f.target.selector)).toEqual(['#pay-label']);
    expect(run.diff.fixed.map((f) => f.target.selector)).toEqual(['#coupon']);
    expect(run.diff.recurring.map((f) => f.target.selector)).toEqual(['#pay']);
    // The home page was not re-scanned, so nothing about it is "fixed" or "not re-checked".
    expect(run.diff.unverified).toEqual([]);
    expect(run.state.findings.map((f) => f.target.selector).sort()).toEqual([
      '#home-link',
      '#pay',
      '#pay-label',
    ]);

    // Build output and editor files never trigger a scan.
    events.length = 0;
    listeners.get(join(root, 'src'))?.('checkout/.Checkout.tsx.swp');
    listeners.get(join(root, 'src'))?.('node_modules/x/index.js');
    await new Promise((r) => setTimeout(r, 20));
    await handle.idle();
    expect(events).toEqual([]);

    await handle.stop();
    expect(isClosed()).toBe(true);
    expect(listeners.size).toBe(0);
    await handle.done;
  });

  it('falls back to the fallback routes when a change maps to no route', async () => {
    const root = await repo();
    const { scanner, scanned } = fakeScanner({});
    const { watcher, listeners } = fakeWatcher();
    const events: WatchEvent[] = [];
    const handle = await watchRepo({
      root,
      url: BASE,
      fallbackRoutes: ['/about'],
      debounceMs: 0,
      watcher,
      scanner: async () => scanner,
      onEvent: (e) => events.push(e),
    });
    await handle.idle();
    scanned.length = 0;
    listeners.get(join(root, 'src'))?.('theme.css');
    await new Promise((r) => setTimeout(r, 20));
    await handle.idle();
    expect(scanned).toEqual([`${BASE}about`]);
    await handle.stop();
  });

  it('batches changes that arrive during a scan into one next run', async () => {
    const root = await repo();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const { scanner } = fakeScanner({});
    let blockNext = false;
    const slow: Scanner = {
      ...scanner,
      async scanUrl(url) {
        if (blockNext) {
          blockNext = false; // the first change's scan waits until the test releases it
          await gate;
        }
        return scanner.scanUrl(url);
      },
    };
    const { watcher, listeners } = fakeWatcher();
    const runs: string[][] = [];
    const handle = await watchRepo({
      root,
      url: BASE,
      routes: { 'src/a/**': ['/a'], 'src/b/**': ['/b'], 'src/c/**': ['/c'] },
      debounceMs: 0,
      watcher,
      scanner: async () => slow,
      onEvent: (e) => {
        if (e.type === 'scanned') runs.push(e.files);
      },
    });
    const emitChange = (f: string) => listeners.get(join(root, 'src'))?.(f);
    await handle.idle();
    blockNext = true;
    emitChange('a/x.tsx');
    await new Promise((r) => setTimeout(r, 20));
    emitChange('b/x.tsx');
    await new Promise((r) => setTimeout(r, 5));
    emitChange('c/x.tsx');
    await new Promise((r) => setTimeout(r, 20));
    release();
    await handle.idle();
    expect(runs).toEqual([[], ['src/a/x.tsx'], ['src/b/x.tsx', 'src/c/x.tsx']]);
    await handle.stop();
  });
});
