import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ForbiddenException, type INestApplication } from '@nestjs/common';
import { createMemoryQueue, type ScanJobPayload, type ScanJobResult } from '@clear-a11y/queue';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadServerConfig } from '../config.js';
import { ResultStore } from '../storage/result-store.js';
import type { Lookup } from '../tokens.js';
import { APP_SCANS_OFF, isAppScanRequest, ScansService, toView } from './scans.service.js';

const TOKEN = 'test-token-0123456789';
const APP = { kind: 'app', appId: 'com.example.shop', screens: ['shop://home'] };

function setup(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-scans-'));
  const config = loadServerConfig({ DATA_DIR: dir, ...env });
  const queue = createMemoryQueue<ScanJobPayload, ScanJobResult>();
  const lookups: string[] = [];
  const lookup: Lookup = async (host) => {
    lookups.push(host);
    return host === 'public.test' ? ['93.184.216.34'] : ['10.0.0.9'];
  };
  const service = new ScansService(config, queue, new ResultStore(dir), lookup);
  return {
    service,
    queue,
    lookups,
    async close() {
      await queue.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('isAppScanRequest', () => {
  it.each([
    [{ kind: 'app', appId: 'com.example.shop' }, true],
    [{ kind: 'app' }, true],
    [{ kind: 'url', targets: [] }, false],
    [{ targets: ['https://public.test/'] }, false],
    [[{ kind: 'app' }], false],
    [null, false],
    ['app', false],
  ])('%j -> %s', (body, expected) => {
    expect(isAppScanRequest(body)).toBe(expected);
  });
});

describe('ScansService app scans', () => {
  it('refuses app scans with 403 when CLEAR_A11Y_ALLOW_APP_SCANS is off (the default)', async () => {
    const t = setup();
    try {
      const err = await t.service.create(APP).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ForbiddenException);
      expect((err as ForbiddenException).getStatus()).toBe(403);
      expect((err as ForbiddenException).getResponse()).toEqual({ message: APP_SCANS_OFF });
      // Even an invalid app request gets the 403, before anything else is looked at.
      await expect(t.service.validate({ kind: 'app', appId: '../../etc' })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(await t.queue.list()).toEqual([]);
    } finally {
      await t.close();
    }
  });

  it('queues app scans when allowed, without a DNS or SSRF check, and shows app://<appId>', async () => {
    const t = setup({ CLEAR_A11Y_ALLOW_APP_SCANS: '1' });
    try {
      const view = await t.service.create({ ...APP, label: 'shop' });
      expect(view).toMatchObject({
        status: 'queued',
        targets: ['app://com.example.shop'],
        label: 'shop',
      });
      expect(t.lookups).toEqual([]);
      const [job] = await t.queue.list();
      expect(job?.payload).toEqual({ ...APP, label: 'shop' });
      expect(job?.maxAttempts).toBe(3);
    } finally {
      await t.close();
    }
  });

  it('still validates app requests when allowed (400 with the field path)', async () => {
    const t = setup({ CLEAR_A11Y_ALLOW_APP_SCANS: '1' });
    try {
      const err = await t.service
        .validate({ ...APP, config: { native: { appiumUrl: 'http://10.0.0.1:4723' } } })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).getResponse()).toMatchObject({
        issues: [{ path: 'config.native.appiumUrl' }],
      });
    } finally {
      await t.close();
    }
  });

  it('keeps the SSRF guard on URL scans', async () => {
    const t = setup({ CLEAR_A11Y_ALLOW_APP_SCANS: '1' });
    try {
      await expect(t.service.validate({ targets: ['https://private.test/'] })).rejects.toThrow(
        BadRequestException,
      );
      expect(t.lookups).toEqual(['private.test']);
      const view = await t.service.create({ kind: 'url', targets: ['https://public.test/'] });
      expect(view.targets).toEqual(['https://public.test/']);
    } finally {
      await t.close();
    }
  });

  it('skips the target check for app payloads (the worker calls it again before scanning)', async () => {
    const t = setup();
    try {
      await t.service.assertTargetsAllowed({ kind: 'app', appId: 'com.example.shop' });
      expect(t.lookups).toEqual([]);
    } finally {
      await t.close();
    }
  });
});

describe('toView', () => {
  const job = {
    id: '00000000-0000-4000-8000-000000000000',
    status: 'queued' as const,
    attempts: 0,
    maxAttempts: 3,
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:00:00.000Z',
  };

  it('shows URL targets as given and app scans as app://<appId>', () => {
    expect(toView({ ...job, payload: { targets: ['https://public.test/a'] } }).targets).toEqual([
      'https://public.test/a',
    ]);
    expect(
      toView({ ...job, payload: { kind: 'app', appId: 'org.cleara11y.fixture' } }).targets,
    ).toEqual(['app://org.cleara11y.fixture']);
  });
});

describe('POST /scans with an app target', () => {
  let dir: string;
  let app: INestApplication | undefined;
  const auth = { Authorization: `Bearer ${TOKEN}` };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-server-app-'));
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
    rmSync(dir, { recursive: true, force: true });
  });

  async function start(env: Record<string, string>) {
    const config = loadServerConfig({
      DATA_DIR: dir,
      CLEAR_A11Y_TOKEN: TOKEN,
      CLEAR_A11Y_SCHEDULER: 'off',
      // API only: no worker claims the job, so no device is needed.
      CLEAR_A11Y_WORKERS: '0',
      RATE_LIMIT_PER_MINUTE: '1000',
      ...env,
    });
    app = await createApp(config, {
      logger: false,
      lookup: async () => ['93.184.216.34'],
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
    });
    await app.init();
    return request(app.getHttpServer());
  }

  it('answers 403 when app scans are off', async () => {
    const http = await start({});
    const res = await http.post('/scans').set(auth).send(APP).expect(403);
    expect(res.body.message).toBe(APP_SCANS_OFF);
  });

  it('answers 202 with app://<appId> when app scans are on', async () => {
    const http = await start({ CLEAR_A11Y_ALLOW_APP_SCANS: '1' });
    const res = await http.post('/scans').set(auth).send(APP).expect(202);
    expect(res.body).toMatchObject({ status: 'queued', targets: ['app://com.example.shop'] });
    expect(res.headers['location']).toBe(`/scans/${res.body.id}`);
  });
});
