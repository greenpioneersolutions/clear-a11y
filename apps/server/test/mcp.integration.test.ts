import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { startFixtureServer, type StaticServer } from '@clear-a11y/test-utils';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';

/**
 * The remote MCP endpoint end to end: the real server listening on a port, the MCP SDK client
 * over Streamable HTTP with the bearer token, real scans of the local fixture site with progress
 * notifications, and the security edges (bad Origin, target outside ALLOWED_TARGETS).
 */
describe('remote MCP at /mcp (real scans)', () => {
  const TOKEN = 'integration-token-0123456789';
  let fixtures: StaticServer;
  let dir: string;
  let app: INestApplication;
  let url: URL;
  let client: Client;

  beforeAll(async () => {
    fixtures = await startFixtureServer();
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-it-'));
    app = await createApp(
      loadServerConfig({
        DATA_DIR: dir,
        CLEAR_A11Y_TOKEN: TOKEN,
        CLEAR_A11Y_MCP: 'on',
        CLEAR_A11Y_SCHEDULER: 'off',
        ALLOWED_TARGETS: fixtures.origin,
      }),
      { logger: false },
    );
    await app.listen(0, '127.0.0.1');
    url = new URL(`http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/mcp`);
    client = new Client({ name: 'integration', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      }),
    );
  }, 60_000);
  afterAll(async () => {
    await client?.close();
    await app?.close();
    await fixtures?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('scans with progress, then pages findings and returns a report inline without server paths', async () => {
    const progress: string[] = [];
    const scan = (await client.callTool(
      {
        name: 'scan_url',
        arguments: {
          url: fixtures.url('/static/img-missing-alt.html'),
          engines: ['static'],
          states: false,
        },
      },
      undefined,
      { onprogress: (p) => progress.push(p.message ?? '') },
    )) as CallToolResult;
    expect(scan.isError).toBeFalsy();
    const out = scan.structuredContent as {
      scanId: string;
      summary: { violation: number };
      topFindings: { selector: string; screenshot?: string }[];
      reportDir?: string;
    };
    expect(out.summary.violation).toBeGreaterThan(0);
    expect(out.topFindings.map((f) => f.selector)).toContain('#hero');
    expect(out.reportDir).toBeUndefined();
    expect(JSON.stringify(scan)).not.toContain(dir);
    expect(progress.some((m) => m.startsWith('starting scan'))).toBe(true);
    expect(progress.some((m) => m.startsWith('scanning '))).toBe(true);

    const findings = (await client.callTool({
      name: 'get_findings',
      arguments: { scanId: out.scanId, tier: 'violation' },
    })) as CallToolResult;
    expect((findings.structuredContent as { total: number }).total).toBeGreaterThan(0);

    const md = (await client.callTool({
      name: 'get_report',
      arguments: { scanId: out.scanId, format: 'markdown' },
    })) as CallToolResult;
    const report = md.structuredContent as { path?: string; text?: string };
    expect(report.path).toBeUndefined();
    expect(report.text).toContain('# Clear A11Y report');
    expect(JSON.stringify(md)).not.toContain(dir);

    const html = (await client.callTool({
      name: 'get_report',
      arguments: { scanId: out.scanId, format: 'html' },
    })) as CallToolResult;
    expect(html.isError).toBe(true);
  }, 120_000);

  it('walks the keyboard focus order', async () => {
    const walk = (await client.callTool({
      name: 'keyboard_walk',
      arguments: { url: fixtures.url('/keyboard/focus-order-backward.html') },
    })) as CallToolResult;
    expect(walk.isError).toBeFalsy();
    const out = walk.structuredContent as { stopCount: number; backwardJumps: unknown[] };
    expect(out.stopCount).toBeGreaterThan(1);
    expect(out.backwardJumps.length).toBeGreaterThan(0);
  }, 60_000);

  it('refuses targets outside ALLOWED_TARGETS', async () => {
    const res = (await client.callTool({
      name: 'scan_url',
      arguments: { url: 'https://example.com/' },
    })) as CallToolResult;
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/ALLOWED_TARGETS/);
  });

  it('refuses a bad Origin and a missing token', async () => {
    const init = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'x', version: '0' },
      },
    };
    const headers = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    };
    const badOrigin = await fetch(url, {
      method: 'POST',
      headers: { ...headers, Authorization: `Bearer ${TOKEN}`, Origin: 'https://evil.example' },
      body: JSON.stringify(init),
    });
    expect(badOrigin.status).toBe(403);
    const noToken = await fetch(url, { method: 'POST', headers, body: JSON.stringify(init) });
    expect(noToken.status).toBe(401);
  });
});
