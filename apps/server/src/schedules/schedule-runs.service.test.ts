import {
  createFinding,
  summarize,
  SCAN_RESULT_SCHEMA_VERSION,
  type ScanResult,
} from '@clear-a11y/core';
import type { Job, ScanJobPayload, ScanJobResult } from '@clear-a11y/queue';
import type { ServerConfig } from '../config.js';
import type { ResultStore } from '../storage/result-store.js';
import type { RunStore } from '../storage/run-store.js';
import type { ScanQueue, ScanScheduleStore, WebhookSender } from '../tokens.js';
import { ScheduleRunsService, scheduleStream } from './schedule-runs.service.js';

const finding = (selector: string) =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url: 'https://shop.example.test/', state: 'default', viewport: 'desktop' },
    target: { selector },
    evidence: {},
    message: 'Image has no alternative text.',
  });

function scan(withEngineError: boolean): ScanResult {
  const findings = [finding('#hero')];
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-04T10:00:00.000Z',
    finishedAt: '2026-12-04T10:00:05.000Z',
    targets: ['https://shop.example.test/'],
    pages: [{ url: 'https://shop.example.test/', viewport: 'desktop', states: ['default'] }],
    findings,
    errors: withEngineError
      ? [
          {
            url: 'https://shop.example.test/',
            state: 'default',
            viewport: 'desktop',
            engine: 'engine-visual',
            message: 'boom',
          },
        ]
      : [],
    summary: summarize(findings),
  };
}

const job = { id: 'job-2' } as Job<ScanJobPayload, ScanJobResult>;

function setup(addImpl: () => boolean = () => true) {
  const add = vi.fn(addImpl);
  const sendWebhook = vi.fn<WebhookSender>(async () => ({
    status: 'sent',
    statusCode: 204,
    at: '2026-12-04T10:00:07.000Z',
  }));
  const store = {
    runForJob: () => ({ scheduleId: 'sched-1', jobId: 'job-2', scheduledFor: 'now' }),
    lastSucceeded: () => ({ scheduleId: 'sched-1', jobId: 'job-1' }),
    finishRun: () => ({ finishedAt: '2026-12-04T10:00:06.000Z' }),
    get: () => ({ id: 'sched-1', webhookUrl: 'https://hooks.example.test/x' }),
    setWebhookResult: vi.fn(),
  };
  const results = {
    // The baseline has no findings, so the scan's one violation is new and the webhook fires.
    load: async () => ({ ...scan(false), findings: [], summary: summarize([]) }),
    saveDiff: vi.fn(async () => undefined),
  };
  const service = new ScheduleRunsService(
    {} as ServerConfig,
    store as unknown as ScanScheduleStore,
    {} as ScanQueue,
    results as unknown as ResultStore,
    sendWebhook,
    { add } as unknown as RunStore,
  );
  const warn = vi.spyOn((service as unknown as { log: { warn: (m: string) => void } }).log, 'warn');
  return { service, add, sendWebhook, warn };
}

describe('ScheduleRunsService.onSucceeded run analytics', () => {
  it('records one full-scope schedule event in the schedule stream', async () => {
    const { service, add } = setup();
    await service.onSucceeded(job, scan(false));
    expect(add).toHaveBeenCalledTimes(1);
    const event = (add.mock.calls[0] as unknown[])[0] as Record<string, unknown> & {
      repo: { name: string };
      coverage: { scope: string };
    };
    expect(event).toMatchObject({ source: 'schedule', target: 'url' });
    expect(event.coverage.scope).toBe('full');
    expect(event.repo.name).toBe('schedules/sched-1');
  });

  it('downgrades to partial scope when the scan had an engine error', async () => {
    const { service, add } = setup();
    await service.onSucceeded(job, scan(true));
    const event = (add.mock.calls[0] as unknown[])[0] as { coverage: { scope: string } };
    expect(event.coverage.scope).toBe('partial');
  });

  it('logs a failing store and still calls the webhook', async () => {
    const { service, sendWebhook, warn } = setup(() => {
      throw new Error('disk full');
    });
    await service.onSucceeded(job, scan(false));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('disk full'));
    expect(sendWebhook).toHaveBeenCalledTimes(1);
  });
});

describe('scheduleStream', () => {
  it('uses the id when it is a valid name and hashes it otherwise', () => {
    expect(scheduleStream('abc-123')).toBe('schedules/abc-123');
    expect(scheduleStream('Bad Id!/x')).toMatch(/^schedules\/[a-z0-9]+$/i);
  });
});
