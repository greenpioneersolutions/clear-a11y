import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  Finding,
  IncompletePage,
  OptInFamily,
  RunDiff,
  ScanError,
  Tier,
} from '@clear-a11y/core';
import {
  coverageCutoff,
  DEFAULT_SITE_MAX_AGE_DAYS,
  MAX_SITE_MAX_AGE_DAYS,
  MIN_SITE_MAX_AGE_DAYS,
  pageCoverageViews,
  summarizeCoverage,
  type PageViewTouch,
} from './coverage.js';
import { compareFindings, compareSlices, type ScanSlice, type StoredView } from './history.js';
import { replayFindingStatus, type FindingStatus, type PageScan } from './lifecycle.js';
import { migrate } from './migrations.js';
import { prepareScan, type PreparedScan, type SnapshotCoverage } from './prepare.js';
import {
  ADD_PAGES_SOURCES,
  buildSiteTree,
  MAX_ADD_PAGES,
  pagePath,
  type AddPagesSource,
  type DiscoveredBy,
  type SiteMap,
  type SiteMapOptions,
  type SiteMapPage,
} from './site-map.js';
import { formatQuery, ftsMatchExpression, parseQuery, type ParsedQuery } from './query.js';
import {
  buildSearchSql,
  MAX_SAVED_SEARCH_NAME,
  SEARCH_KINDS,
  type FindingHit,
  type PageHit,
  type SavedSearch,
  type SearchOptions,
  type SearchResult,
  type SqlFilter,
} from './search.js';
import { normalizeUrl } from './url.js';

/** Who sent a scan (RFC 0003). People arrive with SSO; until then clients and `anonymous`. */
export interface ActorInput {
  id: string;
  kind: 'client' | 'person' | 'anonymous';
  /** `cli`, `mcp`, `desktop`, `extension`, `action`, … */
  clientType?: string;
  displayName: string;
}

export interface IngestInput {
  /** The `report.json` text exactly as written: its SHA-256 is the scan id. */
  reportJson: string;
  /** The scan's RFC 0002 index entry. Without one the scan never marks findings fixed. */
  entry?: unknown;
  /** Where the report lives, for opening it later. */
  reportPath?: string;
  actor?: ActorInput;
  /** When Atlas received it (ISO 8601). Default: now. */
  receivedAt?: string;
}

export interface IngestOutcome {
  scanId: string;
  /** False when the same report was already stored: ingest is safe to repeat. */
  created: boolean;
  /** Pages whose finding status was rebuilt. */
  pagesTouched: number;
}

export interface ScanRow {
  id: string;
  actorId?: string;
  scanKey?: string;
  source?: string;
  target?: string;
  lifecycle: boolean;
  narrowed?: string;
  optIn: OptInFamily[];
  finishedAt: string;
  receivedAt: string;
  toolVersion: string;
  reportPath?: string;
  counts: { violation: number; likely: number; needsReview: number };
}

export interface SiteRow {
  origin: string;
  displayName: string;
  pages: number;
  /** The site's maximum scan age in days: its own setting, or the default (90). */
  maxAgeDays: number;
}

export interface PageRow {
  url: string;
  site?: string;
  discoveredBy: DiscoveredBy;
  firstSeen: string;
  lastScanned?: string;
}

export interface FindingStatusEntry {
  url: string;
  viewport: string;
  state: string;
  findingId: string;
  ruleId: string;
  tier: Tier;
  wcag: string[];
  status: FindingStatus;
  firstSeenScan: string;
  firstSeenAt: string;
  lastSeenScan: string;
  lastSeenAt: string;
  fixedInScan?: string;
  finding: Finding;
}

export interface FindingStatusQuery {
  url?: string;
  site?: string;
  status?: FindingStatus;
  tier?: Tier;
}

/** One scan of one page at one viewport: a dot on the page's version timeline. */
export interface PageVersion {
  scanId: string;
  viewport: string;
  finishedAt: string;
  receivedAt: string;
  actorId?: string;
  source?: string;
  /** The scan may mark findings fixed (ADR 0026, ADR 0031). */
  lifecycle: boolean;
  narrowed?: string;
  /** Each state the scan looked at, and how well it covered it. */
  states: { state: string; coverage: SnapshotCoverage }[];
  /** Findings this scan reported on the page at this viewport. */
  counts: { violation: number; likely: number; needsReview: number };
  /** Engine errors and unfinished-work entries on the page at this viewport. */
  errors: number;
  incomplete: number;
}

export interface PageHistoryQuery {
  /** Only this viewport. Default: every viewport. */
  viewport?: string;
  limit?: number;
  offset?: number;
}

/** Limits a scan to one page (normalized like everything else) and, optionally, one viewport. */
export interface ScanScope {
  url?: string;
  viewport?: string;
}

/** What `addPages` did. Pages Atlas already knew count in neither. */
export interface AddPagesOutcome {
  /** New pages. */
  added: number;
  /** URLs that aren't http(s) web pages, or aren't URLs at all. */
  skipped: number;
}

/** Site settings to change. Leave a field out to keep it. */
export interface SiteSettings {
  /** Trimmed; 1 to 200 characters. */
  displayName?: string;
  /** Maximum scan age for the site map, in whole days (1 to 3650); null for the default (90). */
  maxAgeDays?: number | null;
}

export interface ListScansQuery {
  limit?: number;
  offset?: number;
  actorId?: string;
}

/**
 * The Atlas store (RFC 0003). Callers pass plain objects, so a Postgres implementation can follow
 * without touching them. Reports stay files; the store keeps what search, history and the
 * lifecycle need.
 */
export interface AtlasStore {
  /** Validates and stores one scan, then rebuilds finding status for the pages it touched. */
  ingest(input: IngestInput): IngestOutcome;
  /** Removes a scan and rebuilds finding status for its pages. False if it wasn't stored. */
  deleteScan(scanId: string): boolean;
  getScan(scanId: string): ScanRow | undefined;
  /** Newest first. */
  listScans(query?: ListScansQuery): ScanRow[];
  listSites(): SiteRow[];
  listPages(site?: string): PageRow[];
  findingStatuses(query?: FindingStatusQuery): FindingStatusEntry[];
  /** A page's versions, newest first: one per scan and viewport. Empty for an unknown page. */
  pageHistory(url: string, query?: PageHistoryQuery): PageVersion[];
  /**
   * The findings one scan reported, read-only, sorted by severity; with a scope, only that page
   * (and viewport). `undefined` when the scan isn't stored.
   */
  scanFindings(scanId: string, scope?: ScanScope): Finding[] | undefined;
  /**
   * Compares two stored scans, whole or for one page, with `diffScans` and the lifecycle rules
   * (`compareSlices`). `undefined` when either scan isn't stored.
   */
  compareScans(baselineId: string, currentId: string, scope?: ScanScope): RunDiff | undefined;
  /**
   * Adds pages found by discovery (a sitemap, a crawl or links; runner's `discoverPages`, run by
   * the CLI or server: Atlas never fetches anything). URLs are normalized; ones that aren't http(s)
   * are skipped. New pages are never scanned yet. A page Atlas already knew keeps everything, except
   * that one first seen only in a scan takes the discovery method, so it stops being an orphan.
   * One transaction; at most `MAX_ADD_PAGES` URLs per call (RangeError above that).
   */
  addPages(urls: readonly string[], discoveredBy: AddPagesSource): AddPagesOutcome;
  /** Changes a site's settings. False for an unknown site; RangeError for an invalid value. */
  setSiteSettings(origin: string, settings: SiteSettings): boolean;
  /**
   * The site map of one site: every known page, scanned or not, with the coverage map's statuses
   * (RFC 0002) per page view, open findings, and a tree by URL path. The maximum scan age is
   * `options.maxAgeDays`, else the site's setting, else 90 days. `undefined` for an unknown site.
   */
  siteMap(origin: string, options: SiteMapOptions): SiteMap | undefined;
  /**
   * Searches findings and pages with the Atlas query language (`parseQuery`): filter tokens AND
   * together, the values of one key OR, and free text is a prefix search over the search index.
   * A `ParsedQuery` is re-read in canonical form first. RangeError for an invalid `now` or `kind`.
   */
  search(query: string | ParsedQuery, options: SearchOptions): SearchResult;
  /** Rebuilds the search index from `finding_status` and `page`. It's derived, so this is safe. */
  rebuildSearchIndex(): void;
  /** Built-in searches first (in the RFC's order), then the others by name. */
  listSavedSearches(): SavedSearch[];
  /**
   * Saves a search under `name` (trimmed, 1 to 100 characters, case-insensitive), with the query
   * in canonical form. Replaces a saved search of the same name; RangeError for a built-in's name,
   * a bad name or an empty query.
   */
  saveSearch(name: string, query: string, createdBy?: string): SavedSearch;
  /** Deletes a saved search. False when there's none by that name; RangeError for a built-in. */
  deleteSavedSearch(name: string): boolean;
  close(): void;
}

/** Default page size for list calls, and the cap. */
export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 1000;

const clampLimit = (n: number | undefined) =>
  Math.max(1, Math.min(MAX_LIMIT, Math.floor(n ?? DEFAULT_LIMIT)));

/**
 * A finding's search-index rowid is `page_id * FTS_PAGE_SPAN + n` (migration 3), so one page's
 * rows are one rowid range that can be dropped without scanning the index.
 */
const FTS_PAGE_SPAN = 16_777_216;

/** Fills `finding_fts` from `finding_status`, for every page or, with `WHERE fs.page_id = ?`, one. */
const insertFindingFts = (where: string): string =>
  `INSERT INTO finding_fts (rowid, rule_id, wcag, message, selector, name, role, url,
                           page_id, viewport, finding_id)
   SELECT page_id * ${FTS_PAGE_SPAN} + n - 1, rule_id, wcag, message, selector, name, role, url,
          page_id, viewport, finding_id
   FROM (
     SELECT ROW_NUMBER() OVER (PARTITION BY fs.page_id ORDER BY fs.viewport, fs.finding_id) AS n,
            fs.rule_id,
            COALESCE((SELECT group_concat(w.value, ' ') FROM json_each(fs.wcag) w), '') AS wcag,
            COALESCE(json_extract(fs.finding, '$.message'), '') AS message,
            COALESCE(json_extract(fs.finding, '$.target.selector'), '') AS selector,
            COALESCE(json_extract(fs.finding, '$.target.name'), '') AS name,
            COALESCE(json_extract(fs.finding, '$.target.role'), '') AS role,
            p.url, fs.page_id, fs.viewport, fs.finding_id
     FROM finding_status fs JOIN page p ON p.id = fs.page_id
     ${where}
   ) WHERE n <= ${FTS_PAGE_SPAN}`;

const INSERT_FINDING_FTS_ALL = insertFindingFts('');
const INSERT_FINDING_FTS_PAGE = insertFindingFts('WHERE fs.page_id = ?');
const INSERT_PAGE_FTS_ALL = `INSERT INTO page_fts (rowid, url, path, site_name)
   SELECT p.id, p.url,
          CASE WHEN s.origin IS NOT NULL AND substr(p.url, 1, length(s.origin)) = s.origin
               THEN substr(p.url, length(s.origin) + 1) ELSE p.url END,
          COALESCE(s.display_name, '')
   FROM page p LEFT JOIN site s ON s.id = p.site_id`;

const TIER_ORDER = `CASE fs.tier WHEN 'violation' THEN 0 WHEN 'likely' THEN 1 ELSE 2 END`;

const whereSql = (f: SqlFilter): string =>
  f.where.length > 0 ? `WHERE ${f.where.join(' AND ')}` : '';

/** Re-reads a caller's parsed query through its canonical text, so only valid filters remain. */
function reparse(q: ParsedQuery): ParsedQuery {
  const again = parseQuery(formatQuery(q));
  const warnings = [...(Array.isArray(q.warnings) ? q.warnings : [])];
  for (const w of again.warnings) if (!warnings.includes(w)) warnings.push(w);
  return { ...again, warnings };
}

/** The longest site display name `setSiteSettings` accepts. */
const MAX_DISPLAY_NAME = 200;

/** A site key as stored: the origin of a web URL, or the value unchanged. */
function siteKey(origin: string): string {
  try {
    const u = new URL(origin);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : origin;
  } catch {
    return origin;
  }
}

interface ScanDbRow {
  id: string;
  actor_id: string | null;
  scan_key: string | null;
  source: string | null;
  target: string | null;
  lifecycle: number;
  narrowed: string | null;
  opt_in: string;
  finished_at: string;
  received_at: string;
  tool_version: string;
  report_path: string | null;
  counts: string;
}

const toScanRow = (r: ScanDbRow): ScanRow => ({
  id: r.id,
  ...(r.actor_id ? { actorId: r.actor_id } : {}),
  ...(r.scan_key ? { scanKey: r.scan_key } : {}),
  ...(r.source ? { source: r.source } : {}),
  ...(r.target ? { target: r.target } : {}),
  lifecycle: r.lifecycle === 1,
  ...(r.narrowed ? { narrowed: r.narrowed } : {}),
  optIn: JSON.parse(r.opt_in) as OptInFamily[],
  finishedAt: r.finished_at,
  receivedAt: r.received_at,
  toolVersion: r.tool_version,
  ...(r.report_path ? { reportPath: r.report_path } : {}),
  counts: JSON.parse(r.counts) as ScanRow['counts'],
});

/** Opens (and migrates) an Atlas database. Pass `:memory:` for tests. */
export async function openAtlasStore(path: string): Promise<AtlasStore> {
  // Imported lazily so loading this package never requires node:sqlite.
  const { DatabaseSync: Database } = await import('node:sqlite');
  const db: DatabaseSync = new Database(path);
  db.exec('PRAGMA foreign_keys = ON');
  // A server's worker and API share the file: wait for a write lock instead of failing at once.
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return new SqliteAtlasStore(db);
}

class SqliteAtlasStore implements AtlasStore {
  constructor(private readonly db: DatabaseSync) {}

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private run(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).run(...params);
  }

  private get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  private all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  ingest(input: IngestInput): IngestOutcome {
    const prepared = prepareScan(input.reportJson, input.entry);
    const receivedAt = input.receivedAt ?? new Date().toISOString();
    return this.tx(() => {
      const existing = this.get<{ entry: string | null }>(
        'SELECT entry FROM scan WHERE id = ?',
        prepared.id,
      );
      if (existing) {
        // The same report again. Only an index entry for a report first imported without one
        // (a report folder) changes anything: store it again with the entry.
        if (existing.entry !== null || !prepared.entry) {
          return { scanId: prepared.id, created: false, pagesTouched: 0 };
        }
        this.run('DELETE FROM scan WHERE id = ?', prepared.id);
      }
      const actorId = input.actor ? this.upsertActor(input.actor, receivedAt) : undefined;
      this.insertScan(prepared, input, actorId, receivedAt);
      const touched = new Set<number>();
      for (const view of prepared.views) {
        const pageId = this.upsertPage(view.url, view.site, prepared.finishedAt);
        touched.add(pageId);
        const viewId = Number(
          this.run(
            `INSERT INTO scan_view (scan_id, page_id, viewport, loaded_states, errors, incomplete, retest_fixed)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            prepared.id,
            pageId,
            view.viewport,
            JSON.stringify(view.loadedStates),
            JSON.stringify(view.errors),
            JSON.stringify(view.incompletePages),
            JSON.stringify(view.retestFixed),
          ).lastInsertRowid,
        );
        for (const snap of view.snapshots) {
          const snapId = Number(
            this.run(
              'INSERT INTO snapshot (view_id, state, coverage) VALUES (?, ?, ?)',
              viewId,
              snap.state,
              snap.coverage,
            ).lastInsertRowid,
          );
          for (const f of snap.findings) {
            this.run(
              `INSERT OR REPLACE INTO finding_occurrence
                 (snapshot_id, finding_id, rule_id, tier, wcag, selector, message, finding)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              snapId,
              f.id,
              f.ruleId,
              f.tier,
              JSON.stringify(f.wcag),
              f.target.selector,
              f.message,
              JSON.stringify(f),
            );
          }
        }
      }
      for (const pageId of touched) this.rebuildPage(pageId);
      return { scanId: prepared.id, created: true, pagesTouched: touched.size };
    });
  }

  deleteScan(scanId: string): boolean {
    return this.tx(() => {
      const pages = this.all<{ page_id: number }>(
        'SELECT DISTINCT page_id FROM scan_view WHERE scan_id = ?',
        scanId,
      );
      const { changes } = this.run('DELETE FROM scan WHERE id = ?', scanId);
      if (Number(changes) === 0) return false;
      for (const { page_id } of pages) {
        this.rebuildPage(page_id);
        this.run(
          `UPDATE page SET last_scanned = (
             SELECT MAX(s.finished_at) FROM scan_view v JOIN scan s ON s.id = v.scan_id
             WHERE v.page_id = page.id)
           WHERE id = ?`,
          page_id,
        );
      }
      return true;
    });
  }

  getScan(scanId: string): ScanRow | undefined {
    const row = this.get<ScanDbRow>('SELECT * FROM scan WHERE id = ?', scanId);
    return row ? toScanRow(row) : undefined;
  }

  listScans(query: ListScansQuery = {}): ScanRow[] {
    const limit = clampLimit(query.limit);
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const rows = query.actorId
      ? this.all<ScanDbRow>(
          'SELECT * FROM scan WHERE actor_id = ? ORDER BY finished_at DESC, received_at DESC LIMIT ? OFFSET ?',
          query.actorId,
          limit,
          offset,
        )
      : this.all<ScanDbRow>(
          'SELECT * FROM scan ORDER BY finished_at DESC, received_at DESC LIMIT ? OFFSET ?',
          limit,
          offset,
        );
    return rows.map(toScanRow);
  }

  listSites(): SiteRow[] {
    return this.all<{
      origin: string;
      display_name: string;
      max_age_days: number | null;
      pages: number;
    }>(
      `SELECT s.origin, s.display_name, s.max_age_days, COUNT(p.id) AS pages
       FROM site s LEFT JOIN page p ON p.site_id = s.id
       GROUP BY s.id ORDER BY s.origin`,
    ).map((r) => ({
      origin: r.origin,
      displayName: r.display_name,
      pages: Number(r.pages),
      maxAgeDays: r.max_age_days === null ? DEFAULT_SITE_MAX_AGE_DAYS : Number(r.max_age_days),
    }));
  }

  listPages(site?: string): PageRow[] {
    const rows = this.all<{
      url: string;
      origin: string | null;
      discovered_by: PageRow['discoveredBy'];
      first_seen: string;
      last_scanned: string | null;
    }>(
      `SELECT p.url, s.origin, p.discovered_by, p.first_seen, p.last_scanned
       FROM page p LEFT JOIN site s ON s.id = p.site_id
       ${site === undefined ? '' : 'WHERE s.origin = ?'}
       ORDER BY p.url`,
      ...(site === undefined ? [] : [site]),
    );
    return rows.map((r) => ({
      url: r.url,
      ...(r.origin ? { site: r.origin } : {}),
      discoveredBy: r.discovered_by,
      firstSeen: r.first_seen,
      ...(r.last_scanned ? { lastScanned: r.last_scanned } : {}),
    }));
  }

  findingStatuses(query: FindingStatusQuery = {}): FindingStatusEntry[] {
    const where: string[] = [];
    const params: SQLInputValue[] = [];
    if (query.url !== undefined) {
      where.push('p.url = ?');
      params.push(query.url);
    }
    if (query.site !== undefined) {
      where.push('s.origin = ?');
      params.push(query.site);
    }
    if (query.status !== undefined) {
      where.push('fs.status = ?');
      params.push(query.status);
    }
    if (query.tier !== undefined) {
      where.push('fs.tier = ?');
      params.push(query.tier);
    }
    const rows = this.all<{
      url: string;
      viewport: string;
      state: string;
      finding_id: string;
      rule_id: string;
      tier: Tier;
      wcag: string;
      status: FindingStatus;
      first_seen_scan: string;
      first_seen_at: string;
      last_seen_scan: string;
      last_seen_at: string;
      fixed_in_scan: string | null;
      finding: string;
    }>(
      `SELECT p.url, fs.* FROM finding_status fs
       JOIN page p ON p.id = fs.page_id LEFT JOIN site s ON s.id = p.site_id
       ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY p.url, fs.viewport, fs.state, fs.first_seen_at, fs.finding_id`,
      ...params,
    );
    return rows.map((r) => ({
      url: r.url,
      viewport: r.viewport,
      state: r.state,
      findingId: r.finding_id,
      ruleId: r.rule_id,
      tier: r.tier,
      wcag: JSON.parse(r.wcag) as string[],
      status: r.status,
      firstSeenScan: r.first_seen_scan,
      firstSeenAt: r.first_seen_at,
      lastSeenScan: r.last_seen_scan,
      lastSeenAt: r.last_seen_at,
      ...(r.fixed_in_scan ? { fixedInScan: r.fixed_in_scan } : {}),
      finding: JSON.parse(r.finding) as Finding,
    }));
  }

  addPages(urls: readonly string[], discoveredBy: AddPagesSource): AddPagesOutcome {
    if (!(ADD_PAGES_SOURCES as readonly string[]).includes(discoveredBy)) {
      throw new RangeError(
        `discoveredBy must be one of ${ADD_PAGES_SOURCES.join(', ')}, not ${String(discoveredBy)}.`,
      );
    }
    if (urls.length > MAX_ADD_PAGES) {
      throw new RangeError(
        `addPages takes at most ${MAX_ADD_PAGES} URLs per call (got ${urls.length}). Split the list.`,
      );
    }
    const now = new Date().toISOString();
    return this.tx(() => {
      let added = 0;
      let skipped = 0;
      const sites = new Map<string, number>();
      for (const raw of urls) {
        const { url, site } = typeof raw === 'string' ? normalizeUrl(raw) : { url: '' };
        if (!site) {
          skipped++;
          continue;
        }
        let siteId = sites.get(site);
        if (siteId === undefined) {
          siteId = this.upsertSite(site, now);
          sites.set(site, siteId);
        }
        const { changes } = this.run(
          `INSERT INTO page (site_id, url, discovered_by, first_seen, last_scanned)
           VALUES (?, ?, ?, ?, NULL)
           ON CONFLICT (url) DO NOTHING`,
          siteId,
          url,
          discoveredBy,
          now,
        );
        if (Number(changes) > 0) added++;
        else {
          // Known from a scan only: discovery has now found it, so it isn't an orphan.
          this.run(
            `UPDATE page SET discovered_by = ? WHERE url = ? AND discovered_by = 'scan'`,
            discoveredBy,
            url,
          );
        }
      }
      return { added, skipped };
    });
  }

  setSiteSettings(origin: string, settings: SiteSettings): boolean {
    const displayName = settings.displayName?.trim();
    if (
      settings.displayName !== undefined &&
      (displayName === undefined ||
        displayName.length === 0 ||
        displayName.length > MAX_DISPLAY_NAME)
    ) {
      throw new RangeError(`displayName must be 1 to ${MAX_DISPLAY_NAME} characters.`);
    }
    const { maxAgeDays } = settings;
    if (
      maxAgeDays !== undefined &&
      maxAgeDays !== null &&
      !(
        Number.isInteger(maxAgeDays) &&
        maxAgeDays >= MIN_SITE_MAX_AGE_DAYS &&
        maxAgeDays <= MAX_SITE_MAX_AGE_DAYS
      )
    ) {
      throw new RangeError(
        `maxAgeDays must be a whole number of days from ${MIN_SITE_MAX_AGE_DAYS} to ${MAX_SITE_MAX_AGE_DAYS}, or null for the default.`,
      );
    }
    return this.tx(() => {
      const site = this.get<{ id: number }>(
        'SELECT id FROM site WHERE origin = ?',
        siteKey(origin),
      );
      if (!site) return false;
      if (displayName !== undefined)
        this.run('UPDATE site SET display_name = ? WHERE id = ?', displayName, site.id);
      if (maxAgeDays !== undefined)
        this.run('UPDATE site SET max_age_days = ? WHERE id = ?', maxAgeDays, site.id);
      return true;
    });
  }

  siteMap(origin: string, options: SiteMapOptions): SiteMap | undefined {
    const now = options.now.getTime();
    if (Number.isNaN(now)) throw new RangeError('siteMap needs a valid `now` date.');
    if (
      options.maxAgeDays !== undefined &&
      !(Number.isFinite(options.maxAgeDays) && options.maxAgeDays > 0)
    ) {
      throw new RangeError('maxAgeDays must be a positive number of days.');
    }
    const site = this.get<{
      id: number;
      origin: string;
      display_name: string;
      max_age_days: number | null;
    }>('SELECT id, origin, display_name, max_age_days FROM site WHERE origin = ?', siteKey(origin));
    if (!site) return undefined;
    const siteMaxAge = site.max_age_days === null ? null : Number(site.max_age_days);
    const maxAgeDays = options.maxAgeDays ?? siteMaxAge ?? DEFAULT_SITE_MAX_AGE_DAYS;
    const cutoff = coverageCutoff(options.now, maxAgeDays);

    const pageRows = this.all<{
      id: number;
      url: string;
      discovered_by: DiscoveredBy;
      first_seen: string;
      last_scanned: string | null;
      scanned: number;
    }>(
      `SELECT p.id, p.url, p.discovered_by, p.first_seen, p.last_scanned,
              EXISTS (SELECT 1 FROM scan_view v WHERE v.page_id = p.id) AS scanned
       FROM page p WHERE p.site_id = ? ORDER BY p.url`,
      site.id,
    );
    const viewports = this.all<{ viewport: string }>(
      `SELECT DISTINCT v.viewport FROM scan_view v JOIN page p ON p.id = v.page_id
       WHERE p.site_id = ?`,
      site.id,
    ).map((r) => r.viewport);

    // Every snapshot of the site, with its scan: one touch per scan and page view.
    const touches = new Map<number, PageViewTouch[]>();
    for (const r of this.all<{
      page_id: number;
      viewport: string;
      state: string;
      coverage: SnapshotCoverage;
      scan_id: string;
      source: string | null;
      narrowed: string | null;
      opt_in: string;
      finished_at: string;
      received_at: string;
    }>(
      `SELECT v.page_id, v.viewport, sn.state, sn.coverage, s.id AS scan_id, s.source, s.narrowed,
              s.opt_in, s.finished_at, s.received_at
       FROM snapshot sn JOIN scan_view v ON v.id = sn.view_id JOIN scan s ON s.id = v.scan_id
       JOIN page p ON p.id = v.page_id
       WHERE p.site_id = ?`,
      site.id,
    )) {
      const touch: PageViewTouch = {
        scanId: r.scan_id,
        finishedAt: r.finished_at,
        receivedAt: r.received_at,
        coverage: r.coverage,
        viewport: r.viewport,
        state: r.state,
        optIn: JSON.parse(r.opt_in) as string[],
        ...(r.narrowed !== null ? { narrowed: r.narrowed } : {}),
        ...(r.source !== null ? { source: r.source } : {}),
      };
      const id = Number(r.page_id);
      const list = touches.get(id);
      if (list) list.push(touch);
      else touches.set(id, [touch]);
    }

    const counts = new Map<number, { open: SiteMapPage['open']; notRechecked: number }>();
    for (const r of this.all<{ page_id: number; status: string; tier: Tier; n: number }>(
      `SELECT fs.page_id, fs.status, fs.tier, COUNT(*) AS n
       FROM finding_status fs JOIN page p ON p.id = fs.page_id
       WHERE p.site_id = ? AND fs.status IN ('open', 'not-rechecked')
       GROUP BY fs.page_id, fs.status, fs.tier`,
      site.id,
    )) {
      const id = Number(r.page_id);
      let c = counts.get(id);
      if (!c) {
        c = { open: { violation: 0, likely: 0, needsReview: 0 }, notRechecked: 0 };
        counts.set(id, c);
      }
      const n = Number(r.n);
      if (r.status === 'not-rechecked') c.notRechecked += n;
      else if (r.tier === 'violation') c.open.violation += n;
      else if (r.tier === 'likely') c.open.likely += n;
      else c.open.needsReview += n;
    }

    const discovered = pageRows.some(
      (p) => p.discovered_by === 'sitemap' || p.discovered_by === 'crawl',
    );
    const pages: SiteMapPage[] = pageRows.map((p) => {
      const id = Number(p.id);
      const c = counts.get(id);
      return {
        url: p.url,
        path: pagePath(p.url),
        discoveredBy: p.discovered_by,
        firstSeen: p.first_seen,
        ...(p.last_scanned ? { lastScanned: p.last_scanned } : {}),
        neverScanned: Number(p.scanned) === 0,
        orphan: discovered && p.discovered_by === 'scan',
        views: pageCoverageViews(p.url, touches.get(id) ?? [], viewports, cutoff),
        open: c?.open ?? { violation: 0, likely: 0, needsReview: 0 },
        notRechecked: c?.notRechecked ?? 0,
      };
    });

    return {
      site: { origin: site.origin, displayName: site.display_name, maxAgeDays: siteMaxAge },
      maxAgeDays,
      summary: {
        ...summarizeCoverage(pages),
        neverScanned: pages.filter((p) => p.neverScanned).length,
        orphans: pages.filter((p) => p.orphan).length,
      },
      pages,
      tree: buildSiteTree(pages),
    };
  }

  search(query: string | ParsedQuery, options: SearchOptions): SearchResult {
    if (!(options.now instanceof Date) || Number.isNaN(options.now.getTime())) {
      throw new RangeError('search needs a valid `now` date.');
    }
    const kind = options.kind ?? 'all';
    if (!(SEARCH_KINDS as readonly string[]).includes(kind)) {
      throw new RangeError(`kind must be one of ${SEARCH_KINDS.join(', ')}, not ${String(kind)}.`);
    }
    const limit = clampLimit(options.limit);
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const parsed = typeof query === 'string' ? parseQuery(query) : reparse(query);
    const { match, ignored } = ftsMatchExpression(parsed.text);
    const warnings = [
      ...parsed.warnings,
      ...ignored.map((t) => `Ignored "${t}": it has no letters or digits to search for.`),
    ];
    const sql = buildSearchSql(parsed, options.now, match);

    const findings: SearchResult['findings'] = { total: 0, items: [] };
    if (kind !== 'pages' && sql.findings) {
      const from = `FROM finding_status fs JOIN page p ON p.id = fs.page_id
                    LEFT JOIN site s ON s.id = p.site_id ${whereSql(sql.findings)}`;
      findings.total = Number(
        this.get<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...sql.findings.params)?.n ?? 0,
      );
      if (findings.total > offset) {
        findings.items = this.all<{
          url: string;
          origin: string | null;
          viewport: string;
          state: string;
          finding_id: string;
          rule_id: string;
          tier: Tier;
          wcag: string;
          status: FindingStatus;
          message: string | null;
          selector: string | null;
          last_seen_at: string;
          fixed_in_scan: string | null;
        }>(
          `SELECT p.url, s.origin, fs.viewport, fs.state, fs.finding_id, fs.rule_id, fs.tier,
                  fs.wcag, fs.status, json_extract(fs.finding, '$.message') AS message,
                  json_extract(fs.finding, '$.target.selector') AS selector, fs.last_seen_at,
                  fs.fixed_in_scan
           ${from}
           ORDER BY ${TIER_ORDER}, p.url, fs.rule_id, fs.viewport, fs.state, fs.finding_id
           LIMIT ? OFFSET ?`,
          ...sql.findings.params,
          limit,
          offset,
        ).map((r): FindingHit => ({
          url: r.url,
          ...(r.origin ? { site: r.origin } : {}),
          viewport: r.viewport,
          state: r.state,
          findingId: r.finding_id,
          ruleId: r.rule_id,
          tier: r.tier,
          wcag: JSON.parse(r.wcag) as string[],
          status: r.status,
          message: r.message ?? '',
          selector: r.selector ?? '',
          lastSeenAt: r.last_seen_at,
          ...(r.fixed_in_scan ? { fixedInScan: r.fixed_in_scan } : {}),
        }));
      }
    }

    const pages: SearchResult['pages'] = { total: 0, items: [] };
    if (kind !== 'findings') {
      const from = `FROM page p LEFT JOIN site s ON s.id = p.site_id ${whereSql(sql.pages)}`;
      pages.total = Number(
        this.get<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...sql.pages.params)?.n ?? 0,
      );
      if (pages.total > offset) {
        const rows = this.all<{
          id: number;
          url: string;
          origin: string | null;
          last_scanned: string | null;
          scanned: number;
        }>(
          `SELECT p.id, p.url, s.origin, p.last_scanned,
                  EXISTS (SELECT 1 FROM scan_view v WHERE v.page_id = p.id) AS scanned
           ${from}
           ORDER BY p.url LIMIT ? OFFSET ?`,
          ...sql.pages.params,
          limit,
          offset,
        );
        const counts = new Map<number, { open: PageHit['open']; notRechecked: number }>();
        for (const r of this.all<{ page_id: number; status: string; tier: Tier; n: number }>(
          `SELECT page_id, status, tier, COUNT(*) AS n FROM finding_status
           WHERE page_id IN (SELECT value FROM json_each(?)) AND status IN ('open', 'not-rechecked')
           GROUP BY page_id, status, tier`,
          JSON.stringify(rows.map((r) => Number(r.id))),
        )) {
          const id = Number(r.page_id);
          let c = counts.get(id);
          if (!c) {
            c = { open: { violation: 0, likely: 0, needsReview: 0 }, notRechecked: 0 };
            counts.set(id, c);
          }
          const n = Number(r.n);
          if (r.status === 'not-rechecked') c.notRechecked += n;
          else if (r.tier === 'violation') c.open.violation += n;
          else if (r.tier === 'likely') c.open.likely += n;
          else c.open.needsReview += n;
        }
        pages.items = rows.map((r): PageHit => {
          const c = counts.get(Number(r.id));
          return {
            url: r.url,
            ...(r.origin ? { site: r.origin } : {}),
            ...(r.last_scanned ? { lastScanned: r.last_scanned } : {}),
            neverScanned: Number(r.scanned) === 0,
            open: c?.open ?? { violation: 0, likely: 0, needsReview: 0 },
            notRechecked: c?.notRechecked ?? 0,
          };
        });
      }
    }
    return { query: parsed, findings, pages, warnings };
  }

  rebuildSearchIndex(): void {
    this.tx(() => {
      this.run('DELETE FROM finding_fts');
      this.run('DELETE FROM page_fts');
      this.run(INSERT_FINDING_FTS_ALL);
      this.run(INSERT_PAGE_FTS_ALL);
    });
  }

  listSavedSearches(): SavedSearch[] {
    return this.all<{
      name: string;
      query: string;
      created_by: string | null;
      built_in: number;
      created_at: string;
    }>(
      `SELECT name, query, created_by, built_in, created_at FROM saved_search
       ORDER BY built_in DESC, CASE WHEN built_in = 1 THEN id END, name COLLATE NOCASE, name`,
    ).map((r) => ({
      name: r.name,
      query: r.query,
      ...(r.created_by !== null ? { createdBy: r.created_by } : {}),
      builtIn: Number(r.built_in) === 1,
      createdAt: r.created_at,
    }));
  }

  saveSearch(name: string, query: string, createdBy?: string): SavedSearch {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (trimmed.length === 0 || trimmed.length > MAX_SAVED_SEARCH_NAME) {
      throw new RangeError(`A saved search name must be 1 to ${MAX_SAVED_SEARCH_NAME} characters.`);
    }
    const canonical = formatQuery(parseQuery(typeof query === 'string' ? query : ''));
    if (canonical === '') throw new RangeError('A saved search needs a query.');
    const createdAt = new Date().toISOString();
    return this.tx(() => {
      const existing = this.get<{ id: number; built_in: number }>(
        'SELECT id, built_in FROM saved_search WHERE name = ?',
        trimmed,
      );
      if (existing && Number(existing.built_in) === 1) {
        throw new RangeError(`"${trimmed}" is a built-in search; choose another name.`);
      }
      if (existing) {
        this.run(
          'UPDATE saved_search SET name = ?, query = ?, created_by = ?, created_at = ? WHERE id = ?',
          trimmed,
          canonical,
          createdBy ?? null,
          createdAt,
          existing.id,
        );
      } else {
        this.run(
          `INSERT INTO saved_search (name, query, created_by, built_in, created_at)
           VALUES (?, ?, ?, 0, ?)`,
          trimmed,
          canonical,
          createdBy ?? null,
          createdAt,
        );
      }
      return {
        name: trimmed,
        query: canonical,
        ...(createdBy !== undefined ? { createdBy } : {}),
        builtIn: false,
        createdAt,
      };
    });
  }

  deleteSavedSearch(name: string): boolean {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    return this.tx(() => {
      const existing = this.get<{ id: number; built_in: number }>(
        'SELECT id, built_in FROM saved_search WHERE name = ?',
        trimmed,
      );
      if (!existing) return false;
      if (Number(existing.built_in) === 1) {
        throw new RangeError(`"${trimmed}" is a built-in search and can't be deleted.`);
      }
      this.run('DELETE FROM saved_search WHERE id = ?', existing.id);
      return true;
    });
  }

  close(): void {
    this.db.close();
  }

  private upsertActor(actor: ActorInput, at: string): string {
    this.run(
      `INSERT INTO actor (id, kind, client_type, display_name, first_seen, last_seen)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET last_seen = excluded.last_seen`,
      actor.id,
      actor.kind,
      actor.clientType ?? null,
      actor.displayName,
      at,
      at,
    );
    return actor.id;
  }

  private insertScan(
    p: PreparedScan,
    input: IngestInput,
    actorId: string | undefined,
    receivedAt: string,
  ): void {
    const counts = { violation: 0, likely: 0, needsReview: 0 };
    for (const f of p.report.findings) {
      if (f.tier === 'violation') counts.violation++;
      else if (f.tier === 'likely') counts.likely++;
      else counts.needsReview++;
    }
    this.run(
      `INSERT INTO scan (id, actor_id, scan_key, source, target, lifecycle, narrowed, opt_in,
                         finished_at, received_at, tool_version, report_path, entry, counts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.id,
      actorId ?? null,
      p.entry?.scanId ?? null,
      p.entry?.source ?? null,
      p.entry?.target ?? null,
      p.lifecycle ? 1 : 0,
      p.narrowed ?? null,
      JSON.stringify(p.optIn),
      p.finishedAt,
      receivedAt,
      p.report.tool.version,
      input.reportPath ?? null,
      p.entry ? JSON.stringify(p.entry) : null,
      JSON.stringify(counts),
    );
  }

  /** Creates the site for a web origin if it's new; returns its id. */
  private upsertSite(origin: string, at: string): number {
    this.run(
      `INSERT INTO site (origin, display_name, created_at) VALUES (?, ?, ?)
       ON CONFLICT (origin) DO NOTHING`,
      origin,
      new URL(origin).host,
      at,
    );
    return Number(this.get<{ id: number }>('SELECT id FROM site WHERE origin = ?', origin)?.id);
  }

  private upsertPage(url: string, site: string | undefined, scannedAt: string): number {
    const siteId = site ? this.upsertSite(site, scannedAt) : null;
    this.run(
      `INSERT INTO page (site_id, url, discovered_by, first_seen, last_scanned)
       VALUES (?, ?, 'scan', ?, ?)
       ON CONFLICT (url) DO UPDATE SET
         first_seen = MIN(page.first_seen, excluded.first_seen),
         last_scanned = MAX(COALESCE(page.last_scanned, ''), excluded.last_scanned)`,
      siteId,
      url,
      scannedAt,
      scannedAt,
    );
    return Number(this.get<{ id: number }>('SELECT id FROM page WHERE url = ?', url)?.id);
  }

  /**
   * Loads stored page views with their findings, as the lifecycle replays them. `where` filters
   * `scan_view v`, `scan s` and `page p`; rows come oldest first per viewport.
   */
  private loadViews(where: string, ...params: SQLInputValue[]): StoredView[] {
    const views = this.all<{
      id: number;
      scan_id: string;
      url: string;
      viewport: string;
      loaded_states: string;
      errors: string;
      incomplete: string;
      retest_fixed: string;
      lifecycle: number;
      narrowed: string | null;
      opt_in: string;
      finished_at: string;
    }>(
      `SELECT v.id, v.scan_id, p.url, v.viewport, v.loaded_states, v.errors, v.incomplete,
              v.retest_fixed, s.lifecycle, s.narrowed, s.opt_in, s.finished_at
       FROM scan_view v JOIN scan s ON s.id = v.scan_id JOIN page p ON p.id = v.page_id
       WHERE ${where}
       ORDER BY v.viewport, s.finished_at, s.received_at, s.id, p.url`,
      ...params,
    );
    return views.map((v) => ({
      url: v.url,
      viewport: v.viewport,
      scanId: v.scan_id,
      finishedAt: v.finished_at,
      lifecycle: v.lifecycle === 1,
      narrowed: v.narrowed !== null,
      optIn: JSON.parse(v.opt_in) as OptInFamily[],
      loadedStates: JSON.parse(v.loaded_states) as string[],
      errors: JSON.parse(v.errors) as ScanError[],
      incompletePages: JSON.parse(v.incomplete) as IncompletePage[],
      findings: this.all<{ finding: string }>(
        `SELECT o.finding FROM finding_occurrence o JOIN snapshot sn ON sn.id = o.snapshot_id
         WHERE sn.view_id = ? ORDER BY sn.state, o.finding_id`,
        v.id,
      ).map((r) => JSON.parse(r.finding) as Finding),
      retestFixed: JSON.parse(v.retest_fixed) as string[],
    }));
  }

  /** One scan, whole or limited by `scope`. `undefined` when the scan isn't stored. */
  private slice(scanId: string, scope: ScanScope = {}): ScanSlice | undefined {
    const scan = this.get<{ finished_at: string; tool_version: string; entry: string | null }>(
      'SELECT finished_at, tool_version, entry FROM scan WHERE id = ?',
      scanId,
    );
    if (!scan) return undefined;
    const where = ['v.scan_id = ?'];
    const params: SQLInputValue[] = [scanId];
    if (scope.url !== undefined) {
      where.push('p.url = ?');
      params.push(normalizeUrl(scope.url).url);
    }
    if (scope.viewport !== undefined) {
      where.push('v.viewport = ?');
      params.push(scope.viewport);
    }
    const views = this.loadViews(where.join(' AND '), ...params);
    const target = scan.entry ? (JSON.parse(scan.entry) as { target?: string }).target : undefined;
    return {
      scanId,
      finishedAt: scan.finished_at,
      toolVersion: scan.tool_version,
      targets: scope.url !== undefined ? views.map((v) => v.url) : target ? [target] : [],
      views,
    };
  }

  pageHistory(url: string, query: PageHistoryQuery = {}): PageVersion[] {
    const params: SQLInputValue[] = [normalizeUrl(url).url];
    if (query.viewport !== undefined) params.push(query.viewport);
    const rows = this.all<{
      view_id: number;
      viewport: string;
      errors: string;
      incomplete: string;
      id: string;
      actor_id: string | null;
      source: string | null;
      lifecycle: number;
      narrowed: string | null;
      finished_at: string;
      received_at: string;
    }>(
      `SELECT v.id AS view_id, v.viewport, v.errors, v.incomplete, s.id, s.actor_id, s.source,
              s.lifecycle, s.narrowed, s.finished_at, s.received_at
       FROM scan_view v JOIN scan s ON s.id = v.scan_id JOIN page p ON p.id = v.page_id
       WHERE p.url = ? ${query.viewport === undefined ? '' : 'AND v.viewport = ?'}
       ORDER BY s.finished_at DESC, s.received_at DESC, s.id DESC, v.viewport
       LIMIT ? OFFSET ?`,
      ...params,
      clampLimit(query.limit),
      Math.max(0, Math.floor(query.offset ?? 0)),
    );
    return rows.map((r) => {
      const counts = { violation: 0, likely: 0, needsReview: 0 };
      for (const t of this.all<{ tier: Tier; n: number }>(
        `SELECT o.tier, COUNT(*) AS n FROM finding_occurrence o
         JOIN snapshot sn ON sn.id = o.snapshot_id WHERE sn.view_id = ? GROUP BY o.tier`,
        r.view_id,
      )) {
        if (t.tier === 'violation') counts.violation += Number(t.n);
        else if (t.tier === 'likely') counts.likely += Number(t.n);
        else counts.needsReview += Number(t.n);
      }
      return {
        scanId: r.id,
        viewport: r.viewport,
        finishedAt: r.finished_at,
        receivedAt: r.received_at,
        ...(r.actor_id ? { actorId: r.actor_id } : {}),
        ...(r.source ? { source: r.source } : {}),
        lifecycle: r.lifecycle === 1,
        ...(r.narrowed ? { narrowed: r.narrowed } : {}),
        states: this.all<{ state: string; coverage: SnapshotCoverage }>(
          'SELECT state, coverage FROM snapshot WHERE view_id = ? ORDER BY state',
          r.view_id,
        ).map((sn) => ({ state: sn.state, coverage: sn.coverage })),
        counts,
        errors: (JSON.parse(r.errors) as unknown[]).length,
        incomplete: (JSON.parse(r.incomplete) as unknown[]).length,
      };
    });
  }

  scanFindings(scanId: string, scope?: ScanScope): Finding[] | undefined {
    const slice = this.slice(scanId, scope);
    return slice?.views.flatMap((v) => v.findings).sort(compareFindings);
  }

  compareScans(baselineId: string, currentId: string, scope?: ScanScope): RunDiff | undefined {
    const baseline = this.slice(baselineId, scope);
    const current = this.slice(currentId, scope);
    return baseline && current ? compareSlices(baseline, current) : undefined;
  }

  /**
   * Replays every scan of one page, per viewport, and rewrites its `finding_status` rows and their
   * search-index rows.
   */
  private rebuildPage(pageId: number): void {
    this.run('DELETE FROM finding_status WHERE page_id = ?', pageId);
    this.run(
      `DELETE FROM finding_fts WHERE rowid >= ? * ${FTS_PAGE_SPAN} AND rowid < (? + 1) * ${FTS_PAGE_SPAN}`,
      pageId,
      pageId,
    );
    const byViewport = new Map<string, PageScan[]>();
    for (const view of this.loadViews('v.page_id = ?', pageId)) {
      const list = byViewport.get(view.viewport) ?? [];
      list.push(view);
      byViewport.set(view.viewport, list);
    }
    for (const [viewport, scans] of byViewport) {
      for (const row of replayFindingStatus(scans)) {
        this.run(
          `INSERT INTO finding_status (page_id, viewport, state, finding_id, rule_id, tier, wcag,
             status, first_seen_scan, first_seen_at, last_seen_scan, last_seen_at, fixed_in_scan, finding)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          pageId,
          viewport,
          row.finding.page.state,
          row.findingId,
          row.finding.ruleId,
          row.tier,
          JSON.stringify(row.finding.wcag),
          row.status,
          row.firstSeenScan,
          row.firstSeenAt,
          row.lastSeenScan,
          row.lastSeenAt,
          row.fixedInScan ?? null,
          JSON.stringify(row.finding),
        );
      }
    }
    this.run(INSERT_FINDING_FTS_PAGE, pageId);
  }
}
