import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCAN_RESULT_SCHEMA_VERSION, summarize, type ScanResult } from '@clear-a11y/core';
import {
  createMemoryQueue,
  type AppScanJobPayload,
  type JobContext,
  type JobProgress,
  type ScanJobPayload,
  type ScanJobResult,
} from '@clear-a11y/queue';
import type { AppScanOptions, ScanOptions } from '@clear-a11y/runner';
import { loadServerConfig } from '../config.js';
import { APP_SCANS_OFF, ScansService } from '../scans/scans.service.js';
import type { ScheduleRunsService } from '../schedules/schedule-runs.service.js';
import { ResultStore } from '../storage/result-store.js';
import type { Lookup } from '../tokens.js';
import { appScanConfig, WorkerService } from './worker.service.js';

function fakeResult(target: string): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '2026-12-06T10:00:00.000Z',
    finishedAt: '2026-12-06T10:00:01.000Z',
    targets: [target],
    pages: [{ url: `${target}/home`, viewport: 'Pixel 8 (Android 15)', states: ['default'] }],
    findings: [],
    errors: [],
    summary: summarize([]),
  };
}

const APP_JOB: AppScanJobPayload = {
  kind: 'app',
  appId: 'com.example.shop',
  platform: 'android',
  screens: ['shop://home'],
  config: { native: { keyboard: true } },
};

function setup(env: Record<string, string> = {}, opts: { failApp?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-worker-'));
  const config = loadServerConfig({ DATA_DIR: dir, ...env });
  const queue = createMemoryQueue<ScanJobPayload, ScanJobResult>();
  const store = new ResultStore(dir);
  const lookups: string[] = [];
  const lookup: Lookup = async (host) => {
    lookups.push(host);
    return ['93.184.216.34'];
  };
  const scanCalls: ScanOptions[] = [];
  const appCalls: AppScanOptions[] = [];
  const succeeded: string[] = [];
  const failed: string[] = [];
  const scheduled = {
    onSucceeded: async (job: { id: string }) => {
      succeeded.push(job.id);
    },
    onFailed: (job: { id: string }) => {
      failed.push(job.id);
    },
  } as unknown as ScheduleRunsService;
  const worker = new WorkerService(
    config,
    queue,
    store,
    async (options) => {
      scanCalls.push(options);
      return fakeResult(options.targets[0] as string);
    },
    new ScansService(config, queue, store, lookup),
    scheduled,
    lookup,
    async (options) => {
      appCalls.push(options);
      options.onScreen?.('home', 0);
      if (opts.failApp) throw new Error(opts.failApp);
      return fakeResult(`app://${options.config.native.appId}`);
    },
  );
  const reports: JobProgress[] = [];
  const ctx: JobContext = {
    report: async (progress) => {
      reports.push(progress);
    },
    signal: new AbortController().signal,
    workerId: 'test',
  };
  return {
    worker,
    queue,
    store,
    ctx,
    reports,
    lookups,
    scanCalls,
    appCalls,
    succeeded,
    failed,
    async close() {
      await queue.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('appScanConfig', () => {
  it('fills config.native from the job and the server Appium URL', () => {
    const config = appScanConfig(
      {
        ...APP_JOB,
        config: {
          timeoutMs: 30_000,
          native: { keyboard: true, appiumUrl: 'http://10.0.0.1:4723', screens: ['x://old'] },
        },
      },
      'http://127.0.0.1:4723',
    );
    expect(config.native).toMatchObject({
      appId: 'com.example.shop',
      platform: 'android',
      screens: ['shop://home'],
      appiumUrl: 'http://127.0.0.1:4723',
      keyboard: true,
      // Defaults are applied.
      fontScales: [2],
      orientation: true,
    });
    expect(config.native.app).toBeUndefined();
    expect(config.timeoutMs).toBe(30_000);
  });

  it('scans the launch screen when the job lists no screens', () => {
    const config = appScanConfig({ kind: 'app', appId: 'org.cleara11y.fixture' }, 'http://a:1');
    expect(config.native).toMatchObject({
      appId: 'org.cleara11y.fixture',
      screens: [],
      appiumUrl: 'http://a:1',
    });
    expect(config.native.platform).toBeUndefined();
  });

  it('passes the app build through when the job names one', () => {
    expect(
      appScanConfig(
        { kind: 'app', appId: 'com.example.shop', app: '/builds/shop.apk' },
        'http://a:1',
      ).native.app,
    ).toBe('/builds/shop.apk');
  });
});

describe('WorkerService', () => {
  it('runs app jobs with scanApp: native config, report folder, signal and progress', async () => {
    const t = setup({
      CLEAR_A11Y_ALLOW_APP_SCANS: '1',
      CLEAR_A11Y_APPIUM_URL: 'http://appium:4723',
    });
    try {
      const job = await t.queue.enqueue(APP_JOB);
      const out = await t.worker.run(job, t.ctx);
      expect(t.scanCalls).toEqual([]);
      expect(t.appCalls).toHaveLength(1);
      const call = t.appCalls[0] as AppScanOptions;
      expect(call.config.native).toMatchObject({
        appId: 'com.example.shop',
        platform: 'android',
        screens: ['shop://home'],
        appiumUrl: 'http://appium:4723',
        keyboard: true,
      });
      expect(call.outDir).toBe(t.store.dirFor(job.id));
      expect(call.signal).toBe(t.ctx.signal);
      // No web address to check: the DNS/SSRF guard is not consulted for app jobs.
      expect(t.lookups).toEqual([]);
      expect(t.reports).toEqual([
        { done: 0, total: 1, message: 'app://com.example.shop' },
        { done: 1, total: 1, message: 'home' },
      ]);
      expect(out).toMatchObject({ resultRef: `scans/${job.id}/report.json`, pages: 1, errors: 0 });
      expect((await t.store.load(job.id))?.targets).toEqual(['app://com.example.shop']);
      expect(t.succeeded).toEqual([job.id]);
    } finally {
      await t.close();
    }
  });

  it('refuses app jobs when app scans are off, even if one was queued earlier', async () => {
    const t = setup();
    try {
      const job = await t.queue.enqueue(APP_JOB);
      await expect(t.worker.run(job, t.ctx)).rejects.toThrow(APP_SCANS_OFF);
      expect(t.appCalls).toEqual([]);
      expect(t.failed).toEqual([job.id]);
      expect(t.succeeded).toEqual([]);
    } finally {
      await t.close();
    }
  });

  it('records a failed app scan for schedules and rethrows', async () => {
    const t = setup({ CLEAR_A11Y_ALLOW_APP_SCANS: '1' }, { failApp: 'Appium did not answer' });
    try {
      const job = await t.queue.enqueue(APP_JOB);
      await expect(t.worker.run(job, t.ctx)).rejects.toThrow('Appium did not answer');
      expect(t.failed).toEqual([job.id]);
    } finally {
      await t.close();
    }
  });

  it('still runs URL jobs (with or without kind) with scan, after the target check', async () => {
    const t = setup({ CLEAR_A11Y_ALLOW_APP_SCANS: '1' });
    try {
      for (const payload of [
        { targets: ['https://public.test/a'] },
        { kind: 'url' as const, targets: ['https://public.test/b'] },
      ]) {
        const job = await t.queue.enqueue(payload);
        await t.worker.run(job, t.ctx);
      }
      expect(t.appCalls).toEqual([]);
      expect(t.scanCalls.map((c) => c.targets)).toEqual([
        ['https://public.test/a'],
        ['https://public.test/b'],
      ]);
      expect(t.lookups).toEqual(['public.test', 'public.test']);
    } finally {
      await t.close();
    }
  });
});
