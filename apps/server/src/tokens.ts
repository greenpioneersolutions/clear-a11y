import type { ScanResult } from '@clear-a11y/core';
import type { JobQueue, ScanJobPayload, ScanJobResult, ScheduleStore } from '@clear-a11y/queue';
import type { BrowserSession } from '@clear-a11y/browser';
import type { ScanOptions } from '@clear-a11y/runner';
import type { Lookup } from '@clear-a11y/browser';

/** Dependency-injection tokens. Explicit tokens (no reliance on emitted type metadata). */
export const SERVER_CONFIG = Symbol('SERVER_CONFIG');
export const JOB_QUEUE = Symbol('JOB_QUEUE');
export const SCAN_FN = Symbol('SCAN_FN');
export const RESULT_STORE = Symbol('RESULT_STORE');
export const DNS_LOOKUP = Symbol('DNS_LOOKUP');
export const SCHEDULE_STORE = Symbol('SCHEDULE_STORE');
export const WEBHOOK_SENDER = Symbol('WEBHOOK_SENDER');
export const RUN_STORE = Symbol('RUN_STORE');
export const MCP_LAUNCH = Symbol('MCP_LAUNCH');
export const ATLAS_STORE = Symbol('ATLAS_STORE');

export type ScanQueue = JobQueue<ScanJobPayload, ScanJobResult>;
export type ScanFn = (options: ScanOptions) => Promise<ScanResult>;
export type { Lookup };

export type ScanScheduleStore = ScheduleStore<ScanJobPayload['config']>;
/** Sends one webhook (swappable in tests). */
export type WebhookSender = (
  url: string,
  payload: unknown,
) => Promise<import('./schedules/webhook.js').WebhookResult>;

/** Launches the headless browser the remote MCP endpoint shares (swappable in tests). */
export type BrowserLauncher = () => Promise<BrowserSession>;
