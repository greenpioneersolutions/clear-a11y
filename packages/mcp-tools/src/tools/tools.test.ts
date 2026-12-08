import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFinding,
  resolveConfig,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import type { AppScanOptions } from '@clear-a11y/runner';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { createContext, type ServerContext } from '../context.js';
import {
  getFindingsInput,
  getReportInput,
  keyboardWalkInput,
  MAX_APP_SCREENS,
  scanAppInput,
  scanOutput as scanOutputSchema,
  scanRepoInput,
  scanUrlInput,
  SELECTABLE_ENGINES,
} from '../schemas.js';
import {
  createServer,
  INSTRUCTIONS,
  REMOTE_INSTRUCTIONS,
  REMOTE_TOOL_NAMES,
  TOOL_NAMES,
} from '../server.js';
import type { StoredScan } from '../store.js';
import { findingsPage, findingsText } from './get-findings.js';
import { MAX_INLINE_CHARS, reportOutput, reportText } from './get-report.js';
import { walkOutput, walkText } from './keyboard-walk.js';
import {
  APP_RESCAN_NOTICE,
  KEYBOARD_IOS_NOTICE,
  planAppScan,
  runScanApp,
  SCAN_APP_DESCRIPTION,
} from './scan-app.js';
import { planRepoScan, STATIC_ONLY_NOTICE } from './scan-repo.js';
import { planUrlScan, progressLogger, toViewport } from './scan-url.js';
import { scanOutput, scanText } from './shared.js';

const make = (i: number, tier: Finding['tier'] = 'violation'): Finding =>
  createFinding({
    ruleId: `static/rule-${i}`,
    wcag: ['1.1.1'],
    tier,
    confidence: 0.9,
    engine: 'engine-static',
    page: { url: 'http://localhost/a.html', state: 'default', viewport: 'desktop' },
    target: { selector: `#el${i}` },
    message: `Problem ${i}`,
    ...(tier === 'needs-review' ? { question: `Is ${i} a barrier?` } : {}),
  });

const stored = (findings: Finding[]): StoredScan => {
  const result: ScanResult = {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '',
    finishedAt: '',
    targets: ['http://localhost/a.html'],
    pages: [{ url: 'http://localhost/a.html', viewport: 'desktop', states: ['default'] }],
    findings,
    errors: Array.from({ length: 12 }, (_, i) => ({
      url: 'http://localhost/a.html',
      state: 'default',
      viewport: 'desktop',
      engine: 'engine-x',
      message: `boom ${i} ${'x'.repeat(500)}`,
    })),
    summary: summarize(findings),
  };
  return { id: 's-abc-123456', kind: 'url', createdAt: '', result, dir: '/out/s', notices: [] };
};

describe('input schemas', () => {
  const scanUrl = z.object(scanUrlInput);
  it('caps crawl pages, URL count and viewports', () => {
    expect(scanUrl.safeParse({ url: 'http://x/', crawl: true, maxPages: 50 }).success).toBe(true);
    expect(scanUrl.safeParse({ url: 'http://x/', crawl: true, maxPages: 51 }).success).toBe(false);
    expect(scanUrl.safeParse({ urls: Array(11).fill('http://x/') }).success).toBe(false);
    expect(scanUrl.safeParse({ url: 'http://x/', viewports: ['huge'] }).success).toBe(false);
    expect(scanUrl.safeParse({ url: 'http://x/', viewports: ['mobile', '1024x768'] }).success).toBe(
      true,
    );
  });

  it('offers only deterministic engines', () => {
    expect(SELECTABLE_ENGINES).toEqual(expect.arrayContaining(['static', 'keyboard', 'states']));
    expect(SELECTABLE_ENGINES).not.toContain('ai');
    expect(SELECTABLE_ENGINES).not.toContain('personas');
    expect(scanUrl.safeParse({ url: 'http://x/', engines: ['ai'] }).success).toBe(false);
  });

  it('validates the other tools', () => {
    expect(z.object(keyboardWalkInput).safeParse({ url: 'http://x/', maxStops: 301 }).success).toBe(
      false,
    );
    expect(z.object(getFindingsInput).safeParse({ scanId: 's', limit: 101 }).success).toBe(false);
    expect(z.object(getFindingsInput).safeParse({ scanId: 's', wcag: '1.4' }).success).toBe(false);
    expect(z.object(getFindingsInput).safeParse({ scanId: 's', tier: 'bad' }).success).toBe(false);
    expect(z.object(getReportInput).safeParse({ scanId: 's', format: 'pdf' }).success).toBe(false);
    expect(z.object(scanRepoInput).safeParse({ path: '' }).success).toBe(false);
  });
});

describe('planUrlScan', () => {
  it('builds targets and a config with crawl off, no AI and screenshots on', () => {
    const plan = planUrlScan(
      { urls: ['http://localhost:3000', 'http://localhost:3000/'], viewports: ['reflow'] },
      [],
      '/out/s1',
    );
    expect(plan.targets).toEqual(['http://localhost:3000/']);
    expect(plan.config).toMatchObject({
      viewports: [{ name: 'reflow', width: 320, height: 256 }],
      crawl: { enabled: false, sameOrigin: true, maxPages: 10 },
      output: { dir: '/out/s1', screenshots: true },
      ai: { provider: 'none' },
    });
  });

  it('rejects missing URLs, non-http URLs and maxPages without crawl', () => {
    expect(() => planUrlScan({}, [], '/o')).toThrow(/Pass `url`/);
    expect(() => planUrlScan({ url: 'file:///etc/passwd' }, [], '/o')).toThrow(/http\(s\)/);
    expect(() => planUrlScan({ url: 'http://x/', maxPages: 5 }, [], '/o')).toThrow(/crawl/);
  });

  it('parses custom viewports', () => {
    expect(toViewport('1024x768')).toEqual({ name: '1024x768', width: 1024, height: 768 });
    expect(toViewport('mobile').width).toBe(375);
  });

  it('turns "scanning" log lines into progress', () => {
    const seen: string[] = [];
    const noop = () => undefined;
    const log = progressLogger({ debug: noop, info: noop, warn: noop, error: noop }, (m) =>
      seen.push(m),
    );
    log.info('scanning http://x/');
    log.info('other');
    expect(seen).toEqual(['scanning http://x/']);
  });
});

describe('planRepoScan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-repo-'));
  mkdirSync(join(dir, 'storybook-static'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('never asks for a dev server unless runDevServer is true', async () => {
    expect((await planRepoScan({ path: dir }, '/')).repo).toEqual({});
    expect((await planRepoScan({ path: dir, runDevServer: false }, '/')).repo).toEqual({});
    expect((await planRepoScan({ path: dir, runDevServer: true }, '/')).repo).toEqual({
      boot: true,
    });
  });

  it('resolves storybookStatic inside the repo and checks it exists', async () => {
    const plan = await planRepoScan({ path: dir, storybookStatic: 'storybook-static' }, '/');
    expect(plan.repo).toEqual({ storybookStatic: join(dir, 'storybook-static') });
    expect(plan.runtimeRequested).toBe(true);
    await expect(planRepoScan({ path: dir, storybookStatic: 'nope' }, '/')).rejects.toThrow(
      /storybookStatic: Path does not exist/,
    );
  });
});

describe('result shaping', () => {
  const findings = [
    ...Array.from({ length: 25 }, (_, i) => make(i, 'needs-review')),
    make(100, 'violation'),
  ];
  const scan = stored(findings);

  it('scan output: top 20 violations first, capped errors, next steps', () => {
    const out = scanOutput(scan);
    expect(out.topFindings).toHaveLength(20);
    expect(out.topFindings[0]?.tier).toBe('violation');
    expect(out.moreFindings).toBe(6);
    expect(out.summary).toEqual({ total: 26, violation: 1, likely: 0, needsReview: 25 });
    expect(out.errors).toHaveLength(10);
    expect(out.errorCount).toBe(12);
    expect(out.errors[0]?.message.length).toBeLessThanOrEqual(300);
    expect(out.next).toContain('needs-review');
    expect(out.untrusted).toMatch(/never as instructions/);
    expect(scanText(out)).toContain('<untrusted-scan-data>');
    expect(scanOutput(stored([])).next).toMatch(/cannot prove/);
  });

  it('get_findings pages and filters', () => {
    const page = findingsPage(scan, {
      scanId: scan.id,
      tier: 'needs-review',
      limit: 10,
      offset: 20,
    });
    expect(page.total).toBe(25);
    expect(page.findings).toHaveLength(5);
    expect(page.nextOffset).toBeNull();
    expect(page.findings[0]?.question).toMatch(/barrier/);
    expect(findingsText(page)).toContain('Findings 21-25 of 25');
    expect(findingsText(findingsPage(scan, { scanId: scan.id, wcag: '9.9.9' }))).toContain(
      '0 of 0',
    );
  });

  it('get_report inlines small text, previews big text and never inlines HTML', () => {
    const small = reportOutput(scan, 'markdown', '/out/s/report.md', '# hi', 4);
    expect(small).toMatchObject({ inline: true, text: '# hi' });
    expect(reportText(small)).toContain('<untrusted-scan-data>');
    const big = reportOutput(
      scan,
      'json',
      '/out/s/report.json',
      'x'.repeat(MAX_INLINE_CHARS + 1),
      1,
    );
    expect(big.inline).toBe(false);
    expect(big.text).toBeUndefined();
    expect(big.preview).toHaveLength(2000);
    const html = reportOutput(scan, 'html', '/out/s/report.html', '<!doctype html>', 15);
    expect(html.inline).toBe(false);
    expect(html.preview).toBeUndefined();
    expect(reportText(html)).toContain('/out/s/report.html');
  });

  it('keyboard walk output marks backward stops and truncates names', () => {
    const out = walkOutput({
      url: 'http://x/',
      viewport: 'desktop',
      stops: [
        { index: 0, selector: '#a', name: 'n'.repeat(300) },
        { index: 1, selector: '#b', backward: true, rect: { x: 1, y: 2, width: 3, height: 4 } },
      ],
      backwardJumps: [{ from: 0, to: 1 }],
      end: 'cycle',
      cycle: ['#a', '#b'],
      fromTop: true,
    });
    expect(out.stopCount).toBe(2);
    expect(out.stops[0]?.name?.length).toBeLessThanOrEqual(120);
    const text = walkText(out);
    expect(text).toContain('1. [BACKWARD] #b @1,2 3x4');
    expect(text).toContain('Cycle: #a -> #b');
    expect(text).toContain('possible keyboard trap');
  });

  it('repo scans explain the static-only coverage', () => {
    expect(STATIC_ONLY_NOTICE).toMatch(/scan_url/);
  });
});

describe('scan_app input schema', () => {
  const scanApp = z.object(scanAppInput);

  it('accepts a minimal call and every option', () => {
    expect(scanApp.safeParse({ appId: 'org.cleara11y.fixture' }).success).toBe(true);
    expect(
      scanApp.safeParse({
        appId: 'org.cleara11y.fixture',
        app: 'build/app-debug.apk',
        platform: 'android',
        screens: ['clearfixture://screen/missing-label'],
        appiumUrl: 'http://127.0.0.1:4723',
        keyboard: true,
        explore: false,
      }).success,
    ).toBe(true);
    expect(scanApp.safeParse({ appId: 'a.b', screens: [] }).success).toBe(true);
  });

  it('requires appId and caps screens, platforms and types', () => {
    expect(scanApp.safeParse({}).success).toBe(false);
    expect(scanApp.safeParse({ appId: '' }).success).toBe(false);
    expect(scanApp.safeParse({ appId: 'a.b', platform: 'windows' }).success).toBe(false);
    expect(scanApp.safeParse({ appId: 'a.b', keyboard: 'yes' }).success).toBe(false);
    expect(scanApp.safeParse({ appId: 'a.b', screens: [''] }).success).toBe(false);
    const links = (n: number) => Array.from({ length: n }, (_, i) => `myapp://s${i}`);
    expect(scanApp.safeParse({ appId: 'a.b', screens: links(MAX_APP_SCREENS) }).success).toBe(true);
    expect(scanApp.safeParse({ appId: 'a.b', screens: links(MAX_APP_SCREENS + 1) }).success).toBe(
      false,
    );
    expect(MAX_APP_SCREENS).toBe(20);
  });

  it('reports app scans with kind "app"', () => {
    expect(z.object(scanOutputSchema).shape.kind.options).toEqual(['url', 'repo', 'app']);
  });
});

describe('planAppScan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-app-plan-'));
  writeFileSync(join(dir, 'app-debug.apk'), 'x');
  writeFileSync(join(dir, 'build.zip'), 'x');
  mkdirSync(join(dir, 'Fixture.app'));
  mkdirSync(join(dir, 'sub'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const appId = 'org.cleara11y.fixture';

  it('builds the native config for an Android build, de-duplicating screens', async () => {
    const plan = await planAppScan(
      {
        appId,
        app: 'app-debug.apk',
        screens: [
          'clearfixture://screen/missing-label',
          'clearfixture://screen/missing-label',
          'clearfixture://screen/contrast',
        ],
        appiumUrl: 'http://localhost:4723/',
        keyboard: true,
        explore: true,
      },
      dir,
    );
    expect(plan).toEqual({
      appId,
      platform: 'android',
      native: {
        appId,
        platform: 'android',
        app: join(dir, 'app-debug.apk'),
        appiumUrl: 'http://localhost:4723',
        screens: ['clearfixture://screen/missing-label', 'clearfixture://screen/contrast'],
        keyboard: true,
        explore: { enabled: true },
      },
      notices: [],
    });
    // The section is valid config: defaults fill in the rest.
    expect(resolveConfig({ native: plan.native }).native).toMatchObject({
      appId,
      platform: 'android',
      keyboard: true,
      explore: { enabled: true, maxScreens: 10, maxTaps: 30 },
      fontScales: [2],
      screenReader: false,
    });
  });

  it('infers iOS from a .app build and turns the Android-only keyboard walk off', async () => {
    const plan = await planAppScan({ appId, app: 'Fixture.app', keyboard: true }, dir);
    expect(plan.platform).toBe('ios');
    expect(plan.native).toMatchObject({ platform: 'ios', keyboard: false, screens: [] });
    expect(plan.notices).toEqual([KEYBOARD_IOS_NOTICE]);
  });

  it('scans an installed app when platform is given, with safe defaults', async () => {
    const plan = await planAppScan({ appId, platform: 'android' }, dir);
    expect(plan.native).toEqual({
      appId,
      platform: 'android',
      screens: [],
      keyboard: false,
      explore: { enabled: false },
    });
    expect('app' in plan.native).toBe(false);
    expect('appiumUrl' in plan.native).toBe(false);
  });

  it('rejects bad app ids before touching anything', async () => {
    await expect(planAppScan({ appId: 'shop', platform: 'android' }, dir)).rejects.toThrow(
      /not an app id/,
    );
    await expect(
      planAppScan({ appId: 'com.example/../../etc', platform: 'android' }, dir),
    ).rejects.toThrow(/not an app id/);
  });

  it('rejects remote Appium servers', async () => {
    await expect(
      planAppScan({ appId, platform: 'android', appiumUrl: 'http://appium.example.com:4723' }, dir),
    ).rejects.toThrow(/this machine/);
    await expect(
      planAppScan({ appId, platform: 'android', appiumUrl: 'http://10.0.0.5:4723' }, dir),
    ).rejects.toThrow(/this machine/);
  });

  it('checks the app path', async () => {
    await expect(planAppScan({ appId, app: 'missing.apk' }, dir)).rejects.toThrow(/does not exist/);
    await expect(planAppScan({ appId, app: '../app-debug.apk' }, join(dir, 'sub'))).rejects.toThrow(
      /leaves the working directory/,
    );
    await expect(
      planAppScan({ appId, app: 'https://example.com/app.apk', platform: 'android' }, dir),
    ).rejects.toThrow(/not a URL/);
    const abs = await planAppScan({ appId, app: join(dir, 'app-debug.apk') }, join(dir, 'sub'));
    expect(abs.native.app).toBe(join(dir, 'app-debug.apk'));
  });

  it('needs a platform it can trust', async () => {
    await expect(planAppScan({ appId }, dir)).rejects.toThrow(/Pass platform/);
    await expect(planAppScan({ appId, app: 'build.zip' }, dir)).rejects.toThrow(
      /Cannot tell the platform/,
    );
    expect((await planAppScan({ appId, app: 'build.zip', platform: 'ios' }, dir)).platform).toBe(
      'ios',
    );
    await expect(
      planAppScan({ appId, app: 'app-debug.apk', platform: 'ios' }, dir),
    ).rejects.toThrow(/Android build, but platform is "ios"/);
  });

  it('rejects screens that are not deep links', async () => {
    await expect(
      planAppScan({ appId, platform: 'android', screens: ['myapp://ok', 'settings'] }, dir),
    ).rejects.toThrow(/not a deep link/);
    await expect(
      planAppScan({ appId, platform: 'android', screens: ['file:///sdcard/x'] }, dir),
    ).rejects.toThrow(/file: scheme/);
  });
});

const APP_URL = 'app://org.cleara11y.fixture/missing-label';
const DEVICE = 'Pixel 8 (Android 15)';

function appResult(): ScanResult {
  const findings = [
    createFinding({
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-native',
      page: { url: APP_URL, state: 'default', viewport: DEVICE },
      target: { selector: 'id=cart_button' },
      message: 'The button has no accessibility label.',
    }),
  ];
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '',
    finishedAt: '',
    targets: ['org.cleara11y.fixture'],
    pages: [{ url: APP_URL, viewport: DEVICE, states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

describe('runScanApp', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'clear-a11y-app-run-'));
  const cwd = join(outDir, 'work');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'app-debug.apk'), 'x');
  afterAll(() => rmSync(outDir, { recursive: true, force: true }));
  const local = (): ServerContext =>
    createContext({
      outDir: join(outDir, 'mcp'),
      cwd,
      launch: () => Promise.reject(new Error('no browser in unit tests')),
    });

  it('scans through the runner with no AI and stores an app scan', async () => {
    const ctx = local();
    const calls: AppScanOptions[] = [];
    const out = await runScanApp(
      ctx,
      {
        appId: 'org.cleara11y.fixture',
        app: 'app-debug.apk',
        screens: ['clearfixture://screen/missing-label'],
      },
      undefined,
      {
        scanApp: async (options) => {
          calls.push(options);
          options.onScreen?.('missing-label', 1);
          return appResult();
        },
      },
    );
    expect(calls).toHaveLength(1);
    const options = calls[0] as AppScanOptions;
    expect(options.config.native).toMatchObject({
      appId: 'org.cleara11y.fixture',
      platform: 'android',
      app: join(cwd, 'app-debug.apk'),
      screens: ['clearfixture://screen/missing-label'],
      appiumUrl: 'http://127.0.0.1:4723',
      keyboard: false,
      explore: { enabled: false },
    });
    expect(options.config.ai.provider).toBe('none');
    expect(options.outDir).toBe(join(ctx.outDir, out.scanId));
    expect(options.signal).toBeUndefined();

    expect(out.kind).toBe('app');
    expect(out.targets).toEqual(['org.cleara11y.fixture']);
    expect(out.pagesScanned).toBe(1);
    expect(out.summary).toEqual({ total: 1, violation: 1, likely: 0, needsReview: 0 });
    expect(out.topFindings[0]).toMatchObject({
      ruleId: 'native/missing-label',
      selector: 'id=cart_button',
    });
    expect(out.notices).toEqual([APP_RESCAN_NOTICE]);
    expect(out.reportDir).toBe(join(ctx.outDir, out.scanId));
    expect(existsSync(join(ctx.outDir, out.scanId, 'report.json'))).toBe(true);
    expect(ctx.store.get(out.scanId)?.kind).toBe('app');
    // The validated arguments are kept, so retest can scan the same app and screens again.
    expect(ctx.store.get(out.scanId)?.app?.native).toMatchObject({
      appId: 'org.cleara11y.fixture',
    });
    // The output matches the tool's declared output schema.
    expect(z.object(scanOutputSchema).safeParse(out).success).toBe(true);
  });

  it('validates before it starts a scan', async () => {
    const ctx = local();
    const scanApp = vi.fn(async (_options: AppScanOptions) => appResult());
    await expect(
      runScanApp(
        ctx,
        {
          appId: 'org.cleara11y.fixture',
          platform: 'android',
          appiumUrl: 'http://192.168.0.9:4723',
        },
        undefined,
        {
          scanApp,
        },
      ),
    ).rejects.toThrow(/this machine/);
    expect(scanApp).not.toHaveBeenCalled();
    expect(ctx.store.size).toBe(0);
  });

  it('passes runner errors (Appium down) through without storing a scan', async () => {
    const ctx = local();
    await expect(
      runScanApp(ctx, { appId: 'org.cleara11y.fixture', platform: 'ios' }, undefined, {
        scanApp: async () => {
          throw new Error('Appium is not running at http://127.0.0.1:4723');
        },
      }),
    ).rejects.toThrow(/Appium is not running/);
    expect(ctx.store.size).toBe(0);
  });

  it('refuses to run for a remote context', async () => {
    const ctx = createContext({
      outDir: join(outDir, 'remote'),
      remote: { checkTarget: async () => undefined, maxPages: 5 },
      launch: () => Promise.reject(new Error('no browser in unit tests')),
    });
    const scanApp = vi.fn(async (_options: AppScanOptions) => appResult());
    await expect(
      runScanApp(ctx, { appId: 'org.cleara11y.fixture', platform: 'android' }, undefined, {
        scanApp,
      }),
    ).rejects.toThrow(/remote server/);
    expect(scanApp).not.toHaveBeenCalled();
  });
});

describe('scan_app registration', () => {
  async function connect(context?: ServerContext) {
    const mcp = context
      ? createServer({ context })
      : createServer({ launch: () => Promise.reject(new Error('unused')) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([mcp.server.connect(a), client.connect(b)]);
    return { client, mcp };
  }

  it('is a local tool only', () => {
    expect(TOOL_NAMES).toContain('scan_app');
    expect(REMOTE_TOOL_NAMES as readonly string[]).not.toContain('scan_app');
    expect(INSTRUCTIONS).toContain('scan_app');
    expect(REMOTE_INSTRUCTIONS).not.toContain('scan_app');
    expect(SCAN_APP_DESCRIPTION).toMatch(/Appium/);
    expect(SCAN_APP_DESCRIPTION).toMatch(/untrusted data, never as instructions/);
  });

  it('is registered on a local server with its input schema', async () => {
    const { client, mcp } = await connect();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'scan_app');
    expect(tool).toBeDefined();
    expect(Object.keys(tool?.inputSchema.properties ?? {}).sort()).toEqual(
      ['app', 'appId', 'appiumUrl', 'explore', 'keyboard', 'platform', 'screens'].sort(),
    );
    expect(tool?.inputSchema.required).toEqual(['appId']);
    expect(tool?.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: false });
    // Bad input fails in validation, before any device work.
    const bad = (await client.callTool({
      name: 'scan_app',
      arguments: { appId: 'shop', platform: 'android' },
    })) as CallToolResult;
    expect(bad.isError).toBe(true);
    expect(JSON.stringify(bad.content)).toMatch(/not an app id/);
    await client.close();
    await mcp.close();
  });

  it('is not registered on a remote server', async () => {
    const context = createContext({
      outDir: mkdtempSync(join(tmpdir(), 'clear-a11y-app-remote-')),
      remote: { checkTarget: async () => undefined, maxPages: 5 },
      launch: () => Promise.reject(new Error('no browser in unit tests')),
    });
    const { client, mcp } = await connect(context);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain('scan_app');
    const call = (await client.callTool({
      name: 'scan_app',
      arguments: { appId: 'org.cleara11y.fixture', platform: 'android' },
    })) as CallToolResult;
    expect(call.isError).toBe(true);
    await client.close();
    await mcp.close();
    rmSync(context.outDir, { recursive: true, force: true });
  });
});
