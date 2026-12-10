import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { REMOTE_TOOL_NAMES } from '@clear-a11y/mcp-tools';
import { createMemoryQueue, type ScanJobPayload, type ScanJobResult } from '@clear-a11y/queue';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadServerConfig } from '../config.js';
import { McpService } from './mcp.service.js';

const TOKEN = 'test-token-0123456789';
const lookup = async (host: string) => (host === 'public.test' ? ['93.184.216.34'] : ['10.0.0.9']);
const INIT = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '0.0.0' },
  },
};
const MCP_HEADERS = {
  Accept: 'application/json, text/event-stream',
  'Content-Type': 'application/json',
};

async function start(env: Record<string, string>, launch = vi.fn()) {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-api-'));
  const app = await createApp(
    loadServerConfig({ DATA_DIR: dir, CLEAR_A11Y_SCHEDULER: 'off', ...env }),
    {
      logger: false,
      lookup,
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
      mcpLaunch: launch,
    },
  );
  await app.listen(0, '127.0.0.1');
  const url = new URL(
    `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/mcp`,
  );
  return {
    app,
    url,
    launch,
    async close() {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('/mcp (no browser)', () => {
  let s: Awaited<ReturnType<typeof start>>;
  let app: INestApplication;
  beforeAll(async () => {
    s = await start({
      CLEAR_A11Y_TOKEN: TOKEN,
      CLEAR_A11Y_MCP: 'on',
      CLEAR_A11Y_MCP_ALLOWED_ORIGINS: 'https://app.example.com',
    });
    app = s.app;
  });
  afterAll(() => s.close());
  const http = () => request(app.getHttpServer());

  it('requires the bearer token', async () => {
    const res = await http().post('/mcp').set(MCP_HEADERS).send(INIT).expect(401);
    expect(res.headers['www-authenticate']).toMatch(/Bearer/);
  });

  it('refuses browser origins that are not allowed, and accepts allowed ones', async () => {
    const auth = { ...MCP_HEADERS, Authorization: `Bearer ${TOKEN}` };
    const bad = await http()
      .post('/mcp')
      .set({ ...auth, Origin: 'https://evil.example' })
      .send(INIT)
      .expect(403);
    expect(bad.body.message).toMatch(/CLEAR_A11Y_MCP_ALLOWED_ORIGINS/);
    await http()
      .post('/mcp')
      .set({ ...auth, Origin: 'https://app.example.com' })
      .send(INIT)
      .expect(200);
    await http().post('/mcp').set(auth).send(INIT).expect(200);
  });

  it('sends no run analytics events: the remote context has no analytics settings', () => {
    // ADR 0031: scans on the remote endpoint run on the server that stores the events.
    expect(app.get(McpService).context.analytics).toBeUndefined();
  });

  it('is stateless: GET and DELETE are 405', async () => {
    const auth = { Authorization: `Bearer ${TOKEN}` };
    const res = await http().get('/mcp').set(auth).expect(405);
    expect(res.headers['allow']).toBe('POST');
    await http().delete('/mcp').set(auth).expect(405);
  });

  it('offers only the remote tools and checks targets before the browser starts', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(s.url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...REMOTE_TOOL_NAMES].sort());
    const res = (await client.callTool({
      name: 'scan_url',
      arguments: { url: 'http://internal.test/admin' },
    })) as CallToolResult;
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/Target not allowed: .*private/);
    const local = (await client.callTool({
      name: 'scan_repo',
      arguments: { path: '/etc' },
    })) as CallToolResult;
    expect(local.isError).toBe(true);
    expect(s.launch).not.toHaveBeenCalled();
    await client.close();
  });
});

describe('/mcp when off', () => {
  it('does not exist', async () => {
    const s = await start({ CLEAR_A11Y_TOKEN: TOKEN });
    await request(s.app.getHttpServer())
      .post('/mcp')
      .set({ ...MCP_HEADERS, Authorization: `Bearer ${TOKEN}` })
      .send(INIT)
      .expect(404);
    await s.close();
  });
});
