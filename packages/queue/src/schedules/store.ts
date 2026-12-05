import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { migrate } from '../sqlite/migrations.js';
import { nextRun, parseCron } from './cron.js';

/** A recurring scan: what to scan, when (cron, UTC), and who to tell about new violations. */
export interface Schedule<TConfig = unknown> {
  id: string;
  name?: string;
  targets: string[];
  /** Five-field cron expression or macro, evaluated in UTC. */
  cron: string;
  /** Scan config, same shape as `clear-a11y.config.json` (validated by the caller). */
  config?: TConfig;
  enabled: boolean;
  /** Called with a summary when a run finds new violations. */
  webhookUrl?: string;
  /** Next time the scheduler will enqueue a run (absent while disabled). */
  nextRunAt?: string;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleInput<TConfig = unknown> {
  name?: string;
  targets: string[];
  cron: string;
  config?: TConfig;
  enabled?: boolean;
  webhookUrl?: string;
}

/** Fields of a schedule that can change. `null` clears an optional field. */
export interface SchedulePatch<TConfig = unknown> {
  name?: string | null;
  targets?: string[];
  cron?: string;
  config?: TConfig | null;
  enabled?: boolean;
  webhookUrl?: string | null;
}

export type ScheduleRunStatus = 'queued' | 'succeeded' | 'failed';

/** One scan a schedule started. Its live status comes from the job queue (`jobId`). */
export interface ScheduleRun<TDiff = unknown, TWebhook = unknown> {
  scheduleId: string;
  jobId: string;
  /** When the run was due (manual runs: when it was requested). */
  scheduledFor: string;
  trigger: 'schedule' | 'manual';
  /** Recorded by the worker: `queued` until the scan finished. */
  status: ScheduleRunStatus;
  /** Summary of the comparison with the previous succeeded run (set on success). */
  diff?: TDiff;
  /** What happened to the webhook call, if any. */
  webhook?: TWebhook;
  createdAt: string;
  finishedAt?: string;
}

/** A schedule that came due and was claimed by this process. */
export interface DueSchedule<TConfig = unknown> extends Schedule<TConfig> {
  /** The time it was due. */
  dueAt: string;
}

export interface ScheduleStore<TConfig = unknown> {
  create(input: ScheduleInput<TConfig>): Schedule<TConfig>;
  get(id: string): Schedule<TConfig> | undefined;
  /** Newest first. */
  list(limit?: number): Schedule<TConfig>[];
  count(): number;
  update(id: string, patch: SchedulePatch<TConfig>): Schedule<TConfig> | undefined;
  /** Deletes the schedule and its run history (scan results stay with the scans). */
  delete(id: string): boolean;
  /**
   * Atomically takes every enabled schedule whose next run time has passed and moves its next run
   * time forward, so two schedulers sharing the database never claim the same run. A schedule that
   * missed several runs (server down) runs once.
   */
  claimDue(now?: Date): DueSchedule<TConfig>[];
  addRun(run: {
    scheduleId: string;
    jobId: string;
    scheduledFor: string;
    trigger?: 'schedule' | 'manual';
  }): ScheduleRun;
  /** Newest first. */
  listRuns(scheduleId: string, limit?: number): ScheduleRun[];
  runForJob(jobId: string): ScheduleRun | undefined;
  /** The newest succeeded run of the schedule started before `jobId` (or overall, without it). */
  lastSucceeded(scheduleId: string, beforeJobId?: string): ScheduleRun | undefined;
  finishRun(
    jobId: string,
    outcome: { status: Exclude<ScheduleRunStatus, 'queued'>; diff?: unknown },
  ): ScheduleRun | undefined;
  setWebhookResult(jobId: string, webhook: unknown): ScheduleRun | undefined;
  close(): void;
}

export interface ScheduleStoreOptions {
  /** SQLite file (the queue's database works: the tables are separate). `:memory:` for tests. */
  path: string;
  busyTimeoutMs?: number;
  now?: () => number;
}

interface ScheduleRow {
  id: string;
  name: string | null;
  targets: string;
  cron: string;
  config: string | null;
  enabled: number;
  webhook_url: string | null;
  next_run_at: number | null;
  last_run_at: number | null;
  created_at: string;
  updated_at: string;
}

interface RunRow {
  schedule_id: string;
  job_id: string;
  scheduled_for: string;
  trigger: string;
  status: string;
  diff: string | null;
  webhook: string | null;
  created_at: string;
  finished_at: string | null;
}

const S_COLS =
  'id, name, targets, cron, config, enabled, webhook_url, next_run_at, last_run_at, created_at, updated_at';
const R_COLS =
  'schedule_id, job_id, scheduled_for, trigger, status, diff, webhook, created_at, finished_at';

const isoOf = (ms: number | null) => (ms === null ? undefined : new Date(ms).toISOString());

function toSchedule<C>(row: ScheduleRow): Schedule<C> {
  const s: Schedule<C> = {
    id: row.id,
    targets: JSON.parse(row.targets) as string[],
    cron: row.cron,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.name !== null) s.name = row.name;
  if (row.config !== null) s.config = JSON.parse(row.config) as C;
  if (row.webhook_url !== null) s.webhookUrl = row.webhook_url;
  const next = isoOf(row.next_run_at);
  if (next && s.enabled) s.nextRunAt = next;
  const last = isoOf(row.last_run_at);
  if (last) s.lastRunAt = last;
  return s;
}

function toRun(row: RunRow): ScheduleRun {
  const r: ScheduleRun = {
    scheduleId: row.schedule_id,
    jobId: row.job_id,
    scheduledFor: row.scheduled_for,
    trigger: row.trigger === 'manual' ? 'manual' : 'schedule',
    status: row.status as ScheduleRunStatus,
    createdAt: row.created_at,
  };
  if (row.diff !== null) r.diff = JSON.parse(row.diff);
  if (row.webhook !== null) r.webhook = JSON.parse(row.webhook);
  if (row.finished_at !== null) r.finishedAt = row.finished_at;
  return r;
}

/**
 * Schedules and their run history in SQLite (`node:sqlite`, migration v2 of the queue database).
 * Validation of targets, config and webhook URLs is the caller's job (the server applies its scan
 * policy and SSRF rules); the store validates the cron expression.
 */
export async function createScheduleStore<TConfig = unknown>(
  options: ScheduleStoreOptions,
): Promise<ScheduleStore<TConfig>> {
  const { DatabaseSync: Database } = await import('node:sqlite');
  if (options.path !== ':memory:') mkdirSync(dirname(options.path), { recursive: true });
  const db: DatabaseSync = new Database(options.path);
  const now = options.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  let closed = false;
  try {
    db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(options.busyTimeoutMs ?? 5000))}`);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db);
  } catch (err) {
    db.close();
    throw err;
  }

  const sOne = (sql: string, ...p: SQLInputValue[]) => {
    const row = db.prepare(sql).get(...p) as ScheduleRow | undefined;
    return row ? toSchedule<TConfig>(row) : undefined;
  };
  const rOne = (sql: string, ...p: SQLInputValue[]) => {
    const row = db.prepare(sql).get(...p) as RunRow | undefined;
    return row ? toRun(row) : undefined;
  };
  const nextAt = (cron: string, from: number) => nextRun(parseCron(cron), new Date(from)).getTime();

  return {
    create(input) {
      const at = iso();
      const enabled = input.enabled !== false;
      return sOne(
        `INSERT INTO schedules (id, name, targets, cron, config, enabled, webhook_url, next_run_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${S_COLS}`,
        randomUUID(),
        input.name ?? null,
        JSON.stringify(input.targets),
        input.cron.trim(),
        input.config === undefined ? null : JSON.stringify(input.config),
        enabled ? 1 : 0,
        input.webhookUrl ?? null,
        nextAt(input.cron, now()),
        at,
        at,
      ) as Schedule<TConfig>;
    },
    get: (id) => sOne(`SELECT ${S_COLS} FROM schedules WHERE id = ?`, id),
    list(limit = 100) {
      const rows = db
        .prepare(`SELECT ${S_COLS} FROM schedules ORDER BY seq DESC LIMIT ?`)
        .all(Math.max(1, Math.min(limit, 1000))) as unknown as ScheduleRow[];
      return rows.map((r) => toSchedule<TConfig>(r));
    },
    count: () =>
      Number((db.prepare('SELECT COUNT(*) AS n FROM schedules').get() as { n: number }).n),
    update(id, patch) {
      const current = sOne(`SELECT ${S_COLS} FROM schedules WHERE id = ?`, id);
      if (!current) return undefined;
      const cron = patch.cron?.trim() ?? current.cron;
      const enabled = patch.enabled ?? current.enabled;
      const reschedule = patch.cron !== undefined || (patch.enabled === true && !current.enabled);
      const set: string[] = ['updated_at = ?'];
      const values: SQLInputValue[] = [iso()];
      const field = (column: string, value: SQLInputValue) => {
        set.push(`${column} = ?`);
        values.push(value);
      };
      if (patch.name !== undefined) field('name', patch.name);
      if (patch.targets !== undefined) field('targets', JSON.stringify(patch.targets));
      if (patch.cron !== undefined) field('cron', cron);
      if (patch.config !== undefined)
        field('config', patch.config === null ? null : JSON.stringify(patch.config));
      if (patch.enabled !== undefined) field('enabled', enabled ? 1 : 0);
      if (patch.webhookUrl !== undefined) field('webhook_url', patch.webhookUrl);
      if (reschedule) field('next_run_at', nextAt(cron, now()));
      return sOne(
        `UPDATE schedules SET ${set.join(', ')} WHERE id = ? RETURNING ${S_COLS}`,
        ...values,
        id,
      );
    },
    delete(id) {
      return db.prepare('DELETE FROM schedules WHERE id = ?').run(id).changes > 0;
    },
    claimDue(at = new Date(now())) {
      const t = at.getTime();
      const due = db
        .prepare(
          `SELECT ${S_COLS} FROM schedules WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at`,
        )
        .all(t) as unknown as ScheduleRow[];
      const claimed: DueSchedule<TConfig>[] = [];
      for (const row of due) {
        let next: number | null;
        try {
          next = nextAt(row.cron, t);
        } catch {
          next = null; // never runs again (stored before validation tightened): stop it
        }
        const updated = sOne(
          `UPDATE schedules SET next_run_at = ?, last_run_at = ?, updated_at = ?
           WHERE id = ? AND enabled = 1 AND next_run_at = ? RETURNING ${S_COLS}`,
          next,
          t,
          new Date(t).toISOString(),
          row.id,
          row.next_run_at,
        );
        if (updated)
          claimed.push({ ...updated, dueAt: new Date(row.next_run_at as number).toISOString() });
      }
      return claimed;
    },
    addRun(run) {
      return rOne(
        `INSERT INTO schedule_runs (schedule_id, job_id, scheduled_for, trigger, created_at)
         VALUES (?, ?, ?, ?, ?) RETURNING ${R_COLS}`,
        run.scheduleId,
        run.jobId,
        run.scheduledFor,
        run.trigger ?? 'schedule',
        iso(),
      ) as ScheduleRun;
    },
    listRuns(scheduleId, limit = 50) {
      const rows = db
        .prepare(
          `SELECT ${R_COLS} FROM schedule_runs WHERE schedule_id = ? ORDER BY seq DESC LIMIT ?`,
        )
        .all(scheduleId, Math.max(1, Math.min(limit, 1000))) as unknown as RunRow[];
      return rows.map(toRun);
    },
    runForJob: (jobId) => rOne(`SELECT ${R_COLS} FROM schedule_runs WHERE job_id = ?`, jobId),
    lastSucceeded(scheduleId, beforeJobId) {
      return beforeJobId
        ? rOne(
            `SELECT ${R_COLS} FROM schedule_runs WHERE schedule_id = ? AND status = 'succeeded'
             AND seq < (SELECT seq FROM schedule_runs WHERE job_id = ?) ORDER BY seq DESC LIMIT 1`,
            scheduleId,
            beforeJobId,
          )
        : rOne(
            `SELECT ${R_COLS} FROM schedule_runs WHERE schedule_id = ? AND status = 'succeeded'
             ORDER BY seq DESC LIMIT 1`,
            scheduleId,
          );
    },
    finishRun(jobId, outcome) {
      return rOne(
        `UPDATE schedule_runs SET status = ?, diff = ?, finished_at = ? WHERE job_id = ? RETURNING ${R_COLS}`,
        outcome.status,
        outcome.diff === undefined ? null : JSON.stringify(outcome.diff),
        iso(),
        jobId,
      );
    },
    setWebhookResult(jobId, webhook) {
      return rOne(
        `UPDATE schedule_runs SET webhook = ? WHERE job_id = ? RETURNING ${R_COLS}`,
        JSON.stringify(webhook),
        jobId,
      );
    },
    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
