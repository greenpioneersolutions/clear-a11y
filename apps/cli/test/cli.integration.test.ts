import { mkdtempSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixturesReposDir, startFixtureServer } from '@clear-a11y/test-utils';
import { run } from '../src/index.js';

// The project folder the scan index goes in (RFC 0002): a temp folder, never the repo.
const project = mkdtempSync(join(tmpdir(), 'clear-a11y-cli-project-'));

describe('clear-a11y scan (integration)', () => {
  it('scans a fixture, writes report.json and fails on violations', async () => {
    const server = await startFixtureServer();
    const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-'));
    const stdout: string[] = [];
    try {
      const code = await run(
        ['scan', server.url('static/img-missing-alt.html'), '--out', out, '--engines', 'static'],
        {
          out: (t) => stdout.push(t),
          err: () => undefined,
          setExitCode: () => undefined,
          cwd: project,
        },
      );
      expect(code).toBe(1);
      expect(stdout.join('')).toContain('static/image-alt');
      const report = JSON.parse(await readFile(join(out, 'report.json'), 'utf-8'));
      expect(report.findings.some((f: { ruleId: string }) => f.ruleId === 'static/image-alt')).toBe(
        true,
      );
      expect(
        report.findings.find((f: { ruleId: string }) => f.ruleId === 'static/image-alt').evidence
          .screenshot,
      ).toMatch(/^artifacts\//);
    } finally {
      await server.close();
    }
  });

  it('scans a source repo directory: findings with file and line, SARIF physical locations', async () => {
    const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-repo-'));
    const repo = join(fixturesReposDir(), 'react-sample');
    const stdout: string[] = [];
    const h = {
      out: (t: string) => stdout.push(t),
      err: () => undefined,
      setExitCode: () => undefined,
      cwd: project,
    };
    const code = await run(
      ['scan', repo, '--format', 'json,sarif', '--out', out, '--fail-on', 'likely'],
      h,
    );
    expect(code).toBe(1);
    expect(stdout.join('')).toContain('repo/jsx-a11y/alt-text');
    expect(stdout.join('')).toContain('Note: Runtime checks skipped: pass --boot');
    const report = JSON.parse(await readFile(join(out, 'report.json'), 'utf-8'));
    expect(report.targets).toEqual([`repo:${repo}`]);
    const alt = report.findings.find(
      (f: { ruleId: string; source?: { file: string } }) =>
        f.ruleId === 'repo/jsx-a11y/alt-text' &&
        f.source?.file === 'src/components/ProductCard.tsx',
    );
    expect(alt).toMatchObject({ tier: 'violation', source: { line: 14 } });
    const sarif = JSON.parse(await readFile(join(out, 'report.sarif'), 'utf-8'));
    const locations = sarif.runs[0].results.map(
      (r: { locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }> }) =>
        r.locations[0]?.physicalLocation.artifactLocation.uri,
    );
    expect(locations).toContain('src/components/ProductCard.tsx');
  });

  it('scans the stories of a built Storybook with --max-stories', async () => {
    const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-sb-'));
    const repo = join(fixturesReposDir(), 'storybook-sample');
    const stdout: string[] = [];
    const code = await run(
      ['scan', repo, '--out', out, '--engines', 'static', '--max-stories', '2', '--no-screenshots'],
      {
        out: (t) => stdout.push(t),
        err: () => undefined,
        setExitCode: () => undefined,
        cwd: project,
      },
    );
    // The icon-only story has a real violation (button without a name): default --fail-on fails.
    expect(code).toBe(1);
    expect(stdout.join('')).toContain(
      'Note: Repo scan: source lint plus 2 Storybook stories from repo:storybook-static/',
    );
    const report = JSON.parse(await readFile(join(out, 'report.json'), 'utf-8'));
    expect(report.targets).toEqual([`repo:${repo}`, 'repo:storybook-static/']);
    expect(
      report.findings.find((f: { ruleId: string }) => f.ruleId === 'static/button-name'),
    ).toMatchObject({
      page: {
        url: 'repo:storybook-static/iframe.html?id=components-button--icon-only&viewMode=story',
      },
      source: { file: 'src/components/IconButton.tsx' },
    });
  }, 120_000);

  it('exits 0 on a correct-pattern page', async () => {
    const server = await startFixtureServer();
    try {
      const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-'));
      expect(
        await run(['scan', server.url('static/ok.html'), '--out', out, '--no-screenshots'], {
          out: () => undefined,
          err: () => undefined,
          setExitCode: () => undefined,
          cwd: project,
        }),
      ).toBe(0);
    } finally {
      await server.close();
    }
  });
});

describe('clear-a11y history (integration)', () => {
  it('lists two scans of the fixture site from the scan index', async () => {
    const server = await startFixtureServer();
    const cwd = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-history-'));
    const io = { out: () => undefined, err: () => undefined, setExitCode: () => undefined, cwd };
    const pages = ['static/img-missing-alt.html', 'static/ok.html'];
    try {
      for (const [i, page] of pages.entries()) {
        await run(
          [
            'scan',
            server.url(page),
            '--engines',
            'static',
            '--no-screenshots',
            '--out',
            join(cwd, '.clear-a11y', `scan-${i}`),
          ],
          io,
        );
      }
    } finally {
      await server.close();
    }
    const stdout: string[] = [];
    const stderr: string[] = [];
    expect(
      await run(['history', '--json'], {
        ...io,
        out: (t) => stdout.push(t),
        err: (t) => stderr.push(t),
      }),
    ).toBe(0);
    expect(stderr).toEqual([]);
    const entries = JSON.parse(stdout.join('')) as Array<{
      source: string;
      target: string;
      narrowed?: string;
      report: string;
      pages: Array<{ url: string }>;
      counts: { violation: number };
    }>;
    // Newest first.
    expect(entries.map((e) => e.report)).toEqual(['scan-1/report.json', 'scan-0/report.json']);
    expect(entries.map((e) => e.pages[0]?.url)).toEqual(
      [...pages].reverse().map((p) => server.url(p)),
    );
    for (const entry of entries)
      expect(entry).toMatchObject({ source: 'cli', target: 'url', narrowed: 'engines' });
    expect(entries[1]?.counts.violation).toBeGreaterThan(0);
  });
});

describe('clear-a11y scan: opt-in run analytics (integration)', () => {
  let collector: Server;
  let collectorUrl: string;
  let events: { auth?: string; body: string }[];

  beforeAll(async () => {
    events = [];
    collector = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        events.push({ auth: req.headers.authorization, body });
        res.writeHead(req.url === '/runs' ? 201 : 500).end();
      });
    });
    await new Promise<void>((r) => collector.listen(0, '127.0.0.1', r));
    collectorUrl = `http://127.0.0.1:${(collector.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => collector.close(r));
  });

  async function scanWith(analytics: Record<string, string> | undefined, env: NodeJS.ProcessEnv) {
    const server = await startFixtureServer();
    const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-analytics-'));
    const config = join(out, 'clear-a11y.json');
    await writeFile(config, JSON.stringify(analytics ? { analytics } : {}));
    const stderr: string[] = [];
    try {
      const code = await run(
        [
          'scan',
          server.url('static/img-missing-alt.html?user=jane'),
          '--config',
          config,
          '--out',
          out,
          '--engines',
          'static',
          '--no-screenshots',
        ],
        {
          out: () => undefined,
          err: (t) => stderr.push(t),
          setExitCode: () => undefined,
          cwd: project,
          env,
        },
      );
      return { code, stderr: stderr.join('') };
    } finally {
      await server.close();
    }
  }

  it('sends nothing by default', async () => {
    events.length = 0;
    const { code, stderr } = await scanWith(undefined, {});
    expect(code).toBe(1);
    expect(events).toEqual([]);
    expect(stderr).toBe('');
  });

  it('sends nothing when DO_NOT_TRACK=1', async () => {
    events.length = 0;
    await scanWith({ endpoint: `${collectorUrl}/runs` }, { DO_NOT_TRACK: '1' });
    expect(events).toEqual([]);
  });

  it('sends one event with counts and ids, and no page content', async () => {
    events.length = 0;
    const { code } = await scanWith(
      { endpoint: `${collectorUrl}/runs`, repo: 'acme/web', tokenEnv: 'A11Y_TOKEN' },
      { A11Y_TOKEN: 'analytics-token-0123456789' },
    );
    expect(code).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]?.auth).toBe('Bearer analytics-token-0123456789');
    const event = JSON.parse(events[0]?.body ?? '{}');
    expect(event).toMatchObject({
      repo: { name: 'acme/web' },
      source: 'cli',
      target: { type: 'url', pages: 1 },
      counts: { byTier: { violation: expect.any(Number) } },
    });
    // `--engines static` narrows the run: partial, no page hashes; no opt-in family was on.
    expect(event.coverage).toEqual({ scope: 'partial', optIn: [] });
    expect(event.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'static/image-alt', tier: 'violation' }),
    );
    expect(events[0]?.body).not.toMatch(/127\.0\.0\.1|img-missing-alt|jane|selector|<img/);
  });

  it('ignores analytics.scope full for an engine-narrowed scan', async () => {
    events.length = 0;
    await scanWith({ endpoint: `${collectorUrl}/runs`, scope: 'full' }, {});
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0]?.body ?? '{}').coverage.scope).toBe('partial');
  });

  it('a failed send prints one line and does not change the exit code', async () => {
    events.length = 0;
    const { code, stderr } = await scanWith({ endpoint: `${collectorUrl}/broken` }, {});
    expect(code).toBe(1);
    expect(stderr).toBe(
      'clear-a11y: analytics event not sent (HTTP 500). The scan is unaffected.\n',
    );
  });

  it('a retest is a scan too: it sends one event', async () => {
    const server = await startFixtureServer();
    const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-analytics-retest-'));
    const config = join(out, 'clear-a11y.json');
    const io = {
      out: () => undefined,
      err: () => undefined,
      setExitCode: () => undefined,
      cwd: project,
      env: {},
    };
    const common = ['--engines', 'static', '--no-screenshots', '-c', config];
    try {
      await writeFile(config, '{}');
      await run(['scan', server.url('static/img-missing-alt.html'), ...common, '-o', out], io);
      await writeFile(config, JSON.stringify({ analytics: { endpoint: `${collectorUrl}/runs` } }));
      events.length = 0;
      const previous = join(out, 'report.json');
      await run(['retest', previous, ...common, '-o', join(out, 'retest')], io);
      expect(events).toHaveLength(1);
      expect(JSON.parse(events[0]?.body ?? '{}')).toMatchObject({
        source: 'retest',
        target: { type: 'url' },
        coverage: { scope: 'partial' },
      });
      // `scan --previous` is a retest too.
      await run(
        [
          'scan',
          server.url('static/img-missing-alt.html'),
          ...common,
          '--previous',
          previous,
          '-o',
          join(out, 'again'),
        ],
        io,
      );
      expect(events).toHaveLength(2);
      expect(JSON.parse(events[1]?.body ?? '{}')).toMatchObject({ source: 'retest' });
    } finally {
      await server.close();
    }
  });
});

describe('clear-a11y review (integration)', () => {
  it('scans URLs first, then starts a review session with every finding queued', async () => {
    const server = await startFixtureServer();
    const out = await mkdtemp(join(tmpdir(), 'clear-a11y-cli-review-'));
    const stdout: string[] = [];
    try {
      const code = await run(
        [
          'review',
          server.url('keyboard/skip-link-missing.html'),
          '--out',
          out,
          '--tester',
          'Demo Tester',
          '--no-browser',
        ],
        {
          out: (t) => stdout.push(t),
          err: (t) => stdout.push(t),
          setExitCode: () => undefined,
          cwd: project,
        },
      );
      const text = stdout.join('');
      expect(code).toBe(0);
      expect(text).toContain('Scanning 1 page(s) first...');
      expect(text).toMatch(/Started review session \S+ for Demo Tester/);
      const report = JSON.parse(await readFile(join(out, 'report.json'), 'utf-8'));
      expect(report.findings.length).toBeGreaterThan(0);
      expect(await readFile(join(out, 'report.html'), 'utf-8')).toMatch(/^<!doctype html>/i);
      const id = /Started review session (\S+)/.exec(text)?.[1] as string;
      const session = JSON.parse(await readFile(join(out, 'review', id, 'session.json'), 'utf-8'));
      expect(session.findings).toHaveLength(report.findings.length);
      expect(text).toContain(`${report.findings.length} not reviewed`);
    } finally {
      await server.close();
    }
  }, 120_000);
});
