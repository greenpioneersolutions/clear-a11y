import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { AnyRunEvent, Tier } from '@clear-a11y/core';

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
}

const SCHEMA_VERSION = 1;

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
  truncated    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS runs_repo ON runs (repo);
CREATE TABLE IF NOT EXISTS run_findings (
  run_id     TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL,
  rule_id    TEXT NOT NULL,
  tier       TEXT NOT NULL,
  PRIMARY KEY (run_id, finding_id)
);
CREATE INDEX IF NOT EXISTS run_findings_rule ON run_findings (rule_id);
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
    db.exec(SCHEMA);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    return new RunStore(db);
  }

  /** Stores an event. Returns false when a run with the same id was already stored. */
  add(event: AnyRunEvent, receivedAt = new Date()): boolean {
    const { db } = this;
    db.exec('BEGIN IMMEDIATE');
    try {
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO runs (run_id, received_at, timestamp, tool_version, repo, git_commit,
             target_type, pages, total, violation, likely, needs_review, by_sc, truncated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          event.runId,
          receivedAt.toISOString(),
          event.timestamp,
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
        );
      if (Number(inserted.changes) === 0) {
        db.exec('ROLLBACK');
        return false;
      }
      const finding = db.prepare(
        'INSERT OR IGNORE INTO run_findings (run_id, finding_id, rule_id, tier) VALUES (?, ?, ?, ?)',
      );
      for (const f of event.findings) finding.run(event.runId, f.id, f.ruleId, f.tier);
      db.exec('COMMIT');
      return true;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  summary(): RunsSummary {
    const { db } = this;
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS runs, COALESCE(SUM(total), 0) AS total,
           COALESCE(SUM(violation), 0) AS violation, COALESCE(SUM(likely), 0) AS likely,
           COALESCE(SUM(needs_review), 0) AS needs_review
         FROM runs`,
      )
      .get() as Record<'runs' | 'total' | 'violation' | 'likely' | 'needs_review', number>;
    const runsByRepo = db
      .prepare(
        `SELECT repo, COUNT(*) AS runs, MAX(timestamp) AS lastRunAt
         FROM runs GROUP BY repo ORDER BY runs DESC, repo IS NULL, repo`,
      )
      .all() as { repo: string | null; runs: number; lastRunAt: string }[];
    const topRecurringRules = db
      .prepare(
        `SELECT f.rule_id AS ruleId, COUNT(DISTINCT f.run_id) AS runs,
           COUNT(DISTINCT COALESCE(r.repo, '')) AS repos, COUNT(*) AS findings
         FROM run_findings f JOIN runs r ON r.run_id = f.run_id
         GROUP BY f.rule_id ORDER BY runs DESC, findings DESC, ruleId LIMIT 10`,
      )
      .all() as { ruleId: string; runs: number; repos: number; findings: number }[];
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
    };
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }
}
