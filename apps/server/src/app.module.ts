import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  Inject,
  Logger,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
  type OnModuleInit,
  type Provider,
  type Type,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { openAtlasStore } from '@clear-a11y/atlas';
import { createBullQueue, createScheduleStore, createSqliteQueue } from '@clear-a11y/queue';
import type { ScanJobPayload, ScanJobResult } from '@clear-a11y/queue';
import { scan } from '@clear-a11y/runner';
import { AtlasController } from './atlas/atlas.controller.js';
import { AtlasService } from './atlas/atlas.service.js';
import type { ServerConfig } from './config.js';
import { HealthController } from './health.controller.js';
import { RunsController } from './runs/runs.controller.js';
import { McpController, McpOriginGuard } from './mcp/mcp.controller.js';
import { McpService } from './mcp/mcp.service.js';
import { ScansController } from './scans/scans.controller.js';
import { ScansService } from './scans/scans.service.js';
import { ScheduleRunsService } from './schedules/schedule-runs.service.js';
import { SchedulesController } from './schedules/schedules.controller.js';
import { SchedulesService } from './schedules/schedules.service.js';
import { sendWebhook } from './schedules/webhook.js';
import { AuthGuard } from './security/auth.guard.js';
import { ScanRateLimitGuard } from './security/rate-limit.js';
import { systemLookup } from '@clear-a11y/browser';
import { ResultStore } from './storage/result-store.js';
import { RunStore } from './storage/run-store.js';
import {
  ATLAS_STORE,
  DNS_LOOKUP,
  JOB_QUEUE,
  MCP_LAUNCH,
  RESULT_STORE,
  RUN_STORE,
  SCAN_FN,
  SCHEDULE_STORE,
  SERVER_CONFIG,
  WEBHOOK_SENDER,
  type BrowserLauncher,
  type Lookup,
  type ScanFn,
  type ScanQueue,
  type ScanScheduleStore,
  type WebhookSender,
} from './tokens.js';
import { WorkerService } from './worker/worker.service.js';

const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Swappable pieces, for tests. */
export interface AppOverrides {
  queue?: ScanQueue;
  scan?: ScanFn;
  lookup?: Lookup;
  scheduleStore?: ScanScheduleStore;
  webhook?: WebhookSender;
  /** Browser for the /mcp endpoint. */
  mcpLaunch?: BrowserLauncher;
}

/** SQLite at `CLEAR_A11Y_DB` by default; BullMQ when `REDIS_URL` is set. */
export function openQueue(config: ServerConfig): Promise<ScanQueue> {
  return config.redisUrl
    ? createBullQueue<ScanJobPayload, ScanJobResult>({ url: config.redisUrl })
    : createSqliteQueue<ScanJobPayload, ScanJobResult>({ path: config.dbPath });
}

@Module({})
export class AppModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('RunRetention');
  private pruneTimer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(RUN_STORE) private readonly runs: RunStore,
    @Inject(SERVER_CONFIG) private readonly config: ServerConfig,
  ) {}

  /** With a retention setting: prune once now, then every 24 hours. */
  onModuleInit(): void {
    const days = this.config.analyticsRetentionDays;
    if (days <= 0) return;
    const prune = (): void => {
      try {
        const n = this.runs.prune(new Date(Date.now() - days * 86_400_000));
        this.logger.log(`Pruned ${n} run(s) older than ${days} day(s).`);
      } catch (err) {
        this.logger.error(`Pruning old runs failed: ${err instanceof Error ? err.message : err}`);
      }
    };
    prune();
    this.pruneTimer = setInterval(prune, PRUNE_INTERVAL_MS);
    this.pruneTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.runs.close();
  }

  static forRoot(config: ServerConfig, overrides: AppOverrides = {}): DynamicModule {
    const providers: Provider[] = [
      { provide: SERVER_CONFIG, useValue: config },
      { provide: JOB_QUEUE, useFactory: () => overrides.queue ?? openQueue(config) },
      { provide: SCAN_FN, useValue: overrides.scan ?? scan },
      { provide: RESULT_STORE, useValue: new ResultStore(config.dataDir) },
      { provide: DNS_LOOKUP, useValue: overrides.lookup ?? systemLookup },
      {
        // Schedules always live in SQLite (the queue's database file), with BullMQ too.
        provide: SCHEDULE_STORE,
        useFactory: () => overrides.scheduleStore ?? createScheduleStore({ path: config.dbPath }),
      },
      {
        provide: WEBHOOK_SENDER,
        useFactory: (lookup: Lookup): WebhookSender =>
          overrides.webhook ??
          ((url, payload) =>
            sendWebhook(url, payload, {
              allowlist: config.allowedWebhooks,
              lookup,
              ...(config.webhookSecret ? { secret: config.webhookSecret } : {}),
            })),
        inject: [DNS_LOOKUP],
      },
      { provide: RUN_STORE, useFactory: () => RunStore.open(config.analyticsDbPath) },
      {
        // Atlas (RFC 0003): closed by AtlasService on shutdown.
        provide: ATLAS_STORE,
        useFactory: () => {
          mkdirSync(dirname(config.atlasDbPath), { recursive: true });
          return openAtlasStore(config.atlasDbPath);
        },
      },
      AtlasService,
      { provide: APP_GUARD, useClass: AuthGuard },
      ScanRateLimitGuard,
      ScansService,
      SchedulesService,
      ScheduleRunsService,
      WorkerService,
    ];
    const controllers: Type[] = [
      HealthController,
      ScansController,
      SchedulesController,
      RunsController,
      AtlasController,
    ];
    if (config.mcp) {
      // The remote MCP endpoint exists only when turned on (CLEAR_A11Y_MCP=on).
      controllers.push(McpController);
      providers.push(
        { provide: MCP_LAUNCH, useValue: overrides.mcpLaunch },
        McpService,
        McpOriginGuard,
      );
    }
    return { module: AppModule, controllers, providers };
  }
}
