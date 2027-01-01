import { mkdtempSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createFinding,
  diffScans,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import {
  addManualFinding,
  applyVerdict,
  createManualFinding,
  createSession,
  saveSession,
} from '@clear-a11y/review';
import { KNOWLEDGE } from '@clear-a11y/knowledge';
import {
  scanRepo,
  VERSION,
  type AppScanOptions,
  type RetestOptions,
  type ScanOptions,
  type WatchHandle,
  type WatchOptions,
} from '@clear-a11y/runner';
import { fixturesReposDir, recordingsDir } from '@clear-a11y/test-utils';
import {
  buildConfig,
  classifyTargets,
  parseAiTool,
  parseColorSchemes,
  parseList,
  parsePlatform,
  parseTier,
  parseViewport,
  recommendNote,
} from './options.js';
import {
  analyticsEndpoint,
  createProgram,
  run,
  runEventTarget,
  runtimeNote,
  shouldFail,
} from './program.js';

/** What the CLI passes to `scanApp` (`recordDir` is optional in AppScanOptions). */
type AppScanCall = AppScanOptions & { recordDir?: string };

// Only `scanApp` is replaced (app scans need Appium and a device); every other runner export is
// real. `retest`, `scan` and `watchRepo` are the real ones behind spies, so tests can stand in a
// result without a device or a browser.
const { scanAppMock, retestSpy, scanSpy, watchRepoSpy } = vi.hoisted(() => ({
  scanAppMock: vi.fn<(options: AppScanCall) => Promise<ScanResult>>(),
  retestSpy: vi.fn<(options: RetestOptions) => Promise<ScanResult>>(),
  scanSpy: vi.fn<(options: ScanOptions) => Promise<ScanResult>>(),
  watchRepoSpy: vi.fn<(options: WatchOptions) => Promise<WatchHandle>>(),
}));
vi.mock('@clear-a11y/runner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clear-a11y/runner')>();
  retestSpy.mockImplementation(actual.retest);
  scanSpy.mockImplementation(actual.scan);
  watchRepoSpy.mockImplementation(actual.watchRepo);
  return {
    ...actual,
    scanApp: scanAppMock,
    retest: retestSpy,
    scan: scanSpy,
    watchRepo: watchRepoSpy,
  };
});

/** Each run gets its own project folder, so the scan index never lands in the repo. */
const io = (cwd = mkdtempSync(join(tmpdir(), 'clear-a11y-cwd-'))) => {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    cwd,
    io: {
      out: (t: string) => out.push(t),
      err: (t: string) => err.push(t),
      setExitCode: () => undefined,
      cwd,
    },
  };
};

describe('options', () => {
  it('parses viewports, tiers and lists', () => {
    expect(parseViewport('reflow')).toEqual({ name: 'reflow', width: 320, height: 256 });
    expect(parseViewport('1024x768')).toEqual({ name: '1024x768', width: 1024, height: 768 });
    expect(() => parseViewport('huge')).toThrow(/Unknown viewport/);
    expect(parseTier('likely')).toBe('likely');
    expect(() => parseTier('critical')).toThrow();
    expect(parseList('json, sarif,,html')).toEqual(['json', 'sarif', 'html']);
  });

  it('lets flags override the config file', async () => {
    const config = await buildConfig({
      out: 'r',
      format: ['json', 'html'],
      viewport: ['mobile'],
      crawl: true,
      maxPages: 5,
      screenshots: false,
      failOn: 'likely',
    });
    expect(config).toMatchObject({
      viewports: [{ name: 'mobile' }],
      crawl: { enabled: true, maxPages: 5 },
      output: { dir: 'r', formats: ['json', 'html'], screenshots: false },
      failOn: 'likely',
    });
    expect(config).not.toHaveProperty('ai');
  });

  it('--recommend sets ai.recommend and keeps the rest of the ai section', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-rec-'));
    const file = join(dir, 'c.json');
    await writeFile(file, JSON.stringify({ ai: { provider: 'ollama', model: 'llava' } }));
    const config = await buildConfig({
      config: file,
      out: 'r',
      format: ['json'],
      screenshots: true,
      recommend: true,
    });
    expect(config.ai).toEqual({ provider: 'ollama', model: 'llava', recommend: true });
    expect(recommendNote({ recommend: true }, 'none')).toMatch(/no effect/);
    expect(recommendNote({ recommend: true }, 'ollama')).toBeUndefined();
    expect(recommendNote({}, 'none')).toBeUndefined();
  });

  it('--flow adds flow files to flows.files and keeps the rest of the flows section', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-flow-'));
    const file = join(dir, 'c.json');
    await writeFile(
      file,
      JSON.stringify({
        flows: { files: ['a.flow.json'], allowOrigins: ['https://login.example.com'] },
      }),
    );
    const config = await buildConfig({
      config: file,
      out: 'r',
      format: ['json'],
      screenshots: true,
      flow: ['b.flow.json'],
    });
    expect(config.flows).toEqual({
      files: ['a.flow.json', 'b.flow.json'],
      allowOrigins: ['https://login.example.com'],
    });
    const none = await buildConfig({ out: 'r', format: ['json'], screenshots: true });
    expect(none).not.toHaveProperty('flows');
  });

  it('--color-scheme sets colorSchemes; light is always scanned (#504)', async () => {
    expect(parseColorSchemes(['dark', 'light'])).toEqual(['light', 'dark']);
    expect(parseColorSchemes(['light'])).toEqual(['light']);
    expect(() => parseColorSchemes(['dark'])).toThrow(/must include light/);
    expect(() => parseColorSchemes(['light', 'sepia'])).toThrow(/Unknown colour scheme/);
    const config = await buildConfig({
      out: 'r',
      format: ['json'],
      screenshots: true,
      colorScheme: ['light', 'dark'],
    });
    expect(config.colorSchemes).toEqual(['light', 'dark']);
    const none = await buildConfig({ out: 'r', format: ['json'], screenshots: true });
    expect(none).not.toHaveProperty('colorSchemes');
  });
});

describe('program', () => {
  it('defines scan, retest, report, review, connect, ai, history, coverage, sample, flow, watch, diff, issues, fix, bench, explain and analytics commands', () => {
    expect(createProgram().commands.map((c) => c.name())).toEqual([
      'scan',
      'retest',
      'report',
      'review',
      'connect',
      'ai',
      'history',
      'coverage',
      'sample',
      'flow',
      'watch',
      'diff',
      'issues',
      'fix',
      'bench',
      'explain',
      'analytics',
    ]);
    const bench = createProgram().commands.find((c) => c.name() === 'bench');
    expect(bench?.commands.map((c) => c.name())).toEqual(['import-audit']);
    const ai = createProgram().commands.find((c) => c.name() === 'ai');
    expect(ai?.commands.map((c) => c.name())).toEqual(['check']);
    const history = createProgram().commands.find((c) => c.name() === 'history');
    expect(history?.commands.map((c) => c.name())).toEqual(['prune']);
    const flow = createProgram().commands.find((c) => c.name() === 'flow');
    expect(flow?.commands.map((c) => c.name())).toEqual(['import']);
  });

  it('still requires --site and --expected for bench itself', async () => {
    const h = io();
    expect(await run(['bench', '--expected', 'x'], h.io)).toBe(1);
    expect(h.err.join('')).toContain("required option '--site <dir>' not specified");
  });

  it('scores a sanitized audit against an existing report, privately, and writes a mapping file', async () => {
    const url = 'http://127.0.0.1/cart.html';
    const contrast = createFinding({
      ruleId: 'visual/contrast',
      wcag: ['1.4.3'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-visual',
      page: { url },
      target: { selector: '.cart .price' },
      message: 'Low contrast.',
    });
    const focus = createFinding({
      ruleId: 'keyboard/focus-not-visible',
      wcag: ['2.4.7'],
      tier: 'likely',
      confidence: 0.8,
      engine: 'engine-keyboard',
      page: { url },
      target: { selector: '#checkout' },
      message: 'No focus indicator.',
    });
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings: [contrast, focus],
      errors: [],
      summary: summarize([contrast, focus]),
    };
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-audit-'));
    await writeFile(join(dir, 'report.json'), JSON.stringify(result));
    await writeFile(
      join(dir, 'audit.csv'),
      `page,sc,description,selector,severity\n${url},1.4.3,Price text too light,.price,high\n${url},2.4.7,No focus ring,,medium\n`,
    );
    const out = join(dir, 'out');
    const h = io();
    const argv = [
      'bench',
      'import-audit',
      join(dir, 'audit.csv'),
      '--report',
      join(dir, 'report.json'),
      '--out',
      out,
    ];
    expect(await run(argv, h.io)).toBe(0);
    expect(h.out.join('')).toContain('| Recall over decided issues | 100.0% (1/1) |');
    expect(h.out.join('')).toContain('1 issue(s) need a person to confirm');
    const mapping = JSON.parse(await readFile(join(out, 'mapping.json'), 'utf-8'));
    expect(mapping.issues).toHaveLength(1);
    mapping.issues[0].match = focus.id;
    await writeFile(join(out, 'mapping.json'), JSON.stringify(mapping));
    const h2 = io();
    expect(await run([...argv, '--mapping', join(out, 'mapping.json')], h2.io)).toBe(0);
    expect(h2.out.join('')).toContain('| Recall over decided issues | 100.0% (2/2) |');
    const score = JSON.parse(await readFile(join(out, 'score.json'), 'utf-8'));
    expect(score).toMatchObject({ matched: 2, pending: 0, foundBy: { keyboard: 1, visual: 1 } });
  });

  it('reports every problem in an invalid audit file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-audit-bad-'));
    await writeFile(join(dir, 'audit.csv'), 'page,sc,description\nhttps://a.example,,x\n');
    const h = io();
    expect(
      await run(
        ['bench', 'import-audit', join(dir, 'audit.csv'), '--report', join(dir, 'none.json')],
        h.io,
      ),
    ).toBe(2);
    expect(await run(['bench', 'import-audit', join(dir, 'audit.csv')], h.io)).toBe(2);
    expect(h.err.join('')).toContain('row 1: "sc" needs a WCAG success criterion');
  });

  it('renders HTML and SARIF from an existing report.json', async () => {
    const finding = createFinding({
      ruleId: 'keyboard/focus-order-backward',
      wcag: ['2.4.3'],
      tier: 'likely',
      confidence: 0.8,
      engine: 'engine-keyboard',
      page: { url: 'http://127.0.0.1/form.html' },
      target: { selector: '#country' },
      message: 'Focus jumps back up the page.',
    });
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: ['http://127.0.0.1/form.html'],
      pages: [{ url: 'http://127.0.0.1/form.html', viewport: 'desktop', states: ['default'] }],
      findings: [finding],
      errors: [],
      summary: summarize([finding]),
    };
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-report-cmd-'));
    const out = join(dir, 'out');
    await writeFile(join(dir, 'report.json'), JSON.stringify(result));
    const h = io();
    expect(
      await run(['report', join(dir, 'report.json'), '--format', 'html,sarif', '--out', out], h.io),
    ).toBe(0);
    expect(h.out.join('')).toContain('Wrote html');
    const html = await readFile(join(out, 'report.html'), 'utf-8');
    expect(html).toContain('Focus order jumps backward');
    const sarif = JSON.parse(await readFile(join(out, 'report.sarif'), 'utf-8'));
    expect(sarif.runs[0].results[0]).toMatchObject({ ruleId: finding.ruleId, level: 'warning' });
  });

  it('rejects unknown report formats', async () => {
    const h = io();
    expect(await run(['report', 'x.json', '--format', 'pdf'], h.io)).toBeGreaterThan(0);
    expect(h.err.join('')).toContain('Unknown report format');
    expect(await run(['report', join(tmpdir(), 'missing-clear-a11y.json')], io().io)).toBe(2);
  });

  it('diffs two report.json files and fails on new findings at the chosen tier', async () => {
    const url = 'http://127.0.0.1/form.html';
    const make = (selector: string, tier: 'violation' | 'likely') =>
      createFinding({
        ruleId: 'keyboard/focus-not-visible',
        wcag: ['2.4.7'],
        tier,
        confidence: 0.9,
        engine: 'engine-keyboard',
        page: { url },
        target: { selector },
        message: `No visible focus on ${selector}.`,
      });
    const report = (findings: ReturnType<typeof make>[]): ScanResult => ({
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings,
      errors: [],
      summary: summarize(findings),
    });
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-diff-cmd-'));
    const before = join(dir, 'before.json');
    const after = join(dir, 'after.json');
    await writeFile(
      before,
      JSON.stringify(report([make('#a', 'violation'), make('#b', 'likely')])),
    );
    await writeFile(after, JSON.stringify(report([make('#a', 'violation'), make('#c', 'likely')])));

    const h = io();
    expect(await run(['diff', before, after], h.io)).toBe(0);
    const text = h.out.join('');
    expect(text.split('\n')[0]).toBe('1 new, 1 fixed, 1 recurring');
    expect(text).toContain('#c');
    expect(text).not.toContain('\u001b[');

    expect(await run(['diff', before, after, '--fail-on', 'likely'], io().io)).toBe(1);
    expect(await run(['diff', before, after, '--fail-on', 'violation'], io().io)).toBe(0);

    const j = io();
    expect(await run(['diff', before, after, '--json'], j.io)).toBe(0);
    const json = JSON.parse(j.out.join(''));
    expect(json.summary).toMatchObject({ new: 1, fixed: 1, recurring: 1, unverified: 0 });
    expect(json.fixed[0].target.selector).toBe('#b');
  });

  it('issues: dry run by default, --create writes the CSV once, never twice', async () => {
    const url = 'https://shop.example.com/';
    const findings = ['#a', '#b'].map((selector) =>
      createFinding({
        ruleId: 'keyboard/focus-not-visible',
        wcag: ['2.4.7'],
        tier: 'violation',
        confidence: 0.9,
        engine: 'engine-keyboard',
        page: { url },
        target: { selector },
        message: `No focus indicator on ${selector}.`,
      }),
    );
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings,
      errors: [],
      summary: summarize(findings),
    };
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-issues-'));
    const reportFile = join(dir, 'report.json');
    const csv = join(dir, 'tickets.csv');
    const config = join(dir, 'clear-a11y.json');
    await writeFile(reportFile, JSON.stringify(result));
    await writeFile(config, JSON.stringify({ tickets: { tracker: 'csv', csv: { file: csv } } }));

    const dry = io();
    expect(await run(['issues', reportFile, '-c', config], { ...dry.io, env: {} })).toBe(0);
    expect(dry.out.join('')).toContain('dry run: nothing was created or changed');
    expect(dry.out.join('')).toContain('Would create 2:');
    await expect(readFile(csv)).rejects.toThrow();

    expect(
      await run(['issues', reportFile, '-c', config, '--create'], { ...io().io, env: {} }),
    ).toBe(0);
    expect((await readFile(csv, 'utf-8')).split('\r\n').filter(Boolean)).toHaveLength(3);
    const again = io();
    expect(
      await run(['issues', reportFile, '-c', config, '--create', '--json'], {
        ...again.io,
        env: {},
      }),
    ).toBe(0);
    const plan = JSON.parse(again.out.join(''));
    expect(plan.actions.map((a: { kind: string }) => a.kind)).toEqual(['skip', 'skip']);

    const gh = io();
    expect(
      await run(
        ['issues', reportFile, '--tracker', 'github', '--project', 'acme/web', '--show-body'],
        {
          ...gh.io,
          env: {},
        },
      ),
    ).toBe(0);
    const text = gh.out.join('');
    expect(text).toContain(
      'Existing tickets not checked. Set the GITHUB_TOKEN environment variable',
    );
    expect(text).toContain('<!-- clear-a11y:key=');
    const bad = io();
    expect(await run(['issues', reportFile, '--tier', 'critical'], bad.io)).toBe(1);
    expect(bad.err.join('')).toContain('--tier takes violation, likely, needs-review');
  });

  it('issues: uses the review session of the same scan, and --no-review-session ignores it', async () => {
    const url = 'https://shop.example.com/';
    const [kept, rejected] = ['#a', '#b'].map((selector) =>
      createFinding({
        ruleId: 'keyboard/focus-not-visible',
        wcag: ['2.4.7'],
        tier: 'violation',
        confidence: 0.9,
        engine: 'engine-keyboard',
        page: { url },
        target: { selector },
        message: `No focus indicator on ${selector}.`,
      }),
    ) as [Finding, Finding];
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings: [kept, rejected],
      errors: [],
      summary: summarize([kept, rejected]),
    };
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-issues-review-'));
    const reportFile = join(dir, 'report.json');
    await writeFile(reportFile, JSON.stringify(result));
    let session = createSession({ result, reportPath: reportFile, tester: 'Sam', id: 'rev-1' });
    session = applyVerdict(session, { findingId: kept.id, verdict: 'confirmed' });
    session = applyVerdict(session, { findingId: rejected.id, verdict: 'rejected' });
    await saveSession(join(dir, 'review', 'rev-1'), session);

    const h = io();
    expect(
      await run(['issues', reportFile, '--tracker', 'csv', '--json'], {
        ...h.io,
        env: {},
      }),
    ).toBe(0);
    const plan = JSON.parse(h.out.join(''));
    expect(plan.review).toEqual({ session: 'rev-1', rejected: 1, confirmed: 1 });
    expect(plan.actions.map((a: { key: string }) => a.key)).toEqual([kept.id]);

    const off = io();
    expect(
      await run(['issues', reportFile, '--tracker', 'csv', '--json', '--no-review-session'], {
        ...off.io,
        env: {},
      }),
    ).toBe(0);
    const all = JSON.parse(off.out.join(''));
    expect(all.review).toBeUndefined();
    expect(all.actions).toHaveLength(2);

    const given = io();
    expect(
      await run(
        [
          'issues',
          reportFile,
          '--tracker',
          'csv',
          '--review-session',
          join(dir, 'review', 'rev-1'),
        ],
        { ...given.io, env: {} },
      ),
    ).toBe(0);
    expect(given.out.join('')).toContain(
      'Review session rev-1: 1 finding(s) a reviewer marked not a problem are not filed; 1 filed finding(s) were confirmed by a reviewer.',
    );
  });

  it('issues: files the issues a tester logged in the review session, with their evidence, once (#182)', async () => {
    const url = 'https://shop.example.com/';
    const scanned = createFinding({
      ruleId: 'keyboard/focus-not-visible',
      wcag: ['2.4.7'],
      tier: 'violation',
      confidence: 0.9,
      engine: 'engine-keyboard',
      page: { url },
      target: { selector: '#a' },
      message: 'No focus indicator on #a.',
    });
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings: [scanned],
      errors: [],
      summary: summarize([scanned]),
    };
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-issues-logged-'));
    const reportFile = join(dir, 'report.json');
    const csv = join(dir, 'tickets.csv');
    const config = join(dir, 'clear-a11y.json');
    await writeFile(reportFile, JSON.stringify(result));
    await writeFile(config, JSON.stringify({ tickets: { tracker: 'csv', csv: { file: csv } } }));
    const logged = createManualFinding({
      page: { url, state: 'default', viewport: 'desktop' },
      selector: '#site-header a',
      sc: '2.4.4',
      note: 'The link text "More" does not say where it goes.',
      tester: 'Robin Quist',
      evidence: {
        focusPath: [
          { index: 0, selector: '#site-nav a', name: 'Shoes' },
          { index: 1, selector: '#site-header a', role: 'link', name: 'More' },
        ],
        axTree: '- link "More":\n  - /url: "/more"',
        // What the virtual screen reader said around the element when it was logged (#182).
        announcement:
          'Before: link, Shoes\nThis element: link, More\nAfter: heading, Sale, level 1',
      },
      now: new Date('2026-01-02T09:00:00.000Z'),
    });
    let session = createSession({
      result,
      reportPath: reportFile,
      tester: 'Robin Quist',
      id: 'rev-2',
    });
    session = addManualFinding(session, logged);
    await saveSession(join(dir, 'review', 'rev-2'), session);

    const dry = io();
    expect(await run(['issues', reportFile, '-c', config, '--json'], { ...dry.io, env: {} })).toBe(
      0,
    );
    const plan = JSON.parse(dry.out.join(''));
    expect(plan.review).toEqual({ session: 'rev-2', rejected: 0, confirmed: 0, logged: 1 });
    expect(plan.actions.map((a: { key: string }) => a.key).sort()).toEqual(
      [scanned.id, logged.id].sort(),
    );

    const created = io();
    expect(
      await run(['issues', reportFile, '-c', config, '--create'], { ...created.io, env: {} }),
    ).toBe(0);
    expect(created.out.join('')).toContain(
      '1 issue(s) the tester logged are filed with the findings.',
    );
    const rows = await readFile(csv, 'utf-8');
    expect(rows).toContain(logged.id);
    expect(rows).toContain('Logged by a tester in guided review (session');
    expect(rows).toContain('#site-nav a');
    expect(rows).toContain('link ""More""');
    expect(rows).toContain('Virtual screen reader:');
    expect(rows).toContain('This element: link, More');
    // Tickets name the review session, not the tester who logged the issue.
    expect(rows).toContain('rev-2');
    expect(rows).not.toContain('Robin Quist');

    // Tracked by its key: a second run files nothing again.
    const again = io();
    expect(
      await run(['issues', reportFile, '-c', config, '--create', '--json'], {
        ...again.io,
        env: {},
      }),
    ).toBe(0);
    const second = JSON.parse(again.out.join(''));
    expect(second.actions.map((a: { kind: string }) => a.kind)).toEqual(['skip', 'skip']);

    // A session of another scan: its logged issues are left out, with a note.
    const later: ScanResult = { ...result, finishedAt: '2026-01-03T00:00:00.000Z' };
    const laterFile = join(dir, 'later.json');
    await writeFile(laterFile, JSON.stringify(later));
    const other = io();
    expect(
      await run(
        ['issues', laterFile, '--tracker', 'csv', '--review-session', join(dir, 'review', 'rev-2')],
        { ...other.io, env: {} },
      ),
    ).toBe(0);
    expect(other.out.join('')).toContain(
      'Note: 1 issue(s) logged in review session rev-2 not filed: the session reviewed another scan.',
    );
  });

  it('refuses to watch a site that is not on this machine', async () => {
    const h = io();
    expect(await run(['watch', '.', '--url', 'https://staging.example.com/'], h.io)).toBe(2);
    expect(h.err.join('')).toContain('only scans a dev server on this machine');
    const g = io();
    expect(await run(['watch', '.'], g.io)).toBe(2);
    expect(g.err.join('')).toContain('--boot');
  });

  it('prints help and version with exit code 0', async () => {
    const h = io();
    expect(await run(['--help'], h.io)).toBe(0);
    expect(h.out.join('')).toContain('scan [options] <targets...>');
    expect(h.out.join('')).toContain(
      'Learn more about Clear A11Y: https://greenpioneersolutions.github.io/clear-a11y/',
    );
    expect(await run(['--version'], io().io)).toBe(0);
  });

  it('rejects bad arguments with exit code 1 or 2', async () => {
    const h = io();
    expect(await run(['scan', 'http://x', '--fail-on', 'nope'], h.io)).toBeGreaterThan(0);
    expect(h.err.join('')).toContain('--fail-on must be one of');
    expect(await run(['scan'], io().io)).toBeGreaterThan(0);
  });

  it('treats an existing directory as a repo and anything else as a URL or a usage error', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-target-'));
    expect(await classifyTargets([dir])).toEqual({ kind: 'repo', path: dir });
    expect(await classifyTargets(['https://example.test/', 'http://localhost:3000/a'])).toEqual({
      kind: 'site',
      urls: ['https://example.test/', 'http://localhost:3000/a'],
    });
    await expect(classifyTargets([dir, 'https://example.test/'])).rejects.toThrow(/one repo/);
    await expect(classifyTargets(['localhost:3000'])).rejects.toThrow(
      /neither an existing directory/,
    );
    await expect(classifyTargets([join(dir, 'missing')])).rejects.toThrow(/neither/);
    const h = io();
    expect(await run(['scan', 'not-a-target'], h.io)).toBe(2);
    expect(h.err.join('')).toContain('neither an existing directory nor an http(s) URL');
  });

  it('passes --trust-repo-plugins into the repo config', async () => {
    const config = await buildConfig({
      out: 'r',
      format: ['json'],
      screenshots: true,
      trustRepoPlugins: true,
    });
    expect(config.repo).toEqual({ trustRepoPlugins: true });
  });

  it('passes the runtime flags into the repo config, on top of the config file', async () => {
    const config = await buildConfig({
      out: 'r',
      format: ['json'],
      screenshots: true,
      storybookUrl: 'http://localhost:6006/',
      storybookStatic: 'out/storybook',
      boot: true,
      maxStories: 5,
    });
    expect(config.repo).toEqual({
      storybookUrl: 'http://localhost:6006/',
      storybookStatic: 'out/storybook',
      boot: true,
      maxStories: 5,
    });
    expect((await buildConfig({ out: 'r', format: ['json'], screenshots: true })).repo).toBe(
      undefined,
    );
  });

  it('summarizes what the runtime layer covered', () => {
    expect(
      runtimeNote({
        mode: 'storybook',
        origin: 'repo:storybook-static/',
        stories: 8,
        pages: 8,
        findings: 3,
        notes: [],
      }),
    ).toBe(
      'Repo scan: source lint plus 8 Storybook stories from repo:storybook-static/, scanned with every enabled engine.',
    );
    expect(
      runtimeNote({
        mode: 'dev-server',
        origin: 'http://127.0.0.1:5173/',
        pages: 3,
        findings: 0,
        notes: [],
      }),
    ).toMatch(/3 page\(s\) of the dev server at http:\/\/127.0.0.1:5173\/ \(stopped/);
    expect(
      runtimeNote({ mode: 'none', reason: 'Use --boot.', pages: 0, findings: 0, notes: [] }),
    ).toBe('Use --boot.');
  });

  it('fails CI only at or above the threshold', () => {
    const f = createFinding({
      ruleId: 'a/b',
      wcag: ['1.1.1'],
      tier: 'likely',
      confidence: 0.7,
      engine: 'engine-x',
      page: { url: 'u' },
      target: { selector: 'img' },
      message: 'm',
    });
    expect(shouldFail([f], 'violation')).toBe(false);
    expect(shouldFail([f], 'likely')).toBe(true);
    expect(shouldFail([], 'needs-review')).toBe(false);
  });
});

describe('explain', () => {
  const runExplain = async (...args: string[]) => {
    const o = io();
    let code = -1;
    const exit = await run(['explain', ...args], { ...o.io, setExitCode: (c) => (code = c) });
    return { text: o.out.join(''), code: code === -1 ? exit : code };
  };

  it('explains a rule with its WCAG link, fix code and re-scan command', async () => {
    const { text, code } = await runExplain('keyboard/focus-not-visible');
    expect(code).toBe(0);
    expect(text).toMatch(/^# Focus indicator not visible \(`keyboard\/focus-not-visible`\)/);
    expect(text).toContain('https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html');
    expect(text).toContain(':focus-visible');
    expect(text).toContain("clear-a11y scan '<page url>' --engines keyboard");
  });

  it('explains an axe rule from our page when we have one, and links Deque when we do not', async () => {
    const page = await runExplain('color-contrast');
    expect(page.code).toBe(0);
    expect(page.text).toMatch(/^# Text with too little contrast against its background/);
    expect(page.text).toContain('## Correct pattern (no findings)');
    expect(page.text).toContain('.plan .note');
    expect(page.text).toContain('reference/rules/static/color-contrast/');
    const noPage = KNOWLEDGE.rules.find((r) => r.source === 'axe' && r.doc.shared)?.id ?? '';
    const link = await runExplain(noPage);
    expect(link.code).toBe(0);
    expect(link.text).toContain('https://dequeuniversity.com/rules/axe/');
    expect(link.text).not.toContain('## Correct pattern');
  });

  it('looks up a success criterion by number or title words', async () => {
    expect((await runExplain('1.4.3')).text).toMatch(
      /## 1\.4\.3 Contrast \(Minimum\) \(Level AA\)/,
    );
    expect((await runExplain('focus', 'visible')).text).toMatch(/## 2\.4\.7 Focus Visible/);
  });

  it('prints JSON with --json', async () => {
    const { text } = await runExplain('static/image-alt', '--json');
    const parsed = JSON.parse(text) as { kind: string; rule: { id: string } };
    expect(parsed).toMatchObject({ kind: 'rule', rule: { id: 'static/image-alt' } });
  });

  it('exits 1 with suggestions when nothing matches', async () => {
    const { text, code } = await runExplain('keyboard/focus-not-visibl');
    expect(code).toBe(1);
    expect(text).toMatch(/Did you mean: .*keyboard\/focus-not-visible/);
  });
});

describe('fix', () => {
  let dir: string;
  let reportFile: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clear-a11y-fix-cli-'));
    reportFile = join(dir, 'report.json');
    const scanned = await scanRepo({ path: join(fixturesReposDir(), 'fix-sample') });
    await writeFile(reportFile, JSON.stringify(scanned.result));
  }, 60_000);

  it('is off by default: lists the fixable locations and writes nothing', async () => {
    const h = io();
    expect(await run(['fix', reportFile, '-o', join(dir, 'off')], { ...h.io, env: {} })).toBe(0);
    const text = h.out.join('');
    expect(text).toContain('8 locations in report.json could get a drafted fix:');
    expect(text).toContain('src/MenuButton.tsx:5');
    expect(text).toContain('Drafting fixes is off.');
    await expect(readdir(join(dir, 'off'))).rejects.toThrow();
  });

  it('--context writes fix context bundles without any AI', async () => {
    const h = io();
    const out = join(dir, 'context');
    expect(
      await run(['fix', reportFile, '--context', '--max', '2', '-o', out], { ...h.io, env: {} }),
    ).toBe(0);
    expect((await readdir(out)).sort()).toEqual(['01-avatar-3.md', '02-hero-7.md']);
    expect(await readFile(join(out, '01-avatar-3.md'), 'utf-8')).toContain('## Correct pattern');
  });

  it('needs an AI provider when enabled, and caps --max at 50', async () => {
    const config = join(dir, 'enabled.json');
    await writeFile(config, JSON.stringify({ fix: { enabled: true } }));
    const h = io();
    expect(await run(['fix', reportFile, '-c', config], { ...h.io, env: {} })).toBe(1);
    expect(h.err.join('')).toMatch(/no AI provider is configured/);
    expect(await run(['fix', reportFile, '--max', '51'], io().io)).toBe(1);
  });

  it('drafts with the configured model, keeps verified patches and reports the success rate', async () => {
    const config = join(dir, 'mock.json');
    await writeFile(
      config,
      JSON.stringify({
        fix: { enabled: true },
        ai: { provider: 'mock', recordingsDir: join(recordingsDir(), 'ai', 'fix') },
        analytics: { endpoint: 'https://a11y.example.test/runs', repo: 'acme/fix-sample' },
      }),
    );
    const bodies: Record<string, unknown>[] = [];
    const fetch = async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return { ok: true, status: 201, json: async () => ({}) };
    };
    const h = io();
    const out = join(dir, 'fixes');
    const startedAt = Date.now();
    expect(
      await run(['fix', reportFile, '-c', config, '-o', out], { ...h.io, env: {}, fetch }),
    ).toBe(0);
    const text = h.out.join('');
    expect(text).toContain('Fix success rate: 50% of locations; 57.1% of drafted patches');
    expect(text).toMatch(/✗ src\/Toolbar.tsx:7 .*\n\s+Dropped: retest still finds/);
    expect((await readdir(out)).filter((f) => f.endsWith('.patch'))).toHaveLength(4);
    // One fix event, stamped with this run's own time and tool, never the scanned report's.
    expect(bodies).toHaveLength(1);
    const event = bodies[0] as { source: string; timestamp: string; tool: unknown; findings: [] };
    expect(event.source).toBe('fix');
    expect(event.tool).toEqual({ name: 'clear-a11y', version: VERSION });
    expect(Date.parse(event.timestamp)).toBeGreaterThanOrEqual(startedAt);
    const scanned = JSON.parse(await readFile(reportFile, 'utf-8')) as ScanResult;
    expect(event.timestamp).not.toBe(scanned.finishedAt);
    expect(event.findings).toEqual([]);
    expect(event).not.toHaveProperty('retest');
  }, 120_000);
});

describe('app scans', () => {
  const appId = 'org.cleara11y.fixture';
  const appResult = (tier: 'violation' | 'likely'): ScanResult => {
    const url = `app://${appId}/missing-label`;
    const finding = createFinding({
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      tier,
      confidence: 0.95,
      engine: 'engine-native',
      page: { url, viewport: 'android' },
      target: { selector: 'id=cart_button', role: 'button' },
      message: 'The button has no accessibility label.',
    });
    return {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: [`app://${appId}`],
      pages: [{ url, viewport: 'android', states: ['default'] }],
      findings: [finding],
      errors: [],
      summary: summarize([finding]),
    };
  };
  const lastCall = (): AppScanCall => {
    const call = scanAppMock.mock.calls.at(-1);
    if (!call) throw new Error('scanApp was not called');
    return call[0];
  };

  beforeEach(() => {
    scanAppMock.mockReset();
  });

  it('classifies one app:// target by its app id', async () => {
    expect(await classifyTargets([`app://${appId}`])).toEqual({ kind: 'app', appId });
    expect(await classifyTargets(['app://com.Example.Shop-iOS'])).toEqual({
      kind: 'app',
      appId: 'com.Example.Shop-iOS',
    });
    // The app id is the host: a path, query or trailing slash is not part of it.
    expect(await classifyTargets([`APP://${appId}/settings?x=1`])).toEqual({ kind: 'app', appId });
    expect(await classifyTargets([`app://${appId}/`])).toEqual({ kind: 'app', appId });
  });

  it('rejects an app:// target mixed with other targets, or without an app id', async () => {
    await expect(classifyTargets([`app://${appId}`, 'https://example.test/'])).rejects.toThrow(
      /one app at a time/,
    );
    await expect(classifyTargets(['https://example.test/', `app://${appId}`])).rejects.toThrow(
      /one app at a time/,
    );
    await expect(classifyTargets([`app://${appId}`, 'app://com.other'])).rejects.toThrow(
      /one app at a time/,
    );
    await expect(classifyTargets(['app://'])).rejects.toThrow(/names no app/);
    await expect(classifyTargets(['app:///home'])).rejects.toThrow(/names no app/);
    await expect(classifyTargets(['app://com.example shop'])).rejects.toThrow(/not an app id/);
    await expect(classifyTargets(['app://user@com.example'])).rejects.toThrow(/not an app id/);
  });

  it('parses --platform', () => {
    expect(parsePlatform('android')).toBe('android');
    expect(parsePlatform('ios')).toBe('ios');
    expect(() => parsePlatform('windows')).toThrow(
      '--platform must be android or ios, not "windows"',
    );
    expect(() => parsePlatform('iOS')).toThrow(/--platform must be android or ios/);
  });

  it('maps every app flag into the native section, with the app id from the target', async () => {
    const config = await buildConfig(
      {
        out: 'r',
        format: ['json'],
        screenshots: true,
        app: 'build/app-release.apk',
        platform: 'android',
        screen: ['clearfixture://screen/home', 'clearfixture://screen/contrast'],
        appiumUrl: 'http://127.0.0.1:4724',
        device: 'Pixel 8',
        keyboard: true,
        explore: true,
        screenReader: true,
        sourceRoot: 'fixtures/native/app',
        record: 'recorded',
      },
      appId,
    );
    expect(config.native).toEqual({
      appId,
      app: resolve('build/app-release.apk'),
      platform: 'android',
      screens: ['clearfixture://screen/home', 'clearfixture://screen/contrast'],
      appiumUrl: 'http://127.0.0.1:4724',
      device: 'Pixel 8',
      keyboard: true,
      explore: { enabled: true },
      screenReader: true,
      sourceRoot: resolve('fixtures/native/app'),
    });
    // --record is where captures are saved, not a config option.
    expect(config.native).not.toHaveProperty('record');
  });

  it('keeps a remote app build URL as given', async () => {
    const config = await buildConfig(
      {
        out: 'r',
        format: ['json'],
        screenshots: true,
        app: 'https://builds.example.test/app.apk',
      },
      appId,
    );
    expect(config.native).toEqual({ appId, app: 'https://builds.example.test/app.apk' });
  });

  it('lets app flags win over the config file and keeps the rest of its native section', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-native-'));
    const file = join(dir, 'c.json');
    await writeFile(
      file,
      JSON.stringify({
        native: {
          appId: 'com.from.file',
          platform: 'ios',
          screens: ['shop://home'],
          fontScales: [1.5, 2],
          explore: { maxTaps: 5 },
        },
      }),
    );
    const config = await buildConfig(
      {
        config: file,
        out: 'r',
        format: ['json'],
        screenshots: true,
        platform: 'android',
        screen: ['shop://settings'],
        explore: true,
      },
      appId,
    );
    expect(config.native).toEqual({
      appId,
      platform: 'android',
      screens: ['shop://settings'],
      fontScales: [1.5, 2],
      explore: { maxTaps: 5, enabled: true },
    });
    // Without flags or an app target, the file's native section is left alone.
    const plain = await buildConfig({
      config: file,
      out: 'r',
      format: ['json'],
      screenshots: true,
    });
    expect(plain.native).toEqual({
      appId: 'com.from.file',
      platform: 'ios',
      screens: ['shop://home'],
      fontScales: [1.5, 2],
      explore: { maxTaps: 5 },
    });
    expect(
      (await buildConfig({ out: 'r', format: ['json'], screenshots: true })).native,
    ).toBeUndefined();
  });

  it('rejects an unknown --platform in buildConfig', async () => {
    await expect(
      buildConfig({ out: 'r', format: ['json'], screenshots: true, platform: 'symbian' }, appId),
    ).rejects.toThrow(/--platform must be android or ios/);
  });

  it('scan app://<appId> calls scanApp with the native config, writes reports and fails on violations', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-app-scan-'));
    const out = join(dir, 'out');
    scanAppMock.mockResolvedValue(appResult('violation'));
    const h = io();
    const exit = await run(
      [
        'scan',
        `app://${appId}`,
        '--app',
        'build/app.apk',
        '--platform',
        'android',
        '--screen',
        'clearfixture://screen/missing-label',
        '--screen',
        'clearfixture://screen/contrast',
        '--appium-url',
        'http://127.0.0.1:4724',
        '--device',
        'emulator-5554',
        '--keyboard',
        '--explore',
        '--screen-reader',
        '--source-root',
        'src',
        '--record',
        join(dir, 'recorded'),
        '--format',
        'json',
        '--out',
        out,
      ],
      { ...h.io, env: {} },
    );
    // The default --fail-on is violation, and the app has one.
    expect(exit).toBe(1);
    expect(scanAppMock).toHaveBeenCalledTimes(1);
    const call = lastCall();
    expect(call.outDir).toBe(out);
    expect(call.recordDir).toBe(join(dir, 'recorded'));
    expect(typeof call.log?.info).toBe('function');
    expect(call.config.native).toMatchObject({
      appId,
      app: resolve('build/app.apk'),
      platform: 'android',
      screens: ['clearfixture://screen/missing-label', 'clearfixture://screen/contrast'],
      appiumUrl: 'http://127.0.0.1:4724',
      device: 'emulator-5554',
      keyboard: true,
      explore: { enabled: true, maxScreens: 10, maxTaps: 30 },
      screenReader: true,
      sourceRoot: resolve('src'),
      // Defaults are filled in: scanApp gets a resolved config.
      fontScales: [2],
      orientation: true,
    });
    expect(call.config.output.dir).toBe(out);
    const report = JSON.parse(await readFile(join(out, 'report.json'), 'utf-8')) as ScanResult;
    expect(report.targets).toEqual([`app://${appId}`]);
    expect(report.findings[0]?.ruleId).toBe('native/missing-label');
    expect(h.out.join('')).toContain(`Wrote json: ${join(out, 'report.json')}`);
  });

  it('passes no recordDir without --record and exits 0 below the fail-on tier', async () => {
    const out = join(await mkdtemp(join(tmpdir(), 'clear-a11y-app-scan-')), 'out');
    scanAppMock.mockResolvedValue(appResult('likely'));
    const h = io();
    expect(
      await run(['scan', `app://${appId}`, '--out', out, '--json'], { ...h.io, env: {} }),
    ).toBe(0);
    const call = lastCall();
    expect(call).not.toHaveProperty('recordDir');
    expect(call.config.native).toMatchObject({
      appId,
      screens: [],
      keyboard: false,
      screenReader: false,
      explore: { enabled: false },
    });
    expect(call.config.native.app).toBeUndefined();
    expect(call.config.native.platform).toBeUndefined();
    expect((JSON.parse(h.out.join('')) as ScanResult).findings).toHaveLength(1);
  });

  it('exits 2 with one line on app usage errors, without scanning', async () => {
    const cases: Array<[string[], RegExp]> = [
      [['scan', 'app://'], /names no app/],
      [['scan', `app://${appId}`, 'https://example.test/'], /one app at a time/],
      [['scan', `app://${appId}`, '--platform', 'windows'], /--platform must be android or ios/],
    ];
    for (const [argv, message] of cases) {
      const h = io();
      expect(await run(argv, h.io)).toBe(2);
      const err = h.err.join('');
      expect(err).toMatch(message);
      expect(err.trimEnd().split('\n')).toHaveLength(1);
    }
    expect(scanAppMock).not.toHaveBeenCalled();
  });

  it('scan app://<appId> --previous retests the earlier app report by scanning the app again', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-app-retest-'));
    const previous = join(dir, 'old.json');
    await writeFile(previous, JSON.stringify(appResult('violation')));
    const out = join(dir, 'out');
    retestSpy.mockResolvedValueOnce(appResult('likely'));
    const h = io();
    const exit = await run(
      [
        'scan',
        `app://${appId}`,
        '--screen',
        'clearfixture://screen/missing-label',
        '--previous',
        previous,
        '--out',
        out,
        '--json',
      ],
      { ...h.io, env: {} },
    );
    expect(exit).toBe(0);
    const call = retestSpy.mock.calls.at(-1)?.[0];
    expect(call?.previousFile).toBe('old.json');
    expect(call?.previous.findings[0]?.ruleId).toBe('native/missing-label');
    expect(call?.app?.outDir).toBe(out);
    expect(call?.app?.config.native).toMatchObject({
      appId,
      screens: ['clearfixture://screen/missing-label'],
    });
    expect(scanAppMock).not.toHaveBeenCalled();
  });

  it('refuses --previous with a report that is not from an app scan', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-app-retest-'));
    const previous = join(dir, 'web.json');
    const web = appResult('violation');
    await writeFile(
      previous,
      JSON.stringify({
        ...web,
        targets: ['https://example.test/'],
        pages: [{ url: 'https://example.test/', viewport: 'desktop', states: ['default'] }],
        findings: [],
        summary: summarize([]),
      }),
    );
    const h = io();
    expect(await run(['scan', `app://${appId}`, '--previous', previous], h.io)).toBe(2);
    expect(h.err.join('')).toMatch(/web\.json is not an app report/);
    expect(scanAppMock).not.toHaveBeenCalled();
  });

  it('retest <app report> scans the same app again, with the screens from the config', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-app-retest-'));
    const previous = join(dir, 'report.json');
    await writeFile(previous, JSON.stringify(appResult('violation')));
    const config = join(dir, 'c.json');
    await writeFile(
      config,
      JSON.stringify({ native: { screens: ['clearfixture://screen/missing-label'] } }),
    );
    retestSpy.mockResolvedValueOnce(appResult('likely'));
    const h = io();
    const out = join(dir, 'out');
    expect(
      await run(['retest', previous, '--config', config, '--out', out, '--json'], {
        ...h.io,
        env: {},
      }),
    ).toBe(0);
    const call = retestSpy.mock.calls.at(-1)?.[0];
    // The app id comes from the earlier report; the screens from the config.
    expect(call?.app?.config.native).toMatchObject({
      appId,
      screens: ['clearfixture://screen/missing-label'],
    });
    expect(call?.app?.outDir).toBe(out);
  });

  it('exits 2 with the runner message when the app scan cannot start', async () => {
    scanAppMock.mockRejectedValue(
      new Error('native.appId is required: the Android package name or iOS bundle id'),
    );
    const h = io();
    const out = join(await mkdtemp(join(tmpdir(), 'clear-a11y-app-scan-')), 'out');
    expect(await run(['scan', `app://${appId}`, '--out', out], h.io)).toBe(2);
    expect(h.err.join('')).toBe(
      'clear-a11y: native.appId is required: the Android package name or iOS bundle id\n',
    );
    await expect(readFile(join(out, 'report.json'))).rejects.toThrow();
  });

  it('maps each scan target kind to its run analytics target type', () => {
    expect(runEventTarget('site')).toBe('url');
    expect(runEventTarget('repo')).toBe('repo');
    expect(runEventTarget('app')).toBe('app');
  });

  it('sends the opt-in run analytics event for an app scan with target type app', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-app-analytics-'));
    const config = join(dir, 'c.json');
    await writeFile(
      config,
      JSON.stringify({
        analytics: { endpoint: 'https://runs.example.test/runs', repo: 'acme/shop' },
      }),
    );
    scanAppMock.mockResolvedValue(appResult('likely'));
    const bodies: unknown[] = [];
    const fetchMock = vi.fn(async (_input: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const h = io();
      const argv = ['scan', `app://${appId}`, '-c', config, '--out', join(dir, 'out'), '--json'];
      expect(await run(argv, { ...h.io, env: {} })).toBe(0);
      expect(h.err.join('')).not.toContain('analytics event not sent');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://runs.example.test/runs');
    expect(bodies[0]).toMatchObject({
      target: { type: 'app', pages: 1 },
      repo: { name: 'acme/shop' },
      counts: { total: 1, byTier: { violation: 0, likely: 1, 'needs-review': 0 } },
      findings: [{ ruleId: 'native/missing-label', tier: 'likely' }],
    });
    // Nothing from the app (screen URLs, selectors, messages) is in the event.
    const sent = JSON.stringify(bodies[0]);
    expect(sent).not.toContain(appId);
    expect(sent).not.toContain('cart_button');
  });

  it('documents every app scan option in the scan command', () => {
    const scan = createProgram().commands.find((c) => c.name() === 'scan');
    const flags = [
      '--app <path>',
      '--platform <android|ios>',
      '--screen <link...>',
      '--appium-url <url>',
      '--device <name>',
      '--keyboard',
      '--explore',
      '--screen-reader',
      '--source-root <dir>',
      '--record <dir>',
    ];
    for (const flag of flags) {
      const option = scan?.options.find((o) => o.flags === flag);
      expect(option, flag).toBeDefined();
      expect(option?.description.startsWith('app scans:'), flag).toBe(true);
    }
  });
});

describe('analyticsEndpoint', () => {
  it('trims trailing slashes, keeps the server path as a prefix and adds the query', () => {
    expect(analyticsEndpoint('https://a.test/base///', '/runs/summary', { repo: 'acme/web' })).toBe(
      'https://a.test/base/runs/summary?repo=acme%2Fweb',
    );
    expect(analyticsEndpoint('https://a.test', '/runs/lifecycle', {})).toBe(
      'https://a.test/runs/lifecycle',
    );
  });
});

describe('analytics', () => {
  const tiers = (violation: number, likely: number, review: number) => ({
    violation,
    likely,
    'needs-review': review,
    total: violation + likely + review,
  });
  const ttf = { count: 1, medianMs: 86_400_000 };
  const SUMMARY = {
    runs: 4,
    runsByRepo: [{ repo: 'acme/shop', runs: 4, lastRunAt: '2026-11-29T14:05:00.000Z' }],
    topRecurringRules: [{ ruleId: 'static/image-alt', runs: 3, repos: 1, findings: 6 }],
    findingsByTier: tiers(3, 2, 1),
    bySource: [{ source: 'cli', runs: 4 }],
    outcomes: { retest: null, review: null, fix: null },
  };
  const LIFECYCLE = {
    window: { since: '2026-11-01T00:00:00.000Z' },
    summary: {
      open: tiers(1, 1, 0),
      newInWindow: 3,
      fixedInWindow: 1,
      reopenedInWindow: 0,
      timeToFix: {
        ...ttf,
        byTier: { violation: ttf, likely: { count: 0, medianMs: null }, 'needs-review': ttf },
      },
    },
    trend: [
      {
        weekStart: '2026-11-23T00:00:00.000Z',
        runs: 4,
        open: tiers(1, 1, 0),
        new: 3,
        fixed: 1,
        reopened: 0,
      },
    ],
    findings: [],
  };
  const TOKEN = 'secret-analytics-token';

  function fakeFetch(status = 200) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = new URL(url).pathname.endsWith('/runs/summary') ? SUMMARY : LIFECYCLE;
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    };
    return { calls, fetch };
  }

  it('fetches the summary and lifecycle with the token and writes analytics.json and analytics.html', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-analytics-'));
    const f = fakeFetch();
    const h = io();
    const code = await run(
      [
        'analytics',
        '--server',
        'https://a11y.example.test/base/',
        '--repo',
        'acme/shop',
        '--since',
        '2026-11-01',
        '-o',
        dir,
      ],
      { ...h.io, env: { CLEAR_A11Y_ANALYTICS_TOKEN: TOKEN }, fetch: f.fetch },
    );
    expect(code).toBe(0);
    expect(f.calls.map((c) => c.url)).toEqual([
      'https://a11y.example.test/base/runs/summary?repo=acme%2Fshop&since=2026-11-01',
      'https://a11y.example.test/base/runs/lifecycle?repo=acme%2Fshop&since=2026-11-01',
    ]);
    for (const { init } of f.calls) {
      expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${TOKEN}`);
      expect(init.redirect).toBe('error');
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
    const data = JSON.parse(await readFile(join(dir, 'analytics.json'), 'utf-8'));
    expect(data).toMatchObject({
      server: 'https://a11y.example.test/base',
      query: { repo: 'acme/shop', since: '2026-11-01' },
      summary: SUMMARY,
      lifecycle: { summary: LIFECYCLE.summary, trend: LIFECYCLE.trend },
    });
    const html = await readFile(join(dir, 'analytics.html'), 'utf-8');
    expect(html).toContain('<h1>Accessibility analytics</h1>');
    expect(html).toContain('<code>static/image-alt</code>');
    const printed = h.out.join('') + h.err.join('');
    expect(printed).toContain('Open findings: 2 (1 violation, 1 likely, 0 needs review)');
    expect(printed).toContain(`Wrote html: ${join(dir, 'analytics.html')}`);
    expect(printed + html + JSON.stringify(data)).not.toContain(TOKEN);
  });

  it('reads the token from the variable named by --token-env and prints JSON with --json', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-analytics-'));
    const f = fakeFetch();
    const h = io();
    const code = await run(
      [
        'analytics',
        '--server',
        'http://localhost:3000',
        '--token-env',
        'MY_TOKEN',
        '--json',
        '-o',
        dir,
      ],
      { ...h.io, env: { MY_TOKEN: TOKEN }, fetch: f.fetch },
    );
    expect(code).toBe(0);
    expect(f.calls[0]?.url).toBe('http://localhost:3000/runs/summary');
    expect((f.calls[0]?.init.headers as Record<string, string>)['Authorization']).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(JSON.parse(h.out.join(''))).toMatchObject({ summary: { runs: 4 } });
  });

  it('exits 1 with a clear message when the server refuses the token, and writes nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-analytics-'));
    const out = join(dir, 'out');
    const f = fakeFetch(401);
    const h = io();
    const code = await run(['analytics', '--server', 'https://a11y.example.test', '-o', out], {
      ...h.io,
      env: { CLEAR_A11Y_ANALYTICS_TOKEN: TOKEN },
      fetch: f.fetch,
    });
    expect(code).toBe(1);
    expect(f.calls).toHaveLength(1);
    const err = h.err.join('');
    expect(err).toContain('the server refused /runs/summary (HTTP 401)');
    expect(err).toContain('Check the token in CLEAR_A11Y_ANALYTICS_TOKEN');
    expect(err + h.out.join('')).not.toContain(TOKEN);
    await expect(readdir(out)).rejects.toThrow();
  });

  it('says which variable to set when no token is configured', async () => {
    const f = fakeFetch(401);
    const h = io();
    const code = await run(['analytics', '--server', 'https://a11y.example.test'], {
      ...h.io,
      env: {},
      fetch: f.fetch,
    });
    expect(code).toBe(1);
    expect(f.calls[0]?.init.headers).not.toHaveProperty('Authorization');
    expect(h.err.join('')).toContain('CLEAR_A11Y_ANALYTICS_TOKEN is not set');
  });

  it('exits 1 on other errors, network failures and unexpected responses', async () => {
    const h1 = io();
    expect(
      await run(['analytics', '--server', 'https://a11y.example.test', '--since', 'x'], {
        ...h1.io,
        env: {},
        fetch: fakeFetch(400).fetch,
      }),
    ).toBe(1);
    expect(h1.err.join('')).toContain(
      'HTTP 400 for /runs/summary. Check --repo, --since and --until.',
    );

    const h2 = io();
    const offline = async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    };
    expect(
      await run(['analytics', '--server', 'https://a11y.example.test'], {
        ...h2.io,
        env: {},
        fetch: offline,
      }),
    ).toBe(1);
    expect(h2.err.join('')).toContain('network error ECONNREFUSED');

    const h3 = io();
    const wrong = async () => ({ ok: true, status: 200, json: async () => ({ hello: 'world' }) });
    expect(
      await run(['analytics', '--server', 'https://a11y.example.test'], {
        ...h3.io,
        env: {},
        fetch: wrong,
      }),
    ).toBe(1);
    expect(h3.err.join('')).toContain("the server's /runs/summary response is not what");
  });

  it('reports a timeout while reading the body as a timeout, not as bad JSON', async () => {
    const h = io();
    const slow = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      },
    });
    expect(
      await run(['analytics', '--server', 'https://a11y.example.test'], {
        ...h.io,
        env: {},
        fetch: slow,
      }),
    ).toBe(1);
    expect(h.err.join('')).toContain('/runs/summary timed out after');
    expect(h.err.join('')).not.toContain('did not return JSON');
  });

  it('warns once when the token would travel over plain http to a non-loopback host', async () => {
    for (const [server, warns] of [
      ['http://a11y.example.test', true],
      ['http://localhost:3000', false],
      ['http://127.0.0.5:3000', false],
      ['http://[::1]:3000', false],
      ['https://a11y.example.test', false],
    ] as const) {
      const h = io();
      const f = fakeFetch(401);
      await run(['analytics', '--server', server], {
        ...h.io,
        env: { CLEAR_A11Y_ANALYTICS_TOKEN: TOKEN },
        fetch: f.fetch,
      });
      const err = h.err.join('');
      expect(err.match(/sent unencrypted/g)?.length ?? 0).toBe(warns ? 1 : 0);
      expect(err).not.toContain(TOKEN);
    }
  });

  it('only accepts http(s) server URLs without credentials', async () => {
    for (const server of ['file:///etc/passwd', 'not a url', 'https://user:pw@a11y.example.test']) {
      const h = io();
      const f = fakeFetch();
      expect(
        await run(['analytics', '--server', server], { ...h.io, fetch: f.fetch }),
      ).toBeGreaterThan(0);
      expect(f.calls).toHaveLength(0);
      expect(h.err.join('')).toMatch(/--server must/);
    }
  });
});

describe('--ai and --ai-model', () => {
  const base = { out: 'r', format: ['json'], screenshots: true };

  it('--ai sets the cli provider and a longer default timeout', async () => {
    const config = await buildConfig({ ...base, ai: 'copilot' });
    expect(config.ai).toEqual({ provider: 'cli', cli: 'copilot' });
    expect(config.timeoutMs).toBe(180_000);
  });

  async function configFile(content: unknown): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'ca11y-ai-'));
    const file = join(dir, 'c.json');
    await writeFile(file, JSON.stringify(content));
    return file;
  }

  it('keeps a timeoutMs from the config file', async () => {
    const file = await configFile({ timeoutMs: 60_000, ai: { provider: 'cli', cli: 'claude' } });
    const config = await buildConfig({ ...base, config: file, ai: 'claude' });
    expect(config.timeoutMs).toBe(60_000);
  });

  it("keeps the config's cliCommand, apiKeyEnv and model when --ai names the same tool", async () => {
    const ai = {
      provider: 'cli',
      cli: 'claude',
      cliCommand: '/opt/claude',
      apiKeyEnv: 'MY_ANTHROPIC_KEY',
      model: 'sonnet',
    };
    const config = await buildConfig({ ...base, config: await configFile({ ai }), ai: 'claude' });
    expect(config.ai).toEqual(ai);
  });

  it("never carries an OpenAI config's key, command or model over to --ai claude", async () => {
    const file = await configFile({
      ai: {
        provider: 'openai',
        apiKeyEnv: 'OPENAI_API_KEY',
        model: 'gpt-4.1',
        baseUrl: 'https://llm.example.test/v1',
        cliCommand: '/opt/codex',
        recommend: true,
      },
    });
    const config = await buildConfig({ ...base, config: file, ai: 'claude' });
    expect(config.ai).toEqual({ provider: 'cli', cli: 'claude', recommend: true });
  });

  it("never carries an Anthropic config's key, command or model over to --ai codex", async () => {
    const file = await configFile({
      ai: {
        provider: 'cli',
        cli: 'claude',
        apiKeyEnv: 'ANTHROPIC_API_KEY',
        cliCommand: '/opt/claude',
        model: 'sonnet',
      },
    });
    const config = await buildConfig({ ...base, config: file, ai: 'codex' });
    expect(config.ai).toEqual({ provider: 'cli', cli: 'codex' });
    const anthropic = await configFile({
      ai: { provider: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY', model: 'claude-x' },
    });
    const withModel = await buildConfig({
      ...base,
      config: anthropic,
      ai: 'codex',
      aiModel: 'gpt-5',
    });
    expect(withModel.ai).toEqual({ provider: 'cli', cli: 'codex', model: 'gpt-5' });
  });

  it('--ai-model alone keeps the rest of the config ai section', async () => {
    const file = await configFile({
      ai: { provider: 'openai', apiKeyEnv: 'OPENAI_API_KEY', model: 'a' },
    });
    const config = await buildConfig({ ...base, config: file, aiModel: 'b' });
    expect(config.ai).toEqual({ provider: 'openai', apiKeyEnv: 'OPENAI_API_KEY', model: 'b' });
  });

  it('--ai-model sets the model, alone or with --ai', async () => {
    expect((await buildConfig({ ...base, aiModel: 'm1' })).ai).toEqual({ model: 'm1' });
    expect((await buildConfig({ ...base, aiModel: 'm1' })).timeoutMs).toBeUndefined();
    expect((await buildConfig({ ...base, ai: 'codex', aiModel: 'm2' })).ai).toEqual({
      provider: 'cli',
      cli: 'codex',
      model: 'm2',
    });
  });

  it('combines --ai with --recommend', async () => {
    const config = await buildConfig({ ...base, ai: 'copilot', recommend: true });
    expect(config.ai).toEqual({ provider: 'cli', cli: 'copilot', recommend: true });
  });

  it('parseAiTool accepts the three tools and rejects others', () => {
    expect(parseAiTool('codex')).toBe('codex');
    expect(() => parseAiTool('gemini')).toThrow('Use one of copilot, claude, codex.');
  });
});

describe('scan index and history (RFC 0002)', () => {
  const webResult = (url: string, finishedAt: string): ScanResult => {
    const finding = createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'likely',
      confidence: 1,
      engine: 'engine-static',
      page: { url },
      target: { selector: 'img' },
      message: 'The image has no text alternative.',
    });
    return {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0' },
      startedAt: finishedAt,
      finishedAt,
      targets: [url],
      pages: [{ url, viewport: 'desktop', states: ['default'] }],
      findings: [finding],
      errors: [],
      summary: summarize([finding]),
    };
  };
  const readEntries = async (indexPath: string) =>
    (await readFile(indexPath, 'utf-8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  const defaultIndex = (cwd: string) => join(cwd, '.clear-a11y', 'index.jsonl');

  it('scan adds one entry with its source, target, narrowing and a report path relative to the index', async () => {
    const h = io();
    scanSpy.mockResolvedValueOnce(webResult('https://a.test/', '2026-12-01T10:00:00.000Z'));
    const out = join(h.cwd, 'reports');
    expect(
      await run(['scan', 'https://a.test/', '--out', out, '--engines', 'static'], {
        ...h.io,
        env: {},
      }),
    ).toBe(0);
    const entries = await readEntries(defaultIndex(h.cwd));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      v: 1,
      source: 'cli',
      target: 'url',
      narrowed: 'engines',
      report: '../reports/report.json',
      finishedAt: '2026-12-01T10:00:00.000Z',
      pages: [{ url: 'https://a.test/', state: 'default', viewport: 'desktop' }],
      optIn: [],
      counts: { violation: 0, likely: 1, needsReview: 0 },
    });
    expect(h.err.join('')).toBe('');
  });

  it('writes no entry when index.enabled is false, and honours index.path', async () => {
    const h = io();
    const config = join(h.cwd, 'c.json');
    await writeFile(config, JSON.stringify({ index: { enabled: false } }));
    scanSpy.mockResolvedValueOnce(webResult('https://a.test/', '2026-12-01T10:00:00.000Z'));
    const out = join(h.cwd, 'out');
    await run(['scan', 'https://a.test/', '-c', config, '--out', out], { ...h.io, env: {} });
    await expect(readdir(join(h.cwd, '.clear-a11y'))).rejects.toThrow();
    expect(await readdir(out)).toContain('report.json');

    await writeFile(config, JSON.stringify({ index: { path: 'scans.jsonl' } }));
    scanSpy.mockResolvedValueOnce(webResult('https://a.test/', '2026-12-01T10:00:00.000Z'));
    await run(['scan', 'https://a.test/', '-c', config, '--out', out], { ...h.io, env: {} });
    expect(await readEntries(join(h.cwd, 'scans.jsonl'))).toMatchObject([
      { report: 'out/report.json' },
    ]);
  });

  it('warns on stderr and still writes the report when the entry cannot be added', async () => {
    const h = io();
    scanSpy.mockResolvedValueOnce(webResult('https://a.test/', '2026-12-01T10:00:00.000Z'));
    const out = join(h.cwd, 'out');
    expect(
      await run(['scan', 'https://a.test/', '--out', out, '--format', 'sarif'], {
        ...h.io,
        env: {},
      }),
    ).toBe(0);
    expect(h.err.join('')).toMatch(/^clear-a11y: Not added to the scan index .*json format/);
    expect(await readdir(out)).toEqual(['report.sarif']);
  });

  it('retest and scan --previous add retest entries; history --json lists them newest first', async () => {
    const h = io();
    const previous = join(h.cwd, 'old.json');
    await writeFile(previous, JSON.stringify(webResult('https://a.test/', '2026-11-01T00:00:00Z')));
    retestSpy.mockResolvedValueOnce(webResult('https://a.test/', '2026-12-02T10:00:00.000Z'));
    expect(
      await run(['retest', previous, '--out', join(h.cwd, '.clear-a11y', 'retest')], {
        ...h.io,
        env: {},
      }),
    ).toBe(0);
    retestSpy.mockResolvedValueOnce(webResult('https://b.test/', '2026-12-03T10:00:00.000Z'));
    await run(['scan', 'https://b.test/', '--previous', previous, '--out', join(h.cwd, 'b')], {
      ...h.io,
      env: {},
    });
    expect(
      (await readEntries(defaultIndex(h.cwd))).map((e) => [
        e['source'],
        e['narrowed'],
        e['report'],
      ]),
    ).toEqual([
      ['retest', 'pages', 'retest/report.json'],
      ['retest', 'pages', '../b/report.json'],
    ]);

    const listed = io(h.cwd);
    expect(await run(['history', '--json'], listed.io)).toBe(0);
    const entries = JSON.parse(listed.out.join('')) as Array<{ report: string }>;
    expect(entries.map((e) => e.report)).toEqual(['../b/report.json', 'retest/report.json']);

    const filtered = io(h.cwd);
    await run(
      ['history', '--json', '--url', 'https://a.test', '--since', '2026-12-02'],
      filtered.io,
    );
    expect(JSON.parse(filtered.out.join(''))).toHaveLength(1);

    const text = io(h.cwd);
    expect(await run(['history', '--source', 'retest'], text.io)).toBe(0);
    expect(text.out.join('')).toContain(`2 scans in ${join('.clear-a11y', 'index.jsonl')}`);
    expect(text.out.join('')).toContain('2026-12-03 10:00 UTC  retest  url  narrowed to pages');
    expect(text.out.join('')).toContain(`Report: ${join('b', 'report.json')}`);
  });

  it('history prune drops entries whose report was deleted; --before drops older ones', async () => {
    const h = io();
    for (const [url, at, dir] of [
      ['https://a.test/', '2026-12-01T10:00:00.000Z', 'one'],
      ['https://b.test/', '2026-12-02T10:00:00.000Z', 'two'],
      ['https://c.test/', '2026-12-03T10:00:00.000Z', 'three'],
    ] as const) {
      scanSpy.mockResolvedValueOnce(webResult(url, at));
      await run(['scan', url, '--out', join(h.cwd, '.clear-a11y', dir)], { ...h.io, env: {} });
    }
    await rm(join(h.cwd, '.clear-a11y', 'two'), { recursive: true });

    const pruned = io(h.cwd);
    expect(await run(['history', 'prune'], pruned.io)).toBe(0);
    expect(pruned.out.join('')).toMatch(
      /^Removed 1 entry \(1 with a missing report\), kept 2, in /,
    );
    expect((await readEntries(defaultIndex(h.cwd))).map((e) => e['report'])).toEqual([
      'one/report.json',
      'three/report.json',
    ]);

    const older = io(h.cwd);
    expect(await run(['history', 'prune', '--before', '2026-12-02'], older.io)).toBe(0);
    expect(older.out.join('')).toMatch(
      /^Removed 1 entry \(1 older than 2026-12-02T00:00:00.000Z\), kept 1, in /,
    );
    expect((await readEntries(defaultIndex(h.cwd))).map((e) => e['report'])).toEqual([
      'three/report.json',
    ]);
  });

  it('reads another index with --index, reports unreadable lines and handles a missing index', async () => {
    const h = io();
    expect(await run(['history'], h.io)).toBe(0);
    expect(h.out.join('')).toBe(`No scans in ${join('.clear-a11y', 'index.jsonl')}.\n`);
    const nothing = io(h.cwd);
    expect(await run(['history', 'prune'], nothing.io)).toBe(0);
    expect(nothing.out.join('')).toBe(`Nothing to prune in ${defaultIndex(h.cwd)}.\n`);
    // Neither command creates the index folder.
    await expect(readdir(join(h.cwd, '.clear-a11y'))).rejects.toThrow();

    const other = join(h.cwd, 'other.jsonl');
    await writeFile(other, '{"torn');
    const listed = io(h.cwd);
    expect(await run(['history', '--index', other, '--json'], listed.io)).toBe(0);
    expect(listed.out.join('')).toBe('[]\n');
    expect(listed.err.join('')).toBe(`clear-a11y: skipped 1 unreadable line in ${other}.\n`);

    // --config on the prune subcommand points it at index.path.
    const config = join(h.cwd, 'c.json');
    await writeFile(config, JSON.stringify({ index: { path: 'other.jsonl' } }));
    const pruned = io(h.cwd);
    expect(await run(['history', 'prune', '--config', config], pruned.io)).toBe(0);
    expect(pruned.out.join('')).toBe(`Removed 0 entries, kept 0, in ${other}.\n`);
    expect(pruned.err.join('')).toBe(`clear-a11y: dropped 1 unreadable line from ${other}.\n`);
    expect(await readFile(other, 'utf-8')).toBe('');
  });

  it('rejects unknown sources, targets and dates', async () => {
    for (const argv of [
      ['history', '--source', 'nope'],
      ['history', '--target', 'site'],
      ['history', '--since', 'yesterday'],
      ['history', 'prune', '--before', '12/01/2026'],
    ]) {
      const h = io();
      expect(await run(argv, h.io)).toBeGreaterThan(0);
      expect(h.err.join('')).toMatch(/expected (one of|a date)/);
    }
  });

  it('watch adds one entry per saved report, listing only the routes that run scanned', async () => {
    const h = io();
    const url = 'http://localhost:3000/checkout';
    const result = webResult(url, '2026-12-04T10:00:00.000Z');
    const state: ScanResult = {
      ...result,
      targets: ['http://localhost:3000/', url],
      pages: [
        { url: 'http://localhost:3000/', viewport: 'desktop', states: ['default'] },
        ...result.pages,
      ],
    };
    watchRepoSpy.mockImplementationOnce(async (options) => {
      options.onEvent?.({
        type: 'scanned',
        files: ['src/checkout.tsx'],
        urls: [url],
        firstScan: [url],
        result,
        diff: diffScans(undefined, result),
        state,
        durationMs: 1,
      });
      return {
        baseUrl: 'http://localhost:3000/',
        done: Promise.resolve(),
        trigger: async () => undefined,
        idle: async () => undefined,
        stop: async () => undefined,
      };
    });
    const out = join(h.cwd, '.clear-a11y', 'watch');
    expect(
      await run(['watch', h.cwd, '--url', 'http://localhost:3000/', '--out', out, '--json'], {
        ...h.io,
        env: {},
      }),
    ).toBe(0);
    // The report is saved in the background: wait for its index entry.
    await vi.waitFor(async () =>
      expect(await readEntries(defaultIndex(h.cwd))).toMatchObject([
        {
          source: 'watch',
          target: 'url',
          narrowed: 'pages',
          report: 'watch/report.json',
          pages: [{ url, state: 'default', viewport: 'desktop' }],
        },
      ]),
    );
  });
});
