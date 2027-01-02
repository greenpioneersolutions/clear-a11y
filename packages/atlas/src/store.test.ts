import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ScanResult } from '@clear-a11y/core';
import { MAX_ADD_PAGES } from './site-map.js';
import { openAtlasStore, type AtlasStore } from './store.js';
import { entry, finding, result } from './test/factories.js';

const a = finding({ id: 'a' });
const b = finding({ id: 'b', ruleId: 'static/label', wcag: ['4.1.2'], tier: 'likely' });

const at = (r: ScanResult, minute: number): ScanResult => ({
  ...r,
  finishedAt: `2027-01-01T10:${String(minute).padStart(2, '0')}:00.000Z`,
});

let store: AtlasStore;
beforeEach(async () => {
  store = await openAtlasStore(':memory:');
});
afterEach(() => store.close());

const ingest = (r: ScanResult, e: Parameters<typeof entry>[1] | false = {}) =>
  store.ingest({
    reportJson: JSON.stringify(r),
    ...(e === false ? {} : { entry: entry(r, e) }),
    receivedAt: r.finishedAt,
  });

describe('Atlas store', () => {
  it('stores a scan with its site, pages and open findings', () => {
    const out = ingest(result([a, b]));
    expect(out).toMatchObject({ created: true, pagesTouched: 1 });
    expect(out.scanId).toMatch(/^[0-9a-f]{64}$/);
    expect(store.listSites()).toEqual([
      { origin: 'https://example.com', displayName: 'example.com', pages: 1, maxAgeDays: 90 },
    ]);
    expect(store.listPages().map((p) => p.url)).toEqual(['https://example.com/']);
    expect(store.findingStatuses().map((s) => [s.findingId, s.status])).toEqual([
      ['a', 'open'],
      ['b', 'open'],
    ]);
  });

  it('can ingest the same report again without a duplicate', () => {
    const r = result([a]);
    const first = ingest(r);
    const again = ingest(r);
    expect(again).toEqual({ scanId: first.scanId, created: false, pagesTouched: 0 });
    expect(store.listScans()).toHaveLength(1);
  });

  it('marks a finding fixed after a later full scan, and lists scans newest first', () => {
    const first = ingest(at(result([a, b]), 1));
    const second = ingest(at(result([b]), 2));
    expect(store.listScans().map((s) => s.id)).toEqual([second.scanId, first.scanId]);
    const a1 = store.findingStatuses({ status: 'fixed' });
    expect(a1.map((s) => [s.findingId, s.fixedInScan])).toEqual([['a', second.scanId]]);
    expect(store.findingStatuses({ status: 'open' }).map((s) => s.findingId)).toEqual(['b']);
  });

  it('never fixes findings from extension or desktop scans (ADR 0031)', () => {
    ingest(at(result([a]), 1));
    ingest(at(result([]), 2), { source: 'extension' });
    ingest(at(result([]), 3), { source: 'desktop' });
    expect(store.findingStatuses()[0]?.status).toBe('not-rechecked');
  });

  it('never fixes findings from an engine-narrowed scan', () => {
    ingest(at(result([a]), 1));
    ingest(at(result([]), 2), { narrowed: 'engines' });
    expect(store.findingStatuses()[0]?.status).toBe('not-rechecked');
  });

  it('never fixes findings from a report folder imported without an index entry', () => {
    ingest(at(result([a]), 1), false);
    ingest(at(result([]), 2), false);
    expect(store.findingStatuses()[0]?.status).toBe('not-rechecked');
    expect(store.listScans()[0]?.lifecycle).toBe(false);
  });

  it('upgrades a report first imported without its index entry', () => {
    const old = at(result([a]), 1);
    const later = at(result([]), 2);
    ingest(old);
    ingest(later, false);
    expect(store.findingStatuses()[0]?.status).toBe('not-rechecked');
    expect(ingest(later).created).toBe(true);
    expect(store.listScans()).toHaveLength(2);
    expect(store.findingStatuses()[0]?.status).toBe('fixed');
  });

  it('treats URLs that differ only in form as one page', () => {
    const f = finding({
      id: 'a',
      page: {
        url: 'https://EXAMPLE.com/shop/?utm_source=x',
        state: 'default',
        viewport: 'desktop',
      },
    });
    ingest(at(result([f], [{ url: 'https://EXAMPLE.com/shop/?utm_source=x' }]), 1));
    ingest(at(result([], [{ url: 'https://example.com/shop#top' }]), 2));
    expect(store.listPages().map((p) => p.url)).toEqual(['https://example.com/shop']);
    expect(store.findingStatuses()[0]).toMatchObject({
      url: 'https://example.com/shop',
      status: 'fixed',
    });
  });

  it('rebuilds statuses when a scan is deleted', () => {
    ingest(at(result([a]), 1));
    const second = ingest(at(result([]), 2));
    expect(store.findingStatuses()[0]?.status).toBe('fixed');
    expect(store.deleteScan(second.scanId)).toBe(true);
    expect(store.findingStatuses()[0]?.status).toBe('open');
    expect(store.deleteScan(second.scanId)).toBe(false);
    expect(store.listPages()[0]?.lastScanned).toBe('2027-01-01T10:01:00.000Z');
  });

  it('keeps viewports apart', () => {
    const mobile = finding({
      id: 'a',
      page: { url: 'https://example.com/', state: 'default', viewport: 'mobile' },
    });
    ingest(
      at(
        result(
          [a, mobile],
          [{ url: 'https://example.com/' }, { url: 'https://example.com/', viewport: 'mobile' }],
        ),
        1,
      ),
    );
    ingest(at(result([]), 2)); // desktop only
    const rows = store.findingStatuses().map((s) => [s.viewport, s.status]);
    expect(rows).toEqual([
      ['desktop', 'fixed'],
      ['mobile', 'open'],
    ]);
  });

  it('records the client that sent a scan', () => {
    store.ingest({
      reportJson: JSON.stringify(result([a])),
      actor: { id: 'c1', kind: 'client', clientType: 'cli', displayName: 'swift-heron-41' },
    });
    expect(store.listScans({ actorId: 'c1' })).toHaveLength(1);
    expect(store.listScans({ actorId: 'other' })).toHaveLength(0);
  });

  it('stores repo targets with no site', () => {
    const f = finding({
      id: 'r',
      page: { url: 'src/Button.tsx', state: 'default', viewport: 'desktop' },
    });
    ingest(result([f], [{ url: 'src/Button.tsx' }]), { target: 'repo' });
    expect(store.listSites()).toEqual([]);
    expect(store.listPages()).toMatchObject([{ url: 'src/Button.tsx' }]);
    expect(store.listPages()[0]?.site).toBeUndefined();
  });

  it('filters finding status by site, tier and page', () => {
    ingest(result([a, b]));
    expect(store.findingStatuses({ tier: 'likely' }).map((s) => s.findingId)).toEqual(['b']);
    expect(store.findingStatuses({ site: 'https://example.com' })).toHaveLength(2);
    expect(store.findingStatuses({ site: 'https://other.example' })).toHaveLength(0);
    expect(store.findingStatuses({ url: 'https://example.com/' })).toHaveLength(2);
  });

  it('rejects a report or entry that does not match its schema, and stores nothing', () => {
    expect(() => store.ingest({ reportJson: '{"nope":1}' })).toThrow(/Invalid report.json/);
    expect(() => store.ingest({ reportJson: 'not json' })).toThrow(/not JSON/);
    expect(() =>
      store.ingest({ reportJson: JSON.stringify(result([a])), entry: { v: 99 } }),
    ).toThrow(/Invalid scan index entry/);
    expect(store.listScans()).toEqual([]);
  });

  it('caps list sizes', () => {
    for (let m = 0; m < 5; m++) ingest(at(result([]), m));
    expect(store.listScans({ limit: 2 })).toHaveLength(2);
    expect(store.listScans({ limit: 2, offset: 4 })).toHaveLength(1);
  });
});

describe('Atlas history and comparisons', () => {
  const page2 = 'https://example.com/about';
  const c = finding({ id: 'c', page: { url: page2, state: 'default', viewport: 'desktop' } });
  const twoPages = [{ url: 'https://example.com/' }, { url: page2 }];

  it("lists a page's versions newest first, with counts and coverage", () => {
    const first = ingest(at(result([a, b, c], twoPages), 1));
    const second = ingest(at(result([b], twoPages), 2), { source: 'extension' });
    const history = store.pageHistory('https://example.com');
    expect(history.map((v) => v.scanId)).toEqual([second.scanId, first.scanId]);
    expect(history[0]).toMatchObject({
      viewport: 'desktop',
      source: 'extension',
      lifecycle: false,
      counts: { violation: 0, likely: 1, needsReview: 0 },
      states: [{ state: 'default', coverage: 'covered' }],
      errors: 0,
      incomplete: 0,
    });
    expect(history[1]?.counts).toEqual({ violation: 1, likely: 1, needsReview: 0 });
    expect(store.pageHistory('https://example.com/', { limit: 1, offset: 1 })).toHaveLength(1);
    expect(store.pageHistory('https://example.com/', { viewport: 'mobile' })).toEqual([]);
    expect(store.pageHistory('https://example.com/missing')).toEqual([]);
  });

  it('shows the findings of one version, whole or for one page', () => {
    const { scanId } = ingest(result([a, b, c], twoPages));
    expect(store.scanFindings(scanId)?.map((f) => f.id)).toEqual(['a', 'c', 'b']);
    expect(store.scanFindings(scanId, { url: `${page2}/` })?.map((f) => f.id)).toEqual(['c']);
    expect(store.scanFindings('nope')).toBeUndefined();
  });

  it('compares two scans, whole or for one page', () => {
    const first = ingest(at(result([a, b, c], twoPages), 1));
    const second = ingest(at(result([b], twoPages), 2));
    const whole = store.compareScans(first.scanId, second.scanId);
    expect(whole?.fixed.map((f) => f.id)).toEqual(['a', 'c']);
    expect(whole?.recurring.map((f) => f.id)).toEqual(['b']);
    const one = store.compareScans(first.scanId, second.scanId, { url: page2 });
    expect(one?.fixed.map((f) => f.id)).toEqual(['c']);
    expect(one?.recurring).toEqual([]);
    expect(store.compareScans(first.scanId, 'nope')).toBeUndefined();
  });

  it('never calls a finding fixed when the later scan was from the extension', () => {
    const first = ingest(at(result([a]), 1));
    const second = ingest(at(result([]), 2), { source: 'extension' });
    const d = store.compareScans(first.scanId, second.scanId);
    expect(d?.fixed).toEqual([]);
    expect(d?.unverified.map((f) => f.id)).toEqual(['a']);
  });
});

describe('Atlas site map', () => {
  const origin = 'https://example.com';
  const home = 'https://example.com/';
  const about = 'https://example.com/about';
  const old = 'https://example.com/old';
  // Scans finish on 2027-01-01. A day later they are recent; by June they are over 90 days old.
  const SOON = new Date('2027-01-02T00:00:00.000Z');
  const LATER = new Date('2027-06-01T00:00:00.000Z');
  const statusesOf = (now: Date, maxAgeDays?: number) =>
    store
      .siteMap(origin, { now, ...(maxAgeDays === undefined ? {} : { maxAgeDays }) })
      ?.pages.map((p) => p.views.map((v) => v.status));

  it('adds discovered pages, normalized, skipping what is not a web page', () => {
    const out = store.addPages(
      [
        'https://Example.com/about/?utm_source=x',
        about,
        'mailto:someone@example.com',
        'not a url',
        'ftp://example.com/file',
        'https://example.com/shop#top',
      ],
      'sitemap',
    );
    expect(out).toEqual({ added: 2, skipped: 3 });
    expect(store.listPages()).toMatchObject([
      { url: about, site: origin, discoveredBy: 'sitemap' },
      { url: 'https://example.com/shop', site: origin, discoveredBy: 'sitemap' },
    ]);
    expect(store.listPages()[0]?.lastScanned).toBeUndefined();
    expect(store.listSites()).toEqual([
      { origin, displayName: 'example.com', pages: 2, maxAgeDays: 90 },
    ]);
  });

  it('is safe to repeat and never changes how a discovered page was found', () => {
    store.addPages([about], 'sitemap');
    expect(store.addPages([about, `${about}/`], 'crawl')).toEqual({ added: 0, skipped: 0 });
    expect(store.listPages()).toMatchObject([{ url: about, discoveredBy: 'sitemap' }]);
    ingest(at(result([], [{ url: about }]), 1));
    expect(store.listPages()).toMatchObject([
      { url: about, discoveredBy: 'sitemap', lastScanned: '2027-01-01T10:01:00.000Z' },
    ]);
  });

  it('caps and checks addPages, storing nothing on error', () => {
    const tooMany = Array.from({ length: MAX_ADD_PAGES + 1 }, () => home);
    expect(() => store.addPages(tooMany, 'crawl')).toThrow(RangeError);
    expect(() => store.addPages([home], 'scan' as never)).toThrow(RangeError);
    expect(store.listPages()).toEqual([]);
  });

  it('gives a site that was never scanned one default desktop view per page', () => {
    store.addPages([home], 'crawl');
    const map = store.siteMap(origin, { now: SOON });
    expect(map?.pages[0]?.views).toEqual([
      {
        url: home,
        state: 'default',
        viewport: 'desktop',
        status: 'not-scanned',
        sources: [],
        optIn: [],
      },
    ]);
    expect(map?.summary).toMatchObject({ pages: 1, views: 1, 'not-scanned': 1, neverScanned: 1 });
  });

  it('lists never-scanned and orphan pages with their statuses and open findings', () => {
    ingest(at(result([a, b], [{ url: home }, { url: old }]), 1));
    store.addPages([home, about], 'sitemap');
    const map = store.siteMap(origin, { now: SOON });
    expect(map?.site).toEqual({ origin, displayName: 'example.com', maxAgeDays: null });
    expect(map?.maxAgeDays).toBe(90);
    expect(map?.summary).toEqual({
      pages: 3,
      views: 3,
      covered: 2,
      partial: 0,
      stale: 0,
      'not-scanned': 1,
      neverScanned: 1,
      orphans: 1,
    });
    expect(
      map?.pages.map((p) => [p.url, p.path, p.discoveredBy, p.neverScanned, p.orphan]),
    ).toEqual([
      [home, '/', 'sitemap', false, false],
      [about, '/about', 'sitemap', true, false],
      [old, '/old', 'scan', false, true],
    ]);
    expect(map?.pages[0]).toMatchObject({
      lastScanned: '2027-01-01T10:01:00.000Z',
      views: [
        {
          url: home,
          state: 'default',
          viewport: 'desktop',
          status: 'covered',
          sources: ['cli'],
          optIn: [],
          lastScannedAt: '2027-01-01T10:01:00.000Z',
        },
      ],
      open: { violation: 1, likely: 1, needsReview: 0 },
      notRechecked: 0,
    });
    expect(map?.pages[1]?.lastScanned).toBeUndefined();
    expect(map?.pages[1]?.views.map((v) => v.status)).toEqual(['not-scanned']);
    expect(map?.tree.children.map((c) => c.name)).toEqual(['/', 'about', 'old']);
    expect(map?.tree.totals).toMatchObject({ pages: 3, neverScanned: 1 });
  });

  it('has no orphans while discovery has found no page of the site', () => {
    ingest(at(result([], [{ url: old }]), 1));
    store.addPages([about], 'link');
    expect(store.siteMap(origin, { now: SOON })?.summary.orphans).toBe(0);
    store.addPages([home], 'crawl');
    expect(store.siteMap(origin, { now: SOON })?.summary.orphans).toBe(1);
  });

  it('gives every page each viewport of the site, with default and its own states', () => {
    ingest(
      at(
        result(
          [],
          [
            { url: home, states: ['default', 'menu-open'] },
            { url: home, viewport: 'mobile' },
          ],
        ),
        1,
      ),
    );
    store.addPages([about], 'crawl');
    const views = store
      .siteMap(origin, { now: SOON })
      ?.pages.map((p) => p.views.map((v) => `${v.viewport}/${v.state}/${v.status}`));
    expect(views).toEqual([
      [
        'desktop/default/covered',
        'desktop/menu-open/covered',
        'mobile/default/covered',
        'mobile/menu-open/not-scanned',
      ],
      ['desktop/default/not-scanned', 'mobile/default/not-scanned'],
    ]);
  });

  it('turns stale after the maximum age: the option, else the site setting, else 90 days', () => {
    ingest(at(result([]), 1));
    expect(statusesOf(SOON)).toEqual([['covered']]);
    expect(statusesOf(LATER)).toEqual([['stale']]);
    expect(statusesOf(LATER, 200)).toEqual([['covered']]);

    expect(store.setSiteSettings(origin, { maxAgeDays: 365 })).toBe(true);
    expect(store.listSites()[0]?.maxAgeDays).toBe(365);
    const map = store.siteMap(origin, { now: LATER });
    expect(map?.site.maxAgeDays).toBe(365);
    expect(map?.maxAgeDays).toBe(365);
    expect(statusesOf(LATER)).toEqual([['covered']]);
    expect(statusesOf(LATER, 30)).toEqual([['stale']]);

    expect(store.setSiteSettings(origin, { maxAgeDays: null })).toBe(true);
    expect(store.siteMap(origin, { now: LATER })?.site.maxAgeDays).toBeNull();
    expect(statusesOf(LATER)).toEqual([['stale']]);
  });

  it('is partial when the newest scan could not finish a page view', () => {
    ingest(at(result([]), 1));
    const unfinished = at(result([]), 2);
    ingest(unfinished, {
      pages: [],
      incomplete: [{ url: home, state: 'default', viewport: 'desktop' }],
    });
    expect(statusesOf(SOON)).toEqual([['partial']]);
  });

  it('is partial when only an engine-narrowed scan covered a page view', () => {
    ingest(at(result([]), 1), { narrowed: 'engines' });
    expect(statusesOf(SOON)).toEqual([['partial']]);
    ingest(at(result([]), 2), { narrowed: 'pages' });
    expect(statusesOf(SOON)).toEqual([['covered']]);
  });

  it('counts extension scans for coverage, and report folders without an index entry as partial', () => {
    ingest(at(result([]), 1), { source: 'extension', optIn: ['pdf'] });
    ingest(at(result([], [{ url: about }]), 2), false);
    const map = store.siteMap(origin, { now: SOON });
    expect(map?.pages.map((p) => p.views[0])).toMatchObject([
      { url: home, status: 'covered', sources: ['extension'], optIn: ['pdf'] },
      { url: about, status: 'partial', sources: [], optIn: [] },
    ]);
  });

  it('counts open and not re-checked findings', () => {
    ingest(at(result([a, b]), 1));
    ingest(at(result([b]), 2), { source: 'extension' });
    expect(store.siteMap(origin, { now: SOON })?.pages[0]).toMatchObject({
      open: { violation: 0, likely: 1, needsReview: 0 },
      notRechecked: 1,
    });
  });

  it('is undefined for an unknown site, and checks settings', () => {
    expect(store.siteMap('https://unknown.example', { now: SOON })).toBeUndefined();
    expect(store.setSiteSettings('https://unknown.example', { maxAgeDays: 10 })).toBe(false);
    ingest(result([]));
    for (const maxAgeDays of [0, 3651, 1.5, Number.NaN]) {
      expect(() => store.setSiteSettings(origin, { maxAgeDays })).toThrow(RangeError);
    }
    expect(() => store.setSiteSettings(origin, { displayName: '   ' })).toThrow(RangeError);
    expect(store.setSiteSettings('https://EXAMPLE.com/', { displayName: ' Example shop ' })).toBe(
      true,
    );
    expect(store.listSites()[0]).toMatchObject({ displayName: 'Example shop', maxAgeDays: 90 });
    expect(() => store.siteMap(origin, { now: new Date('nope') })).toThrow(RangeError);
    expect(() => store.siteMap(origin, { now: SOON, maxAgeDays: 0 })).toThrow(RangeError);
  });
});
