import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { resolveConfig, type ClearA11yConfig, type ScanResult } from '@clear-a11y/core';
import { scanApp, type AppScanOptions, type ScanOptions } from '@clear-a11y/runner';
import {
  isAppScanJobPayload,
  processJobs,
  type AppScanJobPayload,
  type Job,
  type JobContext,
  type JobProgress,
  type Processor,
  type ScanJobPayload,
  type ScanJobResult,
} from '@clear-a11y/queue';
import { AtlasService } from '../atlas/atlas.service.js';
import type { ServerConfig } from '../config.js';
import { APP_SCANS_OFF, ScansService } from '../scans/scans.service.js';
import { ScheduleRunsService } from '../schedules/schedule-runs.service.js';
import { ResultStore } from '../storage/result-store.js';
import {
  DNS_LOOKUP,
  JOB_QUEUE,
  RESULT_STORE,
  SCAN_FN,
  SERVER_CONFIG,
  type Lookup,
  type ScanFn,
  type ScanQueue,
} from '../tokens.js';

/** Injection token for the app scan function (`scanApp` from @clear-a11y/runner by default). */
export const SCAN_APP_FN = Symbol('SCAN_APP_FN');
export type ScanAppFn = (options: AppScanOptions) => Promise<ScanResult>;

/**
 * The resolved config of an app scan job: the job's config with `native` filled from the job
 * (app id, build, platform, screens) and the server's Appium URL, which a request cannot change.
 */
export function appScanConfig(payload: AppScanJobPayload, appiumUrl: string): ClearA11yConfig {
  const input = payload.config ?? {};
  return resolveConfig({
    ...input,
    native: {
      ...(input.native ?? {}),
      appId: payload.appId,
      ...(payload.app !== undefined ? { app: payload.app } : {}),
      ...(payload.platform !== undefined ? { platform: payload.platform } : {}),
      ...(payload.screens !== undefined ? { screens: payload.screens } : {}),
      appiumUrl,
    },
  });
}

/**
 * In-process worker: claims scan jobs, runs `scan` (URL jobs) or `scanApp` (app jobs, only when
 * `CLEAR_A11Y_ALLOW_APP_SCANS` is on) from @clear-a11y/runner, stores the ScanResult and records a
 * small summary as the job result, then adds the scan to Atlas. `CLEAR_A11Y_WORKERS` sets the
 * concurrency (0 = no worker in this process). Closes the queue on shutdown.
 */
@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Worker');
  private processor?: Processor;
  private readonly scanApp: ScanAppFn;

  constructor(
    @Inject(SERVER_CONFIG) private readonly config: ServerConfig,
    @Inject(JOB_QUEUE) private readonly queue: ScanQueue,
    @Inject(RESULT_STORE) private readonly store: ResultStore,
    @Inject(SCAN_FN) private readonly scan: ScanFn,
    @Inject(ScansService) private readonly scans: ScansService,
    @Inject(ScheduleRunsService) private readonly scheduled: ScheduleRunsService,
    @Inject(DNS_LOOKUP) private readonly lookup: Lookup,
    @Optional() @Inject(SCAN_APP_FN) scanAppFn?: ScanAppFn,
    @Optional() @Inject(AtlasService) private readonly atlas?: AtlasService,
  ) {
    this.scanApp = scanAppFn ?? scanApp;
  }

  onApplicationBootstrap(): void {
    this.scheduled.start();
    if (this.config.workers < 1) {
      this.log.log('No in-process workers (CLEAR_A11Y_WORKERS=0).');
      return;
    }
    this.processor = processJobs(this.queue, (job, ctx) => this.run(job, ctx), {
      concurrency: this.config.workers,
      onError: (err) => this.log.error(`Queue error: ${(err as Error).message ?? String(err)}`),
    });
    this.log.log(`Started ${this.config.workers} worker(s) on the ${this.queue.kind} queue.`);
  }

  async run(job: Job<ScanJobPayload, ScanJobResult>, ctx: JobContext): Promise<ScanJobResult> {
    try {
      return await this.runScan(job, ctx);
    } catch (err) {
      this.scheduled.onFailed(job);
      throw err;
    }
  }

  private async runScan(
    job: Job<ScanJobPayload, ScanJobResult>,
    ctx: JobContext,
  ): Promise<ScanJobResult> {
    const payload = job.payload;
    if (isAppScanJobPayload(payload)) return this.runAppScan(job, payload, ctx);
    // Check targets again right before scanning: DNS answers can change after submission.
    await this.scans.assertTargetsAllowed(payload);
    const dir = await this.store.prepare(job.id);
    const log: NonNullable<ScanOptions['log']> = this.jobLog(job.id);
    let last = Promise.resolve();
    const result = await this.scan({
      targets: payload.targets,
      config: payload.config ?? {},
      outDir: dir,
      log,
      // Every browser request, redirect hop and sub-resource goes through the egress guard.
      egress: {
        allowlist: this.config.allowedTargets,
        lookup: this.lookup,
        onBlock: (b) =>
          this.log.warn(`[${job.id}] Blocked browser request to ${b.target}: ${b.reason}`),
      },
      signal: ctx.signal,
      onProgress: (p) => {
        const progress = { done: p.done, total: p.total, ...(p.url ? { message: p.url } : {}) };
        last = last.then(() => ctx.report(progress)).catch(() => undefined);
      },
    });
    await last;
    return this.finish(job, result);
  }

  /** An app scan: drives the emulator, simulator or device behind the server's Appium URL. */
  private async runAppScan(
    job: Job<ScanJobPayload, ScanJobResult>,
    payload: AppScanJobPayload,
    ctx: JobContext,
  ): Promise<ScanJobResult> {
    // Checked again here: the job may have been queued before the setting was turned off, or by
    // another process sharing the queue.
    if (!this.config.allowAppScans) throw new Error(APP_SCANS_OFF);
    const config = appScanConfig(payload, this.config.appiumUrl);
    const dir = await this.store.prepare(job.id);
    const log: NonNullable<AppScanOptions['log']> = this.jobLog(job.id);
    const total = Math.max(1, config.native.screens.length);
    let done = 0;
    let last = Promise.resolve();
    const report = (progress: JobProgress) => {
      last = last.then(() => ctx.report(progress)).catch(() => undefined);
    };
    report({ done, total, message: `app://${payload.appId}` });
    const result = await this.scanApp({
      config,
      outDir: dir,
      log,
      signal: ctx.signal,
      onScreen: (screen) => {
        done += 1;
        // Exploring can find screens beyond the listed ones.
        report({ done, total: Math.max(total, done), message: screen });
      },
    });
    await last;
    return this.finish(job, result);
  }

  private jobLog(jobId: string) {
    return {
      debug: (): void => undefined,
      info: (): void => undefined,
      warn: (message: string): void => this.log.warn(`[${jobId}] ${message}`),
      error: (message: string): void => this.log.error(`[${jobId}] ${message}`),
    };
  }

  private async finish(
    job: Job<ScanJobPayload, ScanJobResult>,
    result: ScanResult,
  ): Promise<ScanJobResult> {
    const resultRef = await this.store.save(job.id, result);
    await this.scheduled.onSucceeded(job, result);
    // Never throws: Atlas problems are logged and the scan still succeeds.
    await this.atlas?.ingestJob(job, result);
    return {
      resultRef,
      summary: result.summary,
      pages: result.pages.length,
      errors: result.errors.length,
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.processor?.stop();
    await this.scheduled.close();
    await this.queue.close();
  }
}
