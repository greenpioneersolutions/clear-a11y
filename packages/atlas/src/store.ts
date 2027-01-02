import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  Finding,
  IncompletePage,
  OptInFamily,
  RunDiff,
  ScanError,
  Tier,
} from '@clear-a11y/core';
import { compareFindings, compareSlices, type ScanSlice, type StoredView } from './history.js';
import { replayFindingStatus, type FindingStatus, type PageScan } from './lifecycle.js';
import { migrate } from './migrations.js';
import { prepareScan, type PreparedScan, type SnapshotCoverage } from './prepare.js';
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
}

export interface PageRow {
  url: string;
  site?: string;
  discoveredBy: 'sitemap' | 'crawl' | 'link' | 'scan';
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
  close(): void;
}

/** Default page size for list calls, and the cap. */
export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 1000;

const clampLimit = (n: number | undefined) =>
  Math.max(1, Math.min(MAX_LIMIT, Math.floor(n ?? DEFAULT_LIMIT)));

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
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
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
    return this.all<{ origin: string; display_name: string; pages: number }>(
      `SELECT s.origin, s.display_name, COUNT(p.id) AS pages
       FROM site s LEFT JOIN page p ON p.site_id = s.id
       GROUP BY s.id ORDER BY s.origin`,
    ).map((r) => ({ origin: r.origin, displayName: r.display_name, pages: Number(r.pages) }));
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

  private upsertPage(url: string, site: string | undefined, scannedAt: string): number {
    let siteId: number | null = null;
    if (site) {
      this.run(
        `INSERT INTO site (origin, display_name, created_at) VALUES (?, ?, ?)
         ON CONFLICT (origin) DO NOTHING`,
        site,
        new URL(site).host,
        scannedAt,
      );
      siteId = Number(this.get<{ id: number }>('SELECT id FROM site WHERE origin = ?', site)?.id);
    }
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

  /** Replays every scan of one page, per viewport, and rewrites its `finding_status` rows. */
  private rebuildPage(pageId: number): void {
    this.run('DELETE FROM finding_status WHERE page_id = ?', pageId);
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
  }
}
