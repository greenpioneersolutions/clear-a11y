import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { RunDiff, RunDiffSummary } from '@clear-a11y/core';
import type { JobStatus, Schedule, ScheduleRun, ScanJobPayload } from '@clear-a11y/queue';
import type { ServerConfig } from '../config.js';
import { issuesOf, ScansService, toView } from '../scans/scans.service.js';
import { createScanRequestSchema } from '../scans/dto.js';
import type { Lookup } from '@clear-a11y/browser';
import { ResultStore } from '../storage/result-store.js';
import {
  DNS_LOOKUP,
  JOB_QUEUE,
  RESULT_STORE,
  SCHEDULE_STORE,
  SERVER_CONFIG,
  type ScanQueue,
  type ScanScheduleStore,
} from '../tokens.js';
import {
  cronProblem,
  isScheduleId,
  ScheduleCreateSchema,
  ScheduleUpdateSchema,
  type ScheduleCreate,
} from './dto.js';
import { checkWebhookUrl, type WebhookResult } from './webhook.js';

type Config = ScanJobPayload['config'];

/** What the API shows for a schedule. The webhook URL is never echoed: it often holds a secret. */
export interface ScheduleView {
  id: string;
  name?: string;
  targets: string[];
  cron: string;
  timezone: 'UTC';
  config?: Config;
  enabled: boolean;
  webhook?: { origin: string };
  nextRunAt?: string;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
  links: { self: string; runs: string; latestDiff: string };
}

/** The diff summary stored with each succeeded run. */
export interface StoredDiffSummary extends RunDiffSummary {
  /** The run it was compared with; absent for the first succeeded run. */
  baselineJobId?: string;
}

export interface ScheduleRunView {
  jobId: string;
  trigger: ScheduleRun['trigger'];
  scheduledFor: string;
  /** Live status of the scan job. */
  status: JobStatus | 'missing';
  createdAt: string;
  finishedAt?: string;
  error?: string;
  summary?: unknown;
  diff?: StoredDiffSummary;
  webhook?: WebhookResult;
  links: { scan: string; report?: string };
}

export function toScheduleView(s: Schedule<Config>): ScheduleView {
  const self = `/schedules/${s.id}`;
  const view: ScheduleView = {
    id: s.id,
    targets: s.targets,
    cron: s.cron,
    timezone: 'UTC',
    enabled: s.enabled,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    links: { self, runs: `${self}/runs`, latestDiff: `${self}/latest-diff` },
  };
  if (s.name) view.name = s.name;
  if (s.config) view.config = s.config;
  if (s.webhookUrl) view.webhook = { origin: new URL(s.webhookUrl).origin };
  if (s.nextRunAt) view.nextRunAt = s.nextRunAt;
  if (s.lastRunAt) view.lastRunAt = s.lastRunAt;
  return view;
}

/** Job payload for a schedule's scan. */
export function schedulePayload(s: Pick<Schedule<Config>, 'id' | 'name' | 'targets' | 'config'>) {
  const label = `schedule: ${s.name ?? s.id}`.slice(0, 200);
  return {
    targets: s.targets,
    ...(s.config ? { config: s.config } : {}),
    label,
  } satisfies ScanJobPayload;
}

@Injectable()
export class SchedulesService {
  private readonly scanSchema: ReturnType<typeof createScanRequestSchema>;

  constructor(
    @Inject(SERVER_CONFIG) private readonly config: ServerConfig,
    @Inject(SCHEDULE_STORE) private readonly store: ScanScheduleStore,
    @Inject(JOB_QUEUE) private readonly queue: ScanQueue,
    @Inject(RESULT_STORE) private readonly results: ResultStore,
    @Inject(DNS_LOOKUP) private readonly lookup: Lookup,
    @Inject(ScansService) private readonly scans: ScansService,
  ) {
    this.scanSchema = createScanRequestSchema(config);
  }

  /** Applies the scan policy, the SSRF guard, the cron rules and the webhook rules. */
  private async validate(s: ScheduleCreate): Promise<void> {
    const issues: { path: string; message: string }[] = [];
    const scan = this.scanSchema.safeParse({
      targets: s.targets,
      ...(s.config ? { config: s.config } : {}),
    });
    if (!scan.success) issues.push(...issuesOf(scan.error));
    const cron = cronProblem(s.cron, this.config.minScheduleMinutes);
    if (cron) issues.push({ path: 'cron', message: cron });
    if (s.webhookUrl) {
      const hook = await checkWebhookUrl(s.webhookUrl, {
        allowlist: this.config.allowedWebhooks,
        lookup: this.lookup,
      });
      if (!hook.ok) issues.push({ path: 'webhookUrl', message: `webhook URL ${hook.reason}` });
    }
    if (issues.length) throw new BadRequestException({ message: 'Invalid schedule.', issues });
    await this.scans.assertTargetsAllowed({
      targets: s.targets,
      ...(s.config ? { config: s.config } : {}),
    });
  }

  schedule(id: string): Schedule<Config> {
    const s = isScheduleId(id) ? this.store.get(id) : undefined;
    if (!s)
      throw new NotFoundException(`No schedule with id ${isScheduleId(id) ? id : '(invalid id)'}.`);
    return s;
  }

  async create(body: unknown): Promise<ScheduleView> {
    const parsed = ScheduleCreateSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException({
        message: 'Invalid schedule.',
        issues: issuesOf(parsed.error),
      });
    const input = parsed.data;
    if (this.store.count() >= this.config.maxSchedules)
      throw new ConflictException(
        `This server keeps at most ${this.config.maxSchedules} schedules (CLEAR_A11Y_MAX_SCHEDULES).`,
      );
    await this.validate(input);
    return toScheduleView(
      this.store.create({
        targets: input.targets,
        cron: input.cron,
        ...(input.name ? { name: input.name } : {}),
        ...(input.config ? { config: input.config as Config } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.webhookUrl ? { webhookUrl: input.webhookUrl } : {}),
      }),
    );
  }

  list(limit = 100): ScheduleView[] {
    return this.store.list(limit).map(toScheduleView);
  }

  get(id: string): ScheduleView {
    return toScheduleView(this.schedule(id));
  }

  async update(id: string, body: unknown): Promise<ScheduleView> {
    const current = this.schedule(id);
    const parsed = ScheduleUpdateSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException({
        message: 'Invalid schedule.',
        issues: issuesOf(parsed.error),
      });
    const patch = parsed.data;
    // Validate the schedule as it will be after the change.
    const config = patch.config === undefined ? current.config : patch.config;
    const webhookUrl = patch.webhookUrl === undefined ? current.webhookUrl : patch.webhookUrl;
    const merged: ScheduleCreate = {
      targets: patch.targets ?? current.targets,
      cron: patch.cron ?? current.cron,
      ...(config ? { config: config as ScheduleCreate['config'] } : {}),
      ...(webhookUrl ? { webhookUrl } : {}),
    };
    await this.validate(merged);
    const updated = this.store.update(id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.targets ? { targets: patch.targets } : {}),
      ...(patch.cron ? { cron: patch.cron } : {}),
      ...(patch.config !== undefined ? { config: patch.config as Config | null } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      ...(patch.webhookUrl !== undefined ? { webhookUrl: patch.webhookUrl } : {}),
    });
    if (!updated) throw new NotFoundException(`No schedule with id ${id}.`);
    return toScheduleView(updated);
  }

  remove(id: string): void {
    this.schedule(id);
    this.store.delete(id);
  }

  /** Starts a run now, outside the cron schedule (still one at a time). */
  async runNow(id: string): Promise<ScheduleRunView> {
    const s = this.schedule(id);
    const [previous] = this.store.listRuns(id, 1);
    if (previous) {
      const job = await this.queue.get(previous.jobId);
      if (job && !['succeeded', 'failed', 'cancelled'].includes(job.status))
        throw new ConflictException('The previous run of this schedule is still in progress.');
    }
    await this.scans.assertTargetsAllowed(schedulePayload(s));
    const job = await this.queue.enqueue(schedulePayload(s), { maxAttempts: 3 });
    const run = this.store.addRun({
      scheduleId: id,
      jobId: job.id,
      scheduledFor: new Date().toISOString(),
      trigger: 'manual',
    });
    return this.runView(run);
  }

  async runView(run: ScheduleRun): Promise<ScheduleRunView> {
    const job = await this.queue.get(run.jobId);
    const view: ScheduleRunView = {
      jobId: run.jobId,
      trigger: run.trigger,
      scheduledFor: run.scheduledFor,
      status: job?.status ?? 'missing',
      createdAt: run.createdAt,
      links: { scan: `/scans/${run.jobId}` },
    };
    if (run.finishedAt) view.finishedAt = run.finishedAt;
    if (job) {
      const scan = toView(job);
      if (scan.error) view.error = scan.error;
      if (scan.summary) view.summary = scan.summary;
      if (scan.links.report) view.links.report = scan.links.report;
    }
    if (run.diff) view.diff = run.diff as StoredDiffSummary;
    if (run.webhook) view.webhook = run.webhook as WebhookResult;
    return view;
  }

  async runs(id: string, limit: number): Promise<ScheduleRunView[]> {
    this.schedule(id);
    return Promise.all(this.store.listRuns(id, limit).map((r) => this.runView(r)));
  }

  /** The newest succeeded run's comparison with the succeeded run before it. */
  async latestDiff(id: string): Promise<{
    scheduleId: string;
    jobId: string;
    baselineJobId: string | null;
    finishedAt?: string;
    diff: RunDiff;
  }> {
    this.schedule(id);
    const run = this.store.lastSucceeded(id);
    if (!run) throw new NotFoundException('This schedule has no succeeded run yet.');
    const diff = await this.results.loadDiff(run.jobId);
    if (!diff) throw new NotFoundException('The diff of the latest run is no longer stored.');
    return {
      scheduleId: id,
      jobId: run.jobId,
      baselineJobId: (run.diff as StoredDiffSummary | undefined)?.baselineJobId ?? null,
      ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
      diff,
    };
  }
}
