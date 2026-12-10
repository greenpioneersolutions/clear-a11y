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
import { ScheduleRunsService, scheduleCoverage, scheduleStream } from './schedule-runs.service.js';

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

const job = {
  id: 'job-2',
  payload: { targets: ['https://shop.example.test/'] },
} as Job<ScanJobPayload, ScanJobResult>;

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
    expect(event).toMatchObject({ source: 'schedule', target: { type: 'url' } });
    expect(event.coverage.scope).toBe('full');
    expect(event.repo.name).toBe('schedules/sched-1');
  });

  it('downgrades to partial scope when the scan had an engine error', async () => {
    const { service, add } = setup();
    await service.onSucceeded(job, scan(true));
    const event = (add.mock.calls[0] as unknown[])[0] as { coverage: { scope: string } };
    expect(event.coverage.scope).toBe('partial');
  });

  it('records a crawl that hit its page limit as partial, and the opt-in families', async () => {
    const { service, add } = setup();
    const capped = {
      ...job,
      payload: {
        ...job.payload,
        config: { crawl: { enabled: true, maxPages: 1 }, ai: { provider: 'ollama' as const } },
      },
    } as Job<ScanJobPayload, ScanJobResult>;
    await service.onSucceeded(capped, scan(false));
    const event = (add.mock.calls[0] as unknown[])[0] as {
      coverage: { scope: string; optIn: string[] };
    };
    expect(event.coverage).toEqual({ scope: 'partial', optIn: ['ai'] });
  });

  it('leaves out an opt-in family the stored result marks incomplete', async () => {
    const { service, add } = setup();
    const withPdfAndAi = {
      ...job,
      payload: {
        ...job.payload,
        config: { engines: { pdf: true }, ai: { provider: 'ollama' as const } },
      },
    } as Job<ScanJobPayload, ScanJobResult>;
    await service.onSucceeded(withPdfAndAi, { ...scan(false), incompleteFamilies: ['pdf'] });
    const event = (add.mock.calls[0] as unknown[])[0] as { coverage: { optIn: string[] } };
    expect(event.coverage.optIn).toEqual(['ai']);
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

describe('scheduleCoverage', () => {
  const pages = (n: number) => ({
    pages: Array.from({ length: n }, (_, i) => ({
      url: `https://shop.example.test/p${i}`,
      viewport: 'desktop',
      states: ['default'],
    })),
  });

  it('is not narrowed without a crawl, or when the crawl stopped below its limit', () => {
    expect(scheduleCoverage({}, pages(3))).toEqual({ optIn: [] });
    const crawl = { config: { crawl: { enabled: true, maxPages: 5 } } };
    expect(scheduleCoverage(crawl, pages(4))).toEqual({ optIn: [] });
  });

  it('is page-narrowed when the crawl reached its page limit', () => {
    const crawl = { config: { crawl: { enabled: true, maxPages: 5 } } };
    expect(scheduleCoverage(crawl, pages(5))).toEqual({ narrowed: 'pages', optIn: [] });
    // The default limit applies when the config sets none.
    expect(scheduleCoverage({ config: { crawl: { enabled: true } } }, pages(20))).toEqual({
      narrowed: 'pages',
      optIn: [],
    });
  });

  it('is engine-narrowed when the config switches off a default engine, even with a capped crawl', () => {
    expect(scheduleCoverage({ config: { engines: { keyboard: false } } }, pages(3))).toEqual({
      narrowed: 'engines',
      optIn: [],
    });
    const cappedOff = { config: { crawl: { enabled: true, maxPages: 2 }, engines: { at: false } } };
    expect(scheduleCoverage(cappedOff, pages(2))).toEqual({ narrowed: 'engines', optIn: [] });
  });

  it('is engine-narrowed when a per-engine option switches a default check off', () => {
    expect(scheduleCoverage({ config: { visual: { contrast: false } } }, pages(3))).toEqual({
      narrowed: 'engines',
      optIn: [],
    });
    expect(scheduleCoverage({ config: { at: { probeForms: 0 } } }, pages(3))).toEqual({
      narrowed: 'engines',
      optIn: [],
    });
  });

  it('gives an app job only the ai opt-in family', () => {
    const config = {
      ai: { provider: 'ollama' as const },
      engines: { pdf: true },
      personas: { tasks: [] },
    };
    expect(scheduleCoverage({ kind: 'app' as const, config }, pages(1)).optIn).toEqual(['ai']);
    expect(scheduleCoverage({ config }, pages(1)).optIn).toEqual(['ai', 'pdf']);
  });

  it('judges an app job by its native options, not engines.*', () => {
    const app = { kind: 'app' as const };
    expect(scheduleCoverage({ ...app, config: { engines: { static: false } } }, pages(1))).toEqual({
      optIn: [],
    });
    expect(
      scheduleCoverage({ ...app, config: { native: { orientation: false } } }, pages(1)),
    ).toEqual({ narrowed: 'engines', optIn: [] });
    // The same config on a URL job: native options don't apply there.
    expect(scheduleCoverage({ config: { native: { orientation: false } } }, pages(1))).toEqual({
      optIn: [],
    });
  });

  it('lists the opt-in families the config had on', () => {
    expect(
      scheduleCoverage({ config: { ai: { provider: 'mock' }, engines: { pdf: true } } }, pages(1)),
    ).toEqual({ optIn: ['ai', 'pdf'] });
  });
});

describe('scheduleStream', () => {
  it('uses the id when it is a valid name and hashes it otherwise', () => {
    expect(scheduleStream('abc-123')).toBe('schedules/abc-123');
    expect(scheduleStream('Bad Id!/x')).toMatch(/^schedules\/[a-z0-9]+$/i);
  });
});
