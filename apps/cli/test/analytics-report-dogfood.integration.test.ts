import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  launchBrowser,
  startStaticServer,
  type BrowserSession,
  type StaticServer,
} from '@clear-a11y/browser';
import { scan } from '@clear-a11y/runner';
import { run } from '../src/index.js';

const DAY = 86_400_000;
const tiers = (violation: number, likely: number, review: number) => ({
  violation,
  likely,
  'needs-review': review,
  total: violation + likely + review,
});

const SUMMARY = {
  runs: 42,
  runsByRepo: [
    { repo: 'acme/storefront-web', runs: 30, lastRunAt: '2026-11-29T14:05:00.000Z' },
    { repo: 'acme/design-system', runs: 9, lastRunAt: '2026-11-27T09:12:00.000Z' },
    { repo: null, runs: 3, lastRunAt: '2026-11-20T08:00:00.000Z' },
  ],
  topRecurringRules: [
    { ruleId: 'keyboard/focus-not-visible', runs: 28, repos: 2, findings: 140 },
    { ruleId: 'visual/reflow-horizontal-scroll', runs: 19, repos: 1, findings: 25 },
    { ruleId: 'static/image-alt', runs: 12, repos: 2, findings: 31 },
  ],
  findingsByTier: tiers(120, 64, 12),
  bySource: [
    { source: 'action', runs: 25 },
    { source: 'cli', runs: 10 },
    { source: 'retest', runs: 4 },
    { source: 'fix', runs: 3 },
  ],
  outcomes: {
    retest: {
      resolved: 9,
      'resolved-differently': 1,
      'still-open': 4,
      changed: 1,
      'element-removed': 0,
      'not-verifiable': 2,
    },
    review: { confirmed: 5, rejected: 2, skipped: 1, manual: 1 },
    fix: { drafted: 7, kept: 5, dropped: 2, skipped: 0, error: 0 },
  },
};

const week = (start: string, runs: number, open: number[], n: number, fixed: number) => ({
  weekStart: start,
  runs,
  open: tiers(open[0] ?? 0, open[1] ?? 0, open[2] ?? 0),
  new: n,
  fixed,
  reopened: fixed > 3 ? 1 : 0,
});

const LIFECYCLE = {
  window: { since: '2026-11-01T00:00:00.000Z', until: '2026-11-30T23:59:59.999Z' },
  summary: {
    open: tiers(6, 11, 3),
    newInWindow: 14,
    fixedInWindow: 19,
    reopenedInWindow: 2,
    timeToFix: {
      count: 19,
      medianMs: 4.5 * DAY,
      byTier: {
        violation: { count: 8, medianMs: 2 * DAY },
        likely: { count: 10, medianMs: 6 * DAY },
        'needs-review': { count: 1, medianMs: 9 * 3_600_000 },
      },
    },
  },
  trend: [
    week('2026-10-26T00:00:00.000Z', 6, [10, 14, 3], 4, 1),
    week('2026-11-02T00:00:00.000Z', 11, [9, 13, 3], 5, 7),
    week('2026-11-09T00:00:00.000Z', 9, [8, 12, 3], 3, 5),
    week('2026-11-16T00:00:00.000Z', 8, [7, 11, 3], 2, 4),
    week('2026-11-23T00:00:00.000Z', 8, [6, 11, 3], 4, 2),
  ],
  findings: [],
};

const EMPTY_SUMMARY = {
  runs: 0,
  runsByRepo: [],
  topRecurringRules: [],
  findingsByTier: tiers(0, 0, 0),
  bySource: [],
  outcomes: { retest: null, review: null, fix: null },
};
const none = { count: 0, medianMs: null };
const EMPTY_LIFECYCLE = {
  window: {},
  summary: {
    open: tiers(0, 0, 0),
    newInWindow: 0,
    fixedInWindow: 0,
    reopenedInWindow: 0,
    timeToFix: { ...none, byTier: { violation: none, likely: none, 'needs-review': none } },
  },
  trend: [],
  findings: [],
};

/** A stand-in for the server: answers /runs/summary and /runs/lifecycle with fixed JSON. */
const serverFetch = (summary: unknown, lifecycle: unknown) => async (url: string) => ({
  ok: true,
  status: 200,
  json: async () => (new URL(url).pathname.endsWith('/runs/summary') ? summary : lifecycle),
});

/**
 * Practice what we test: the analytics dashboard `clear-a11y analytics` writes must itself pass
 * Clear A11Y. Renders a busy and an empty dashboard from sample server data, serves them and
 * scans both with every engine at desktop width and at 320 px.
 */
describe('analytics dashboard dogfood (integration)', () => {
  let reports: StaticServer;
  let session: BrowserSession;
  let out: string;
  let urls: string[];

  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), 'clear-a11y-dogfood-analytics-'));
    const quiet = { out: () => undefined, err: () => undefined, setExitCode: () => undefined };
    const server = ['--server', 'https://a11y.internal.example.com'];
    expect(
      await run(
        [
          'analytics',
          ...server,
          '--since',
          '2026-11-01',
          '--until',
          '2026-11-30',
          '-o',
          join(out, 'full'),
        ],
        {
          ...quiet,
          env: { CLEAR_A11Y_ANALYTICS_TOKEN: 't' },
          fetch: serverFetch(SUMMARY, LIFECYCLE),
        },
      ),
    ).toBe(0);
    expect(
      await run(['analytics', ...server, '--repo', 'acme/empty', '-o', join(out, 'empty')], {
        ...quiet,
        env: { CLEAR_A11Y_ANALYTICS_TOKEN: 't' },
        fetch: serverFetch(EMPTY_SUMMARY, EMPTY_LIFECYCLE),
      }),
    ).toBe(0);
    reports = await startStaticServer({ root: out });
    urls = [reports.url('full/analytics.html'), reports.url('empty/analytics.html')];
    session = await launchBrowser();
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await reports?.close();
  });

  it('writes both dashboards with their numbers as text', async () => {
    const full = await readFile(join(out, 'full', 'analytics.html'), 'utf-8');
    expect(full).toContain('<code>keyboard/focus-not-visible</code>');
    expect(full).toContain('4.5 days');
    const empty = await readFile(join(out, 'empty', 'analytics.html'), 'utf-8');
    expect(empty).toContain('No runs in this window.');
  });

  it('passes a full Clear A11Y scan at desktop and 320 px: zero findings', async () => {
    // Each dashboard is its own deliverable, opened on its own: one scan each, so the scan never
    // compares them as pages of one site (the full and the empty dashboard can share a title).
    for (const url of urls) {
      const result = await scan({
        targets: [url],
        session,
        config: {
          viewports: [
            { name: 'desktop', width: 1280, height: 800 },
            { name: 'reflow', width: 320, height: 256 },
          ],
        },
      });
      const summary = result.findings.map(
        (f) =>
          `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.url} ${f.page.viewport}]: ${f.message}`,
      );
      expect(result.errors).toEqual([]);
      expect(result.pages.map((p) => p.error)).toEqual(result.pages.map(() => undefined));
      expect(result.pages.length).toBeGreaterThan(0);
      expect(summary).toEqual([]);
    }
  }, 600_000);

  it('does not overflow the page sideways at 320 px', async () => {
    for (const url of urls) {
      const opened = await session.newPage({ name: 'reflow', width: 320, height: 640 });
      try {
        await opened.page.goto(url);
        const { width, overflowing } = await opened.page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          // Name what sticks out, so a failure on another platform's fonts says what to fix.
          overflowing: Array.from(document.querySelectorAll('body *'))
            .map((el) => ({ el, right: el.getBoundingClientRect().right }))
            .filter(({ right }) => right > 320.5)
            .map(
              ({ el, right }) =>
                `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).trim().split(/\s+/).join('.')}` : ''} right=${right.toFixed(1)} "${(el.textContent ?? '').trim().slice(0, 40)}"`,
            )
            .slice(0, 10),
        }));
        if (width > 320) expect(overflowing).toEqual([]);
        expect(width).toBeLessThanOrEqual(320);
      } finally {
        await opened.close();
      }
    }
  });

  it('makes no network requests besides the dashboard itself', async () => {
    const opened = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      const requests: string[] = [];
      opened.page.on('request', (r) => requests.push(r.url()));
      await opened.page.goto(urls[0] as string, { waitUntil: 'networkidle' });
      expect(requests).toEqual([urls[0]]);
    } finally {
      await opened.close();
    }
  });
});
