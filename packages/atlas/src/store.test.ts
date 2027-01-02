import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ScanResult, Tier } from '@clear-a11y/core';
import { MIGRATIONS } from './migrations.js';
import { parseQuery } from './query.js';
import type { SearchOptions } from './search.js';
import { MAX_ADD_PAGES } from './site-map.js';
import { openAtlasStore, type ActorInput, type AtlasStore } from './store.js';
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

describe('Atlas search', () => {
  const origin = 'https://example.com';
  const home = 'https://example.com/';
  const shoes = 'https://example.com/shop/shoes';
  const about = 'https://example.com/about';
  // Scans finish on 2027-01-01. A day later they are recent; by June they are over 90 days old.
  const NOW = new Date('2027-01-02T00:00:00.000Z');
  const LATER = new Date('2027-06-01T00:00:00.000Z');
  const onShoes = { url: shoes, state: 'default', viewport: 'desktop' };
  const kb = finding({
    id: 'k',
    ruleId: 'keyboard/focus-order-backward',
    wcag: ['2.4.3'],
    tier: 'likely',
    message: 'Focus jumps backward.',
    page: onShoes,
    target: { selector: '#buy', name: 'Buy now', role: 'button' },
  });
  const ct = finding({
    id: 'c',
    ruleId: 'visual/contrast',
    wcag: ['1.4.3'],
    message: 'Text contrast is too low.',
  });
  const q = finding({
    id: 'q',
    ruleId: 'at/heading-order',
    wcag: ['1.3.1'],
    tier: 'needs-review',
    message: 'Is this heading level right?',
  });
  const both = [{ url: home }, { url: shoes }];
  const heron: ActorInput = {
    id: 'c1',
    kind: 'client',
    clientType: 'cli',
    displayName: 'Swift Heron',
  };
  const otter: ActorInput = {
    id: 'c2',
    kind: 'client',
    clientType: 'mcp',
    displayName: 'Calm Otter',
  };

  const send = (r: ScanResult, actor?: ActorInput) =>
    store.ingest({
      reportJson: JSON.stringify(r),
      entry: entry(r),
      receivedAt: r.finishedAt,
      ...(actor ? { actor } : {}),
    });
  /** a, c and q on the home page, k on the shoes page, all from Swift Heron at 10:01. */
  const seed = () => send(at(result([a, ct, q, kb], both), 1), heron);
  const search = (query: string, options: Partial<SearchOptions> = {}) =>
    store.search(query, { now: NOW, ...options });
  const ids = (query: string, options: Partial<SearchOptions> = {}) =>
    search(query, options).findings.items.map((f) => f.findingId);
  const urls = (query: string, options: Partial<SearchOptions> = {}) =>
    search(query, options).pages.items.map((p) => p.url);

  it('finds findings by rule word, rule prefix, WCAG number, message, name, role and URL path', () => {
    seed();
    expect(ids('')).toEqual(['a', 'c', 'k', 'q']);
    expect(ids('focus')).toEqual(['k']);
    expect(ids('focus-order')).toEqual(['k']);
    expect(ids('keyboard/focus')).toEqual(['k']);
    expect(ids('foc')).toEqual(['k']);
    expect(ids('1.4.3')).toEqual(['c']);
    expect(ids('contrast')).toEqual(['c']);
    expect(ids('alternative')).toEqual(['a']);
    expect(ids('Buy')).toEqual(['k']);
    expect(ids('button')).toEqual(['k']);
    expect(ids('shop')).toEqual(['k']);
    expect(ids('"text contrast"')).toEqual(['c']);
    expect(ids('focus contrast')).toEqual([]);
    expect(urls('shoes')).toEqual([shoes]);
    expect(urls('shop/sho')).toEqual([shoes]);
  });

  it('returns finding and page details', () => {
    seed();
    const found = search('focus');
    expect(found.findings).toEqual({
      total: 1,
      items: [
        {
          url: shoes,
          site: origin,
          viewport: 'desktop',
          state: 'default',
          findingId: 'k',
          ruleId: 'keyboard/focus-order-backward',
          tier: 'likely',
          wcag: ['2.4.3'],
          status: 'open',
          message: 'Focus jumps backward.',
          selector: '#buy',
          lastSeenAt: '2027-01-01T10:01:00.000Z',
        },
      ],
    });
    expect(search('').pages.items[0]).toEqual({
      url: home,
      site: origin,
      lastScanned: '2027-01-01T10:01:00.000Z',
      neverScanned: false,
      open: { violation: 2, likely: 0, needsReview: 1 },
      notRechecked: 0,
    });
    expect(found.query.text).toEqual(['focus']);
    expect(found.warnings).toEqual([]);
  });

  it('filters by tier, WCAG criterion, rule and site, ANDing keys and ORing values', () => {
    seed();
    expect(ids('tier:violation')).toEqual(['a', 'c']);
    expect(ids('tier:likely tier:needs-review')).toEqual(['k', 'q']);
    expect(ids('wcag:1.4.3')).toEqual(['c']);
    expect(ids('wcag:1.4.3 wcag:2.4.3')).toEqual(['c', 'k']);
    expect(ids('rule:keyboard/')).toEqual(['k']);
    expect(ids('rule:keyboard*')).toEqual(['k']);
    expect(ids('rule:visual/contrast')).toEqual(['c']);
    expect(ids('rule:visual')).toEqual([]);
    expect(ids('tier:violation contrast')).toEqual(['c']);
    expect(ids('tier:violation wcag:2.4.3')).toEqual([]);
    expect(ids('site:example.com')).toEqual(['a', 'c', 'k', 'q']);
    expect(ids('site:https://example.com')).toHaveLength(4);
    expect(ids('site:http://example.com')).toEqual([]);
    expect(ids('site:other.example')).toEqual([]);
    expect(urls('tier:violation')).toEqual([home]);
    expect(urls('rule:keyboard/')).toEqual([shoes]);
    expect(urls('wcag:1.3.1 wcag:2.4.3')).toEqual([home, shoes]);
    expect(urls('site:other.example')).toEqual([]);
  });

  it('leaves fixed findings out unless status:fixed asks for them', () => {
    seed();
    const second = send(at(result([a, q, kb], both), 2));
    expect(ids('')).toEqual(['a', 'k', 'q']);
    expect(ids('contrast')).toEqual([]);
    expect(ids('status:fixed')).toEqual(['c']);
    expect(ids('contrast status:fixed')).toEqual(['c']);
    expect(ids('status:fixed status:open')).toEqual(['a', 'c', 'k', 'q']);
    expect(search('status:fixed').findings.items[0]).toMatchObject({
      status: 'fixed',
      fixedInScan: second.scanId,
    });
    expect(urls('status:fixed')).toEqual([home]);
    expect(urls('status:fixed rule:keyboard/')).toEqual([]);
  });

  it('keeps the index right after a scan is deleted', () => {
    seed();
    const second = send(at(result([a, q, kb], both), 2));
    expect(ids('contrast')).toEqual([]);
    expect(store.deleteScan(second.scanId)).toBe(true);
    expect(ids('contrast')).toEqual(['c']);
    expect(ids('status:fixed')).toEqual([]);
    expect(ids('focus')).toEqual(['k']);
  });

  it('finds never-scanned pages, and only pages', () => {
    seed();
    store.addPages([about], 'sitemap');
    const never = search('status:never-scanned');
    expect(never.findings).toEqual({ total: 0, items: [] });
    expect(never.pages.items).toEqual([
      {
        url: about,
        site: origin,
        neverScanned: true,
        open: { violation: 0, likely: 0, needsReview: 0 },
        notRechecked: 0,
      },
    ]);
    expect(urls('')).toEqual([home, about, shoes]);
    expect(urls('about')).toEqual([about]);
    expect(urls('status:never-scanned tier:violation')).toEqual([]);
    expect(urls('status:never-scanned status:open')).toEqual([home, about, shoes]);
    expect(ids('status:never-scanned status:open')).toEqual(['a', 'c', 'k', 'q']);
  });

  it('measures scanned:>Nd and scanned:<Nd from now, never matching unscanned pages', () => {
    seed();
    store.addPages([about], 'sitemap');
    expect(urls('scanned:>90d')).toEqual([]);
    expect(urls('scanned:>90d', { now: LATER })).toEqual([home, shoes]);
    expect(urls('scanned:<7d')).toEqual([home, shoes]);
    expect(urls('scanned:<7d', { now: LATER })).toEqual([]);
    expect(ids('scanned:>90d', { now: LATER })).toEqual(['a', 'c', 'k', 'q']);
    expect(ids('scanned:>90d')).toEqual([]);
    expect(urls('scanned:>90d scanned:<7d')).toEqual([home, shoes]);
  });

  it("filters by client: a page any of the client's scans looked at, a finding it last saw", () => {
    seed();
    send(at(result([kb], [{ url: shoes }]), 2), otter);
    expect(ids('client:c1')).toEqual(['a', 'c', 'q']);
    expect(ids('client:"calm otter"')).toEqual(['k']);
    expect(ids('client:c1 client:c2')).toEqual(['a', 'c', 'k', 'q']);
    expect(ids('client:nobody')).toEqual([]);
    expect(urls('client:c1')).toEqual([home, shoes]);
    expect(urls('client:c2')).toEqual([shoes]);
    expect(urls('client:"Swift Heron"')).toEqual([home, shoes]);
  });

  it('pages each list and counts every match', () => {
    seed();
    store.addPages([about], 'sitemap');
    const first = search('', { limit: 2 });
    expect(first.findings.total).toBe(4);
    expect(first.findings.items.map((f) => f.findingId)).toEqual(['a', 'c']);
    expect(first.pages.total).toBe(3);
    expect(first.pages.items.map((p) => p.url)).toEqual([home, about]);
    expect(ids('', { limit: 2, offset: 2 })).toEqual(['k', 'q']);
    const past = search('', { offset: 10 });
    expect(past.findings).toEqual({ total: 4, items: [] });
    expect(past.pages).toEqual({ total: 3, items: [] });
    expect(ids('', { limit: 0 })).toEqual(['a']);
    expect(search('', { kind: 'findings' }).pages).toEqual({ total: 0, items: [] });
    expect(search('', { kind: 'pages' }).findings).toEqual({ total: 0, items: [] });
  });

  it('never runs user text as FTS syntax and never throws on it', () => {
    seed();
    for (const text of [
      '"',
      '""',
      '*',
      'NEAR(',
      'NEAR(focus contrast)',
      'focus OR contrast',
      'focus NOT contrast',
      '-',
      '-focus',
      ':',
      'rule_id:focus',
      '{rule_id message}: focus',
      '^focus',
      '"focus',
      'focus"',
      '(',
      ')',
      "'); DROP TABLE page; --",
      '\u0000',
      '"'.repeat(5000),
    ]) {
      expect(() => search(text)).not.toThrow();
    }
    expect(ids('focus OR contrast')).toEqual([]);
    expect(ids('-focus')).toEqual(['k']);
    expect(ids('rule_id:focus')).toEqual([]);
    expect(store.listPages()).toHaveLength(2);
    const dashes = search('- ***');
    expect(dashes.findings.total).toBe(4);
    expect(dashes.warnings).toEqual([
      'Ignored "-": it has no letters or digits to search for.',
      'Ignored "***": it has no letters or digits to search for.',
    ]);
  });

  it('takes a parsed query, re-reading it so only valid filters remain', () => {
    seed();
    expect(
      store
        .search(parseQuery('tier:violation'), { now: NOW })
        .findings.items.map((f) => f.findingId),
    ).toEqual(['a', 'c']);
    const bogus = store.search({ ...parseQuery(''), tiers: ['bogus' as Tier] }, { now: NOW });
    expect(bogus.query.tiers).toEqual([]);
    expect(bogus.query.text).toEqual(['tier:bogus']);
    expect(bogus.warnings[0]).toMatch(/^"tier:bogus"/);
    expect(bogus.findings.total).toBe(0);
  });

  it('checks its options', () => {
    expect(() => store.search('', { now: new Date('nope') })).toThrow(RangeError);
    expect(() => store.search('', { now: NOW, kind: 'rules' as never })).toThrow(RangeError);
  });

  it('gives the same results after rebuilding the index', () => {
    seed();
    send(at(result([a, q, kb], both), 2));
    store.addPages([about], 'sitemap');
    const queries = ['', 'focus', '1.4.3', 'contrast status:fixed', 'shoes', 'about', 'example'];
    const before = queries.map((text) => search(text));
    store.rebuildSearchIndex();
    expect(queries.map((text) => search(text))).toEqual(before);
  });

  it('finds pages by site name, following a rename', () => {
    seed();
    expect(urls('acme')).toEqual([]);
    store.setSiteSettings(origin, { displayName: 'Acme Shop' });
    expect(urls('acme')).toEqual([home, shoes]);
    expect(urls('"acme shop"')).toEqual([home, shoes]);
  });

  it('fills the search index when it migrates a version 2 database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-search-'));
    try {
      const path = join(dir, 'atlas.db');
      const { DatabaseSync } = await import('node:sqlite');
      const old = new DatabaseSync(path);
      old.exec(MIGRATIONS[0] as string);
      old.exec(MIGRATIONS[1] as string);
      old.exec('PRAGMA user_version = 2');
      old.exec(`
        INSERT INTO site (id, origin, display_name, created_at)
          VALUES (1, 'https://example.com', 'example.com', '2027-01-01T10:00:00.000Z');
        INSERT INTO page (id, site_id, url, discovered_by, first_seen, last_scanned)
          VALUES (7, 1, 'https://example.com/shop/shoes', 'scan', '2027-01-01T10:00:00.000Z',
                  '2027-01-01T10:00:00.000Z');
      `);
      old
        .prepare(
          `INSERT INTO finding_status VALUES (7, 'desktop', 'default', 'k', ?, 'likely', '["2.4.3"]',
             'open', 's1', '2027-01-01T10:00:00.000Z', 's1', '2027-01-01T10:00:00.000Z', NULL, ?)`,
        )
        .run(kb.ruleId, JSON.stringify(kb));
      old.close();

      const migrated = await openAtlasStore(path);
      try {
        const found = migrated.search('buy', { now: NOW });
        expect(found.findings.items.map((f) => [f.url, f.findingId])).toEqual([[shoes, 'k']]);
        expect(migrated.search('shoes', { now: NOW }).pages.items.map((p) => p.url)).toEqual([
          shoes,
        ]);
        expect(migrated.listSavedSearches()).toHaveLength(4);
      } finally {
        migrated.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('saved searches', () => {
    it('starts with the four built-ins, in order', () => {
      const list = store.listSavedSearches();
      expect(list.map((s) => [s.name, s.query, s.builtIn])).toEqual([
        ['Has violations', 'tier:violation', true],
        ['Never scanned', 'status:never-scanned', true],
        ['Stale scan', 'scanned:>90d', true],
        ['Open questions', 'tier:needs-review', true],
      ]);
      expect(list[0]?.createdBy).toBeUndefined();
      expect(list[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      seed();
      expect(ids(list[0]?.query ?? '')).toEqual(['a', 'c']);
      expect(ids(list[3]?.query ?? '')).toEqual(['q']);
    });

    it('saves a search in canonical form, and replaces one of the same name', () => {
      const saved = store.saveSearch('  Keyboard work ', 'RULE:keyboard/*   TIER:Likely', 'c1');
      expect(saved).toMatchObject({
        name: 'Keyboard work',
        query: 'tier:likely rule:keyboard/',
        createdBy: 'c1',
        builtIn: false,
      });
      store.saveSearch('alpha', 'focus');
      expect(store.listSavedSearches().map((s) => s.name)).toEqual([
        'Has violations',
        'Never scanned',
        'Stale scan',
        'Open questions',
        'alpha',
        'Keyboard work',
      ]);
      const replaced = store.saveSearch('KEYBOARD WORK', 'tier:violation');
      expect(replaced).toMatchObject({ name: 'KEYBOARD WORK', query: 'tier:violation' });
      expect(replaced.createdBy).toBeUndefined();
      const list = store.listSavedSearches();
      expect(list).toHaveLength(6);
      expect(list.at(-1)).toMatchObject({ name: 'KEYBOARD WORK', query: 'tier:violation' });
    });

    it('protects built-ins and checks names and queries', () => {
      expect(() => store.saveSearch('has violations', 'tier:likely')).toThrow(RangeError);
      expect(() => store.saveSearch('   ', 'tier:likely')).toThrow(RangeError);
      expect(() => store.saveSearch('x'.repeat(101), 'tier:likely')).toThrow(RangeError);
      expect(() => store.saveSearch('Empty', '   ')).toThrow(RangeError);
      expect(store.saveSearch('x'.repeat(100), 'tier:likely').name).toHaveLength(100);
      expect(() => store.deleteSavedSearch('Never scanned')).toThrow(RangeError);
      expect(store.listSavedSearches().filter((s) => s.builtIn)).toHaveLength(4);
    });

    it('deletes a saved search by name', () => {
      store.saveSearch('Mine', 'focus');
      expect(store.deleteSavedSearch(' mine ')).toBe(true);
      expect(store.deleteSavedSearch('Mine')).toBe(false);
      expect(store.listSavedSearches()).toHaveLength(4);
    });
  });
});
