import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ScanResult } from '@clear-a11y/core';
import { SCHEMA_VERSION } from './migrations.js';
import {
  atlasAccess,
  createAtlasRoutes,
  CSV_MAX_ROWS,
  dispatchAtlas,
  isScanId,
  matchAtlasRoute,
  MAX_PARAM_LENGTH,
  MAX_SAVED_SEARCHES,
  parseOrigin,
  queryInt,
  queryString,
  type AtlasResponse,
  type AtlasRoute,
} from './routes.js';
import { openAtlasStore, type AtlasStore } from './store.js';
import { entry, finding, result } from './test/factories.js';

const NOW = new Date('2027-01-02T00:00:00.000Z');
const SITE = 'https://example.com';
const enc = encodeURIComponent;

const a = finding({ id: 'a' });
const b = finding({ id: 'b', ruleId: 'static/label', wcag: ['4.1.2'], tier: 'likely' });

const at = (r: ScanResult, minute: number): ScanResult => ({
  ...r,
  finishedAt: `2027-01-01T10:${String(minute).padStart(2, '0')}:00.000Z`,
});

let store: AtlasStore;
let routes: AtlasRoute[];

beforeEach(async () => {
  store = await openAtlasStore(':memory:');
  routes = createAtlasRoutes(store, { openRead: true });
});
afterEach(() => store.close());

const ingest = (r: ScanResult) =>
  store.ingest({
    reportJson: JSON.stringify(r),
    entry: entry(r),
    receivedAt: r.finishedAt,
  }).scanId;

/** Runs one request through the table, the way the server does. */
function call(
  method: string,
  url: string,
  body?: unknown,
): Promise<AtlasResponse & { body: Record<string, unknown> }> {
  const [path, search = ''] = url.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  return dispatchAtlas(routes, method, path as string, {
    query,
    now: NOW,
    actor: 'admin',
    ...(body !== undefined ? { body } : {}),
  }) as Promise<AtlasResponse & { body: Record<string, unknown> }>;
}

describe('Atlas routes: matching and access', () => {
  it('declares every route once, with its access', () => {
    const keys = routes.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    const admin = routes.filter((r) => r.access === 'admin').map((r) => `${r.method} ${r.path}`);
    expect(admin.sort()).toEqual([
      'DELETE /atlas/saved-searches/:name',
      'DELETE /atlas/scans/:id',
      'PATCH /atlas/sites/:origin',
      'POST /atlas/saved-searches',
      'POST /atlas/sites/:origin/pages',
    ]);
    // Every write is admin.
    expect(routes.filter((r) => r.method !== 'GET').every((r) => r.access === 'admin')).toBe(true);
  });

  it('decodes parameters inside their segment', () => {
    const m = matchAtlasRoute(routes, 'GET', `/atlas/sites/${enc(SITE)}/map`);
    expect(m).toMatchObject({ kind: 'route', params: { origin: SITE } });
    expect(atlasAccess(routes, 'GET', `/atlas/sites/${enc(SITE)}/map`)).toBe('read');
    expect(atlasAccess(routes, 'PATCH', `/atlas/sites/${enc(SITE)}`)).toBe('admin');
    expect(atlasAccess(routes, 'GET', '/atlas/nope')).toBeUndefined();
    // An unencoded origin spans several segments, so it matches nothing.
    expect(matchAtlasRoute(routes, 'GET', `/atlas/sites/${SITE}/map`).kind).toBe('none');
    // A segment that doesn't decode matches nothing.
    expect(matchAtlasRoute(routes, 'GET', '/atlas/scans/%E0%A4%A').kind).toBe('none');
  });

  it('tells a wrong method from an unknown path', async () => {
    const wrong = await call('PUT', '/atlas/sites');
    expect(wrong.status).toBe(405);
    expect(wrong.headers).toEqual({ Allow: 'GET' });
    expect((await call('GET', '/atlas/nothing-here')).status).toBe(404);
    expect((await call('GET', '/atlas')).status).toBe(404);
  });

  it('refuses a very long path without scanning it', () => {
    expect(matchAtlasRoute(routes, 'GET', `/atlas/${'a/'.repeat(50_000)}`).kind).toBe('none');
  });
});

describe('Atlas routes: input checks', () => {
  it('reads whole numbers by hand', () => {
    expect(queryInt({ n: '12' }, 'n', 1, 100)).toBe(12);
    expect(queryInt({}, 'n', 1, 100)).toBeUndefined();
    for (const bad of ['-1', '1.5', '1e3', ' 1', '0x10', '101', '9'.repeat(50)]) {
      expect(() => queryInt({ n: bad }, 'n', 1, 100)).toThrow(/whole number/);
    }
    expect(() => queryInt({ n: ['1', '2'] }, 'n', 1, 100)).toThrow(/once/);
  });

  it('accepts only bare http(s) origins', () => {
    expect(parseOrigin('https://Example.com')).toBe(SITE);
    expect(parseOrigin('https://example.com/')).toBe(SITE);
    for (const bad of ['example.com', 'https://example.com/shop', 'ftp://x.test', 'javascript:1']) {
      expect(() => parseOrigin(bad)).toThrow(/origin/);
    }
  });

  it('refuses very long values quickly', async () => {
    const long = `${'a'.repeat(MAX_PARAM_LENGTH)}!`;
    expect(() => queryString({ q: long }, 'q')).toThrow(/longer than/);
    expect((await call('GET', `/atlas/search?q=${long}`)).status).toBe(400);
    expect(() => parseOrigin(`https://${'a.'.repeat(5000)}test/${'/'.repeat(5000)}`)).toThrow(
      /origin/,
    );
  });

  it('knows scan ids', () => {
    expect(isScanId('a'.repeat(64))).toBe(true);
    expect(isScanId('A'.repeat(64))).toBe(false);
    expect(isScanId('a'.repeat(63))).toBe(false);
  });
});

describe('Atlas routes: handlers', () => {
  it('serves info, sites and pages', async () => {
    ingest(result([a, b]));
    expect((await call('GET', '/atlas/info')).body).toEqual({
      openRead: true,
      schemaVersion: SCHEMA_VERSION,
    });
    const closed = createAtlasRoutes(store);
    const info = await dispatchAtlas(closed, 'GET', '/atlas/info', { query: {}, now: NOW });
    expect(info.body).toMatchObject({ openRead: false });

    const sites = await call('GET', '/atlas/sites');
    expect(sites.status).toBe(200);
    expect(sites.body).toMatchObject({ total: 1, limit: 100, offset: 0 });
    expect(sites.body['sites']).toEqual([
      { origin: SITE, displayName: 'example.com', pages: 1, maxAgeDays: 90 },
    ]);

    const pages = await call('GET', `/atlas/pages?site=${enc(SITE)}`);
    expect(pages.body).toMatchObject({ total: 1, pages: [{ url: 'https://example.com/' }] });
    expect((await call('GET', '/atlas/pages?site=nope')).status).toBe(400);
    expect((await call('GET', '/atlas/pages?limit=0')).status).toBe(400);
    expect((await call('GET', '/atlas/pages?limit=1001')).status).toBe(400);
  });

  it('serves the site map, and changes site settings', async () => {
    ingest(result([a]));
    const map = await call('GET', `/atlas/sites/${enc(SITE)}/map?maxAgeDays=30`);
    expect(map.status).toBe(200);
    expect(map.body).toMatchObject({ maxAgeDays: 30, site: { origin: SITE } });
    expect((await call('GET', `/atlas/sites/${enc('https://other.test')}/map`)).status).toBe(404);
    expect((await call('GET', `/atlas/sites/${enc(SITE)}/map?maxAgeDays=0`)).status).toBe(400);
    expect((await call('GET', `/atlas/sites/${enc('not a url')}/map`)).status).toBe(400);

    const patched = await call('PATCH', `/atlas/sites/${enc(SITE)}`, {
      displayName: 'Example',
      maxAgeDays: 30,
    });
    expect(patched.status).toBe(200);
    expect(patched.body['site']).toMatchObject({ displayName: 'Example', maxAgeDays: 30 });
    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, { maxAgeDays: null })).status).toBe(
      200,
    );
    expect(store.listSites()[0]?.maxAgeDays).toBe(90);

    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, {})).status).toBe(400);
    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, { color: 'red' })).status).toBe(400);
    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, { maxAgeDays: 0 })).status).toBe(400);
    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, { maxAgeDays: '9' })).status).toBe(
      400,
    );
    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, { displayName: ' ' })).status).toBe(
      400,
    );
    expect((await call('PATCH', `/atlas/sites/${enc(SITE)}`, [1])).status).toBe(400);
    expect(
      (await call('PATCH', `/atlas/sites/${enc('https://other.test')}`, { displayName: 'x' }))
        .status,
    ).toBe(404);
  });

  it('adds pages only on the site in the path', async () => {
    ingest(result([a]));
    const added = await call('POST', `/atlas/sites/${enc(SITE)}/pages`, {
      urls: [`${SITE}/about`, `${SITE}/contact?utm_source=x`],
      discoveredBy: 'sitemap',
    });
    expect(added).toMatchObject({ status: 200, body: { added: 2, skipped: 0 } });
    expect(store.listPages(SITE).map((p) => p.url)).toContain('https://example.com/contact');

    const foreign = await call('POST', `/atlas/sites/${enc(SITE)}/pages`, {
      urls: [`${SITE}/ok`, 'https://evil.test/x'],
      discoveredBy: 'crawl',
    });
    expect(foreign.status).toBe(400);
    expect(foreign.body['message']).toMatch(/1 of the URLs is not on https:\/\/example\.com/);
    expect(foreign.body['message']).not.toContain('evil.test');
    expect(store.listPages(SITE).map((p) => p.url)).not.toContain('https://example.com/ok');

    const bad = [
      { urls: [], discoveredBy: 'sitemap' },
      { urls: 'https://example.com/', discoveredBy: 'sitemap' },
      { urls: [`${SITE}/x`], discoveredBy: 'scan' },
      { urls: [`${SITE}/x`] },
      { urls: [42], discoveredBy: 'link' },
    ];
    for (const body of bad) {
      expect((await call('POST', `/atlas/sites/${enc(SITE)}/pages`, body)).status).toBe(400);
    }
    const unknown = await call('POST', `/atlas/sites/${enc('https://new.test')}/pages`, {
      urls: ['https://new.test/a'],
      discoveredBy: 'link',
    });
    expect(unknown.status).toBe(404);
  });

  it('serves page history', async () => {
    const first = ingest(at(result([a, b]), 1));
    const second = ingest(at(result([a]), 2));
    const history = await call('GET', `/atlas/pages/history?url=${enc(`${SITE}/#top`)}`);
    expect(history.status).toBe(200);
    expect(history.body['url']).toBe('https://example.com/');
    expect((history.body['versions'] as { scanId: string }[]).map((v) => v.scanId)).toEqual([
      second,
      first,
    ]);
    const one = await call('GET', `/atlas/pages/history?url=${enc(SITE)}&limit=1&offset=1`);
    expect((one.body['versions'] as unknown[]).length).toBe(1);
    expect((await call('GET', '/atlas/pages/history')).status).toBe(400);
    expect(
      (await call('GET', `/atlas/pages/history?url=${enc('https://nope.test/')}`)).status,
    ).toBe(404);
    // A page only discovery knows has an empty history, not a 404.
    store.addPages([`${SITE}/listed`], 'sitemap');
    const listed = await call('GET', `/atlas/pages/history?url=${enc(`${SITE}/listed`)}`);
    expect(listed).toMatchObject({ status: 200, body: { versions: [] } });
  });

  it('pages finding statuses and checks their filters', async () => {
    ingest(at(result([a, b]), 1));
    ingest(at(result([a]), 2));
    const all = await call('GET', '/atlas/findings');
    expect(all.body).toMatchObject({ total: 2 });
    const fixed = await call('GET', `/atlas/findings?status=fixed&site=${enc(SITE)}`);
    expect((fixed.body['findings'] as { findingId: string }[]).map((f) => f.findingId)).toEqual([
      'b',
    ]);
    const byUrl = await call(
      'GET',
      `/atlas/findings?url=${enc(`${SITE}/?utm_source=x`)}&tier=violation`,
    );
    expect(byUrl.body).toMatchObject({ total: 1 });
    const paged = await call('GET', '/atlas/findings?limit=1&offset=1');
    expect(paged.body).toMatchObject({ total: 2, limit: 1, offset: 1 });
    expect((paged.body['findings'] as unknown[]).length).toBe(1);
    expect((await call('GET', '/atlas/findings?status=gone')).status).toBe(400);
    expect((await call('GET', '/atlas/findings?tier=serious')).status).toBe(400);
  });

  it('lists, shows, compares and deletes scans', async () => {
    const first = ingest(at(result([a, b]), 1));
    const second = ingest(at(result([a]), 2));
    const list = await call('GET', '/atlas/scans?limit=1');
    expect((list.body['scans'] as { id: string }[]).map((s) => s.id)).toEqual([second]);
    expect((await call('GET', '/atlas/scans?actor=nobody')).body['scans']).toEqual([]);

    expect((await call('GET', `/atlas/scans/${first}`)).body).toMatchObject({ id: first });
    expect((await call('GET', `/atlas/scans/${'0'.repeat(64)}`)).status).toBe(404);
    expect((await call('GET', '/atlas/scans/not-an-id')).status).toBe(404);

    const findings = await call('GET', `/atlas/scans/${first}/findings?url=${enc(SITE)}`);
    expect(findings.body).toMatchObject({ total: 2 });
    expect((await call('GET', `/atlas/scans/${'0'.repeat(64)}/findings`)).status).toBe(404);

    const diff = await call('GET', `/atlas/compare?baseline=${first}&current=${second}`);
    expect(diff.status).toBe(200);
    expect(diff.body['summary']).toBeDefined();
    expect((await call('GET', `/atlas/compare?baseline=${first}`)).status).toBe(400);
    expect((await call('GET', `/atlas/compare?baseline=${first}&current=xyz`)).status).toBe(400);
    expect(
      (await call('GET', `/atlas/compare?baseline=${first}&current=${'0'.repeat(64)}`)).status,
    ).toBe(404);

    expect((await call('DELETE', `/atlas/scans/${first}`)).body).toEqual({ deleted: true });
    expect((await call('DELETE', `/atlas/scans/${first}`)).status).toBe(404);
  });

  it('searches, and exports CSV', async () => {
    ingest(result([a, b]));
    const found = await call('GET', '/atlas/search?q=tier:violation&kind=findings');
    expect(found.status).toBe(200);
    expect(found.body['findings']).toMatchObject({ total: 1 });
    expect((await call('GET', '/atlas/search?kind=everything')).status).toBe(400);

    const csv = await call('GET', '/atlas/search.csv?q=tier:violation');
    expect(csv.status).toBe(200);
    expect(csv.contentType).toBe('text/csv; charset=utf-8');
    expect(csv.headers).toMatchObject({
      'Content-Disposition': 'attachment; filename="atlas-findings.csv"',
      'X-Atlas-Total': '1',
    });
    expect(csv.headers?.['X-Atlas-Truncated']).toBeUndefined();
    const text = csv.body as unknown as string;
    expect(text.split('\r\n')[0]).toMatch(/^URL,Site,Viewport/);
    expect(text.split('\r\n').filter(Boolean)).toHaveLength(2);

    const pagesCsv = await call('GET', '/atlas/search.csv?kind=pages');
    expect(pagesCsv.headers?.['Content-Disposition']).toContain('atlas-pages.csv');
    expect((await call('GET', '/atlas/search.csv?kind=all')).status).toBe(400);
  });

  it('caps the CSV export and says so', async () => {
    const urls = Array.from({ length: CSV_MAX_ROWS + 5 }, (_, i) => `${SITE}/p${i}`);
    store.addPages(urls, 'sitemap');
    const csv = await call('GET', '/atlas/search.csv?kind=pages');
    expect(csv.headers).toMatchObject({
      'X-Atlas-Total': String(CSV_MAX_ROWS + 5),
      'X-Atlas-Truncated': `first ${CSV_MAX_ROWS} of ${CSV_MAX_ROWS + 5} rows`,
    });
    expect((csv.body as unknown as string).split('\r\n').filter(Boolean)).toHaveLength(
      CSV_MAX_ROWS + 1,
    );
  });

  it('keeps saved searches', async () => {
    const listed = await call('GET', '/atlas/saved-searches');
    const builtIns = (listed.body['savedSearches'] as unknown[]).length;
    expect(builtIns).toBeGreaterThan(0);

    const made = await call('POST', '/atlas/saved-searches', {
      name: 'Contrast',
      query: 'wcag:1.4.3',
    });
    expect(made).toMatchObject({
      status: 201,
      body: { name: 'Contrast', query: 'wcag:1.4.3', createdBy: 'admin', builtIn: false },
    });
    const again = await call('POST', '/atlas/saved-searches', {
      name: 'contrast',
      query: 'wcag:1.4.11',
    });
    expect(again.status).toBe(200);

    expect((await call('POST', '/atlas/saved-searches', { name: 'x' })).status).toBe(400);
    expect((await call('POST', '/atlas/saved-searches', { name: 'x', query: '' })).status).toBe(
      400,
    );
    expect(
      (
        await call('POST', '/atlas/saved-searches', {
          name: 'Has violations',
          query: 'tier:likely',
        })
      ).status,
    ).toBe(400);
    expect(
      (await call('POST', '/atlas/saved-searches', { name: 'x', query: 'a', extra: 1 })).status,
    ).toBe(400);

    expect((await call('DELETE', `/atlas/saved-searches/${enc('contrast')}`)).status).toBe(200);
    expect((await call('DELETE', '/atlas/saved-searches/contrast')).status).toBe(404);
    expect((await call('DELETE', `/atlas/saved-searches/${enc('Has violations')}`)).status).toBe(
      400,
    );
  });

  it('bounds the number of saved searches', async () => {
    const builtIns = store.listSavedSearches().length;
    for (let i = 0; i < MAX_SAVED_SEARCHES - builtIns; i++)
      store.saveSearch(`s${i}`, 'tier:likely');
    const refused = await call('POST', '/atlas/saved-searches', { name: 'one more', query: 'a' });
    expect(refused.status).toBe(400);
    // Replacing one that exists is still allowed.
    const replaced = await call('POST', '/atlas/saved-searches', { name: 's0', query: 'b' });
    expect(replaced.status).toBe(200);
  });

  it('turns unexpected errors into throws, not 400s', async () => {
    const broken = createAtlasRoutes({
      ...store,
      listSites: () => {
        throw new Error('disk on fire');
      },
    } as AtlasStore);
    await expect(
      dispatchAtlas(broken, 'GET', '/atlas/sites', { query: {}, now: NOW }),
    ).rejects.toThrow('disk on fire');
  });
});
