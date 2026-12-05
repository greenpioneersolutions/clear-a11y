import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ScanResultSchema } from '@clear-a11y/core';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';

/**
 * SSRF through the browser: the target is allowed, but it redirects to (and embeds) a private
 * address that is not. The worker's browser goes through the egress guard, so the private server
 * never sees a request and the redirected page is reported as an error, not scanned.
 */
describe('server egress guard (real scans)', () => {
  const TOKEN = 'integration-token-0123456789';
  const auth = { Authorization: `Bearer ${TOKEN}` };
  let dir: string;
  let app: INestApplication;
  let site: Server;
  let internal: Server;
  let siteOrigin: string;
  let internalOrigin: string;
  const internalHits: string[] = [];

  const listen = async (s: Server) => {
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };

  beforeAll(async () => {
    internal = createServer((req, res) => {
      internalHits.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><title>Admin</title><img src="x.png"><h1>internal admin</h1>');
    });
    internalOrigin = await listen(internal);
    site = createServer((req, res) => {
      if (req.url === '/go') {
        res.writeHead(302, { location: `${internalOrigin}/latest/meta-data/` }).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(
        `<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1><img alt="Logo" src="${internalOrigin}/track.png"></main></body></html>`,
      );
    });
    siteOrigin = await listen(site);
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-egress-it-'));
    app = await createApp(
      loadServerConfig({
        DATA_DIR: dir,
        CLEAR_A11Y_TOKEN: TOKEN,
        CLEAR_A11Y_SCHEDULER: 'off',
        ALLOWED_TARGETS: siteOrigin,
      }),
      { logger: false },
    );
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await new Promise((r) => site?.close(r));
    await new Promise((r) => internal?.close(r));
    rmSync(dir, { recursive: true, force: true });
  });

  const http = () => request(app.getHttpServer());

  it('blocks a redirect to a private IP and private sub-resources', async () => {
    const created = await http()
      .post('/scans')
      .set(auth)
      .send({
        targets: [`${siteOrigin}/go`, `${siteOrigin}/`],
        config: {
          engines: { states: false, keyboard: false, visual: false, at: false, widgets: false },
        },
      })
      .expect(202);
    let status = '';
    for (let i = 0; i < 400 && !['succeeded', 'failed'].includes(status); i++) {
      await new Promise((r) => setTimeout(r, 250));
      status = (await http().get(`/scans/${created.body.id}`).set(auth)).body.status;
    }
    expect(status).toBe('succeeded');
    const result = ScanResultSchema.parse(
      (await http().get(`/scans/${created.body.id}/results`).set(auth).expect(200)).body,
    );

    const redirected = result.pages.find((p) => p.url.endsWith('/go'));
    expect(redirected?.error).toMatch(
      /navigation blocked by the egress guard: 127\.0\.0\.1:\d+ resolves to a private or reserved address/,
    );
    expect(result.findings.filter((f) => f.page.url.endsWith('/go'))).toEqual([]);
    const shop = result.pages.find((p) => p.url === `${siteOrigin}/`);
    expect(shop?.error).toBeUndefined();
    expect(internalHits).toEqual([]);

    // CLEAR_A11Y_PRINT_EVIDENCE=1 prints what the PR shows as evidence.
    if (process.env['CLEAR_A11Y_PRINT_EVIDENCE'] === '1')
      console.info(
        JSON.stringify(
          { targets: result.targets, pages: result.pages, internalServerRequests: internalHits },
          null,
          2,
        ),
      );
  }, 120_000);
});
