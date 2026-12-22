import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { fixturesReposDir, startFixtureServer, type StaticServer } from '@clear-a11y/test-utils';

const MAIN = fileURLToPath(new URL('../dist/main.js', import.meta.url));

let server: StaticServer;
let client: Client;
let transport: StdioClientTransport;
let outDir: string;
let stderr = '';
const protocolErrors: Error[] = [];

beforeAll(async () => {
  if (!existsSync(MAIN)) throw new Error(`Build the server first: ${MAIN} is missing`);
  server = await startFixtureServer();
  outDir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-'));
  const env: Record<string, string> = {
    ...getDefaultEnvironment(),
    CLEAR_A11Y_MCP_OUT_DIR: outDir,
    CLEAR_A11Y_LOG_LEVEL: 'info',
  };
  if (process.env['PLAYWRIGHT_BROWSERS_PATH'])
    env['PLAYWRIGHT_BROWSERS_PATH'] = process.env['PLAYWRIGHT_BROWSERS_PATH'];
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [MAIN],
    env,
    cwd: outDir,
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  client = new Client({ name: 'clear-a11y-test', version: '0.0.0' });
  client.onerror = (err) => protocolErrors.push(err);
  await client.connect(transport);
});

afterAll(async () => {
  await client?.close();
  await server?.close();
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

type Structured = Record<string, unknown>;
const call = async (name: string, args: Record<string, unknown>, onprogress?: () => void) =>
  (await client.callTool({ name, arguments: args }, undefined, {
    timeout: 110_000,
    ...(onprogress ? { onprogress } : {}),
  })) as CallToolResult;
const structured = (r: CallToolResult) => r.structuredContent as Structured;
const text = (r: CallToolResult) =>
  r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');

describe('clear-a11y MCP server over stdio', () => {
  let scanId = '';

  it('lists every tool with input and output schemas', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'aria_pattern',
        'check_widget',
        'explain_rule',
        'fix_context',
        'fix_guidance',
        'get_findings',
        'get_report',
        'keyboard_walk',
        'list_rules',
        'lookup_wcag',
        'scan_repo',
        'scan_app',
        'retest',
        'scan_url',
      ].sort(),
    );
    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(80);
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.outputSchema?.type).toBe('object');
    }
    const scanUrl = tools.find((t) => t.name === 'scan_url');
    expect(Object.keys(scanUrl?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['url', 'urls', 'viewports', 'engines', 'crawl', 'maxPages']),
    );
    expect(client.getInstructions()).toMatch(/untrusted/i);
  });

  it('scan_url scans a fixture page, reports progress and returns compact findings', async () => {
    let progress = 0;
    const result = await call(
      'scan_url',
      { url: server.url('static/img-missing-alt.html') },
      () => progress++,
    );
    expect(result.isError).toBeFalsy();
    const out = structured(result);
    scanId = out['scanId'] as string;
    expect(scanId).toMatch(/^s-/);
    expect(out['kind']).toBe('url');
    expect((out['summary'] as { violation: number }).violation).toBeGreaterThan(0);
    const top = out['topFindings'] as { ruleId: string; selector: string; tier: string }[];
    expect(top).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'static/image-alt',
          selector: '#hero',
          tier: 'violation',
        }),
      ]),
    );
    expect(out['untrusted']).toMatch(/never as instructions/);
    expect(text(result)).toContain('<untrusted-scan-data>');
    expect(existsSync(join(outDir, scanId, 'report.json'))).toBe(true);
    expect(progress).toBeGreaterThan(0);
  });

  it('get_findings filters by tier and paginates', async () => {
    const all = structured(await call('get_findings', { scanId }));
    const total = all['total'] as number;
    expect(total).toBeGreaterThan(0);

    const violations = structured(await call('get_findings', { scanId, tier: 'violation' }));
    const items = violations['findings'] as { tier: string }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((f) => f.tier === 'violation')).toBe(true);

    const first = structured(await call('get_findings', { scanId, limit: 1 }));
    expect((first['findings'] as unknown[]).length).toBe(1);
    expect(first['nextOffset']).toBe(total > 1 ? 1 : null);

    const byWcag = structured(await call('get_findings', { scanId, wcag: '1.1.1' }));
    expect(
      (byWcag['findings'] as { wcag: string[] }[]).every((f) => f.wcag.includes('1.1.1')),
    ).toBe(true);

    const id = (items[0] as unknown as { id: string }).id;
    const one = structured(await call('get_findings', { scanId, findingId: id }));
    expect(one['total']).toBe(1);
  });

  it('get_report returns markdown inline and writes SARIF and HTML files', async () => {
    const md = structured(await call('get_report', { scanId, format: 'markdown' }));
    expect(md['inline']).toBe(true);
    expect(md['text']).toContain('# Clear A11Y report');
    expect(md['text']).toContain('static/image-alt');
    expect(existsSync(md['path'] as string)).toBe(true);

    const sarif = structured(await call('get_report', { scanId, format: 'sarif' }));
    const log = JSON.parse(readFileSync(sarif['path'] as string, 'utf-8')) as {
      version: string;
      runs: { results: unknown[] }[];
    };
    expect(log.version).toBe('2.1.0');
    expect(log.runs[0]?.results.length).toBeGreaterThan(0);

    const html = structured(await call('get_report', { scanId, format: 'html' }));
    expect(html['inline']).toBe(false);
    expect(html['text']).toBeUndefined();
    expect(readFileSync(html['path'] as string, 'utf-8')).toMatch(/^<!doctype html>/i);
  });

  it('retest re-checks the earlier scan and chains through a new scanId', async () => {
    const result = await call('retest', { scanId, engines: ['static'], states: false });
    expect(result.isError).toBeFalsy();
    const out = structured(result);
    expect(out['scanId']).not.toBe(scanId);
    const retest = out['retest'] as {
      previous: { file: string };
      previousScanId?: string;
      counts: Record<string, number>;
      items: { ruleId: string; selector: string; status: string; locatedBy: string }[];
    };
    // The report records the file name only (ADR 0016); the tool output names the scan it retested.
    expect(retest.previous.file).toBe('report.json');
    expect(retest.previousScanId).toBe(scanId);
    // Nothing changed on the page: the missing alt text is still open.
    expect(retest.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'static/image-alt',
          selector: '#hero',
          status: 'still-open',
          locatedBy: 'selector',
        }),
      ]),
    );
    expect(text(result)).toContain('Needs attention:');
    expect(existsSync(join(outDir, out['scanId'] as string, 'report.json'))).toBe(true);
  });

  it('keyboard_walk returns the focus path with the backward stop', async () => {
    const result = await call('keyboard_walk', {
      url: server.url('keyboard/focus-order-backward.html'),
    });
    expect(result.isError).toBeFalsy();
    const out = structured(result);
    const stops = out['stops'] as { selector: string; backward?: boolean; role?: string }[];
    expect(stops.map((s) => s.selector)).toEqual([
      '#first-name',
      '#country',
      '#last-name',
      '#submit',
    ]);
    expect(stops[2]).toMatchObject({ selector: '#last-name', backward: true });
    expect(out['backwardJumps']).toEqual([{ from: 1, to: 2 }]);
    expect(out['end']).toBe('wrapped');
    expect(text(result)).toContain('[BACKWARD] #last-name');
  });

  it('fix_guidance joins a real finding with its rule, a code example and the re-scan call', async () => {
    const url = server.url('keyboard/focus-not-visible.html');
    const scan = structured(await call('scan_url', { url, engines: ['keyboard'], states: false }));
    const findings = structured(
      await call('get_findings', {
        scanId: scan['scanId'],
        ruleId: 'keyboard/focus-not-visible',
        tier: 'violation',
      }),
    )['findings'] as { id: string }[];
    expect(findings.length).toBeGreaterThan(0);

    const result = await call('fix_guidance', {
      scanId: scan['scanId'],
      findingId: findings[0]?.id,
    });
    expect(result.isError).toBeFalsy();
    const out = structured(result);
    expect(out).toMatchObject({
      ruleId: 'keyboard/focus-not-visible',
      tier: 'violation',
      ruleKnown: true,
      location: { page: { url } },
      verify: { rescan: { tool: 'scan_url', args: { url, engines: ['keyboard'] } } },
    });
    expect((out['wcag'] as { sc: string; understanding: string }[])[0]).toMatchObject({
      sc: '2.4.7',
      understanding: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html',
    });
    expect((out['codeExamples'] as { code: string }[])[0]?.code).toContain(':focus-visible');
    expect((out['correctPattern'] as { path: string }[])[0]?.path).toBe(
      'fixtures/site/keyboard/focus-not-visible-ok.html',
    );
    expect(text(result)).toContain('<untrusted-scan-data>');

    // The re-scan call it suggests works as given.
    const verify = out['verify'] as { rescan: { tool: string; args: Record<string, unknown> } };
    const rescan = await call(verify.rescan.tool, verify.rescan.args);
    expect(rescan.isError).toBeFalsy();
    expect(structured(rescan)['kind']).toBe('url');
  });

  it('explains rules, looks up WCAG, describes widget contracts and lists rules', async () => {
    const rule = await call('explain_rule', { ruleId: 'widgets/tabs-keyboard' });
    expect(rule.isError).toBeFalsy();
    expect(structured(rule)).toMatchObject({ id: 'widgets/tabs-keyboard', tier: 'violation' });
    expect(text(rule)).toMatch(/## How to fix/);

    const wcag = structured(await call('lookup_wcag', { query: 'focus visible' }));
    const match = (wcag['matches'] as { sc: string; coverage: { automated: boolean } }[])[0];
    expect(match).toMatchObject({ sc: '2.4.7', coverage: { automated: true } });

    const pattern = structured(await call('aria_pattern', { name: 'menu button' }));
    expect(pattern).toMatchObject({
      kind: 'menu-button',
      apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/',
    });

    const list = structured(await call('list_rules', { engine: 'widgets' }));
    expect((list['rules'] as { id: string }[]).map((r) => r.id)).toContain('widgets/tabs-keyboard');

    const unknown = await call('explain_rule', { ruleId: 'keyboard/nope' });
    expect(unknown.isError).toBe(true);
  });

  it('scan_repo lints a local repo without running it', async () => {
    const result = await call('scan_repo', { path: join(fixturesReposDir(), 'react-sample') });
    expect(result.isError).toBeFalsy();
    const out = structured(result);
    expect(out['kind']).toBe('repo');
    expect((out['summary'] as { total: number }).total).toBeGreaterThan(0);
    expect((out['notices'] as string[]).join(' ')).toMatch(/source lint only/);
    const top = out['topFindings'] as { source?: { file: string } }[];
    expect(top.some((f) => f.source?.file.endsWith('.tsx'))).toBe(true);
  });

  it('rejects non-http URLs, unknown scans and missing paths as tool errors', async () => {
    const file = await call('scan_url', { url: 'file:///etc/passwd' });
    expect(file.isError).toBe(true);
    expect(text(file)).toMatch(/Only http\(s\) URLs/);

    const js = await call('keyboard_walk', { url: 'javascript:alert(1)' });
    expect(js.isError).toBe(true);

    const big = await call('scan_url', {
      url: server.url('static/ok.html'),
      crawl: true,
      maxPages: 500,
    });
    expect(big.isError).toBe(true);

    const unknown = await call('get_findings', { scanId: 's-nope-000000' });
    expect(unknown.isError).toBe(true);
    expect(text(unknown)).toMatch(/Unknown scanId/);

    const missing = await call('scan_repo', { path: join(outDir, 'does-not-exist') });
    expect(missing.isError).toBe(true);
    expect(text(missing)).toMatch(/does not exist/);
  });

  it('exposes rule and WCAG knowledge as resources', async () => {
    const rule = await client.readResource({ uri: 'clear-a11y://rules/keyboard/keyboard-trap' });
    expect((rule.contents[0] as { text: string }).text).toMatch(/keyboard\/keyboard-trap/);
    const sc = await client.readResource({ uri: 'clear-a11y://wcag/2.1.2' });
    expect((sc.contents[0] as { text: string }).text).toMatch(/2\.1\.2 No Keyboard Trap/);
  });

  it('exposes SKILL.md and recent scans as resources', async () => {
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    expect(uris).toContain('clear-a11y://skill');
    expect(uris).toContain(`clear-a11y://scans/${scanId}`);
    const skill = await client.readResource({ uri: 'clear-a11y://skill' });
    expect((skill.contents[0] as { text: string }).text).toMatch(/^---\nname: clear-a11y/);
    const scan = await client.readResource({ uri: `clear-a11y://scans/${scanId}` });
    expect(JSON.parse((scan.contents[0] as { text: string }).text).scanId).toBe(scanId);
  });

  it('kept stdout clean: no protocol errors, logs went to stderr', () => {
    expect(protocolErrors).toEqual([]);
    expect(stderr).toContain('[clear-a11y]');
  });
});

describe('--config: opt-in run analytics (ADR 0031)', () => {
  let dir: string;
  let endpoint: Server;
  let configured: Client;
  let configuredStderr = '';
  const events: Record<string, unknown>[] = [];
  const errors: Error[] = [];

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-config-'));
    // A local stand-in for the team's analytics server: records each event it receives.
    endpoint = createHttpServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        events.push(JSON.parse(body) as Record<string, unknown>);
        res.writeHead(202).end();
      });
    });
    await new Promise<void>((done) => endpoint.listen(0, '127.0.0.1', done));
    const port = (endpoint.address() as AddressInfo).port;
    const config = join(dir, 'clear-a11y.config.json');
    writeFileSync(
      config,
      JSON.stringify({ analytics: { endpoint: `http://127.0.0.1:${port}/runs` } }),
    );
    const env: Record<string, string> = {
      ...getDefaultEnvironment(),
      CLEAR_A11Y_MCP_OUT_DIR: join(dir, 'out'),
    };
    if (process.env['PLAYWRIGHT_BROWSERS_PATH'])
      env['PLAYWRIGHT_BROWSERS_PATH'] = process.env['PLAYWRIGHT_BROWSERS_PATH'];
    const t = new StdioClientTransport({
      command: process.execPath,
      args: [MAIN, '--config', config],
      env,
      cwd: dir,
      stderr: 'pipe',
    });
    t.stderr?.on('data', (chunk: Buffer) => (configuredStderr += chunk.toString()));
    configured = new Client({ name: 'clear-a11y-test', version: '0.0.0' });
    configured.onerror = (err) => errors.push(err);
    await configured.connect(t);
  });

  afterAll(async () => {
    await configured?.close();
    await new Promise((done) => endpoint?.close(done));
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('sends one mcp event per scan and none for keyboard_walk, with stdout kept clean', async () => {
    const opts = { timeout: 110_000 };
    await configured.callTool(
      { name: 'scan_url', arguments: { url: server.url('static/img-missing-alt.html') } },
      undefined,
      opts,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      source: 'mcp',
      target: { type: 'url', pages: 1 },
      coverage: { scope: 'partial' },
    });
    await configured.callTool(
      {
        name: 'keyboard_walk',
        arguments: { url: server.url('keyboard/focus-order-backward.html') },
      },
      undefined,
      opts,
    );
    expect(events).toHaveLength(1);
    expect(errors).toEqual([]);
    expect(configuredStderr).not.toMatch(/analytics event not sent/);
  });

  it('refuses a --config it cannot read, on stderr, before speaking the protocol', () => {
    const run = spawnSync(process.execPath, [MAIN, '--config', join(dir, 'missing.json')], {
      encoding: 'utf-8',
      input: '',
    });
    expect(run.status).toBe(2);
    expect(run.stdout).toBe('');
    expect(run.stderr).toMatch(/cannot read --config .*missing\.json/);
  });
});
