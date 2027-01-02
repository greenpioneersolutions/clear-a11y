import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFinding,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type ScanResult,
} from '@clear-a11y/core';
import { openAtlasStore, type AtlasStore } from '@clear-a11y/atlas';
import type { Job, ScanJobPayload, ScanJobResult } from '@clear-a11y/queue';
import { loadServerConfig } from '../config.js';
import { ResultStore } from '../storage/result-store.js';
import type { ScanQueue, ScanScheduleStore } from '../tokens.js';
import { AtlasService, scheduledScanEntry, SERVER_ACTOR } from './atlas.service.js';

const URL_ = 'https://shop.example.test/';

function scan(finishedAt: string, withFinding = true): ScanResult {
  const findings = withFinding
    ? [
        createFinding({
          ruleId: 'static/image-alt',
          wcag: ['1.1.1'],
          tier: 'violation',
          confidence: 1,
          engine: 'engine-static',
          page: { url: URL_, state: 'default', viewport: 'desktop' },
          target: { selector: '#hero' },
          message: 'Image has no alternative text.',
        }),
      ]
    : [];
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: finishedAt,
    finishedAt,
    targets: [URL_],
    pages: [{ url: URL_, viewport: 'desktop', states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

const job = (id: string, finishedAt?: string) =>
  ({
    id,
    status: 'succeeded',
    payload: { targets: [URL_] },
    attempts: 1,
    maxAttempts: 1,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
    ...(finishedAt ? { finishedAt } : {}),
  }) as Job<ScanJobPayload, ScanJobResult>;

// Job ids are UUIDs on the server.
const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';

describe('AtlasService', () => {
  let dir: string;
  let store: AtlasStore;
  let results: ResultStore;
  let scheduledJobs: Set<string>;
  let jobs: Job<ScanJobPayload, ScanJobResult>[];
  let service: AtlasService;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-atlas-service-'));
    store = await openAtlasStore(':memory:');
    results = new ResultStore(dir);
    scheduledJobs = new Set();
    jobs = [];
    const queue = { list: async () => jobs } as unknown as ScanQueue;
    const schedules = {
      runForJob: (id: string) =>
        scheduledJobs.has(id) ? { scheduleId: 's1', jobId: id, scheduledFor: 'now' } : undefined,
    } as unknown as ScanScheduleStore;
    service = new AtlasService(
      loadServerConfig({ DATA_DIR: dir }),
      store,
      results,
      queue,
      schedules,
    );
  });
  afterEach(async () => {
    await service.onApplicationShutdown();
    rmSync(dir, { recursive: true, force: true });
  });

  it('stores a scan started with POST /scans without an index entry', async () => {
    const result = scan('2026-12-04T10:00:05.000Z');
    await results.save(ID1, result);
    expect(await service.ingestJob(job(ID1), result)).toBe(true);
    const [row] = store.listScans();
    expect(row).toMatchObject({ actorId: SERVER_ACTOR.id, lifecycle: false });
    expect(row?.source).toBeUndefined();
    expect(row?.reportPath).toBe(join(dir, 'scans', ID1, 'report.json'));
    // Safe to repeat.
    expect(await service.ingestJob(job(ID1), result)).toBe(false);
    expect(store.listScans()).toHaveLength(1);
  });

  it('gives a scheduled scan an index entry, so a later one can mark findings fixed', async () => {
    scheduledJobs.add(ID1).add(ID2);
    await results.save(ID1, scan('2026-12-04T10:00:05.000Z'));
    await results.save(ID2, scan('2026-12-05T10:00:05.000Z', false));
    await service.ingestJob(job(ID1));
    await service.ingestJob(job(ID2));
    expect(store.listScans()[0]).toMatchObject({ source: 'schedule', lifecycle: true });
    expect(store.findingStatuses().map((f) => f.status)).toEqual(['fixed']);
  });

  it('builds the entry the way run analytics describes a scheduled scan', () => {
    const entry = scheduledScanEntry(job(ID1), scan('2026-12-04T10:00:05.000Z'));
    expect(entry).toMatchObject({
      source: 'schedule',
      target: 'url',
      scanId: ID1,
      report: `scans/${ID1}/report.json`,
      pages: [{ url: URL_, state: 'default', viewport: 'desktop' }],
      optIn: [],
    });
    expect(entry.narrowed).toBeUndefined();
  });

  it('skips a job with no report, and never throws', async () => {
    expect(await service.ingestJob(job(ID1))).toBe(false);
    await results.prepare(ID2);
    await writeFile(join(dir, 'scans', ID2, 'report.json'), '{"not":"a report"}');
    expect(await service.ingestJob(job(ID2))).toBe(false);
    expect(store.listScans()).toEqual([]);
  });

  it('backfills finished scans Atlas does not have yet, oldest first', async () => {
    await results.save(ID1, scan('2026-12-04T10:00:05.000Z'));
    await results.save(ID2, scan('2026-12-05T10:00:05.000Z'));
    // The queue lists newest first.
    jobs = [job(ID2, '2026-12-05T10:00:06.000Z'), job(ID1, '2026-12-04T10:00:06.000Z')];
    expect(await service.backfill()).toBe(2);
    expect(store.listScans().map((s) => s.receivedAt)).toEqual([
      '2026-12-05T10:00:06.000Z',
      '2026-12-04T10:00:06.000Z',
    ]);
    expect(await service.backfill()).toBe(0);
  });

  it('stops ingesting once shut down', async () => {
    await results.save(ID1, scan('2026-12-04T10:00:05.000Z'));
    const other = await openAtlasStore(':memory:');
    const closing = new AtlasService(
      loadServerConfig({ DATA_DIR: dir }),
      other,
      results,
      { list: async () => [] } as unknown as ScanQueue,
      { runForJob: () => undefined } as unknown as ScanScheduleStore,
    );
    await closing.onApplicationShutdown();
    expect(await closing.ingestJob(job(ID1))).toBe(false);
  });
});
