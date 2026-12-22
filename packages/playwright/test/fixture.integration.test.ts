import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseScanResult } from '@clear-a11y/reporter';
import { startFixtureServer, type StaticServer } from '@clear-a11y/test-utils';

const require = createRequire(import.meta.url);
const cli = require.resolve('@playwright/test/cli');
const config = join(import.meta.dirname, 'suite', 'suite.config.ts');

interface JsonSuite {
  title: string;
  specs: { title: string; tests: { status: string }[] }[];
  suites?: JsonSuite[];
}
const statuses = (suites: JsonSuite[], prefix = ''): Record<string, string> =>
  Object.fromEntries(
    suites.flatMap((s) => {
      const path = s.title.endsWith('.ts') ? prefix : `${prefix}${s.title} > `;
      return [
        ...s.specs.map((spec) => [`${path}${spec.title}`, spec.tests[0]?.status ?? 'none']),
        ...Object.entries(statuses(s.suites ?? [], path)),
      ];
    }),
  );

let server: StaticServer;
let out: string;

/** Runs the suite in a child process (async: the fixture server lives in this process). */
const runSuite = (dir: string, args: string[], env: Record<string, string> = {}) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((done, fail) => {
    const child = spawn(process.execPath, [cli, 'test', '-c', config, ...args], {
      cwd: import.meta.dirname,
      env: { ...process.env, BASE_URL: server.url('/'), A11Y_OUT: join(out, dir), ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', fail);
    child.on('close', (status) => done({ status, stdout, stderr }));
  });

beforeAll(async () => {
  server = await startFixtureServer();
  out = mkdtempSync(join(tmpdir(), 'clear-a11y-playwright-'));
});
afterAll(() => server.close());

describe('@clear-a11y/playwright in a real Playwright run (integration)', () => {
  it('runs the sample suite: fixture, matchers, auto scans, status checks, tiers, baseline and the reporter', async () => {
    const seed = await runSuite('seed', ['--grep', '@seed']);
    expect(seed.status, seed.stdout + seed.stderr).toBe(0);
    const baseline = join(out, 'baseline.json');
    copyFileSync(join(out, 'seed', 'report', 'report.json'), baseline);

    const run = await runSuite('run', ['--grep-invert', '@seed'], { A11Y_BASELINE: baseline });
    // Every test behaved as declared: tests marked test.fail() did fail, the rest passed.
    expect(run.status, run.stdout + run.stderr).toBe(0);
    const results = JSON.parse(readFileSync(join(out, 'run', 'results.json'), 'utf-8')) as {
      suites: JsonSuite[];
    };
    const byTitle = statuses(results.suites);
    expect(Object.keys(byTitle)).toHaveLength(17);
    expect(Object.values(byTitle).every((s) => s === 'expected')).toBe(true);

    // The reporter merged every test's scans into one report in each format.
    const dir = join(out, 'run', 'report');
    for (const file of ['report.json', 'report.sarif', 'report.html'])
      expect(existsSync(join(dir, file)), file).toBe(true);
    const report = parseScanResult(readFileSync(join(dir, 'report.json'), 'utf-8'));
    const ids = report.findings.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    // button-no-name.html was scanned by five tests in the default state: one finding.
    const closeNotice = report.findings.filter(
      (f) => f.target.selector === '#close-notice' && f.page.state === 'default',
    );
    expect(closeNotice.map((f) => f.ruleId)).toEqual(['static/button-name']);
    // States named in a test and pages reached by automatic scans are in the report.
    const page = (path: string) => report.pages.find((p) => p.url === server.url(path));
    expect(page('static/button-no-name.html')?.states).toEqual(
      expect.arrayContaining(['default', 'first-visit']),
    );
    expect(page('static/img-missing-alt.html')).toBeDefined();
    expect(page('static/low-contrast.html')).toBeDefined();
    expect(report.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining([
        'static/image-alt',
        'static/color-contrast',
        'keyboard/focus-order-backward',
        // A client-side route change that kept the title, from the steps the fixture recorded.
        'at/page-title-route-unchanged',
        // A save confirmation shown without an announcement, from a status check around a click.
        'at/status-message-not-announced',
      ]),
    );
    // Links the fixture read on each page, compared with titles across tests by the reporter.
    const unlike = report.findings.filter(
      (f) =>
        f.ruleId === 'at/page-title-unlike-links' &&
        f.page.url === server.url('at/page-title-unlike-links/returns.html'),
    );
    expect(unlike).toHaveLength(1);
    expect(unlike[0]?.tier).toBe('needs-review');
    expect(JSON.stringify(unlike[0]?.evidence.data?.['incomingLinks'])).toContain(
      'Returns and refunds',
    );
    expect(run.stdout).toMatch(
      /Clear A11Y: \d+ findings? \(.*already in the baseline\) on \d+ pages?/,
    );
  });
});
