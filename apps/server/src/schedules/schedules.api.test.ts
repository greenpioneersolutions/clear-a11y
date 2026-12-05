import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import {
  createFinding,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { createMemoryQueue, type ScanJobPayload, type ScanJobResult } from '@clear-a11y/queue';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadServerConfig } from '../config.js';
import { WEBHOOK_EVENT } from './schedule-runs.service.js';

const TOKEN = 'test-token-0123456789';
const TARGET = 'https://public.test/page.html';
const HOOK = 'https://hooks.public.test/T000/B000/secret-part';
const lookup = async (host: string) =>
  host.endsWith('public.test') ? ['93.184.216.34'] : ['10.0.0.9'];

function finding(selector: string, tier: Finding['tier'] = 'violation'): Finding {
  return createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier,
    confidence: 1,
    engine: 'engine-static',
    page: { url: TARGET, state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'Image has no text alternative.',
  });
}

function result(findings: Finding[]): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:00:01.000Z',
    targets: [TARGET],
    pages: [{ url: TARGET, viewport: 'desktop', states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

describe('schedules API (fake scan, memory queue)', () => {
  let dir: string;
  let app: INestApplication;
  const auth = { Authorization: `Bearer ${TOKEN}` };
  let next: Finding[] = [finding('#hero')];
  let gate: Promise<void> | undefined;
  const webhooks: { url: string; payload: unknown }[] = [];

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-schedules-'));
    const config = loadServerConfig({
      DATA_DIR: dir,
      CLEAR_A11Y_TOKEN: TOKEN,
      RATE_LIMIT_PER_MINUTE: '1000',
      CLEAR_A11Y_MAX_SCHEDULES: '3',
    });
    app = await createApp(config, {
      logger: false,
      lookup,
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
      scan: async () => {
        await gate;
        return result(next);
      },
      webhook: async (url, payload) => {
        webhooks.push({ url, payload });
        return { status: 'sent', at: new Date().toISOString(), statusCode: 204 };
      },
    });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const http = () => request(app.getHttpServer());
  async function waitRun(id: string, jobId: string) {
    for (let i = 0; i < 200; i++) {
      const res = await http().get(`/schedules/${id}/runs`).set(auth).expect(200);
      const run = res.body.runs.find((r: { jobId: string }) => r.jobId === jobId);
      if (run && ['succeeded', 'failed', 'cancelled'].includes(run.status) && run.finishedAt)
        return run;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('run did not finish');
  }

  it('requires the token', async () => {
    await http().get('/schedules').expect(401);
  });

  it('creates, reads, updates and deletes a schedule without echoing the webhook URL', async () => {
    const created = await http()
      .post('/schedules')
      .set(auth)
      .send({ name: 'nightly', targets: [TARGET], cron: '0 3 * * *', webhookUrl: HOOK })
      .expect(201);
    const id = created.body.id as string;
    expect(created.headers['location']).toBe(`/schedules/${id}`);
    expect(created.body).toMatchObject({
      name: 'nightly',
      targets: [TARGET],
      cron: '0 3 * * *',
      timezone: 'UTC',
      enabled: true,
      webhook: { origin: 'https://hooks.public.test' },
      links: { runs: `/schedules/${id}/runs`, latestDiff: `/schedules/${id}/latest-diff` },
    });
    expect(JSON.stringify(created.body)).not.toContain('secret-part');
    expect(new Date(created.body.nextRunAt).getUTCHours()).toBe(3);

    const list = await http().get('/schedules').set(auth).expect(200);
    expect(list.body.schedules.map((s: { id: string }) => s.id)).toContain(id);

    const patched = await http()
      .patch(`/schedules/${id}`)
      .set(auth)
      .send({ cron: '@weekly', webhookUrl: null, enabled: false })
      .expect(200);
    expect(patched.body).toMatchObject({ cron: '@weekly', enabled: false });
    expect(patched.body.webhook).toBeUndefined();
    expect(patched.body.nextRunAt).toBeUndefined();

    await http().delete(`/schedules/${id}`).set(auth).expect(204);
    await http().get(`/schedules/${id}`).set(auth).expect(404);
  });

  it('applies the scan, cron and webhook rules', async () => {
    const bad = async (body: object, status = 400) =>
      (await http().post('/schedules').set(auth).send(body).expect(status)).body;
    const ok = { targets: [TARGET], cron: '@daily' };
    expect((await bad({ ...ok, cron: 'every day' })).issues[0]).toMatchObject({ path: 'cron' });
    expect((await bad({ ...ok, cron: '*/5 * * * *' })).issues[0].message).toMatch(
      /at most one run every 15 minute/,
    );
    expect((await bad({ ...ok, cron: '0 0 31 2 *' })).issues[0].message).toMatch(/never runs/);
    expect((await bad({ ...ok, targets: ['http://10.0.0.1/'] })).issues[0].message).toMatch(
      /private/,
    );
    const hook = await bad({ ...ok, webhookUrl: 'https://internal.example/hook' });
    expect(hook.issues[0]).toMatchObject({ path: 'webhookUrl' });
    expect(hook.issues[0].message).toMatch(/ALLOWED_WEBHOOKS/);
    await bad({ ...ok, webhookUrl: 'file:///etc/passwd' });
    await bad({ ...ok, config: { auth: { storageState: '/etc/passwd' } } });
    // Run analytics are sent by the CLI only (ADR 0004): a schedule must not make the
    // server POST to a URL the requester chose.
    const analytics = await bad({
      ...ok,
      config: { analytics: { endpoint: 'https://collector.example/runs' } },
    });
    expect(analytics.issues[0]).toMatchObject({
      path: 'config.analytics.endpoint',
      message: 'is not accepted over the API',
    });
    await bad({ ...ok, extra: true });
    await http()
      .post('/schedules')
      .set(auth)
      .set('content-type', 'text/plain')
      .send('hi')
      .expect(415);
    await http().patch('/schedules/not-a-uuid').set(auth).send({ enabled: false }).expect(404);
    await http().get('/schedules/00000000-0000-4000-8000-000000000000').set(auth).expect(404);
  });

  it('caps the number of schedules', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++)
      ids.push(
        (
          await http()
            .post('/schedules')
            .set(auth)
            .send({ targets: [TARGET], cron: '@daily' })
            .expect(201)
        ).body.id,
      );
    const res = await http()
      .post('/schedules')
      .set(auth)
      .send({ targets: [TARGET], cron: '@daily' })
      .expect(409);
    expect(res.body.message).toMatch(/CLEAR_A11Y_MAX_SCHEDULES/);
    for (const id of ids) await http().delete(`/schedules/${id}`).set(auth).expect(204);
  });

  it('diffs each run with the previous one and calls the webhook only for new violations', async () => {
    const id = (
      await http()
        .post('/schedules')
        .set(auth)
        .send({ name: 'checkout', targets: [TARGET], cron: '@daily', webhookUrl: HOOK })
        .expect(201)
    ).body.id as string;
    await http().get(`/schedules/${id}/latest-diff`).set(auth).expect(404);

    // First run: nothing to compare with, so no webhook even though there is a violation.
    next = [finding('#hero')];
    const first = await http().post(`/schedules/${id}/runs`).set(auth).expect(202);
    expect(first.body).toMatchObject({
      trigger: 'manual',
      links: { scan: `/scans/${first.body.jobId}` },
    });
    const firstRun = await waitRun(id, first.body.jobId);
    expect(firstRun).toMatchObject({ status: 'succeeded', diff: { new: 1, fixed: 0 } });
    expect(firstRun.diff.baselineJobId).toBeUndefined();
    expect(webhooks).toHaveLength(0);

    // Second run: #hero fixed, #promo new.
    next = [finding('#promo'), finding('#lede', 'likely')];
    const second = await http().post(`/schedules/${id}/runs`).set(auth).expect(202);
    const secondRun = await waitRun(id, second.body.jobId);
    expect(secondRun.diff).toMatchObject({
      new: 2,
      fixed: 1,
      newByTier: { violation: 1, likely: 1 },
      baselineJobId: first.body.jobId,
    });
    expect(secondRun.webhook).toMatchObject({ status: 'sent', statusCode: 204 });
    expect(webhooks).toHaveLength(1);
    expect(webhooks[0]?.url).toBe(HOOK);
    expect(webhooks[0]?.payload).toMatchObject({
      event: WEBHOOK_EVENT,
      schedule: { id, name: 'checkout' },
      run: { jobId: second.body.jobId, baselineJobId: first.body.jobId },
      summary: { new: 2, fixed: 1 },
      newViolations: [{ ruleId: 'static/image-alt', selector: '#promo', url: TARGET }],
      links: { diff: `/schedules/${id}/latest-diff` },
    });

    const latest = await http().get(`/schedules/${id}/latest-diff`).set(auth).expect(200);
    expect(latest.body).toMatchObject({
      scheduleId: id,
      jobId: second.body.jobId,
      baselineJobId: first.body.jobId,
    });
    expect(latest.body.diff.new.map((f: Finding) => f.target.selector).sort()).toEqual([
      '#lede',
      '#promo',
    ]);
    expect(latest.body.diff.fixed.map((f: Finding) => f.target.selector)).toEqual(['#hero']);

    // Third run: same findings, nothing new, no webhook.
    const third = await http().post(`/schedules/${id}/runs`).set(auth).expect(202);
    expect((await waitRun(id, third.body.jobId)).diff).toMatchObject({ new: 0, recurring: 2 });
    expect(webhooks).toHaveLength(1);

    const runs = await http().get(`/schedules/${id}/runs?limit=2`).set(auth).expect(200);
    expect(runs.body.runs.map((r: { jobId: string }) => r.jobId)).toEqual([
      third.body.jobId,
      second.body.jobId,
    ]);
    await http().get(`/schedules/${id}/runs?limit=0`).set(auth).expect(400);
    await http().delete(`/schedules/${id}`).set(auth).expect(204);
  });

  it('refuses a manual run while the previous one is in progress', async () => {
    const id = (
      await http()
        .post('/schedules')
        .set(auth)
        .send({ targets: [TARGET], cron: '@daily' })
        .expect(201)
    ).body.id as string;
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const first = await http().post(`/schedules/${id}/runs`).set(auth).expect(202);
    await http().post(`/schedules/${id}/runs`).set(auth).expect(409);
    release();
    gate = undefined;
    await waitRun(id, first.body.jobId);
    await http().delete(`/schedules/${id}`).set(auth).expect(204);
  });
});
