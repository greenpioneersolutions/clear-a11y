import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  normalizeRunEvent,
  OptInFamilySchema,
  type AnyRunEvent,
  type CoverageScope,
  type LifecycleRun,
  type OptInFamily,
  type RunEventSource,
  type RunEventTargetType,
  type Tier,
} from '@clear-a11y/core';
import type { RUN_EXPORT_COLUMNS } from '../runs/export.js';
import type { RunsQuery } from '../runs/query.js';

/** The stored `opt_in` JSON array; anything that is not a known family is dropped. */
function parseOptIn(text: string): OptInFamily[] {
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter((v): v is OptInFamily => OptInFamilySchema.safeParse(v).success);
  } catch {
    return [];
  }
}

/**
 * The stored `unchecked` JSON array (ADR 0026 Amendment 2), with `page` as a page hash. A malformed
 * entry is dropped; an entry with a malformed page keeps its rule and loses the page, which matches
 * more findings (claim less).
 */
function parseUnchecked(text: string): { ruleId: string; page?: string }[] {
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return [];
    return list.flatMap((v: unknown) => {
      if (typeof v !== 'object' || v === null) return [];
      const { ruleId, page } = v as { ruleId?: unknown; page?: unknown };
      if (typeof ruleId !== 'string' || ruleId === '') return [];
      return [{ ruleId, ...(typeof page === 'string' ? { page } : {}) }];
    });
  } catch {
    return [];
  }
}

/** `GET /runs/summary`. */
export interface RunsSummary {
  /** Runs received in total. */
  runs: number;
  /** Runs per repo, most runs first. `repo` is null for runs that reported no repo name. */
  runsByRepo: { repo: string | null; runs: number; lastRunAt: string }[];
  /** The 10 rule ids found in the most runs (then the most findings). */
  topRecurringRules: { ruleId: string; runs: number; repos: number; findings: number }[];
  /** Findings in all runs, by tier (from each event's exact counts). */
  findingsByTier: Record<Tier, number> & { total: number };
  /** Runs per source, most runs first. */
  bySource: { source: RunEventSource; runs: number }[];
  /** Retest, review and fix outcomes summed over the window; null when no run reported the block. */
  outcomes: {
    retest: Record<string, number> | null;
    review: Record<string, number> | null;
    fix: Record<string, number> | null;
  };
}

/** Adds the counts of `block` (a JSON object of numbers) into `into`. */
function addCounts(into: Record<string, number> | null, block: unknown): Record<string, number> {
  const out = into ?? {};
  for (const [k, v] of Object.entries(block as Record<string, number>)) out[k] = (out[k] ?? 0) + v;
  return out;
}

const SCHEMA_VERSION = 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  run_id       TEXT PRIMARY KEY,
  received_at  TEXT NOT NULL,
  timestamp    TEXT NOT NULL,
  tool_version TEXT NOT NULL,
  repo         TEXT,
  git_commit   TEXT,
  target_type  TEXT NOT NULL,
  pages        INTEGER NOT NULL,
  total        INTEGER NOT NULL,
  violation    INTEGER NOT NULL,
  likely       INTEGER NOT NULL,
  needs_review INTEGER NOT NULL,
  by_sc        TEXT NOT NULL,
  truncated    INTEGER NOT NULL DEFAULT 0,
  source       TEXT NOT NULL DEFAULT 'cli',
  scope        TEXT NOT NULL DEFAULT 'partial',
  page_hashes  TEXT,
  retest       TEXT,
  review       TEXT,
  fix          TEXT,
  opt_in       TEXT,
  unchecked    TEXT
);
CREATE INDEX IF NOT EXISTS runs_repo ON runs (repo);
CREATE INDEX IF NOT EXISTS runs_timestamp ON runs (timestamp);
CREATE INDEX IF NOT EXISTS runs_repo_timestamp ON runs (repo, timestamp);
CREATE TABLE IF NOT EXISTS run_findings (
  run_id     TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL,
  rule_id    TEXT NOT NULL,
  tier       TEXT NOT NULL,
  page_hash  TEXT,
  PRIMARY KEY (run_id, finding_id)
);
CREATE INDEX IF NOT EXISTS run_findings_rule ON run_findings (rule_id);
`;

/**
 * v1 -> v2: new columns carry the v1 meaning (a CLI run covering an unknown part). `opt_in` (a JSON
 * array of opt-in rule families) is null when the event did not list them.
 */
const MIGRATE_V1_TO_V2 = `
ALTER TABLE runs ADD COLUMN source TEXT NOT NULL DEFAULT 'cli';
ALTER TABLE runs ADD COLUMN scope TEXT NOT NULL DEFAULT 'partial';
ALTER TABLE runs ADD COLUMN page_hashes TEXT;
ALTER TABLE runs ADD COLUMN retest TEXT;
ALTER TABLE runs ADD COLUMN review TEXT;
ALTER TABLE runs ADD COLUMN fix TEXT;
ALTER TABLE runs ADD COLUMN opt_in TEXT;
ALTER TABLE run_findings ADD COLUMN page_hash TEXT;
CREATE INDEX IF NOT EXISTS runs_timestamp ON runs (timestamp);
CREATE INDEX IF NOT EXISTS runs_repo_timestamp ON runs (repo, timestamp);
`;

/**
 * v2 -> v3: `unchecked` (a JSON array of `{ ruleId, page? }`, `page` a page hash; ADR 0026
 * Amendment 2) is null for runs stored before it and for events that did not list any.
 */
const MIGRATE_V2_TO_V3 = `
ALTER TABLE runs ADD COLUMN unchecked TEXT;
`;

/**
 * Run analytics events (ADR 0004) in SQLite, through Node's built-in `node:sqlite`. Stores only
 * what a validated `RunEvent` holds: counts, repo name, commit, finding ids, rule ids and tiers.
 */
export class RunStore {
  private constructor(private readonly db: DatabaseSync) {}

  /** Opens (and creates) the database. `:memory:` works for tests. */
  static async open(path: string): Promise<RunStore> {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    // Imported lazily, like the queue: loading the server never requires node:sqlite up front.
    const { DatabaseSync: Database } = await import('node:sqlite');
    const db = new Database(path);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version > SCHEMA_VERSION) {
      db.close();
      throw new Error(`Analytics database ${path} is from a newer server (schema ${version}).`);
    }
    if (version === 1 || version === 2) {
      db.exec('BEGIN IMMEDIATE');
      try {
        // Another process may have migrated while we waited for the write lock.
        const current = db.prepare('PRAGMA user_version').get() as { user_version: number };
        if (current.user_version === 1) {
          db.exec(MIGRATE_V1_TO_V2);
          // v1 stored timestamps raw; normalize offsets and missing milliseconds to UTC.
          db.exec("UPDATE runs SET timestamp = strftime('%Y-%m-%dT%H:%M:%fZ', timestamp)");
        }
        if (current.user_version === 1 || current.user_version === 2) {
          db.exec(MIGRATE_V2_TO_V3);
          db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        db.close();
        throw err;
      }
    }
    db.exec(SCHEMA);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    return new RunStore(db);
  }

  /** Stores an event. Returns false when a run with the same id was already stored. */
  add(input: AnyRunEvent, receivedAt = new Date()): boolean {
    const { db } = this;
    const event = normalizeRunEvent(input);
    const pages = event.coverage.pages;
    const json = (v: unknown) => (v === undefined ? null : JSON.stringify(v));
    // Stored with page hashes, not indexes, like findings. An index the schema let through but that
    // points nowhere loses its page, which matches more findings (claim less).
    const unchecked = event.coverage.unchecked?.map((u) => {
      const hash = u.page === undefined ? undefined : pages?.[u.page];
      return { ruleId: u.ruleId, ...(hash ? { page: hash } : {}) };
    });
    db.exec('BEGIN IMMEDIATE');
    try {
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO runs (run_id, received_at, timestamp, tool_version, repo, git_commit,
             target_type, pages, total, violation, likely, needs_review, by_sc, truncated,
             source, scope, page_hashes, retest, review, fix, opt_in, unchecked)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          event.runId,
          receivedAt.toISOString(),
          // UTC with milliseconds, so string comparison and ORDER BY match time order.
          new Date(event.timestamp).toISOString(),
          event.tool.version,
          event.repo?.name ?? null,
          event.repo?.commit ?? null,
          event.target.type,
          event.target.pages,
          event.counts.total,
          event.counts.byTier.violation,
          event.counts.byTier.likely,
          event.counts.byTier['needs-review'],
          JSON.stringify(event.counts.bySc),
          event.truncated ? 1 : 0,
          event.source,
          event.coverage.scope,
          json(pages),
          json(event.retest),
          json(event.review),
          json(event.fix),
          json(event.coverage.optIn),
          unchecked?.length ? JSON.stringify(unchecked) : null,
        );
      if (Number(inserted.changes) === 0) {
        db.exec('ROLLBACK');
        return false;
      }
      const finding = db.prepare(
        'INSERT OR IGNORE INTO run_findings (run_id, finding_id, rule_id, tier, page_hash) VALUES (?, ?, ?, ?, ?)',
      );
      for (const f of event.findings) {
        const hash = f.page === undefined ? null : (pages?.[f.page] ?? null);
        finding.run(event.runId, f.id, f.ruleId, f.tier, hash);
      }
      db.exec('COMMIT');
      return true;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Runs as lifecycle input, oldest first. `until` is an ISO timestamp (inclusive). */
  lifecycleRuns(filter: { repo?: string; until?: string } = {}): LifecycleRun[] {
    const { db } = this;
    const repo = filter.repo ?? null;
    const until = filter.until ?? null;
    const rows = db
      .prepare(
        `SELECT run_id, repo, target_type, timestamp, source, scope, truncated, page_hashes,
           retest, opt_in, unchecked
         FROM runs WHERE (? IS NULL OR repo = ?) AND (? IS NULL OR timestamp <= ?)
         ORDER BY timestamp, run_id`,
      )
      .all(repo, repo, until, until) as {
      run_id: string;
      repo: string | null;
      target_type: string;
      timestamp: string;
      source: string;
      scope: string;
      truncated: number;
      page_hashes: string | null;
      retest: string | null;
      opt_in: string | null;
      unchecked: string | null;
    }[];
    const findings = db
      .prepare(
        `SELECT f.run_id, f.finding_id, f.rule_id, f.tier, f.page_hash
         FROM run_findings f JOIN runs r ON r.run_id = f.run_id
         WHERE (? IS NULL OR r.repo = ?) AND (? IS NULL OR r.timestamp <= ?)
         ORDER BY f.rowid`,
      )
      .all(repo, repo, until, until) as {
      run_id: string;
      finding_id: string;
      rule_id: string;
      tier: Tier;
      page_hash: string | null;
    }[];
    const byRun = new Map<string, LifecycleRun['findings'][number][]>();
    for (const f of findings) {
      const list = byRun.get(f.run_id) ?? [];
      list.push({
        id: f.finding_id,
        ruleId: f.rule_id,
        tier: f.tier,
        ...(f.page_hash ? { page: f.page_hash } : {}),
      });
      byRun.set(f.run_id, list);
    }
    return rows.map((r) => {
      const retest = r.retest ? (JSON.parse(r.retest) as { fixed?: string[] }) : undefined;
      return {
        runId: r.run_id,
        repo: r.repo,
        target: r.target_type as RunEventTargetType,
        timestamp: r.timestamp,
        source: r.source as RunEventSource,
        scope: r.scope as CoverageScope,
        truncated: Number(r.truncated) === 1,
        ...(r.opt_in === null ? {} : { optIn: parseOptIn(r.opt_in) }),
        ...(r.page_hashes ? { pages: JSON.parse(r.page_hashes) as string[] } : {}),
        // Runs stored before ADR 0026 Amendment 2 have none.
        ...(r.unchecked ? { unchecked: parseUnchecked(r.unchecked) } : {}),
        findings: byRun.get(r.run_id) ?? [],
        ...(retest?.fixed ? { retestFixed: retest.fixed } : {}),
      };
    });
  }

  /** Totals over the runs matching `q` (repo, since, until, source; all optional). */
  summary(q: RunsQuery = {}): RunsSummary {
    const { db } = this;
    const clause = (p: string) =>
      `WHERE (:repo IS NULL OR ${p}repo = :repo) AND (:since IS NULL OR ${p}timestamp >= :since) ` +
      `AND (:until IS NULL OR ${p}timestamp <= :until) AND (:source IS NULL OR ${p}source = :source)`;
    const where = clause('');
    const whereR = clause('r.'); // for queries that join run_findings
    const params = {
      repo: q.repo ?? null,
      since: q.since ?? null,
      until: q.until ?? null,
      source: q.source ?? null,
    };
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS runs, COALESCE(SUM(total), 0) AS total,
           COALESCE(SUM(violation), 0) AS violation, COALESCE(SUM(likely), 0) AS likely,
           COALESCE(SUM(needs_review), 0) AS needs_review
         FROM runs ${where}`,
      )
      .get(params) as Record<'runs' | 'total' | 'violation' | 'likely' | 'needs_review', number>;
    const runsByRepo = db
      .prepare(
        `SELECT repo, COUNT(*) AS runs, MAX(timestamp) AS lastRunAt
         FROM runs ${where} GROUP BY repo ORDER BY runs DESC, repo IS NULL, repo`,
      )
      .all(params) as { repo: string | null; runs: number; lastRunAt: string }[];
    const topRecurringRules = db
      .prepare(
        `SELECT f.rule_id AS ruleId, COUNT(DISTINCT f.run_id) AS runs,
           COUNT(DISTINCT COALESCE(r.repo, '')) AS repos, COUNT(*) AS findings
         FROM run_findings f JOIN runs r ON r.run_id = f.run_id
         ${whereR}
         GROUP BY f.rule_id ORDER BY runs DESC, findings DESC, ruleId LIMIT 10`,
      )
      .all(params) as { ruleId: string; runs: number; repos: number; findings: number }[];
    const bySource = db
      .prepare(
        `SELECT source, COUNT(*) AS runs FROM runs ${where}
         GROUP BY source ORDER BY runs DESC, source`,
      )
      .all(params) as { source: RunEventSource; runs: number }[];
    const blocks = db.prepare(`SELECT retest, review, fix FROM runs ${where}`).all(params) as {
      retest: string | null;
      review: string | null;
      fix: string | null;
    }[];
    const outcomes: RunsSummary['outcomes'] = { retest: null, review: null, fix: null };
    for (const row of blocks) {
      if (row.retest) {
        outcomes.retest = addCounts(
          outcomes.retest,
          (JSON.parse(row.retest) as { counts: object }).counts,
        );
      }
      if (row.review) outcomes.review = addCounts(outcomes.review, JSON.parse(row.review));
      if (row.fix) outcomes.fix = addCounts(outcomes.fix, JSON.parse(row.fix));
    }
    return {
      runs: Number(totals.runs),
      runsByRepo: runsByRepo.map((r) => ({ ...r, runs: Number(r.runs) })),
      topRecurringRules: topRecurringRules.map((r) => ({
        ruleId: r.ruleId,
        runs: Number(r.runs),
        repos: Number(r.repos),
        findings: Number(r.findings),
      })),
      findingsByTier: {
        violation: Number(totals.violation),
        likely: Number(totals.likely),
        'needs-review': Number(totals.needs_review),
        total: Number(totals.total),
      },
      bySource: bySource.map((r) => ({ source: r.source, runs: Number(r.runs) })),
      outcomes,
    };
  }

  /**
   * One row per run matching `q`, oldest first, for `GET /runs/export`. Same filter as
   * `summary`. No row cap: the table is bounded by the retention setting.
   */
  exportRuns(
    q: RunsQuery = {},
  ): Record<(typeof RUN_EXPORT_COLUMNS)[number], string | number | null>[] {
    const rows = this.db
      .prepare(
        `SELECT run_id, timestamp, repo, git_commit AS "commit", source, scope, target_type,
           pages, total, violation, likely, needs_review, truncated
         FROM runs
         WHERE (:repo IS NULL OR repo = :repo) AND (:since IS NULL OR timestamp >= :since)
           AND (:until IS NULL OR timestamp <= :until) AND (:source IS NULL OR source = :source)
         ORDER BY timestamp, run_id`,
      )
      .all({
        repo: q.repo ?? null,
        since: q.since ?? null,
        until: q.until ?? null,
        source: q.source ?? null,
      }) as Record<string, string | number | null>[];
    return rows.map((r) => ({
      run_id: r['run_id'] ?? null,
      timestamp: r['timestamp'] ?? null,
      repo: r['repo'] ?? null,
      commit: r['commit'] ?? null,
      source: r['source'] ?? null,
      scope: r['scope'] ?? null,
      target_type: r['target_type'] ?? null,
      pages: Number(r['pages']),
      total: Number(r['total']),
      violation: Number(r['violation']),
      likely: Number(r['likely']),
      needs_review: Number(r['needs_review']),
      truncated: Number(r['truncated']),
    }));
  }

  /** Deletes runs older than `before` (by event timestamp) and their findings. Returns the count. */
  prune(before: Date): number {
    const res = this.db
      .prepare('DELETE FROM runs WHERE timestamp < :before')
      .run({ before: before.toISOString() });
    return Number(res.changes);
  }

  /**
   * Deletes runs by id, repo and/or `before` (an ISO datetime; runs strictly older). Filters
   * combine with AND; with no filter nothing is deleted. Findings go with their run (cascade).
   */
  delete(filter: { runId?: string; repo?: string; before?: string }): number {
    const where: string[] = [];
    const params: Record<string, string> = {};
    if (filter.runId !== undefined) {
      where.push('run_id = :runId');
      params['runId'] = filter.runId;
    }
    if (filter.repo !== undefined) {
      where.push('repo = :repo');
      params['repo'] = filter.repo;
    }
    if (filter.before !== undefined) {
      where.push('timestamp < :before');
      params['before'] = new Date(filter.before).toISOString();
    }
    if (where.length === 0) return 0;
    const res = this.db.prepare(`DELETE FROM runs WHERE ${where.join(' AND ')}`).run(params);
    return Number(res.changes);
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }
}
