import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  countRetestStatuses,
  createFinding,
  summarize,
  type Finding,
  type RetestItem,
  type RetestSummary,
  type ScanResult,
} from '@clear-a11y/core';
import { createContext, type ServerContext } from '../context.js';
import type { StoredScan } from '../store.js';
import {
  APP_RETEST_REFUSAL,
  APP_RETEST_REMOTE,
  isAppReport,
  MAX_RETEST_PAGES,
  planRetest,
  retestOutputOf,
  retestText,
} from './retest.js';
import { scanOutput } from './shared.js';

const finding = (url: string, selector = '#a'): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url },
    target: { selector },
    message: 'Image has no alt text.',
  });

const result = (findings: Finding[], targets = findings.map((f) => f.page.url)): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.1.0' },
  startedAt: '2026-12-01T00:00:00.000Z',
  finishedAt: '2026-12-01T00:00:01.000Z',
  targets,
  pages: [...new Set(findings.map((f) => f.page.url))].map((url) => ({
    url,
    viewport: 'desktop',
    states: ['default'],
  })),
  findings,
  errors: [],
  summary: summarize(findings),
});

describe('planRetest', () => {
  let dir: string;
  let ctx: ServerContext;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-retest-'));
    ctx = createContext({
      cwd: dir,
      outDir: join(dir, 'out'),
      allowedOrigins: 'http://localhost:*',
    });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('needs exactly one of scanId and report', async () => {
    await expect(planRetest(ctx, {})).rejects.toThrow(/either `scanId`/);
    await expect(planRetest(ctx, { scanId: 's-1-abcdef', report: 'r.json' })).rejects.toThrow(
      /either `scanId`/,
    );
  });

  it('reads a report.json relative to the working directory', async () => {
    writeFileSync(
      join(dir, 'report.json'),
      JSON.stringify(result([finding('http://localhost:3000/')])),
    );
    const plan = await planRetest(ctx, { report: 'report.json' });
    expect(plan).toMatchObject({ previousFile: 'report.json', kind: 'url' });
    expect(plan.previousScanId).toBeUndefined();
  });

  it('rejects files that are not reports, and pages outside the allowlist', async () => {
    writeFileSync(join(dir, 'bad.json'), '{"nope":true}');
    await expect(planRetest(ctx, { report: 'bad.json' })).rejects.toThrow(
      /not a Clear A11Y report/,
    );
    await expect(planRetest(ctx, { report: 'missing.json' })).rejects.toThrow(/not found/);
    writeFileSync(
      join(dir, 'other.json'),
      JSON.stringify(result([finding('https://evil.example/')])),
    );
    await expect(planRetest(ctx, { report: 'other.json' })).rejects.toThrow(/ALLOWED_ORIGINS/);
  });

  it('caps the pages a retest re-opens', async () => {
    const many = Array.from({ length: MAX_RETEST_PAGES + 1 }, (_, i) =>
      finding(`http://localhost:3000/p${i}`),
    );
    writeFileSync(join(dir, 'big.json'), JSON.stringify(result(many)));
    await expect(planRetest(ctx, { report: 'big.json' })).rejects.toThrow(/at most/);
  });

  it('checks that a repo report still points at a local directory', async () => {
    const repoFinding = createFinding({
      ...finding('repo:src/App.tsx'),
      id: undefined,
      page: { url: 'repo:src/App.tsx', state: 'source', viewport: 'none' },
    });
    writeFileSync(
      join(dir, 'repo.json'),
      JSON.stringify(result([repoFinding], [`repo:${join(dir, 'gone')}`])),
    );
    await expect(planRetest(ctx, { report: 'repo.json' })).rejects.toThrow(/does not exist/);
    writeFileSync(join(dir, 'repo2.json'), JSON.stringify(result([repoFinding], [`repo:${dir}`])));
    expect(await planRetest(ctx, { report: 'repo2.json' })).toMatchObject({
      kind: 'repo',
      repoPath: dir,
    });
  });
});

describe('retest and app scans', () => {
  let dir: string;
  let ctx: ServerContext;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-retest-app-'));
    ctx = createContext({
      cwd: dir,
      outDir: join(dir, 'out'),
      allowedOrigins: 'http://localhost:*',
    });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const APP_URL = 'app://org.cleara11y.fixture/missing-label';
  const appFinding = (): Finding =>
    createFinding({
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-native',
      page: { url: APP_URL, viewport: 'Pixel 8 (Android 15)' },
      target: { selector: 'id=cart_button' },
      message: 'The button has no accessibility label.',
    });
  const stored = (kind: StoredScan['kind'], scan: ScanResult): StoredScan => ({
    id: 's-1-abcdef',
    kind,
    createdAt: '',
    result: scan,
    dir: join(dir, 'out', 's-1-abcdef'),
    notices: [],
  });

  it('plans an app retest from a stored scan_app scan, with its native config', async () => {
    const native = {
      appId: 'org.cleara11y.fixture',
      platform: 'android' as const,
      screens: ['clearfixture://screen/missing-label'],
    };
    ctx.store.add({
      ...stored('app', result([appFinding()], ['org.cleara11y.fixture'])),
      app: { native },
    });
    expect(await planRetest(ctx, { scanId: 's-1-abcdef' })).toMatchObject({
      kind: 'app',
      appNative: native,
      previousScanId: 's-1-abcdef',
      previousFile: 's-1-abcdef/report.json',
    });
  });

  it('refuses a stored app scan without its scan_app arguments, instead of a URL error', async () => {
    ctx.store.add(stored('app', result([appFinding()], ['org.cleara11y.fixture'])));
    const err = await planRetest(ctx, { scanId: 's-1-abcdef' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(APP_RETEST_REFUSAL);
    expect((err as Error).message).toMatch(/--previous <report\.json>/);
    expect((err as Error).message).not.toMatch(/ALLOWED_ORIGINS|not an http/);
  });

  it('refuses an app retest from a remote server', async () => {
    const remote: ServerContext = {
      ...ctx,
      remote: { checkTarget: async () => undefined, maxPages: 1, maxConcurrent: 1 },
    };
    ctx.store.add({
      ...stored('app', result([appFinding()], ['org.cleara11y.fixture'])),
      app: { native: { appId: 'org.cleara11y.fixture', platform: 'android' } },
    });
    await expect(planRetest(remote, { scanId: 's-1-abcdef' })).rejects.toThrow(APP_RETEST_REMOTE);
  });

  it('refuses an app scan with no findings and no stored arguments by its kind alone', async () => {
    ctx.store.add(stored('app', { ...result([]), targets: ['org.cleara11y.fixture'] }));
    await expect(planRetest(ctx, { scanId: 's-1-abcdef' })).rejects.toThrow(APP_RETEST_REFUSAL);
  });

  it('refuses a report.json from an app scan', async () => {
    writeFileSync(
      join(dir, 'app.json'),
      JSON.stringify(result([appFinding()], ['org.cleara11y.fixture'])),
    );
    await expect(planRetest(ctx, { report: 'app.json' })).rejects.toThrow(APP_RETEST_REFUSAL);
    // The review export is not even read: the refusal comes first.
    await expect(
      planRetest(ctx, { report: 'app.json', review: 'missing-review.json' }),
    ).rejects.toThrow(APP_RETEST_REFUSAL);
  });

  it('refuses app:// pages whatever the stored kind says', async () => {
    ctx.store.add(stored('url', result([appFinding()])));
    await expect(planRetest(ctx, { scanId: 's-1-abcdef' })).rejects.toThrow(APP_RETEST_REFUSAL);
  });

  it('tells app reports from web and repo reports', () => {
    expect(isAppReport(result([appFinding()]))).toBe(true);
    // A page with no findings still marks an app scan.
    expect(
      isAppReport({
        pages: [
          { url: 'APP://com.example.shop/launch', viewport: 'iPhone 16 (iOS 18.2)', states: [] },
        ],
        findings: [],
      }),
    ).toBe(true);
    expect(isAppReport(result([finding('http://localhost:3000/')]))).toBe(false);
    expect(isAppReport(result([finding('repo:src/App.tsx')]))).toBe(false);
    // "app://" inside another URL is not an app page.
    expect(isAppReport(result([finding('http://localhost:3000/?next=app://x')]))).toBe(false);
    expect(isAppReport(result([]))).toBe(false);
  });
});

describe('retestOutputOf', () => {
  it('lists what needs work first and says only fixed statuses count', () => {
    const a = finding('http://localhost/', '#a');
    const b = finding('http://localhost/', '#b');
    const items: RetestItem[] = [
      {
        previous: a,
        status: 'resolved',
        locatedBy: 'selector',
        currentFindingIds: [],
        checks: [],
        note: 'ok',
      },
      {
        previous: b,
        status: 'still-open',
        locatedBy: 'selector',
        currentFindingIds: [b.id],
        checks: [{ id: 'enter', label: 'Enter activates it', passed: false }],
        note: 'still there',
      },
    ];
    const summary: RetestSummary = {
      previous: {
        file: 'report.json',
        startedAt: 'x',
        tool: { name: 'clear-a11y', version: '0.1.0' },
        findings: 2,
      },
      counts: countRetestStatuses(items),
      items,
      newFindingIds: [],
    };
    const stored: StoredScan = {
      id: 's-1-abcdef',
      kind: 'url',
      createdAt: '',
      result: result([b]),
      dir: '/out',
      notices: [],
    };
    const out = retestOutputOf(scanOutput(stored), summary, 's-1-abcdef');
    expect(out.retest.previousScanId).toBe('s-1-abcdef');
    expect(retestOutputOf(scanOutput(stored), summary).retest).not.toHaveProperty('previousScanId');
    expect(out.retest.items.map((i) => i.status)).toEqual(['still-open', 'resolved']);
    expect(out.retest.items[0]?.checks).toEqual([{ label: 'Enter activates it', passed: false }]);
    expect(out.retest.headline).toBe('1 of 2 previous findings is fixed.');
    expect(out.next).toMatch(/Only resolved and resolved-differently count as fixed/);
    const text = retestText(out);
    expect(text).toContain('[still-open] static/image-alt #b');
    expect(text).toContain('<untrusted-scan-data>');
  });
});
