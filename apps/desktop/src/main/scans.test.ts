import { join } from 'node:path';
import { readIndex } from '@clear-a11y/reporter';
import type { AppScanOptions } from '@clear-a11y/runner';
import { createHarness, stubFns, until } from '../../test/support/services.js';
import type { ScanRecord, Target } from '../shared/api-types.js';
import { appScanConfig, type DesktopJob } from './scans.js';

describe('ScanService', () => {
  it('cancels a running scan: the runner gets an aborted signal and no result is kept', async () => {
    const fns = stubFns({ delayMs: 5_000 });
    const h = await createHarness({ fns });
    try {
      const t: Target = await h.services.targets.add({ kind: 'url', value: 'http://127.0.0.1:9/' });
      const [job] = await h.services.scans.start([t]);
      await until(async () => (await h.services.scans.get(job?.id as string)).status === 'running');
      const cancelled = await h.services.scans.cancel(job?.id as string);
      expect(cancelled.status).toBe('cancelled');
      await until(async () => {
        const call = fns.calls[0] as { signal?: AbortSignal } | undefined;
        return call?.signal?.aborted;
      });
      const after = await h.services.scans.get(job?.id as string);
      expect(after.status).toBe('cancelled');
      expect(after.summary).toBeUndefined();
      const statuses = h.events
        .filter((e) => e.channel === 'scans:progress')
        .map((e) => (e.data as ScanRecord).status);
      expect(statuses).toContain('running');
      expect(statuses.at(-1)).toBe('cancelled');
    } finally {
      await h.close();
    }
  });

  it('records a failed scan with its reason', async () => {
    const h = await createHarness({ fns: stubFns({ fail: 'net::ERR_CONNECTION_REFUSED' }) });
    try {
      const t = await h.services.targets.add({ kind: 'url', value: 'http://127.0.0.1:9/' });
      const [job] = await h.services.scans.start([t]);
      const failed = await until(async () => {
        const s = await h.services.scans.get(job?.id as string);
        return s.status === 'failed' ? s : undefined;
      });
      expect(failed.error).toBe('net::ERR_CONNECTION_REFUSED');
    } finally {
      await h.close();
    }
  });

  it('scans repo folders with scanRepo', async () => {
    const fns = stubFns();
    const h = await createHarness({ fns });
    try {
      const t = await h.services.targets.add({ kind: 'repo', value: h.dir });
      const [job] = await h.services.scans.start([t]);
      await until(
        async () => (await h.services.scans.get(job?.id as string)).status === 'succeeded',
      );
      expect(fns.calls[0]).toMatchObject({ path: h.dir, toolVersion: '0.0.0-test' });
    } finally {
      await h.close();
    }
  });

  it('scans app targets with scanApp, with the app id in config.native', async () => {
    const fns = stubFns();
    const h = await createHarness({ fns });
    try {
      const t = await h.services.targets.add({ kind: 'app', value: 'app://com.example.shop' });
      const [job] = await h.services.scans.start([t]);
      expect(job).toMatchObject({ kind: 'app', target: 'app://com.example.shop' });
      const done = await until(async () => {
        const s = await h.services.scans.get(job?.id as string);
        return s.status === 'succeeded' ? s : undefined;
      });
      expect(done.summary?.total).toBe(4);
      expect(fns.calls).toHaveLength(1);
      const call = fns.calls[0] as AppScanOptions;
      expect(call.config.native).toMatchObject({
        appId: 'com.example.shop',
        appiumUrl: 'http://127.0.0.1:4723',
        screens: [],
      });
      // Settings still apply (they are snapshotted into the job like any other scan).
      expect(call.config.crawl).toMatchObject({ enabled: false, maxPages: 10 });
      expect(call.outDir).toBe(join(h.services.paths.scans, done.id));
      expect(call.signal).toBeInstanceOf(AbortSignal);
      const messages = h.events
        .filter((e) => e.channel === 'scans:progress')
        .map((e) => (e.data as ScanRecord).progress?.message);
      expect(messages).toContain('Opening app://com.example.shop');
      expect(messages).toContain('launch');
    } finally {
      await h.close();
    }
  });

  it('refuses a stored app job whose target is not app://<appId>', async () => {
    const fns = stubFns();
    const h = await createHarness({ fns, startWorker: false });
    try {
      const job: DesktopJob = {
        id: '00000000-0000-4000-8000-000000000001',
        status: 'running',
        payload: { targetId: 't', kind: 'app', target: 'app://not an id', label: 'bad' },
        attempts: 1,
        maxAttempts: 1,
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:00:00.000Z',
      };
      const ctx = {
        report: async () => undefined,
        signal: new AbortController().signal,
        workerId: 'test',
      };
      await expect(h.services.scans.run(job, ctx)).rejects.toThrow(/app:\/\/com\.example\.shop/);
      expect(fns.calls).toEqual([]);
    } finally {
      await h.close();
    }
  });

  it('builds the app scan config from the target and the settings snapshot', () => {
    const config = appScanConfig('app://org.cleara11y.fixture', {
      crawl: { enabled: true, maxPages: 3 },
      native: { keyboard: true },
    });
    expect(config.native).toMatchObject({
      appId: 'org.cleara11y.fixture',
      keyboard: true,
      fontScales: [2],
    });
    expect(config.crawl).toMatchObject({ enabled: true, maxPages: 3 });
    expect(appScanConfig('app://com.example.shop', undefined).native.appId).toBe(
      'com.example.shop',
    );
    expect(() => appScanConfig('https://example.com/', undefined)).toThrow();
  });

  it("adds each finished scan to the app's scan index under its job id", async () => {
    const h = await createHarness();
    try {
      const url = await h.services.targets.add({ kind: 'url', value: 'http://127.0.0.1:9/' });
      const repo = await h.services.targets.add({ kind: 'repo', value: h.dir });
      const [a, b] = await h.services.scans.start([url, repo]);
      await until(async () => (await h.services.scans.get(b?.id as string)).status === 'succeeded');
      expect(h.services.paths.index).toBe(
        join(h.services.paths.dataDir, '.clear-a11y', 'index.jsonl'),
      );
      const { entries, skipped } = await readIndex(h.services.paths.index);
      expect(skipped).toBe(0);
      expect(entries.map((e) => [e.scanId, e.source, e.target, e.report])).toEqual([
        [a?.id, 'desktop', 'url', `../scans/${a?.id}/report.json`],
        [b?.id, 'desktop', 'repo', `../scans/${b?.id}/report.json`],
      ]);
      expect(entries[0]?.counts).toEqual({ violation: 1, likely: 1, needsReview: 2 });
    } finally {
      await h.close();
    }
  });

  it('writes no index entry for scans started while the scan index setting is off', async () => {
    const h = await createHarness();
    try {
      await h.services.settings.set({ index: { enabled: false } });
      const t = await h.services.targets.add({ kind: 'url', value: 'http://127.0.0.1:9/' });
      const [off] = await h.services.scans.start([t]);
      await until(
        async () => (await h.services.scans.get(off?.id as string)).status === 'succeeded',
      );
      expect((await readIndex(h.services.paths.index)).entries).toEqual([]);

      // Turning it back on applies to the next scan; nothing earlier is backfilled.
      await h.services.settings.set({ index: { enabled: true } });
      const [on] = await h.services.scans.start([t]);
      await until(
        async () => (await h.services.scans.get(on?.id as string)).status === 'succeeded',
      );
      const { entries } = await readIndex(h.services.paths.index);
      expect(entries.map((e) => e.scanId)).toEqual([on?.id]);
    } finally {
      await h.close();
    }
  });

  it('writes no index entry when the scan config sets index.enabled to false', async () => {
    const h = await createHarness({ startWorker: false });
    try {
      const job: DesktopJob = {
        id: '00000000-0000-4000-8000-000000000002',
        status: 'running',
        payload: {
          targetId: 't',
          kind: 'url',
          target: 'http://127.0.0.1:9/',
          label: 'off',
          config: { index: { enabled: false } },
        },
        attempts: 1,
        maxAttempts: 1,
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:00:00.000Z',
      };
      const ctx = {
        report: async () => undefined,
        signal: new AbortController().signal,
        workerId: 'test',
      };
      await h.services.scans.run(job, ctx);
      expect((await readIndex(h.services.paths.index)).entries).toEqual([]);
    } finally {
      await h.close();
    }
  });

  it('keeps scan history across restarts with SQLite', async () => {
    const h = await createHarness();
    const t = await h.services.targets.add({ kind: 'url', value: 'http://127.0.0.1:9/' });
    const [job] = await h.services.scans.start([t]);
    await until(async () => (await h.services.scans.get(job?.id as string)).status === 'succeeded');
    expect(h.services.info.storage).toBe('sqlite');
    const dataDir = h.services.paths.dataDir;
    await h.services.close();
    const again = await createHarness({ dataDir });
    try {
      expect((await again.services.scans.list()).map((s) => s.id)).toEqual([job?.id]);
      expect((await again.services.targets.list()).map((x) => x.id)).toEqual([t.id]);
      const { result } = await again.services.scans.result(job?.id as string);
      expect(result.findings).toHaveLength(4);
    } finally {
      await again.close();
    }
  });

  it('falls back to an in-memory queue (and JSON calibration) when SQLite is unavailable', async () => {
    const h = await createHarness({ storage: 'memory' });
    try {
      expect(h.services.info.storage).toBe('memory');
      expect(h.services.calibration.kind).toBe('json');
      const t = await h.services.targets.add({ kind: 'url', value: 'http://127.0.0.1:9/' });
      const [job] = await h.services.scans.start([t]);
      await until(
        async () => (await h.services.scans.get(job?.id as string)).status === 'succeeded',
      );
    } finally {
      await h.close();
    }
  });
});
