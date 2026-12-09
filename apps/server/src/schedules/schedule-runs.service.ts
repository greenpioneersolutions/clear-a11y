import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  diffScans,
  isValidRepoName,
  resolveConfig,
  stableHash,
  type OptInFamily,
  type RunDiff,
  type ScanResult,
} from '@clear-a11y/core';
import {
  startScheduler,
  type Job,
  type ScanJobPayload,
  type ScanJobResult,
  type ScheduleRun,
  type SchedulerHandle,
} from '@clear-a11y/queue';
import {
  buildRunEvent,
  enginesNarrowedByConfig,
  optInFromConfig,
  type RunNarrowing,
} from '@clear-a11y/runner';
import type { ServerConfig } from '../config.js';
import { ResultStore } from '../storage/result-store.js';
import type { RunStore } from '../storage/run-store.js';
import {
  JOB_QUEUE,
  RESULT_STORE,
  RUN_STORE,
  SCHEDULE_STORE,
  SERVER_CONFIG,
  WEBHOOK_SENDER,
  type ScanQueue,
  type ScanScheduleStore,
  type WebhookSender,
} from '../tokens.js';
import { schedulePayload, type StoredDiffSummary } from './schedules.service.js';

/** The analytics repo stream of a schedule: `schedules/<id>`, hashed when the id is not a valid name part. */
export function scheduleStream(scheduleId: string): string {
  const name = `schedules/${scheduleId}`;
  return isValidRepoName(name) ? name : `schedules/${stableHash(scheduleId)}`;
}

/**
 * Run analytics coverage of a scheduled scan: a config that switches off a default engine or check
 * narrows the run to `engines` (an app job by its `native.*` options, see
 * `enginesNarrowedByConfig`); a crawl that stopped at its page limit (`crawl.maxPages`) left linked
 * pages unchecked, so the run is narrowed to the pages it scanned. `optIn` lists the opt-in rule
 * families (AI judges, PDF, personas) the job's config had on.
 */
export function scheduleCoverage(
  payload: { kind?: ScanJobPayload['kind']; config?: ScanJobPayload['config'] },
  result: Pick<ScanResult, 'pages'>,
): { narrowed?: RunNarrowing; optIn: OptInFamily[] } {
  const config = resolveConfig(payload.config ?? {});
  // A job without `kind` is a URL scan (jobs queued before app scans existed have none).
  const kind = payload.kind === 'app' ? 'app' : 'url';
  const capped =
    config.crawl.enabled && new Set(result.pages.map((p) => p.url)).size >= config.crawl.maxPages;
  const narrowed: RunNarrowing | undefined = enginesNarrowedByConfig(config, kind)
    ? 'engines'
    : capped
      ? 'pages'
      : undefined;
  return { ...(narrowed ? { narrowed } : {}), optIn: optInFromConfig(config, kind) };
}

/** The most new violations a webhook body lists (the full list is at `links.diff`). */
export const WEBHOOK_MAX_VIOLATIONS = 20;

export const WEBHOOK_EVENT = 'clear-a11y.schedule.new_violations';

/** The body POSTed to a schedule's webhook when a run finds new violations. */
export function webhookPayload(
  schedule: { id: string; name?: string },
  run: Pick<ScheduleRun, 'jobId' | 'scheduledFor'> & { finishedAt: string },
  baselineJobId: string,
  diff: RunDiff,
) {
  const violations = diff.new.filter((f) => f.tier === 'violation');
  return {
    event: WEBHOOK_EVENT,
    schedule: { id: schedule.id, ...(schedule.name ? { name: schedule.name } : {}) },
    run: {
      jobId: run.jobId,
      baselineJobId,
      scheduledFor: run.scheduledFor,
      finishedAt: run.finishedAt,
    },
    summary: diff.summary,
    newViolations: violations.slice(0, WEBHOOK_MAX_VIOLATIONS).map((f) => ({
      ruleId: f.ruleId,
      wcag: f.wcag,
      url: f.page.url,
      selector: f.target.selector,
      message: f.message.length > 300 ? `${f.message.slice(0, 299)}…` : f.message,
    })),
    links: {
      diff: `/schedules/${schedule.id}/latest-diff`,
      report: `/scans/${run.jobId}/report?format=html`,
    },
  };
}

/**
 * The scheduled side of scans: runs the scheduler loop (`CLEAR_A11Y_SCHEDULER`), and when a
 * schedule's scan finishes, compares it with the schedule's previous succeeded run, stores the
 * diff and calls the webhook if the run found new violations. The first run has nothing to compare
 * with, so it never calls the webhook.
 */
@Injectable()
export class ScheduleRunsService {
  private readonly log = new Logger('Scheduler');
  private scheduler?: SchedulerHandle;

  constructor(
    @Inject(SERVER_CONFIG) private readonly config: ServerConfig,
    @Inject(SCHEDULE_STORE) private readonly store: ScanScheduleStore,
    @Inject(JOB_QUEUE) private readonly queue: ScanQueue,
    @Inject(RESULT_STORE) private readonly results: ResultStore,
    @Inject(WEBHOOK_SENDER) private readonly sendWebhook: WebhookSender,
    @Inject(RUN_STORE) private readonly runs: RunStore,
  ) {}

  start(): void {
    if (!this.config.scheduler) {
      this.log.log('Scheduler off (CLEAR_A11Y_SCHEDULER=off).');
      return;
    }
    this.scheduler = startScheduler({
      store: this.store,
      queue: this.queue,
      toPayload: schedulePayload,
      onError: (err) => this.log.error(`Scheduler pass failed: ${(err as Error).message}`),
      onTick: (r) => {
        for (const s of r.skipped) this.log.warn(`Skipped schedule ${s.scheduleId}: ${s.reason}`);
      },
    });
    this.log.log('Scheduler started (cron times are UTC).');
  }

  /** Runs one scheduler pass now (tests). */
  tick() {
    return this.scheduler?.tick();
  }

  /** Called by the worker after a scan succeeded. Never throws: the scan itself succeeded. */
  async onSucceeded(job: Job<ScanJobPayload, ScanJobResult>, result: ScanResult): Promise<void> {
    try {
      const run = this.store.runForJob(job.id);
      if (!run) return;
      const baselineRun = this.store.lastSucceeded(run.scheduleId, job.id);
      const baseline = baselineRun ? await this.results.load(baselineRun.jobId) : undefined;
      const baselineJobId = baseline ? baselineRun?.jobId : undefined;
      const diff = diffScans(baseline, result);
      await this.results.saveDiff(job.id, diff);
      const summary: StoredDiffSummary = {
        ...diff.summary,
        ...(baselineJobId ? { baselineJobId } : {}),
      };
      const finished = this.store.finishRun(job.id, { status: 'succeeded', diff: summary });

      try {
        this.runs.add(
          buildRunEvent(result, {
            target: 'url',
            source: 'schedule',
            scope: 'full',
            ...scheduleCoverage(job.payload, result),
            repo: scheduleStream(run.scheduleId),
          }),
        );
      } catch (err) {
        this.log.warn(`[${job.id}] Could not record run analytics: ${(err as Error).message}`);
      }

      const schedule = this.store.get(run.scheduleId);
      if (!schedule?.webhookUrl || !baselineJobId || diff.summary.newByTier.violation < 1) return;
      const payload = webhookPayload(
        schedule,
        { ...run, finishedAt: finished?.finishedAt ?? new Date().toISOString() },
        baselineJobId,
        diff,
      );
      const outcome = await this.sendWebhook(schedule.webhookUrl, payload);
      this.store.setWebhookResult(job.id, outcome);
      if (outcome.status === 'failed')
        this.log.warn(`[${job.id}] Webhook for schedule ${schedule.id} failed: ${outcome.error}`);
    } catch (err) {
      this.log.error(`[${job.id}] Could not record the schedule run: ${(err as Error).message}`);
    }
  }

  /** Called by the worker when a scan attempt failed; recorded once no retry is left. */
  onFailed(job: Job<ScanJobPayload, ScanJobResult>): void {
    if (job.attempts < job.maxAttempts) return;
    try {
      this.store.finishRun(job.id, { status: 'failed' });
    } catch (err) {
      this.log.error(`[${job.id}] Could not record the failed run: ${(err as Error).message}`);
    }
  }

  /** Stops the loop and closes the store (after the workers stopped). */
  async close(): Promise<void> {
    await this.scheduler?.stop();
    this.store.close();
  }
}
