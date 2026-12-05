import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { Finding } from '@clear-a11y/core';
import { startStaticServer, type StaticServer } from '@clear-a11y/test-utils';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';
import { ScheduleRunsService } from '../src/schedules/schedule-runs.service.js';
import { signWebhook } from '../src/schedules/webhook.js';

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title></head><body><main><h1>Shop</h1>${body}</main></body></html>`;
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * A schedule end to end: SQLite queue and schedule store in a temp dir, the scheduler and the
 * in-process worker, the real runner crawling a local site from its sitemap (robots.txt on), a
 * site change between runs, the stored diff, and a signed webhook to a local receiver that
 * ALLOWED_WEBHOOKS lets through.
 */
describe('schedules (SQLite, scheduler, real scans, webhook)', () => {
  const TOKEN = 'integration-token-0123456789';
  const SECRET = 'integration-webhook-secret';
  const auth = { Authorization: `Bearer ${TOKEN}` };
  let site: StaticServer;
  let siteDir: string;
  let dir: string;
  let app: INestApplication;
  let receiver: Server;
  let hookUrl: string;
  const hooks: { headers: IncomingHttpHeaders; body: string }[] = [];

  function writeSite(files: Record<string, string>) {
    for (const [name, content] of Object.entries(files))
      writeFileSync(join(siteDir, name), content);
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-schedules-it-'));
    siteDir = join(dir, 'site');
    mkdirSync(siteDir);
    site = await startStaticServer({ root: siteDir });
    writeSite({
      'index.html': page(`<img id="hero" src="${PIXEL}"><a href="/about.html">About</a>`),
      'about.html': page('<p>About us.</p>'),
      'deals.html': page(`<img id="deal" src="${PIXEL}" alt="Deal of the day">`),
      'private.html': page(`<img id="secret" src="${PIXEL}">`),
      'robots.txt': `User-agent: *\nDisallow: /private.html\nSitemap: ${site.url('/sitemap.xml')}\n`,
      'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site.url('/deals.html')}</loc></url><url><loc>${site.url('/private.html')}</loc></url></urlset>`,
    });

    receiver = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        hooks.push({ headers: req.headers, body });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
    hookUrl = `${origin}/hooks/a11y?token=abc`;

    const config = loadServerConfig({
      DATA_DIR: dir,
      CLEAR_A11Y_TOKEN: TOKEN,
      ALLOWED_TARGETS: site.origin,
      ALLOWED_WEBHOOKS: origin,
      CLEAR_A11Y_WEBHOOK_SECRET: SECRET,
    });
    app = await createApp(config, { logger: false });
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await site?.close();
    await new Promise<void>((r) => (receiver ? receiver.close(() => r()) : r()));
    rmSync(dir, { recursive: true, force: true });
  });

  const http = () => request(app.getHttpServer());
  async function waitRun(id: string, jobId: string) {
    for (let i = 0; i < 400; i++) {
      const res = await http().get(`/schedules/${id}/runs`).set(auth).expect(200);
      const run = res.body.runs.find((r: { jobId: string }) => r.jobId === jobId);
      if (run?.finishedAt && ['succeeded', 'failed'].includes(run.status)) return run;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`run ${jobId} did not finish`);
  }

  it('runs on schedule, diffs against the previous run and calls the webhook', async () => {
    const created = await http()
      .post('/schedules')
      .set(auth)
      .send({
        name: 'shop nightly',
        targets: [site.url('/')],
        cron: '0 2 * * *',
        webhookUrl: hookUrl,
        config: {
          crawl: { enabled: true, sitemap: true, robots: true, maxPages: 10 },
          engines: { states: false, keyboard: false, visual: false, at: false, widgets: false },
        },
      })
      .expect(201);
    const id = created.body.id as string;
    expect(created.body.webhook).toEqual({ origin: new URL(hookUrl).origin });

    // Make it due now (the next 02:00 UTC is hours away), then run a scheduler pass.
    const db = new DatabaseSync(join(dir, 'clear-a11y.db'));
    db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').run(Date.now() - 1000, id);
    db.close();
    const tick = await app.get(ScheduleRunsService).tick();
    const first = tick?.enqueued.find((r) => r.scheduleId === id);
    expect(first).toBeDefined();
    const firstRun = await waitRun(id, first!.jobId);
    expect(firstRun).toMatchObject({ trigger: 'schedule', status: 'succeeded' });
    expect(firstRun.diff.baselineJobId).toBeUndefined();

    // Sitemap seeded /deals.html; robots.txt kept /private.html out; links found /about.html.
    const results = await http().get(`/scans/${first!.jobId}/results`).set(auth).expect(200);
    const urls = results.body.pages.map((p: { url: string }) => new URL(p.url).pathname).sort();
    expect(urls).toEqual(['/', '/about.html', '/deals.html']);
    const selectors = (results.body.findings as Finding[]).map((f) => f.target.selector);
    expect(selectors).toContain('#hero');
    expect(selectors).not.toContain('#secret');
    expect(hooks).toHaveLength(0);

    // The next scheduled slot moved forward to 02:00 UTC.
    const after = await http().get(`/schedules/${id}`).set(auth).expect(200);
    expect(new Date(after.body.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(after.body.nextRunAt).getUTCHours()).toBe(2);

    // Fix the hero image, break the deals image, run again by hand.
    writeSite({
      'index.html': page(
        `<img id="hero" src="${PIXEL}" alt="Our shop"><a href="/about.html">About</a>`,
      ),
      'deals.html': page(`<img id="deal" src="${PIXEL}">`),
    });
    const second = await http().post(`/schedules/${id}/runs`).set(auth).expect(202);
    const secondRun = await waitRun(id, second.body.jobId);
    expect(secondRun.diff).toMatchObject({ baselineJobId: first!.jobId });
    expect(secondRun.diff.newByTier.violation).toBeGreaterThanOrEqual(1);
    expect(secondRun.diff.fixed).toBeGreaterThanOrEqual(1);
    expect(secondRun.webhook).toMatchObject({ status: 'sent', statusCode: 204 });

    const latest = await http().get(`/schedules/${id}/latest-diff`).set(auth).expect(200);
    expect(latest.body).toMatchObject({
      scheduleId: id,
      jobId: second.body.jobId,
      baselineJobId: first!.jobId,
    });
    const newSelectors = (latest.body.diff.new as Finding[]).map((f) => f.target.selector);
    const fixedSelectors = (latest.body.diff.fixed as Finding[]).map((f) => f.target.selector);
    expect(newSelectors).toContain('#deal');
    expect(fixedSelectors).toContain('#hero');

    expect(hooks).toHaveLength(1);
    const hook = hooks[0]!;
    const ts = hook.headers['x-clear-a11y-timestamp'] as string;
    expect(hook.headers['x-clear-a11y-signature']).toBe(signWebhook(SECRET, ts, hook.body));
    const payload = JSON.parse(hook.body);
    expect(payload).toMatchObject({
      event: 'clear-a11y.schedule.new_violations',
      schedule: { id, name: 'shop nightly' },
      run: { jobId: second.body.jobId, baselineJobId: first!.jobId },
    });
    expect(payload.newViolations.map((v: { selector: string }) => v.selector)).toContain('#deal');
    if (process.env['CLEAR_A11Y_EVIDENCE_DIR'])
      writeFileSync(
        join(process.env['CLEAR_A11Y_EVIDENCE_DIR'], 'latest-diff.json'),
        JSON.stringify(latest.body, null, 2),
      );
  });

  it('refuses a webhook on a private host that ALLOWED_WEBHOOKS does not list', async () => {
    const res = await http()
      .post('/schedules')
      .set(auth)
      .send({ targets: [site.url('/')], cron: '@daily', webhookUrl: 'http://10.1.2.3/hook' })
      .expect(400);
    expect(res.body.issues[0]).toMatchObject({ path: 'webhookUrl' });
  });
});
