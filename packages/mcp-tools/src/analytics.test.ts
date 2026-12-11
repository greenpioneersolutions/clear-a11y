import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { consoleLogger, type BrowserSession, type Logger } from '@clear-a11y/browser';
import {
  countRetestStatuses,
  createFinding,
  summarize,
  type ClearA11yConfigInput,
  type Finding,
  type RetestSummary,
  type ScanResult,
} from '@clear-a11y/core';
import type {
  AppScanOptions,
  FullRepoScanResult,
  KeyboardWalkResult,
  ReportRunOptions,
  RetestOptions,
  ScanOptions,
} from '@clear-a11y/runner';
import { readIndex } from '@clear-a11y/reporter';
import { reportToolRun } from './analytics.js';
import { createContext, type ServerContext, type ServerOptions } from './context.js';
import type { StoredScan } from './store.js';
import { runKeyboardWalk } from './tools/keyboard-walk.js';
import { runRetest } from './tools/retest.js';
import { runScanApp } from './tools/scan-app.js';
import { runScanRepo } from './tools/scan-repo.js';
import { runScanUrl } from './tools/scan-url.js';

// The runner calls that open a browser, a repo or a device are replaced; reportRun is the real one
// behind a spy, so each test sees both its options and the event the fake fetch received.
const runner = vi.hoisted(() => ({
  scan: vi.fn<(options: ScanOptions) => Promise<ScanResult>>(),
  scanRepo: vi.fn<(options: unknown) => Promise<FullRepoScanResult>>(),
  retest: vi.fn<(options: RetestOptions) => Promise<ScanResult>>(),
  keyboardWalk: vi.fn<(...args: unknown[]) => Promise<KeyboardWalkResult>>(),
  reportRun: vi.fn<(options: ReportRunOptions) => Promise<unknown>>(),
}));
vi.mock('@clear-a11y/runner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clear-a11y/runner')>();
  runner.reportRun.mockImplementation(actual.reportRun);
  return {
    ...actual,
    scan: runner.scan,
    scanRepo: runner.scanRepo,
    retest: runner.retest,
    keyboardWalk: runner.keyboardWalk,
    reportRun: runner.reportRun,
  };
});

const ENDPOINT = 'https://a11y.internal.example/runs';

const finding = (url: string): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url },
    target: { selector: '#a' },
    message: 'Image has no alt text.',
  });

const result = (urls: string[], extra: Partial<ScanResult> = {}): ScanResult => {
  const findings = urls.map(finding);
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-01T00:00:00.000Z',
    finishedAt: '2026-12-01T00:00:01.000Z',
    targets: urls,
    pages: urls.map((url) => ({ url, viewport: 'desktop', states: ['default'] })),
    findings,
    errors: [],
    summary: summarize(findings),
    ...extra,
  };
};

const retestSummary = (): RetestSummary => ({
  previous: {
    file: 'report.json',
    startedAt: 'x',
    tool: { name: 'clear-a11y', version: '0.1.0' },
    findings: 0,
  },
  counts: countRetestStatuses([]),
  items: [],
  newFindingIds: [],
});

const session = { close: async () => undefined } as unknown as BrowserSession;

interface Harness {
  ctx: ServerContext;
  dir: string;
  fetch: ReturnType<typeof vi.fn>;
  warnings: string[];
  /** The bodies the fake endpoint received. */
  events(): Record<string, unknown>[];
  /** The options of every reportRun call that was made. */
  calls(): ReportRunOptions[];
}

const harnesses: Harness[] = [];

function harness(options: Partial<ServerOptions> = {}): Harness {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-analytics-'));
  const warnings: string[] = [];
  const log: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: (message) => warnings.push(message),
    error: (message) => warnings.push(message),
  };
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, status: 202 }));
  const ctx = createContext({
    cwd: dir,
    outDir: join(dir, 'out'),
    log,
    launch: async () => session,
    env: {},
    fetch,
    ...options,
  });
  const h: Harness = {
    ctx,
    dir,
    fetch,
    warnings,
    events: () =>
      fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as Record<string, unknown>),
    calls: () => runner.reportRun.mock.calls.map(([o]) => o),
  };
  harnesses.push(h);
  return h;
}

const withEndpoint = (extra: ClearA11yConfigInput['analytics'] = {}): Partial<ServerOptions> => ({
  config: { analytics: { endpoint: ENDPOINT, ...extra } },
});

beforeEach(() => {
  runner.scan.mockReset();
  runner.scanRepo.mockReset();
  runner.retest.mockReset();
  runner.keyboardWalk.mockReset();
  runner.reportRun.mockClear();
});

afterEach(() => {
  for (const h of harnesses.splice(0)) rmSync(h.dir, { recursive: true, force: true });
});

describe('scan_url run events', () => {
  it('sends one mcp event, partial, for a URL scan', async () => {
    const h = harness(withEndpoint());
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a' });
    expect(h.calls()).toHaveLength(1);
    const call = h.calls()[0];
    expect(call).toMatchObject({
      source: 'mcp',
      scope: 'partial',
      target: 'url',
      optIn: [],
      gitDir: h.dir,
    });
    expect(call?.narrowed).toBeUndefined();
    expect(h.events()).toHaveLength(1);
    expect(h.events()[0]).toMatchObject({
      source: 'mcp',
      target: { type: 'url', pages: 1 },
      coverage: { scope: 'partial' },
    });
    expect(h.fetch.mock.calls[0]?.[0]).toBe(ENDPOINT);
  });

  it('is engine-narrowed with the engines argument (as --engines)', async () => {
    const h = harness(withEndpoint());
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a', engines: ['static'] });
    expect(h.calls()[0]).toMatchObject({ scope: 'partial', narrowed: 'engines' });
  });

  it('is page-narrowed with states: false and when a crawl reached maxPages', async () => {
    const h = harness(withEndpoint());
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a', states: false });
    runner.scan.mockResolvedValue(result(['http://localhost/a', 'http://localhost/b']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a', crawl: true, maxPages: 2 });
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a', crawl: true, maxPages: 2 });
    expect(h.calls().map((c) => c.narrowed)).toEqual(['pages', 'pages', undefined]);
  });

  it('never lets analytics.scope claim full coverage for a narrowed scan', async () => {
    const h = harness(withEndpoint({ scope: 'full' }));
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a', engines: ['static'] });
    expect(h.events()[0]).toMatchObject({ coverage: { scope: 'partial' } });
  });

  it('sends nothing without a config, without an endpoint, or with DO_NOT_TRACK', async () => {
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    for (const options of [
      {},
      { config: {} },
      { config: { analytics: { endpoint: '' } } },
      { ...withEndpoint(), env: { DO_NOT_TRACK: '1' } },
    ] satisfies Partial<ServerOptions>[]) {
      const h = harness(options);
      await runScanUrl(h.ctx, { url: 'http://localhost/a' });
      expect(h.fetch).not.toHaveBeenCalled();
    }
  });

  it('never sends from a remote context, even when given a config', async () => {
    const h = harness({
      ...withEndpoint(),
      remote: { checkTarget: async () => undefined, maxPages: 5 },
    });
    expect(h.ctx.analytics).toBeUndefined();
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    await runScanUrl(h.ctx, { url: 'http://localhost/a' });
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('turns a failed send into one warning and still returns the scan', async () => {
    const h = harness(withEndpoint());
    h.fetch.mockResolvedValue({ ok: false, status: 400 });
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    const out = await runScanUrl(h.ctx, { url: 'http://localhost/a' });
    expect(out.summary.total).toBe(1);
    expect(h.warnings).toEqual(['analytics event not sent (HTTP 400). The scan is unaffected.']);
  });
});

describe('scan_repo run events', () => {
  const repoResult = (runtime: Partial<FullRepoScanResult['runtime']>): FullRepoScanResult =>
    ({
      result: result(['repo:src/App.tsx']),
      notices: [],
      runtime: { mode: 'storybook', pages: 3, findings: 0, notes: [], ...runtime },
    }) as unknown as FullRepoScanResult;

  it('is full for a repo scan that nothing narrowed, with the repo as gitDir', async () => {
    const h = harness(withEndpoint());
    runner.scanRepo.mockResolvedValue(repoResult({}));
    await runScanRepo(h.ctx, { path: h.dir });
    expect(h.calls()[0]).toMatchObject({
      source: 'mcp',
      scope: 'full',
      target: 'repo',
      gitDir: h.dir,
    });
    expect(h.calls()[0]?.narrowed).toBeUndefined();
    expect(h.events()[0]).toMatchObject({
      source: 'mcp',
      target: { type: 'repo' },
      coverage: { scope: 'full' },
    });
  });

  it('is page-narrowed when only the lint layer ran or the runtime layer left gaps', async () => {
    const h = harness(withEndpoint());
    runner.scanRepo.mockResolvedValue(repoResult({ mode: 'none', pages: 0 }));
    await runScanRepo(h.ctx, { path: h.dir });
    runner.scanRepo.mockResolvedValue(repoResult({ storiesCapped: true }));
    await runScanRepo(h.ctx, { path: h.dir });
    expect(h.calls().map((c) => [c.scope, c.narrowed])).toEqual([
      ['partial', 'pages'],
      ['partial', 'pages'],
    ]);
  });
});

describe('scan_app run events', () => {
  it('sends an mcp event, partial, with target app', async () => {
    const h = harness(withEndpoint());
    const scanApp = vi.fn(async (_options: AppScanOptions) =>
      result(['app://org.example.shop/main']),
    );
    await runScanApp(h.ctx, { appId: 'org.example.shop', platform: 'android' }, undefined, {
      scanApp,
    });
    expect(scanApp).toHaveBeenCalledOnce();
    expect(h.calls()[0]).toMatchObject({
      source: 'mcp',
      scope: 'partial',
      target: 'app',
      gitDir: h.dir,
    });
    expect(h.calls()[0]?.narrowed).toBeUndefined();
    expect(h.events()[0]).toMatchObject({ source: 'mcp', target: { type: 'app' } });
  });
});

describe('retest run events', () => {
  const store = (ctx: ServerContext, scan: Partial<StoredScan> = {}): string => {
    const id = 's-1-abcdef';
    ctx.store.add({
      id,
      kind: 'url',
      createdAt: '',
      result: result(['http://localhost/a']),
      dir: join(ctx.outDir, id),
      notices: [],
      ...scan,
    });
    return id;
  };

  it('sends source retest, partial and page-narrowed, like clear-a11y retest', async () => {
    const h = harness(withEndpoint({ scope: 'full' }));
    const scanId = store(h.ctx);
    runner.retest.mockResolvedValue(result(['http://localhost/a'], { retest: retestSummary() }));
    await runRetest(h.ctx, { scanId });
    expect(h.calls()[0]).toMatchObject({
      source: 'retest',
      scope: 'partial',
      narrowed: 'pages',
      target: 'url',
    });
    expect(h.events()[0]).toMatchObject({ source: 'retest', coverage: { scope: 'partial' } });
  });

  it('is engine-narrowed when the retest runs only some engines', async () => {
    const h = harness(withEndpoint());
    const scanId = store(h.ctx);
    runner.retest.mockResolvedValue(result(['http://localhost/a'], { retest: retestSummary() }));
    await runRetest(h.ctx, { scanId, engines: ['static'] });
    expect(h.calls()[0]).toMatchObject({ source: 'retest', narrowed: 'engines' });
  });

  it('reads git from the repo of a repo retest', async () => {
    const h = harness(withEndpoint());
    const scanId = store(h.ctx, {
      kind: 'repo',
      result: { ...result([]), targets: [`repo:${h.dir}`] },
    });
    runner.retest.mockResolvedValue({ ...result([]), retest: retestSummary() });
    await runRetest(h.ctx, { scanId });
    expect(h.calls()[0]).toMatchObject({ source: 'retest', target: 'repo', gitDir: h.dir });
  });

  it('sends nothing without a config', async () => {
    const h = harness();
    const scanId = store(h.ctx);
    runner.retest.mockResolvedValue(result(['http://localhost/a'], { retest: retestSummary() }));
    await runRetest(h.ctx, { scanId });
    expect(h.fetch).not.toHaveBeenCalled();
  });
});

describe('keyboard_walk', () => {
  it('sends no run event: it records a focus path and is not a scan', async () => {
    const h = harness(withEndpoint());
    runner.keyboardWalk.mockResolvedValue({
      url: 'http://localhost/a',
      viewport: 'desktop',
      stops: [],
      end: 'wrapped',
    } as unknown as KeyboardWalkResult);
    await runKeyboardWalk(h.ctx, { url: 'http://localhost/a' });
    expect(runner.keyboardWalk).toHaveBeenCalledOnce();
    expect(runner.reportRun).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
  });
});

describe('reportToolRun', () => {
  it('writes its warning to stderr and nothing to stdout (the protocol channel)', async () => {
    const h = harness({ ...withEndpoint(), log: consoleLogger('warn') });
    h.fetch.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const stdout = vi.spyOn(process.stdout, 'write');
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await reportToolRun(h.ctx, {
        source: 'mcp',
        result: result(['http://localhost/a']),
        kind: 'url',
        config: {},
        flags: {},
        gitDir: h.dir,
      });
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).toHaveBeenCalledWith(
        expect.stringContaining('analytics event not sent (network error'),
      );
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });

  it('never throws: an invalid scan config becomes a warning', async () => {
    const h = harness(withEndpoint());
    await expect(
      reportToolRun(h.ctx, {
        source: 'mcp',
        result: result(['http://localhost/a']),
        kind: 'url',
        config: { failOn: 'nope' } as unknown as ClearA11yConfigInput,
        flags: {},
        gitDir: h.dir,
      }),
    ).resolves.toBeUndefined();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.warnings).toHaveLength(1);
    expect(h.warnings[0]).toMatch(/^analytics event not sent \(/);
  });

  it('reads opt-in families and engines switched off from the config the tool ran', async () => {
    const h = harness(withEndpoint());
    await reportToolRun(h.ctx, {
      source: 'mcp',
      result: result(['repo:src/App.tsx']),
      kind: 'repo',
      config: { engines: { visual: false, pdf: true } },
      flags: {},
      gitDir: h.dir,
    });
    expect(h.calls()[0]).toMatchObject({
      scope: 'partial',
      narrowed: 'engines',
      optIn: ['pdf'],
    });
  });
});

describe('createContext', () => {
  it('rejects an invalid config file up front', () => {
    expect(() => createContext({ config: { analytics: { endpoint: 'not a url' } } })).toThrow();
  });
});

describe('scan index (RFC 0002)', () => {
  const indexOf = (h: Harness) => readIndex(join(h.dir, '.clear-a11y', 'index.jsonl'));
  // The default report folder (`<cwd>/.clear-a11y/mcp`), so report paths read as they do for users.
  const local = (options: Partial<ServerOptions> = {}) => {
    const h = harness(options);
    const full: ServerOptions = {
      cwd: h.dir,
      log: {
        debug: () => undefined,
        info: () => undefined,
        warn: (message) => h.warnings.push(message),
        error: () => undefined,
      },
      launch: async () => session,
      env: {},
      fetch: h.fetch as unknown as ReportRunOptions['fetch'],
      ...options,
    };
    return { ...h, ctx: createContext(full), options: full };
  };

  it('adds each stored scan under its store id, narrowed like its run event', async () => {
    const h = local(withEndpoint());
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    const out = await runScanUrl(h.ctx, { url: 'http://localhost/a', engines: ['static'] });
    const { entries, skipped } = await indexOf(h);
    expect(skipped).toBe(0);
    expect(entries).toEqual([
      {
        v: 1,
        scanId: out.scanId,
        finishedAt: '2026-12-01T00:00:01.000Z',
        source: 'mcp',
        target: 'url',
        report: `mcp/${out.scanId}/report.json`,
        narrowed: 'engines',
        pages: [{ url: 'http://localhost/a', state: 'default', viewport: 'desktop' }],
        optIn: [],
        counts: { violation: 1, likely: 0, needsReview: 0 },
      },
    ]);
    expect(h.calls()[0]?.narrowed).toBe(entries[0]?.narrowed);
  });

  it('indexes repo and app scans and retests with their target and source', async () => {
    const h = local();
    runner.scanRepo.mockResolvedValue({
      // The repo's own folder as its target, so retest can find the repo again.
      result: { ...result(['repo:src/App.tsx']), targets: [`repo:${h.dir}`] },
      notices: [],
      runtime: { mode: 'storybook', pages: 3, findings: 0, notes: [] },
    } as unknown as FullRepoScanResult);
    const repo = await runScanRepo(h.ctx, { path: h.dir });
    const app = await runScanApp(
      h.ctx,
      { appId: 'org.example.shop', platform: 'android' },
      undefined,
      { scanApp: async () => result(['app://org.example.shop/main']) },
    );
    runner.retest.mockResolvedValue(result(['http://localhost/a'], { retest: retestSummary() }));
    const retested = await runRetest(h.ctx, { scanId: repo.scanId });
    const { entries } = await indexOf(h);
    expect(entries.map((e) => [e.scanId, e.source, e.target, e.narrowed])).toEqual([
      [repo.scanId, 'mcp', 'repo', undefined],
      [app.scanId, 'mcp', 'app', undefined],
      [retested.scanId, 'retest', 'repo', 'pages'],
    ]);
  });

  it('resolves index.path against cwd', async () => {
    const h = local({ config: { index: { path: 'audit/scans.jsonl' } } });
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    const out = await runScanUrl(h.ctx, { url: 'http://localhost/a' });
    const { entries } = await readIndex(join(h.dir, 'audit', 'scans.jsonl'));
    expect(entries[0]?.report).toBe(`../.clear-a11y/mcp/${out.scanId}/report.json`);
  });

  it('writes nothing with index.enabled false, from a remote context, or for keyboard_walk', async () => {
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    const off = local({ config: { index: { enabled: false } } });
    expect(off.ctx.indexPath).toBeUndefined();
    await runScanUrl(off.ctx, { url: 'http://localhost/a' });
    expect((await indexOf(off)).entries).toEqual([]);

    const remote = local({ remote: { checkTarget: async () => undefined, maxPages: 5 } });
    expect(remote.ctx.indexPath).toBeUndefined();
    await runScanUrl(remote.ctx, { url: 'http://localhost/a' });
    expect((await indexOf(remote)).entries).toEqual([]);

    const walk = local();
    runner.keyboardWalk.mockResolvedValue({
      url: 'http://localhost/a',
      viewport: 'desktop',
      stops: [],
      end: 'wrapped',
    } as unknown as KeyboardWalkResult);
    await runKeyboardWalk(walk.ctx, { url: 'http://localhost/a' });
    expect((await indexOf(walk)).entries).toEqual([]);
  });

  it('warns and still stores the scan when the index cannot be written', async () => {
    const h = local();
    writeFileSync(join(h.dir, '.clear-a11y'), 'a file, not a folder');
    runner.scan.mockResolvedValue(result(['http://localhost/a']));
    // Reports go elsewhere, so only the index write fails.
    const ctx = createContext({ ...h.options, outDir: join(h.dir, 'out') });
    const out = await runScanUrl(ctx, { url: 'http://localhost/a' });
    expect(ctx.store.get(out.scanId)).toBeDefined();
    expect(h.warnings).toHaveLength(1);
    expect(h.warnings[0]).toMatch(/Not added to the scan index/);
  });
});
