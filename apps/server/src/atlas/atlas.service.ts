import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { ScanIndexEntry, ScanResult } from '@clear-a11y/core';
import {
  createAtlasRoutes,
  reportId,
  type ActorInput,
  type AtlasRoute,
  type AtlasStore,
} from '@clear-a11y/atlas';
import {
  isAppScanJobPayload,
  type Job,
  type ScanJobPayload,
  type ScanJobResult,
} from '@clear-a11y/queue';
import { parseScanResult } from '@clear-a11y/reporter';
import { buildIndexEntry } from '@clear-a11y/runner';
import type { ServerConfig } from '../config.js';
import { scheduleCoverage } from '../schedules/schedule-runs.service.js';
import { ResultStore } from '../storage/result-store.js';
import {
  ATLAS_STORE,
  JOB_QUEUE,
  RESULT_STORE,
  SCHEDULE_STORE,
  SERVER_CONFIG,
  type ScanQueue,
  type ScanScheduleStore,
} from '../tokens.js';

/** Recorded as the sender of every scan this server ran (RFC 0003 actors). */
export const SERVER_ACTOR: ActorInput = {
  id: 'server',
  kind: 'client',
  clientType: 'server',
  displayName: 'Server scans',
};

/** Succeeded scans the start-up backfill looks at: the newest ones, at most this many. */
export const ATLAS_BACKFILL_MAX = 1000;

type ScanJob = Job<ScanJobPayload, ScanJobResult>;

/**
 * The index entry (RFC 0002) of a scheduled scan, built the way run analytics describes it
 * (`source: "schedule"`, the schedule's engine narrowing and opt-in families), so Atlas applies
 * the same lifecycle rules as the dashboard. Its `report` is the report's path under `DATA_DIR`.
 */
export function scheduledScanEntry(job: ScanJob, result: ScanResult): ScanIndexEntry {
  return {
    ...buildIndexEntry(result, {
      source: 'schedule',
      target: isAppScanJobPayload(job.payload) ? 'app' : 'url',
      ...scheduleCoverage(job.payload, result),
      scanId: job.id,
    }),
    report: `scans/${job.id}/report.json`,
  };
}

/**
 * Atlas on the server (RFC 0003, delivery step 6): owns the store at `<DATA_DIR>/atlas.db` and the
 * route table, ingests every scan this server finishes, and at start-up backfills finished scans
 * Atlas doesn't have yet. Ingest never fails a scan: problems are logged.
 *
 * Scheduled scans carry an index entry, so a later scheduled scan can mark findings fixed. Scans
 * started with `POST /scans` have no run-analytics source of their own, so they are stored
 * without one: they open and reopen findings but never mark one fixed.
 */
@Injectable()
export class AtlasService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Atlas');
  readonly routes: AtlasRoute[];
  private closed = false;
  private backfilling: Promise<number> | undefined;

  constructor(
    @Inject(SERVER_CONFIG) config: ServerConfig,
    @Inject(ATLAS_STORE) private readonly store: AtlasStore,
    @Inject(RESULT_STORE) private readonly results: ResultStore,
    @Inject(JOB_QUEUE) private readonly queue: ScanQueue,
    @Inject(SCHEDULE_STORE) private readonly schedules: ScanScheduleStore,
  ) {
    this.routes = createAtlasRoutes(store, { openRead: config.atlasOpenRead });
  }

  onApplicationBootstrap(): void {
    this.backfilling = this.backfill();
  }

  /** Resolves when the start-up backfill has finished (tests). */
  ready(): Promise<number> {
    return this.backfilling ?? Promise.resolve(0);
  }

  /**
   * Ingests the newest succeeded scans (at most `ATLAS_BACKFILL_MAX`), oldest first, skipping
   * reports Atlas already has. Returns how many were stored.
   */
  async backfill(): Promise<number> {
    let jobs: ScanJob[];
    try {
      jobs = await this.queue.list({ status: 'succeeded', limit: ATLAS_BACKFILL_MAX });
    } catch (err) {
      this.log.warn(`Could not list finished scans for Atlas: ${(err as Error).message}`);
      return 0;
    }
    let stored = 0;
    for (const job of [...jobs].reverse()) {
      if (this.closed) break;
      if (await this.ingestJob(job)) stored++;
    }
    if (stored > 0) this.log.log(`Added ${stored} earlier scan(s) to Atlas.`);
    return stored;
  }

  /**
   * Stores one finished scan in Atlas. `result` saves reading the report again when the caller has
   * it. True when Atlas stored it now; false when it was there already, has no report, or failed.
   * Never throws.
   */
  async ingestJob(job: ScanJob, result?: ScanResult): Promise<boolean> {
    if (this.closed) return false;
    try {
      const reportJson = await this.results.loadText(job.id);
      if (reportJson === undefined || this.closed) return false;
      if (this.store.getScan(reportId(reportJson))) return false;
      const scheduled = this.schedules.runForJob(job.id) !== undefined;
      const entry = scheduled
        ? scheduledScanEntry(job, result ?? parseScanResult(reportJson))
        : undefined;
      const { created } = this.store.ingest({
        reportJson,
        ...(entry ? { entry } : {}),
        reportPath: this.results.reportPath(job.id),
        actor: SERVER_ACTOR,
        receivedAt: job.finishedAt ?? new Date().toISOString(),
      });
      return created;
    } catch (err) {
      this.log.warn(`[${job.id}] Could not add the scan to Atlas: ${(err as Error).message}`);
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.closed = true;
    await this.backfilling?.catch(() => undefined);
    this.store.close();
  }
}
