import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createContext, type ServerContext } from './context.js';
import { InputError } from './safety.js';
import { createServer, REMOTE_INSTRUCTIONS, REMOTE_TOOL_NAMES, TOOL_NAMES } from './server.js';
import type { StoredScan } from './store.js';
import { reportOutput, runGetReport } from './tools/get-report.js';
import { findingsPage } from './tools/get-findings.js';
import { planUrlScan } from './tools/scan-url.js';
import { scanOutput, scanText } from './tools/shared.js';

const URL_A = 'http://localhost/a.html';

function result(): ScanResult {
  const findings = [
    createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: URL_A, state: 'default', viewport: 'desktop' },
      target: { selector: '#hero' },
      evidence: { screenshot: 'artifacts/hero.png' },
      message: 'Image has no text alternative.',
    }),
  ];
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '',
    finishedAt: '',
    targets: [URL_A],
    pages: [{ url: URL_A, viewport: 'desktop', states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

const stored = (hidePaths: boolean, dir = '/srv/data/mcp/s-abc-123456'): StoredScan => ({
  id: 's-abc-123456',
  kind: 'url',
  createdAt: '',
  result: result(),
  dir,
  notices: [],
  ...(hidePaths ? { hidePaths: true } : {}),
});

const remote = (overrides: Partial<Parameters<typeof createContext>[0]> = {}) =>
  createContext({
    outDir: mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-remote-')),
    remote: { checkTarget: async () => undefined, maxPages: 5 },
    launch: () => Promise.reject(new Error('no browser in unit tests')),
    ...overrides,
  });

async function connect(context: ServerContext) {
  const mcp = createServer({ context });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([mcp.server.connect(a), client.connect(b)]);
  return { client, mcp };
}

describe('remote profile', () => {
  it('offers only the remote tools and the remote instructions', async () => {
    const context = remote();
    const { client, mcp } = await connect(context);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...REMOTE_TOOL_NAMES].sort());
    expect(tools.map((t) => t.name)).not.toContain('scan_repo');
    // retest reads report files from the server's disk and re-opens every URL they name.
    expect(tools.map((t) => t.name)).not.toContain('retest');
    expect(client.getInstructions()).toBe(REMOTE_INSTRUCTIONS);
    expect(tools.find((t) => t.name === 'get_report')?.description).toMatch(/not available/);
    await client.close();
    await mcp.close();
    // A shared context stays open after one server closes.
    expect(context.store.size).toBe(0);
  });

  it('keeps every tool locally, knowledge tools included', async () => {
    const mcp = createServer({ launch: () => Promise.reject(new Error('unused')) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([mcp.server.connect(a), client.connect(b)]);
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(
      [...TOOL_NAMES].sort(),
    );
    await client.close();
    await mcp.close();
  });

  it('checks every target before the browser starts', async () => {
    const launch = vi.fn(() => Promise.reject(new Error('should not launch')));
    const checked: string[] = [];
    const context = remote({
      launch,
      remote: {
        maxPages: 5,
        checkTarget: async (url) => {
          checked.push(url);
          if (url.includes('10.0.0.1'))
            throw new InputError('Target not allowed: private address.');
        },
      },
    });
    const { client, mcp } = await connect(context);
    const scan = (await client.callTool({
      name: 'scan_url',
      arguments: { urls: ['https://example.com/', 'http://10.0.0.1/admin'] },
    })) as CallToolResult;
    expect(scan.isError).toBe(true);
    expect(JSON.stringify(scan.content)).toMatch(/private address/);
    const walk = (await client.callTool({
      name: 'keyboard_walk',
      arguments: { url: 'http://10.0.0.1/' },
    })) as CallToolResult;
    expect(walk.isError).toBe(true);
    expect(checked).toEqual(['https://example.com/', 'http://10.0.0.1/admin', 'http://10.0.0.1/']);
    expect(launch).not.toHaveBeenCalled();
    const repo = (await client.callTool({
      name: 'scan_repo',
      arguments: { path: '.' },
    })) as CallToolResult;
    expect(repo.isError).toBe(true);
    await client.close();
    await mcp.close();
  });

  it('caps crawled pages and turns screenshots off', () => {
    const plan = planUrlScan({ url: URL_A, crawl: true }, [], '/out', { maxPages: 5 });
    expect(plan.config.crawl).toMatchObject({ maxPages: 5 });
    expect(plan.config.output).toMatchObject({ screenshots: false });
    expect(() =>
      planUrlScan({ url: URL_A, crawl: true, maxPages: 20 }, [], '/out', { maxPages: 5 }),
    ).toThrow(/at most 5/);
    expect(planUrlScan({ url: URL_A }, [], '/out').config.output).toMatchObject({
      screenshots: true,
    });
  });

  it('never shows server paths to remote clients', () => {
    const out = scanOutput(stored(true));
    expect(out.reportDir).toBeUndefined();
    expect(out.topFindings[0]?.screenshot).toBeUndefined();
    expect(scanText(out)).not.toContain('/srv/data');
    expect(JSON.stringify(findingsPage(stored(true), { scanId: 's-abc-123456' }))).not.toContain(
      '/srv/data',
    );
    const report = reportOutput(stored(true), 'markdown', '/srv/data/mcp/x/report.md', '# r', 3);
    expect(report.path).toBeUndefined();
    expect(report.text).toBe('# r');

    const local = scanOutput(stored(false));
    expect(local.reportDir).toBe('/srv/data/mcp/s-abc-123456');
    expect(local.topFindings[0]?.screenshot).toBe('/srv/data/mcp/s-abc-123456/artifacts/hero.png');
  });

  it('returns markdown inline without a path, and refuses HTML', async () => {
    const context = remote();
    const dir = join(context.outDir, 's-abc-123456');
    context.store.add(stored(true, dir));
    const md = await runGetReport(context, { scanId: 's-abc-123456', format: 'markdown' });
    expect(md.path).toBeUndefined();
    expect(md.text).toContain('# Clear A11Y report');
    expect(md.text).not.toContain(context.outDir);
    await expect(runGetReport(context, { scanId: 's-abc-123456', format: 'html' })).rejects.toThrow(
      /not available from a remote server/,
    );
    rmSync(context.outDir, { recursive: true, force: true });
  });

  it('refuses work beyond maxConcurrent', async () => {
    const context = remote({
      remote: { checkTarget: async () => undefined, maxPages: 5, maxConcurrent: 1 },
    });
    let release!: () => void;
    const first = context.limit(() => new Promise<void>((r) => (release = r)));
    await expect(context.limit(async () => 'second')).rejects.toThrow(/already running 1 scan/);
    release();
    await first;
    await expect(context.limit(async () => 'third')).resolves.toBe('third');
    // Local servers have no limit.
    const local = createContext({ outDir: context.outDir });
    const slow = [1, 2, 3].map(() => local.limit(() => new Promise((r) => setTimeout(r, 5))));
    await Promise.all(slow);
    rmSync(context.outDir, { recursive: true, force: true });
  });

  it('deletes the files of scans the store forgets', async () => {
    const context = remote({ maxScans: 1 });
    const dirs = ['s-a-111111', 's-b-222222'].map((id) => {
      const dir = join(context.outDir, id);
      mkdirSync(dir);
      writeFileSync(join(dir, 'report.json'), '{}');
      return dir;
    });
    context.store.add({ ...stored(true, dirs[0]!), id: 's-a-111111' });
    context.store.add({ ...stored(true, dirs[1]!), id: 's-b-222222' });
    await vi.waitFor(() => expect(existsSync(dirs[0]!)).toBe(false));
    expect(existsSync(dirs[1]!)).toBe(true);
    rmSync(context.outDir, { recursive: true, force: true });
  });
});
