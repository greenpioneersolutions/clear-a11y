import type { ScanIndexEntry } from '@clear-a11y/core';
import { computeCoverage, pagesInIndex } from './coverage.js';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const view = (url: string, state = 'default', viewport = 'desktop') => ({ url, state, viewport });

let n = 0;
const entry = (patch: Partial<ScanIndexEntry> = {}): ScanIndexEntry => ({
  v: 1,
  scanId: `s-${++n}`,
  finishedAt: daysAgo(1),
  source: 'cli',
  target: 'url',
  report: `r${n}/report.json`,
  pages: [],
  optIn: [],
  counts: { violation: 0, likely: 0, needsReview: 0 },
  ...patch,
});

const A = 'https://a.test/';
const B = 'https://a.test/b';
const opts = { viewports: ['desktop'], now: NOW };

/** The status of each page view as `url state viewport: status`. */
const statuses = (result: ReturnType<typeof computeCoverage>) =>
  result.pages.flatMap((p) => p.views.map((v) => `${v.url} ${v.state} ${v.viewport}: ${v.status}`));

describe('computeCoverage', () => {
  it('marks a page view no entry lists as not scanned', () => {
    const result = computeCoverage([A], [], opts);
    expect(result.pages).toEqual([
      {
        url: A,
        views: [
          {
            url: A,
            state: 'default',
            viewport: 'desktop',
            status: 'not-scanned',
            sources: [],
            optIn: [],
          },
        ],
      },
    ]);
    expect(result.summary).toEqual({
      pages: 1,
      views: 1,
      covered: 0,
      partial: 0,
      stale: 0,
      'not-scanned': 1,
    });
  });

  it('marks a page view covered by a recent full scan, with sources, opt-ins and the report', () => {
    const scan = entry({ pages: [view(A)], optIn: ['pdf', 'ai'], source: 'extension' });
    const result = computeCoverage([A, B], [scan], opts);
    expect(result.pages[0]?.views[0]).toEqual({
      url: A,
      state: 'default',
      viewport: 'desktop',
      status: 'covered',
      sources: ['extension'],
      optIn: ['ai', 'pdf'],
      lastScannedAt: scan.finishedAt,
      report: scan.report,
    });
    expect(statuses(result)).toEqual([
      `${A} default desktop: covered`,
      `${B} default desktop: not-scanned`,
    ]);
  });

  it('counts a scan narrowed to pages as covered, one narrowed to engines as partial', () => {
    const result = computeCoverage(
      [A, B],
      [
        entry({ narrowed: 'pages', pages: [view(A)] }),
        entry({ narrowed: 'engines', pages: [view(B)] }),
      ],
      opts,
    );
    expect(statuses(result)).toEqual([
      `${A} default desktop: covered`,
      `${B} default desktop: partial`,
    ]);
  });

  it('keeps an old engine-narrowed scan partial', () => {
    const result = computeCoverage(
      [A],
      [entry({ narrowed: 'engines', finishedAt: daysAgo(90), pages: [view(A)] })],
      opts,
    );
    expect(statuses(result)).toEqual([`${A} default desktop: partial`]);
  });

  it('marks a page view partial when the newest scan listed it as incomplete', () => {
    const covered = entry({ finishedAt: daysAgo(3), pages: [view(A)] });
    const failed = entry({ finishedAt: daysAgo(1), incomplete: [view(A)], source: 'mcp' });
    const result = computeCoverage([A], [covered, failed], opts);
    expect(result.pages[0]?.views[0]).toMatchObject({
      status: 'partial',
      sources: ['cli', 'mcp'],
      optIn: [],
      lastScannedAt: failed.finishedAt,
      report: failed.report,
    });
    // A newer full scan makes it covered again.
    const again = entry({ finishedAt: daysAgo(0.5), pages: [view(A)] });
    expect(statuses(computeCoverage([A], [covered, failed, again], opts))).toEqual([
      `${A} default desktop: covered`,
    ]);
  });

  it('uses the index order to break a tie between scans that finished at the same time', () => {
    const at = daysAgo(1);
    const covered = entry({ finishedAt: at, pages: [view(A)] });
    const failed = entry({ finishedAt: at, incomplete: [view(A)] });
    expect(statuses(computeCoverage([A], [covered, failed], opts))).toEqual([
      `${A} default desktop: partial`,
    ]);
    expect(statuses(computeCoverage([A], [failed, covered], opts))).toEqual([
      `${A} default desktop: covered`,
    ]);
  });

  it('marks a page view stale when only scans older than maxAgeDays covered it', () => {
    const old = entry({ finishedAt: daysAgo(31), pages: [view(A)] });
    expect(statuses(computeCoverage([A], [old], opts))).toEqual([`${A} default desktop: stale`]);
    expect(statuses(computeCoverage([A], [old], { ...opts, maxAgeDays: 60 }))).toEqual([
      `${A} default desktop: covered`,
    ]);
    // Exactly at the cut-off still counts.
    const edge = entry({ finishedAt: daysAgo(7), pages: [view(A)] });
    expect(statuses(computeCoverage([A], [edge], { ...opts, maxAgeDays: 7 }))).toEqual([
      `${A} default desktop: covered`,
    ]);
    // A newer engine-narrowed scan does not renew an old full scan.
    const narrowed = entry({ narrowed: 'engines', finishedAt: daysAgo(1), pages: [view(A)] });
    expect(statuses(computeCoverage([A], [old, narrowed], opts))).toEqual([
      `${A} default desktop: stale`,
    ]);
  });

  it('lists every configured viewport, in order', () => {
    const result = computeCoverage([A], [entry({ pages: [view(A, 'default', 'mobile')] })], {
      ...opts,
      viewports: ['desktop', 'mobile', 'desktop'],
    });
    expect(statuses(result)).toEqual([
      `${A} default desktop: not-scanned`,
      `${A} default mobile: covered`,
    ]);
    // Page views at viewports that are not configured are left out.
    expect(
      statuses(computeCoverage([A], [entry({ pages: [view(A, 'default', 'mobile')] })], opts)),
    ).toEqual([`${A} default desktop: not-scanned`]);
  });

  it('adds the states index entries recorded on a page, at every viewport', () => {
    const scan = entry({
      pages: [view(A), view(A, 'menu-open'), view(B, 'dialog', 'mobile')],
      incomplete: [view(A, 'accordion', 'mobile')],
    });
    const result = computeCoverage([A, B], [scan], { ...opts, viewports: ['desktop', 'mobile'] });
    expect(statuses(result)).toEqual([
      `${A} default desktop: covered`,
      `${A} accordion desktop: not-scanned`,
      `${A} menu-open desktop: covered`,
      `${A} default mobile: not-scanned`,
      `${A} accordion mobile: partial`,
      `${A} menu-open mobile: not-scanned`,
      `${B} default desktop: not-scanned`,
      `${B} dialog desktop: not-scanned`,
      `${B} default mobile: not-scanned`,
      `${B} dialog mobile: covered`,
    ]);
    expect(result.summary).toEqual({
      pages: 2,
      views: 10,
      covered: 3,
      partial: 1,
      stale: 0,
      'not-scanned': 6,
    });
  });

  it('ignores repo and app entries', () => {
    const result = computeCoverage(
      [A],
      [
        entry({ target: 'repo', pages: [view(A)] }),
        entry({ target: 'app', pages: [view(A, 'settings')] }),
      ],
      opts,
    );
    expect(statuses(result)).toEqual([`${A} default desktop: not-scanned`]);
  });

  it('matches by pageKey: query and fragment are ignored, and duplicate pages count once', () => {
    const scan = entry({ pages: [view('https://a.test/b?session=123#top')] });
    const result = computeCoverage(
      ['https://a.test/b#main', B, 'https://a.test/b?utm=x'],
      [scan],
      opts,
    );
    expect(statuses(result)).toEqual(['https://a.test/b#main default desktop: covered']);
    expect(result.summary.pages).toBe(1);
    // Different paths or origins don't match.
    expect(
      statuses(computeCoverage(['https://a.test/b/', 'http://a.test/b'], [scan], opts)),
    ).toEqual([
      'http://a.test/b default desktop: not-scanned',
      'https://a.test/b/ default desktop: not-scanned',
    ]);
  });

  it('sorts pages by origin and path', () => {
    const result = computeCoverage(['https://a.test/z', B, A], [], opts);
    expect(result.pages.map((p) => p.url)).toEqual([A, B, 'https://a.test/z']);
  });
});

describe('pagesInIndex', () => {
  it('lists the distinct URL-target pages on the site origin', () => {
    const entries = [
      entry({ pages: [view(A), view('https://a.test/b?x=1', 'menu')] }),
      entry({ incomplete: [view(B), view('https://other.test/')] }),
      entry({ target: 'repo', pages: [view('https://a.test/repo-only')] }),
    ];
    expect(pagesInIndex(entries, 'https://a.test/start')).toEqual([A, 'https://a.test/b?x=1']);
  });
});
