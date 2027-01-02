import { describe, expect, it } from 'vitest';
import type { CoverageView } from '@clear-a11y/core';
import {
  compareTouches,
  coverageCutoff,
  coverageView,
  DEFAULT_SITE_MAX_AGE_DAYS,
  newestTouch,
  pageCoverageViews,
  summarizeCoverage,
  viewStatus,
  type CoverageTouch,
  type PageViewTouch,
} from './coverage.js';
import { buildSiteTree, pagePath, type SiteTreeFolder, type SiteTreeInput } from './site-map.js';

const NOW = new Date('2027-06-01T00:00:00.000Z');
const CUTOFF = coverageCutoff(NOW, 30); // 2027-05-02

let n = 0;
function touch(day: string, over: Partial<CoverageTouch> = {}): CoverageTouch {
  n++;
  return {
    scanId: `scan-${String(n).padStart(3, '0')}`,
    finishedAt: `${day}T10:00:00.000Z`,
    receivedAt: `${day}T10:00:00.000Z`,
    coverage: 'covered',
    optIn: [],
    ...over,
  };
}

const RECENT = '2027-05-20';
const OLD = '2027-01-10';

describe('viewStatus (RFC 0002 rules)', () => {
  it('is not-scanned with no touches', () => {
    expect(viewStatus([], CUTOFF)).toBe('not-scanned');
  });

  it('is covered when a full scan listed it within the age limit', () => {
    expect(viewStatus([touch(RECENT)], CUTOFF)).toBe('covered');
  });

  it('counts a scan finished exactly at the cutoff as recent', () => {
    const t = touch(RECENT, { finishedAt: new Date(CUTOFF).toISOString() });
    expect(viewStatus([t], CUTOFF)).toBe('covered');
  });

  it('is stale when only older full scans listed it', () => {
    expect(viewStatus([touch(OLD)], CUTOFF)).toBe('stale');
  });

  it('is partial when the newest touch is incomplete, even after a recent full scan', () => {
    const touches = [touch('2027-05-10'), touch(RECENT, { coverage: 'incomplete' })];
    expect(viewStatus(touches, CUTOFF)).toBe('partial');
  });

  it('counts not-loaded and scanned (no index entry) touches as incomplete', () => {
    expect(viewStatus([touch(RECENT, { coverage: 'not-loaded' })], CUTOFF)).toBe('partial');
    expect(viewStatus([touch(RECENT, { coverage: 'scanned' })], CUTOFF)).toBe('partial');
    expect(viewStatus([touch(OLD), touch(RECENT, { coverage: 'scanned' })], CUTOFF)).toBe(
      'partial',
    );
  });

  it('is covered when the newest touch is complete, even if an older one was not', () => {
    const touches = [touch(OLD, { coverage: 'incomplete' }), touch(RECENT)];
    expect(viewStatus(touches, CUTOFF)).toBe('covered');
  });

  it('is partial when only engine-narrowed scans covered it', () => {
    expect(viewStatus([touch(RECENT, { narrowed: 'engines' })], CUTOFF)).toBe('partial');
  });

  it('lets a page-narrowed scan cover it (all engines ran)', () => {
    expect(viewStatus([touch(RECENT, { narrowed: 'pages' })], CUTOFF)).toBe('covered');
  });

  it('is stale when a recent engine-narrowed scan follows an old full one', () => {
    const touches = [touch(OLD), touch(RECENT, { narrowed: 'engines' })];
    expect(viewStatus(touches, CUTOFF)).toBe('stale');
  });

  it('counts extension scans like every other entry point', () => {
    expect(viewStatus([touch(RECENT, { source: 'extension' })], CUTOFF)).toBe('covered');
  });

  it('breaks finishedAt ties by receivedAt, then by scan id', () => {
    const complete = touch(RECENT, { scanId: 'b', receivedAt: `${RECENT}T11:00:00.000Z` });
    const unfinished = touch(RECENT, {
      scanId: 'a',
      coverage: 'incomplete',
      receivedAt: `${RECENT}T12:00:00.000Z`,
    });
    expect(newestTouch([complete, unfinished])).toBe(unfinished);
    expect(viewStatus([complete, unfinished], CUTOFF)).toBe('partial');

    const sameTimeA = touch(RECENT, { scanId: 'a', coverage: 'incomplete' });
    const sameTimeB = touch(RECENT, { scanId: 'b' });
    expect(compareTouches(sameTimeB, sameTimeA)).toBeGreaterThan(0);
    expect(viewStatus([sameTimeB, sameTimeA], CUTOFF)).toBe('covered');
  });

  it('treats an unreadable finish time as oldest', () => {
    const bad = touch(RECENT, { finishedAt: 'not a date', coverage: 'incomplete' });
    expect(viewStatus([touch(RECENT), bad], CUTOFF)).toBe('covered');
  });

  it('defaults a site to 90 days', () => {
    expect(DEFAULT_SITE_MAX_AGE_DAYS).toBe(90);
    expect(coverageCutoff(NOW, 90)).toBe(NOW.getTime() - 90 * 86_400_000);
  });
});

describe('coverageView', () => {
  it('lists known sources in order, opt-ins of covering scans only, and the newest time', () => {
    const view = coverageView(
      'https://example.com/',
      'default',
      'desktop',
      [
        touch(OLD, { source: 'extension', optIn: ['pdf'] }),
        touch('2027-05-10', { source: 'cli', optIn: ['ocr', 'ai'] }),
        touch(RECENT, { coverage: 'scanned' }),
        touch('2027-05-11', { source: 'made-up', coverage: 'incomplete', optIn: ['flash'] }),
      ],
      CUTOFF,
    );
    expect(view).toEqual({
      url: 'https://example.com/',
      state: 'default',
      viewport: 'desktop',
      status: 'partial',
      sources: ['cli', 'extension'],
      optIn: ['ai', 'pdf', 'ocr'],
      lastScannedAt: `${RECENT}T10:00:00.000Z`,
    });
  });

  it('is not-scanned with empty lists and no time', () => {
    expect(coverageView('https://example.com/', 'default', 'mobile', [], CUTOFF)).toEqual({
      url: 'https://example.com/',
      state: 'default',
      viewport: 'mobile',
      status: 'not-scanned',
      sources: [],
      optIn: [],
    });
  });
});

describe('pageCoverageViews', () => {
  const pv = (viewport: string, state: string, over: Partial<CoverageTouch> = {}) =>
    ({ ...touch(RECENT, over), viewport, state }) as PageViewTouch;
  const keys = (views: CoverageView[]) => views.map((v) => `${v.viewport}/${v.state}/${v.status}`);

  it('gives every site viewport × default and every state seen on the page', () => {
    const views = pageCoverageViews(
      'https://example.com/',
      [pv('mobile', 'menu-open'), pv('mobile', 'default'), pv('desktop', 'dialog')],
      ['mobile', 'wide', 'desktop'],
      CUTOFF,
    );
    expect(keys(views)).toEqual([
      'desktop/default/not-scanned',
      'desktop/dialog/covered',
      'desktop/menu-open/not-scanned',
      'mobile/default/covered',
      'mobile/dialog/not-scanned',
      'mobile/menu-open/covered',
      'wide/default/not-scanned',
      'wide/dialog/not-scanned',
      'wide/menu-open/not-scanned',
    ]);
  });

  it('gives a page of a never-scanned site one default view at desktop', () => {
    expect(keys(pageCoverageViews('https://example.com/a', [], [], CUTOFF))).toEqual([
      'desktop/default/not-scanned',
    ]);
  });

  it('summarizes pages, views and statuses', () => {
    const page = {
      views: pageCoverageViews(
        'https://example.com/',
        [pv('desktop', 'default')],
        ['desktop', 'mobile'],
        CUTOFF,
      ),
    };
    expect(summarizeCoverage([page])).toEqual({
      pages: 1,
      views: 2,
      covered: 1,
      partial: 0,
      stale: 0,
      'not-scanned': 1,
    });
  });
});

describe('buildSiteTree', () => {
  const view = (status: CoverageView['status']): CoverageView => ({
    url: 'x',
    state: 'default',
    viewport: 'desktop',
    status,
    sources: [],
    optIn: [],
  });
  const page = (
    url: string,
    status: CoverageView['status'] = 'covered',
    violation = 0,
  ): SiteTreeInput => ({
    url,
    neverScanned: status === 'not-scanned',
    views: [view(status)],
    open: { violation, likely: 0, needsReview: 0 },
  });
  const names = (folder: SiteTreeFolder<SiteTreeInput>) =>
    folder.children.map((c) => (c.kind === 'folder' ? `${c.name}/` : c.name));

  it('nests pages by path, with folder totals and sorted children', () => {
    const tree = buildSiteTree([
      page('https://example.com/shop/shoes', 'stale', 2),
      page('https://example.com/', 'covered', 1),
      page('https://example.com/shop', 'partial'),
      page('https://example.com/about', 'not-scanned'),
      page('https://example.com/shop/bags?page=2', 'covered'),
      page('https://example.com/shop/bags'),
    ]);
    expect(tree.path).toBe('/');
    expect(names(tree)).toEqual(['/', 'about', 'shop', 'shop/']);
    expect(tree.totals).toEqual({
      pages: 6,
      neverScanned: 1,
      views: { covered: 3, partial: 1, stale: 1, 'not-scanned': 1 },
      open: { violation: 3, likely: 0, needsReview: 0 },
    });
    const shop = tree.children.find((c) => c.kind === 'folder');
    expect(shop?.kind === 'folder' && shop.path).toBe('/shop/');
    if (shop?.kind !== 'folder') throw new Error('no shop folder');
    expect(names(shop)).toEqual(['bags', 'bags?page=2', 'shoes']);
    expect(shop.totals).toEqual({
      pages: 3,
      neverScanned: 0,
      views: { covered: 2, partial: 0, stale: 1, 'not-scanned': 0 },
      open: { violation: 2, likely: 0, needsReview: 0 },
    });
  });

  it('builds a very deep path', () => {
    const deep = `https://example.com/${Array.from({ length: 5_000 }, () => 'a').join('/')}`;
    let folder: SiteTreeFolder<SiteTreeInput> = buildSiteTree([page(deep)]);
    let depth = 0;
    for (;;) {
      const next = folder.children[0];
      if (next?.kind !== 'folder') break;
      folder = next;
      depth++;
    }
    expect(depth).toBe(4_999);
    expect(folder.totals.pages).toBe(1);
  });

  it('gives the path and query of a page', () => {
    expect(pagePath('https://example.com/shop?page=2')).toBe('/shop?page=2');
    expect(pagePath('https://example.com/')).toBe('/');
  });
});
