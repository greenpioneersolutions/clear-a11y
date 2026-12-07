import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { scanRepo } from '@clear-a11y/runner';
import { fixturesReposDir, recordingsDir } from '@clear-a11y/test-utils';
import {
  buildConfig,
  classifyTargets,
  parseList,
  parseTier,
  parseViewport,
  recommendNote,
} from './options.js';
import { createProgram, run, runtimeNote, shouldFail } from './program.js';

const io = () => {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (t: string) => out.push(t),
      err: (t: string) => err.push(t),
      setExitCode: () => undefined,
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
});

describe('program', () => {
  it('defines scan, retest, report, review, connect, watch, diff, issues, fix, bench and explain commands', () => {
    expect(createProgram().commands.map((c) => c.name())).toEqual([
      'scan',
      'retest',
      'report',
      'review',
      'connect',
      'watch',
      'diff',
      'issues',
      'fix',
      'bench',
      'explain',
    ]);
    const bench = createProgram().commands.find((c) => c.name() === 'bench');
    expect(bench?.commands.map((c) => c.name())).toEqual(['import-audit']);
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
      }),
    );
    const h = io();
    const out = join(dir, 'fixes');
    expect(await run(['fix', reportFile, '-c', config, '-o', out], { ...h.io, env: {} })).toBe(0);
    const text = h.out.join('');
    expect(text).toContain('Fix success rate: 50% of locations; 57.1% of drafted patches');
    expect(text).toMatch(/✗ src\/Toolbar.tsx:7 .*\n\s+Dropped: retest still finds/);
    expect((await readdir(out)).filter((f) => f.endsWith('.patch'))).toHaveLength(4);
  }, 120_000);
});
