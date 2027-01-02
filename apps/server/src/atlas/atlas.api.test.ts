import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import {
  createFinding,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type ScanResult,
} from '@clear-a11y/core';
import { createMemoryQueue, type ScanJobPayload, type ScanJobResult } from '@clear-a11y/queue';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadServerConfig } from '../config.js';

const TOKEN = 'test-token-0123456789';
const SITE = 'https://public.test';
const TARGET = `${SITE}/page.html`;
const enc = encodeURIComponent;
const lookup = async (host: string) => (host === 'public.test' ? ['93.184.216.34'] : ['10.0.0.9']);

let minute = 0;
function fakeResult(targets: readonly string[], withContrast = true): ScanResult {
  const page = { url: targets[0] as string, state: 'default', viewport: 'desktop' };
  const findings = [
    createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page,
      target: { selector: '#hero' },
      message: 'Image has no text alternative.',
    }),
    ...(withContrast
      ? [
          createFinding({
            ruleId: 'visual/contrast',
            wcag: ['1.4.3'],
            tier: 'likely',
            confidence: 0.8,
            engine: 'engine-visual',
            page,
            target: { selector: '#lede' },
            message: 'Low contrast text.',
          }),
        ]
      : []),
  ];
  minute++;
  const at = `2026-10-31T10:${String(minute).padStart(2, '0')}:00.000Z`;
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: at,
    finishedAt: at,
    targets: [...targets],
    pages: [{ url: page.url, viewport: 'desktop', states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

/** A server with a fake scan and a memory queue. */
async function start(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-atlas-api-'));
  const config = loadServerConfig({ DATA_DIR: dir, RATE_LIMIT_PER_MINUTE: '1000', ...env });
  const app = await createApp(config, {
    logger: false,
    lookup,
    queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
    scan: async (options) => fakeResult(options.targets, !options.targets[0]?.includes('fixed')),
  });
  await app.init();
  return { app, dir };
}

async function stop(app: INestApplication, dir: string) {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}

/** Runs one scan through POST /scans and waits for it. */
async function runScan(app: INestApplication, target: string, headers: Record<string, string>) {
  const http = request(app.getHttpServer());
  const created = await http
    .post('/scans')
    .set(headers)
    .send({ targets: [target] })
    .expect(202);
  for (let i = 0; i < 200; i++) {
    const res = await request(app.getHttpServer()).get(`/scans/${created.body.id}`).set(headers);
    if (['succeeded', 'failed', 'cancelled'].includes(res.body.status)) return res.body;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('scan did not finish');
}

describe('Atlas API (token, ATLAS_OPEN_READ off)', () => {
  let app: INestApplication;
  let dir: string;
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, dir } = await start({ CLEAR_A11Y_TOKEN: TOKEN }));
    await runScan(app, TARGET, auth);
  });
  afterAll(() => stop(app, dir));

  it('needs the token for every Atlas route', async () => {
    const res = await http().get('/atlas/sites').expect(401);
    expect(res.headers['www-authenticate']).toMatch(/Bearer/);
    await http().get('/atlas/info').expect(401);
    await http().get('/atlas/search.csv').expect(401);
    await http()
      .delete(`/atlas/scans/${'0'.repeat(64)}`)
      .expect(401);
    await http()
      .get('/atlas/sites')
      .set({ Authorization: 'Bearer wrong-token-xxxxxxxx' })
      .expect(401);
  });

  it('says open read is off', async () => {
    const res = await http().get('/atlas/info').set(auth).expect(200);
    expect(res.body).toMatchObject({ openRead: false });
    expect(typeof res.body.schemaVersion).toBe('number');
  });

  it('holds the scans this server ran, sent by the server', async () => {
    const res = await http().get('/atlas/scans').set(auth).expect(200);
    expect(res.body.scans).toHaveLength(1);
    expect(res.body.scans[0]).toMatchObject({ actorId: 'server', lifecycle: false });
    const id = res.body.scans[0].id as string;
    expect((await http().get(`/atlas/scans/${id}`).set(auth).expect(200)).body.id).toBe(id);
    const findings = await http().get(`/atlas/scans/${id}/findings`).set(auth).expect(200);
    expect(findings.body).toMatchObject({ total: 2 });
    await http()
      .get(`/atlas/scans/${'0'.repeat(64)}`)
      .set(auth)
      .expect(404);
    await http().get('/atlas/scans/not-a-scan').set(auth).expect(404);
    await http().get('/atlas/scans?limit=abc').set(auth).expect(400);
  });

  it('serves sites, the site map and pages', async () => {
    const sites = await http().get('/atlas/sites').set(auth).expect(200);
    expect(sites.body.sites).toEqual([
      expect.objectContaining({ origin: SITE, pages: 1, maxAgeDays: 90 }),
    ]);
    const map = await http()
      .get(`/atlas/sites/${enc(SITE)}/map`)
      .set(auth)
      .expect(200);
    expect(map.body).toMatchObject({ site: { origin: SITE }, summary: expect.any(Object) });
    await http()
      .get(`/atlas/sites/${enc('https://nope.test')}/map`)
      .set(auth)
      .expect(404);
    const bad = await http()
      .get(`/atlas/sites/${enc('nope')}/map`)
      .set(auth)
      .expect(400);
    expect(bad.body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
    expect(bad.body.message).toMatch(/origin/);

    const pages = await http()
      .get(`/atlas/pages?site=${enc(SITE)}`)
      .set(auth)
      .expect(200);
    expect(pages.body.pages.map((p: { url: string }) => p.url)).toEqual([TARGET]);
    const history = await http()
      .get(`/atlas/pages/history?url=${enc(TARGET)}`)
      .set(auth)
      .expect(200);
    expect(history.body.versions).toHaveLength(1);
    await http().get('/atlas/pages/history').set(auth).expect(400);
    await http()
      .get(`/atlas/pages/history?url=${enc('https://nope.test/x')}`)
      .set(auth)
      .expect(404);
  });

  it('lists finding statuses and searches them', async () => {
    const findings = await http()
      .get(`/atlas/findings?site=${enc(SITE)}`)
      .set(auth)
      .expect(200);
    expect(findings.body).toMatchObject({ total: 2 });
    await http().get('/atlas/findings?tier=serious').set(auth).expect(400);
    // A repeated parameter is refused, not guessed at.
    await http().get('/atlas/findings?tier=violation&tier=likely').set(auth).expect(400);

    const search = await http().get('/atlas/search?q=tier:violation').set(auth).expect(200);
    expect(search.body.findings.total).toBe(1);
    await http().get('/atlas/search?kind=nope').set(auth).expect(400);

    const csv = await http().get('/atlas/search.csv?q=tier:violation').set(auth).expect(200);
    expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(csv.headers['content-disposition']).toBe('attachment; filename="atlas-findings.csv"');
    expect(csv.headers['x-atlas-total']).toBe('1');
    expect(csv.headers['x-atlas-truncated']).toBeUndefined();
    expect(csv.text.split('\r\n')[0]).toMatch(/^URL,Site,Viewport/);
  });

  it('changes site settings and adds pages, with the token', async () => {
    const patched = await http()
      .patch(`/atlas/sites/${enc(SITE)}`)
      .set(auth)
      .send({ displayName: 'Public test', maxAgeDays: 30 })
      .expect(200);
    expect(patched.body.site).toMatchObject({ displayName: 'Public test', maxAgeDays: 30 });
    await http()
      .patch(`/atlas/sites/${enc(SITE)}`)
      .set(auth)
      .send({ nope: 1 })
      .expect(400);
    await http()
      .patch(`/atlas/sites/${enc('https://nope.test')}`)
      .set(auth)
      .send({ displayName: 'x' })
      .expect(404);
    await http()
      .patch(`/atlas/sites/${enc(SITE)}`)
      .set(auth)
      .set('Content-Type', 'text/plain')
      .send('displayName=x')
      .expect(415);

    const added = await http()
      .post(`/atlas/sites/${enc(SITE)}/pages`)
      .set(auth)
      .send({ urls: [`${SITE}/about`], discoveredBy: 'sitemap' })
      .expect(200);
    expect(added.body).toEqual({ added: 1, skipped: 0 });
    await http()
      .post(`/atlas/sites/${enc(SITE)}/pages`)
      .set(auth)
      .send({ urls: ['https://elsewhere.test/'], discoveredBy: 'sitemap' })
      .expect(400);
  });

  it('keeps saved searches, with the token', async () => {
    const list = await http().get('/atlas/saved-searches').set(auth).expect(200);
    expect(list.body.savedSearches.length).toBeGreaterThan(0);
    const made = await http()
      .post('/atlas/saved-searches')
      .set(auth)
      .send({ name: 'Images', query: 'rule:static/image-alt' })
      .expect(201);
    expect(made.body).toMatchObject({ name: 'Images', createdBy: 'admin' });
    await http().post('/atlas/saved-searches').set(auth).send({ name: 'x' }).expect(400);
    await http()
      .delete(`/atlas/saved-searches/${enc('Images')}`)
      .set(auth)
      .expect(200);
    await http()
      .delete(`/atlas/saved-searches/${enc('Images')}`)
      .set(auth)
      .expect(404);
    await http()
      .delete(`/atlas/saved-searches/${enc('Has violations')}`)
      .set(auth)
      .expect(400);
  });

  it('compares scans, and deletes one', async () => {
    await runScan(app, `${SITE}/fixed.html`, auth);
    const scans = (await http().get('/atlas/scans').set(auth).expect(200)).body.scans as {
      id: string;
    }[];
    expect(scans).toHaveLength(2);
    const [current, baseline] = scans.map((s) => s.id);
    const diff = await http()
      .get(`/atlas/compare?baseline=${baseline}&current=${current}`)
      .set(auth)
      .expect(200);
    expect(diff.body.summary).toBeDefined();
    await http().get(`/atlas/compare?baseline=${baseline}`).set(auth).expect(400);
    await http()
      .get(`/atlas/compare?baseline=${baseline}&current=${'0'.repeat(64)}`)
      .set(auth)
      .expect(404);

    expect((await http().delete(`/atlas/scans/${current}`).set(auth).expect(200)).body).toEqual({
      deleted: true,
    });
    await http().delete(`/atlas/scans/${current}`).set(auth).expect(404);
  });

  it('answers unknown Atlas paths with 404 and wrong methods with 405', async () => {
    const missing = await http().get('/atlas/nothing').set(auth).expect(404);
    expect(missing.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
    const wrong = await http().put('/atlas/sites').set(auth).send({}).expect(405);
    expect(wrong.headers['allow']).toBe('GET');
  });
});

describe('Atlas API with ATLAS_OPEN_READ=true', () => {
  let app: INestApplication;
  let dir: string;
  let scanId: string;
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, dir } = await start({ CLEAR_A11Y_TOKEN: TOKEN, ATLAS_OPEN_READ: 'true' }));
    await runScan(app, TARGET, auth);
    scanId = (await http().get('/atlas/scans').set(auth)).body.scans[0].id;
  });
  afterAll(() => stop(app, dir));

  it('serves every read route without the token', async () => {
    expect((await http().get('/atlas/info').expect(200)).body).toMatchObject({ openRead: true });
    await http().get('/atlas/sites').expect(200);
    await http()
      .get(`/atlas/sites/${enc(SITE)}/map`)
      .expect(200);
    await http().get('/atlas/pages').expect(200);
    await http()
      .get(`/atlas/pages/history?url=${enc(TARGET)}`)
      .expect(200);
    await http().get('/atlas/findings').expect(200);
    await http().get('/atlas/scans').expect(200);
    await http().get(`/atlas/scans/${scanId}`).expect(200);
    await http().get(`/atlas/scans/${scanId}/findings`).expect(200);
    await http().get(`/atlas/compare?baseline=${scanId}&current=${scanId}`).expect(200);
    await http().get('/atlas/search?q=tier:violation').expect(200);
    await http().get('/atlas/search.csv').expect(200);
    await http().get('/atlas/saved-searches').expect(200);
    // Bad input still gets a 400, not a pass.
    await http().get('/atlas/findings?tier=serious').expect(400);
  });

  it('still needs the token for every admin route', async () => {
    await http()
      .patch(`/atlas/sites/${enc(SITE)}`)
      .send({ displayName: 'x' })
      .expect(401);
    await http()
      .post(`/atlas/sites/${enc(SITE)}/pages`)
      .send({ urls: [`${SITE}/a`], discoveredBy: 'link' })
      .expect(401);
    await http().post('/atlas/saved-searches').send({ name: 'x', query: 'y' }).expect(401);
    await http()
      .delete(`/atlas/saved-searches/${enc('x')}`)
      .expect(401);
    await http().delete(`/atlas/scans/${scanId}`).expect(401);
    // Unknown Atlas paths and wrong methods get no pass either.
    await http().get('/atlas/nothing').expect(401);
    await http().put('/atlas/sites').expect(401);
    // With the token they work.
    await http()
      .patch(`/atlas/sites/${enc(SITE)}`)
      .set(auth)
      .send({ displayName: 'x' })
      .expect(200);
  });

  it('opens nothing outside Atlas', async () => {
    await http().get('/scans').expect(401);
    await http()
      .post('/scans')
      .send({ targets: [TARGET] })
      .expect(401);
    await http().get('/schedules').expect(401);
    await http().get('/runs/summary').expect(401);
    await http().get('/health').expect(200);
  });
});

describe('Atlas API with ATLAS_OPEN_READ=true and a low open-read limit', () => {
  let app: INestApplication;
  let dir: string;
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, dir } = await start({
      CLEAR_A11Y_TOKEN: TOKEN,
      ATLAS_OPEN_READ: 'true',
      ATLAS_OPEN_READ_PER_MINUTE: '2',
    }));
  });
  afterAll(() => stop(app, dir));

  it('limits reads without the token per client, but never reads with it', async () => {
    await http().get('/atlas/sites').expect(200);
    await http().get('/atlas/sites').expect(200);
    const limited = await http().get('/atlas/sites').expect(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) await http().get('/atlas/sites').set(auth).expect(200);
  });
});

describe('Atlas API on loopback with no token', () => {
  let app: INestApplication;
  let dir: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, dir } = await start({}));
  });
  afterAll(() => stop(app, dir));

  it('allows reads and admin routes', async () => {
    await runScan(app, TARGET, {});
    const scans = (await http().get('/atlas/scans').expect(200)).body.scans as { id: string }[];
    expect(scans).toHaveLength(1);
    await http()
      .post('/atlas/saved-searches')
      .send({ name: 'Local', query: 'tier:likely' })
      .expect(201);
    await http().delete(`/atlas/scans/${scans[0]?.id}`).expect(200);
  });
});
