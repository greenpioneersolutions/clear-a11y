import { TIERS, type Tier } from '@clear-a11y/core';
import { MAX_SITE_MAX_AGE_DAYS, MIN_SITE_MAX_AGE_DAYS } from './coverage.js';
import { findingHitsToCsv, pageHitsToCsv } from './csv.js';
import { FINDING_STATUSES, type FindingStatus } from './lifecycle.js';
import { SCHEMA_VERSION } from './migrations.js';
import { InvalidScanError } from './prepare.js';
import { MAX_QUERY_LENGTH } from './query.js';
import { SEARCH_KINDS, type FindingHit, type PageHit, type SearchKind } from './search.js';
import { ADD_PAGES_SOURCES, MAX_ADD_PAGES, type AddPagesSource } from './site-map.js';
import { DEFAULT_LIMIT, MAX_LIMIT, type AtlasStore, type SiteSettings } from './store.js';
import { normalizeUrl } from './url.js';

/**
 * The Atlas HTTP routes (RFC 0003, "Server and access"), without any HTTP framework: each handler
 * takes plain inputs (path parameters, the query object, the parsed JSON body, the time) and
 * returns a status and a body. The server mounts the table under `/atlas` and applies the access
 * rules each route declares. Every input is untrusted: it is checked here, by hand, before it
 * reaches the store, and every list a route returns is bounded.
 */

/** `read`: may be opened without the token when `ATLAS_OPEN_READ` is on. `admin`: always the token. */
export type AtlasAccess = 'read' | 'admin';
export type AtlasMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface AtlasRequest {
  /** Path parameters, already decoded (`matchAtlasRoute`). */
  params: Readonly<Record<string, string>>;
  /** The query object as the framework parsed it. Only single string values are accepted. */
  query: Readonly<Record<string, unknown>>;
  /** The parsed JSON body, for POST and PATCH. */
  body?: unknown;
  /** The server clock. */
  now: Date;
  /** Who is asking, recorded on writes (`createdBy`). */
  actor?: string;
}

export interface AtlasResponse {
  status: number;
  /** JSON, or the text of a `contentType` response. Errors are `{ message }`. */
  body: unknown;
  /** Set for non-JSON responses (CSV). */
  contentType?: string;
  headers?: Record<string, string>;
}

export interface AtlasRoute {
  method: AtlasMethod;
  /** Pattern with `:name` segments, such as `/atlas/scans/:id`. */
  path: string;
  access: AtlasAccess;
  handle(request: AtlasRequest): AtlasResponse | Promise<AtlasResponse>;
}

export interface AtlasRoutesOptions {
  /** Whether `ATLAS_OPEN_READ` is on, for `GET /atlas/info` (the UI's banner). Default false. */
  openRead?: boolean;
}

/** The most rows `GET /atlas/search.csv` writes; beyond it the response says it was cut. */
export const CSV_MAX_ROWS = 10_000;
/** The most saved searches Atlas keeps, built-ins included. */
export const MAX_SAVED_SEARCHES = 500;
/** The longest single query-string value or path parameter accepted. */
export const MAX_PARAM_LENGTH = 4096;
/** The largest `offset` accepted. */
export const MAX_OFFSET = 1_000_000_000;

/** A request the route refuses with 400. */
export class AtlasInputError extends Error {
  override name = 'AtlasInputError';
}

const ok = (body: unknown, status = 200): AtlasResponse => ({ status, body });
const fail = (status: number, message: string): AtlasResponse => ({ status, body: { message } });
const notFound = (what: string): AtlasResponse => fail(404, `No such ${what}.`);

// ---------------------------------------------------------------------------------------------
// Input checks. Written without regexes on request text, so no input can make them backtrack.
// ---------------------------------------------------------------------------------------------

/** One query value: a string, or undefined when absent. Arrays and objects are refused. */
export function queryString(
  query: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(query, name)) return undefined;
  const value = query[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new AtlasInputError(`Give "${name}" once, as text.`);
  if (value.length > MAX_PARAM_LENGTH) {
    throw new AtlasInputError(`"${name}" is longer than ${MAX_PARAM_LENGTH} characters.`);
  }
  return value;
}

/** Digits only, at most 10 of them (no sign, decimal point or exponent). */
function isDigits(value: string): boolean {
  if (value.length === 0 || value.length > 10) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

/** A whole-number query value between `min` and `max`, or undefined when absent. */
export function queryInt(
  query: Readonly<Record<string, unknown>>,
  name: string,
  min: number,
  max: number,
): number | undefined {
  const raw = queryString(query, name);
  if (raw === undefined || raw === '') return undefined;
  const n = isDigits(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new AtlasInputError(`"${name}" must be a whole number from ${min} to ${max}.`);
  }
  return n;
}

function queryEnum<T extends string>(
  query: Readonly<Record<string, unknown>>,
  name: string,
  allowed: readonly T[],
): T | undefined {
  const raw = queryString(query, name);
  if (raw === undefined || raw === '') return undefined;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new AtlasInputError(`"${name}" must be one of ${allowed.join(', ')}.`);
  }
  return raw as T;
}

function paging(query: Readonly<Record<string, unknown>>): { limit: number; offset: number } {
  return {
    limit: queryInt(query, 'limit', 1, MAX_LIMIT) ?? DEFAULT_LIMIT,
    offset: queryInt(query, 'offset', 0, MAX_OFFSET) ?? 0,
  };
}

/** A page of an in-memory list, with its total. */
function page<T>(all: readonly T[], p: { limit: number; offset: number }) {
  return {
    total: all.length,
    limit: p.limit,
    offset: p.offset,
    items: all.slice(p.offset, p.offset + p.limit),
  };
}

/** Scan ids are the SHA-256 of `report.json`: 64 lowercase hex digits. */
export function isScanId(value: string): boolean {
  if (value.length !== 64) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) return false;
  }
  return true;
}

/**
 * A site origin from a path or query parameter: an http(s) origin such as `https://example.com`
 * (a trailing `/` is allowed), returned as stored. Anything with a path, query, fragment or user
 * name is refused.
 */
export function parseOrigin(value: string, name = 'site'): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AtlasInputError(`"${name}" must be a site origin such as https://example.com.`);
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    (value !== url.origin && value !== `${url.origin}/`)
  ) {
    throw new AtlasInputError(`"${name}" must be a site origin such as https://example.com.`);
  }
  return url.origin;
}

/** A page URL from the query, normalized the way Atlas stores it. */
function pageUrl(value: string): string {
  if (value.trim() === '') throw new AtlasInputError('"url" must not be empty.');
  return normalizeUrl(value).url;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The JSON body as an object with only `allowed` keys. */
function bodyObject(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!isPlainObject(body)) throw new AtlasInputError('Send a JSON object as the request body.');
  // Requests never see their own values echoed back, only the names Atlas accepts.
  if (Object.keys(body).some((k) => !allowed.includes(k))) {
    throw new AtlasInputError(`Unknown field in the body. Allowed: ${allowed.join(', ')}.`);
  }
  return body;
}

// ---------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------

/** Builds the Atlas route table over one store. The server and the tests share it. */
export function createAtlasRoutes(
  store: AtlasStore,
  options: AtlasRoutesOptions = {},
): AtlasRoute[] {
  const openRead = options.openRead === true;

  const siteExists = (origin: string): boolean =>
    store.listSites().some((s) => s.origin === origin);

  const routes: AtlasRoute[] = [
    {
      method: 'GET',
      path: '/atlas/info',
      access: 'read',
      handle: () => ok({ openRead, schemaVersion: SCHEMA_VERSION }),
    },
    {
      method: 'GET',
      path: '/atlas/sites',
      access: 'read',
      handle: ({ query }) => {
        const { items, ...rest } = page(store.listSites(), paging(query));
        return ok({ ...rest, sites: items });
      },
    },
    {
      method: 'GET',
      path: '/atlas/sites/:origin/map',
      access: 'read',
      handle: ({ params, query, now }) => {
        const origin = parseOrigin(params['origin'] ?? '', 'origin');
        const maxAgeDays = queryInt(
          query,
          'maxAgeDays',
          MIN_SITE_MAX_AGE_DAYS,
          MAX_SITE_MAX_AGE_DAYS,
        );
        const map = store.siteMap(origin, {
          now,
          ...(maxAgeDays !== undefined ? { maxAgeDays } : {}),
        });
        return map ? ok(map) : notFound('site');
      },
    },
    {
      method: 'PATCH',
      path: '/atlas/sites/:origin',
      access: 'admin',
      handle: ({ params, body }) => {
        const origin = parseOrigin(params['origin'] ?? '', 'origin');
        const b = bodyObject(body, ['displayName', 'maxAgeDays']);
        const settings: SiteSettings = {};
        if (b['displayName'] !== undefined) {
          if (typeof b['displayName'] !== 'string') {
            throw new AtlasInputError('"displayName" must be text.');
          }
          settings.displayName = b['displayName'];
        }
        if (b['maxAgeDays'] !== undefined) {
          const v = b['maxAgeDays'];
          if (v !== null && typeof v !== 'number') {
            throw new AtlasInputError(
              '"maxAgeDays" must be a whole number of days, or null for the default.',
            );
          }
          settings.maxAgeDays = v;
        }
        if (settings.displayName === undefined && settings.maxAgeDays === undefined) {
          throw new AtlasInputError('Nothing to change: send "displayName", "maxAgeDays" or both.');
        }
        if (!store.setSiteSettings(origin, settings)) return notFound('site');
        return ok({ site: store.listSites().find((s) => s.origin === origin) });
      },
    },
    {
      method: 'POST',
      path: '/atlas/sites/:origin/pages',
      access: 'admin',
      handle: ({ params, body }) => {
        const origin = parseOrigin(params['origin'] ?? '', 'origin');
        const b = bodyObject(body, ['urls', 'discoveredBy']);
        const urls = b['urls'];
        if (!Array.isArray(urls) || urls.length === 0) {
          throw new AtlasInputError('"urls" must be a non-empty list of page URLs.');
        }
        if (urls.length > MAX_ADD_PAGES) {
          throw new AtlasInputError(`"urls" takes at most ${MAX_ADD_PAGES} URLs per request.`);
        }
        const discoveredBy = b['discoveredBy'];
        if (
          typeof discoveredBy !== 'string' ||
          !(ADD_PAGES_SOURCES as readonly string[]).includes(discoveredBy)
        ) {
          throw new AtlasInputError(
            `"discoveredBy" must be one of ${ADD_PAGES_SOURCES.join(', ')}.`,
          );
        }
        let foreign = 0;
        for (const u of urls) {
          if (typeof u !== 'string' || u.length > MAX_PARAM_LENGTH) {
            throw new AtlasInputError(
              `Every entry of "urls" must be a URL of at most ${MAX_PARAM_LENGTH} characters.`,
            );
          }
          if (normalizeUrl(u).site !== origin) foreign++;
        }
        if (foreign > 0) {
          throw new AtlasInputError(
            `${foreign} of the URLs ${foreign > 1 ? 'are' : 'is'} not on ${origin}. Add pages only to their own site.`,
          );
        }
        if (!siteExists(origin)) return notFound('site');
        return ok(store.addPages(urls as string[], discoveredBy as AddPagesSource));
      },
    },
    {
      method: 'GET',
      path: '/atlas/pages',
      access: 'read',
      handle: ({ query }) => {
        const siteParam = queryString(query, 'site');
        const site = siteParam ? parseOrigin(siteParam) : undefined;
        const { items, ...rest } = page(store.listPages(site), paging(query));
        return ok({ ...rest, pages: items });
      },
    },
    {
      method: 'GET',
      path: '/atlas/pages/history',
      access: 'read',
      handle: ({ query }) => {
        const raw = queryString(query, 'url');
        if (raw === undefined) throw new AtlasInputError('"url" is required.');
        const url = pageUrl(raw);
        const viewport = queryString(query, 'viewport') || undefined;
        const p = paging(query);
        const versions = store.pageHistory(url, {
          ...(viewport !== undefined ? { viewport } : {}),
          limit: p.limit,
          offset: p.offset,
        });
        if (versions.length === 0 && p.offset === 0) {
          // An empty history is either an unknown page or a page only discovery knows.
          const known = store.listPages(normalizeUrl(url).site).some((pg) => pg.url === url);
          if (!known) return notFound('page');
        }
        return ok({ url, limit: p.limit, offset: p.offset, versions });
      },
    },
    {
      method: 'GET',
      path: '/atlas/findings',
      access: 'read',
      handle: ({ query }) => {
        const rawUrl = queryString(query, 'url');
        const rawSite = queryString(query, 'site');
        const status = queryEnum<FindingStatus>(query, 'status', FINDING_STATUSES);
        const tier = queryEnum<Tier>(query, 'tier', TIERS);
        const p = paging(query);
        const all = store.findingStatuses({
          ...(rawUrl ? { url: pageUrl(rawUrl) } : {}),
          ...(rawSite ? { site: parseOrigin(rawSite) } : {}),
          ...(status ? { status } : {}),
          ...(tier ? { tier } : {}),
        });
        const { items, ...rest } = page(all, p);
        return ok({ ...rest, findings: items });
      },
    },
    {
      method: 'GET',
      path: '/atlas/scans',
      access: 'read',
      handle: ({ query }) => {
        const p = paging(query);
        const actor = queryString(query, 'actor') || undefined;
        if (actor !== undefined && actor.length > 200) {
          throw new AtlasInputError('"actor" is longer than 200 characters.');
        }
        const scans = store.listScans({ ...p, ...(actor !== undefined ? { actorId: actor } : {}) });
        return ok({ limit: p.limit, offset: p.offset, scans });
      },
    },
    {
      method: 'GET',
      path: '/atlas/scans/:id',
      access: 'read',
      handle: ({ params }) => {
        const id = params['id'] ?? '';
        const scan = isScanId(id) ? store.getScan(id) : undefined;
        return scan ? ok(scan) : notFound('scan');
      },
    },
    {
      method: 'GET',
      path: '/atlas/scans/:id/findings',
      access: 'read',
      handle: ({ params, query }) => {
        const id = params['id'] ?? '';
        const rawUrl = queryString(query, 'url');
        const viewport = queryString(query, 'viewport') || undefined;
        const p = paging(query);
        if (!isScanId(id)) return notFound('scan');
        const findings = store.scanFindings(id, {
          ...(rawUrl ? { url: rawUrl } : {}),
          ...(viewport !== undefined ? { viewport } : {}),
        });
        if (!findings) return notFound('scan');
        const { items, ...rest } = page(findings, p);
        return ok({ ...rest, findings: items });
      },
    },
    {
      method: 'DELETE',
      path: '/atlas/scans/:id',
      access: 'admin',
      handle: ({ params }) => {
        const id = params['id'] ?? '';
        return isScanId(id) && store.deleteScan(id) ? ok({ deleted: true }) : notFound('scan');
      },
    },
    {
      method: 'GET',
      path: '/atlas/compare',
      access: 'read',
      handle: ({ query }) => {
        const baseline = queryString(query, 'baseline');
        const current = queryString(query, 'current');
        if (!baseline || !current) {
          throw new AtlasInputError('"baseline" and "current" (two scan ids) are required.');
        }
        if (!isScanId(baseline) || !isScanId(current)) {
          throw new AtlasInputError('"baseline" and "current" must be scan ids (64 hex digits).');
        }
        const rawUrl = queryString(query, 'url');
        const viewport = queryString(query, 'viewport') || undefined;
        const diff = store.compareScans(baseline, current, {
          ...(rawUrl ? { url: rawUrl } : {}),
          ...(viewport !== undefined ? { viewport } : {}),
        });
        return diff ? ok(diff) : notFound('scan');
      },
    },
    {
      method: 'GET',
      path: '/atlas/search',
      access: 'read',
      handle: ({ query, now }) => {
        const q = queryString(query, 'q') ?? '';
        const kind = queryEnum<SearchKind>(query, 'kind', SEARCH_KINDS);
        const p = paging(query);
        return ok(store.search(q, { now, ...p, ...(kind ? { kind } : {}) }));
      },
    },
    {
      method: 'GET',
      path: '/atlas/search.csv',
      access: 'read',
      handle: ({ query, now }) => {
        const q = queryString(query, 'q') ?? '';
        const kind = queryEnum(query, 'kind', ['findings', 'pages'] as const) ?? 'findings';
        const findings: FindingHit[] = [];
        const pages: PageHit[] = [];
        let total = 0;
        for (let offset = 0; offset < CSV_MAX_ROWS; offset += MAX_LIMIT) {
          const limit = Math.min(MAX_LIMIT, CSV_MAX_ROWS - offset);
          const result = store.search(q, { now, kind, limit, offset });
          const list = kind === 'findings' ? result.findings : result.pages;
          total = list.total;
          if (kind === 'findings') findings.push(...result.findings.items);
          else pages.push(...result.pages.items);
          if (offset + limit >= total) break;
        }
        const rows = kind === 'findings' ? findings.length : pages.length;
        const truncated = total > rows;
        return {
          status: 200,
          body: kind === 'findings' ? findingHitsToCsv(findings) : pageHitsToCsv(pages),
          contentType: 'text/csv; charset=utf-8',
          headers: {
            'Content-Disposition': `attachment; filename="atlas-${kind}.csv"`,
            'X-Atlas-Total': String(total),
            ...(truncated ? { 'X-Atlas-Truncated': `first ${CSV_MAX_ROWS} of ${total} rows` } : {}),
          },
        };
      },
    },
    {
      method: 'GET',
      path: '/atlas/saved-searches',
      access: 'read',
      handle: () => ok({ savedSearches: store.listSavedSearches().slice(0, MAX_SAVED_SEARCHES) }),
    },
    {
      method: 'POST',
      path: '/atlas/saved-searches',
      access: 'admin',
      handle: ({ body, actor }) => {
        const b = bodyObject(body, ['name', 'query']);
        if (typeof b['name'] !== 'string') throw new AtlasInputError('"name" must be text.');
        if (typeof b['query'] !== 'string') throw new AtlasInputError('"query" must be text.');
        if (b['query'].length > MAX_QUERY_LENGTH) {
          throw new AtlasInputError(`"query" is longer than ${MAX_QUERY_LENGTH} characters.`);
        }
        const existing = store.listSavedSearches();
        const name = b['name'].trim();
        const replacing = existing.some((s) => s.name.toLowerCase() === name.toLowerCase());
        if (!replacing && existing.length >= MAX_SAVED_SEARCHES) {
          throw new AtlasInputError(
            `Atlas keeps at most ${MAX_SAVED_SEARCHES} saved searches; delete one first.`,
          );
        }
        return ok(store.saveSearch(b['name'], b['query'], actor), replacing ? 200 : 201);
      },
    },
    {
      method: 'DELETE',
      path: '/atlas/saved-searches/:name',
      access: 'admin',
      handle: ({ params }) =>
        store.deleteSavedSearch(params['name'] ?? '')
          ? ok({ deleted: true })
          : notFound('saved search'),
    },
  ];
  return routes;
}

// ---------------------------------------------------------------------------------------------
// Matching and dispatch
// ---------------------------------------------------------------------------------------------

export type AtlasMatch =
  | { kind: 'route'; route: AtlasRoute; params: Record<string, string> }
  /** The path exists, but not for this method. */
  | { kind: 'method'; allow: AtlasMethod[] }
  | { kind: 'none' };

/** Splits a path into segments: no empty ones, so `/atlas/sites/` is `/atlas/sites`. */
const segments = (path: string): string[] => path.split('/').filter((s) => s.length > 0);

/**
 * Finds the route for a method and a raw request path (no query string; percent-encoding intact,
 * as Express's `req.path` gives it). Parameter segments are decoded here, so an encoded `/` in a
 * site origin stays inside its segment. A segment that doesn't decode matches nothing.
 */
export function matchAtlasRoute(
  routes: readonly AtlasRoute[],
  method: string,
  path: string,
): AtlasMatch {
  if (path.length > MAX_PARAM_LENGTH * 2) return { kind: 'none' };
  const parts = segments(path);
  const allow: AtlasMethod[] = [];
  for (const route of routes) {
    const pattern = segments(route.path);
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < pattern.length && matched; i++) {
      const want = pattern[i] as string;
      const got = parts[i] as string;
      if (want.startsWith(':')) {
        try {
          params[want.slice(1)] = decodeURIComponent(got);
        } catch {
          matched = false;
        }
      } else if (want !== got) matched = false;
    }
    if (!matched) continue;
    if (route.method === method) return { kind: 'route', route, params };
    allow.push(route.method);
  }
  return allow.length > 0 ? { kind: 'method', allow } : { kind: 'none' };
}

/** The access a request needs, or undefined when it matches no Atlas route. */
export function atlasAccess(
  routes: readonly AtlasRoute[],
  method: string,
  path: string,
): AtlasAccess | undefined {
  const m = matchAtlasRoute(routes, method, path);
  return m.kind === 'route' ? m.route.access : undefined;
}

/**
 * Matches and runs one request: 404 for an unknown path, 405 (with `Allow`) for a known path and
 * another method, 400 for bad input (`AtlasInputError`, and the store's `RangeError` and
 * `InvalidScanError`). Other errors are thrown for the server to log.
 */
export async function dispatchAtlas(
  routes: readonly AtlasRoute[],
  method: string,
  path: string,
  request: Omit<AtlasRequest, 'params'>,
): Promise<AtlasResponse> {
  const m = matchAtlasRoute(routes, method, path);
  if (m.kind === 'none') return fail(404, 'No such Atlas route.');
  if (m.kind === 'method') {
    return {
      ...fail(405, `Use ${m.allow.join(' or ')} for this Atlas route.`),
      headers: { Allow: m.allow.join(', ') },
    };
  }
  try {
    return await m.route.handle({ ...request, params: m.params });
  } catch (err) {
    if (
      err instanceof AtlasInputError ||
      err instanceof RangeError ||
      err instanceof InvalidScanError
    ) {
      return fail(400, err.message);
    }
    throw err;
  }
}
