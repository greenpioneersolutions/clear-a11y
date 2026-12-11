import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveInside } from '@clear-a11y/browser';
import { CoverageReportSchema, type CoverageReport } from '@clear-a11y/core';
import { fixturesSiteDir } from '@clear-a11y/test-utils';
import { run } from '../src/index.js';

/**
 * Serves the fixture site plus a `sitemap.xml` that exists only in this test, so the fixture site
 * itself (and the benchmark and crawl tests that use it) stay unchanged. The sitemap lists three
 * fixture pages and one page on another origin, which discovery must drop.
 */
async function startSiteWithSitemap(): Promise<{
  origin: string;
  requests: string[];
  close(): Promise<void>;
}> {
  const requests: string[] = [];
  let origin = '';
  const server: Server = createServer(async (req, res) => {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    requests.push(path);
    if (path === '/sitemap.xml') {
      const pages = ['static/ok.html', 'static/missing-lang.html', 'static/img-missing-alt.html'];
      res
        .writeHead(200, { 'content-type': 'application/xml' })
        .end(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
            pages.map((p) => `<url><loc>${origin}/${p}</loc></url>\n`).join('') +
            `<url><loc>https://other-origin.invalid/page</loc></url>\n</urlset>\n`,
        );
      return;
    }
    const file = resolveInside(fixturesSiteDir(), path.endsWith('/') ? `${path}index.html` : path);
    try {
      if (!file) throw new Error('outside');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    requests,
    close: () => new Promise<void>((ok, fail) => server.close((err) => (err ? fail(err) : ok()))),
  };
}

describe('clear-a11y coverage (integration)', () => {
  // RFC 0002 acceptance, end to end with real CLI commands in one project folder: `scan` writes
  // the index, `history` lists it, and `coverage` reads it from the default `.clear-a11y/` path.
  it('maps the fixture site from the index the CLI writes, then marks an engine-narrowed scan partial', async () => {
    const site = await startSiteWithSitemap();
    const cwd = await mkdtemp(join(tmpdir(), 'clear-a11y-coverage-int-'));
    const quiet = { out: () => undefined, err: () => undefined, setExitCode: () => undefined, cwd };
    const scan = (page: string, name: string, extra: string[] = []) =>
      run(
        [
          'scan',
          `${site.origin}${page}`,
          '--out',
          join(cwd, '.clear-a11y', name),
          '--no-screenshots',
          ...extra,
        ],
        quiet,
      );
    const coverage = async (): Promise<{
      code: number;
      stdout: string;
      report: CoverageReport;
    }> => {
      const stdout: string[] = [];
      const code = await run(['coverage', `${site.origin}/`], {
        ...quiet,
        out: (t) => stdout.push(t),
      });
      const report = CoverageReportSchema.parse(
        JSON.parse(await readFile(join(cwd, '.clear-a11y', 'coverage', 'coverage.json'), 'utf-8')),
      );
      return { code, stdout: stdout.join(''), report };
    };
    const statuses = (report: CoverageReport) =>
      report.pages.map((p) => [p.url.slice(site.origin.length), p.views.map((v) => v.status)]);
    try {
      await scan('/static/ok.html', 'scan-1');

      // The scan added itself to <project>/.clear-a11y/index.jsonl, and `history` lists it.
      const listed: string[] = [];
      expect(await run(['history', '--json'], { ...quiet, out: (t) => listed.push(t) })).toBe(0);
      const history = JSON.parse(listed.join('')) as { source: string; report: string }[];
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ source: 'cli', report: 'scan-1/report.json' });

      const first = await coverage();
      expect(first.code).toBe(0);
      expect(first.stdout).toMatch(
        /: 4 pages, \d+ page views\. [1-9]\d* covered, 0 partial, 0 stale, 3 not scanned\./,
      );
      expect(first.report.index).toBe('.clear-a11y/index.jsonl');
      expect(first.report.discovery).toEqual({ method: 'crawl', capped: false });
      expect(statuses(first.report)).toEqual([
        ['/', ['not-scanned']],
        ['/static/img-missing-alt.html', ['not-scanned']],
        ['/static/missing-lang.html', ['not-scanned']],
        // Its default state, plus any state engine-states opened there and the index recorded.
        ['/static/ok.html', expect.arrayContaining(['covered'])],
      ]);
      const ok = first.report.pages.find((p) => p.url.endsWith('/static/ok.html'));
      expect(ok?.views[0]).toMatchObject({
        state: 'default',
        status: 'covered',
        sources: ['cli'],
        report: 'scan-1/report.json',
      });
      expect(ok?.views.every((v) => v.status === 'covered')).toBe(true);
      expect(first.report.summary.covered).toBe(ok?.views.length);
      // Discovery read the test sitemap and never left the site.
      expect(site.requests).toContain('/sitemap.xml');
      expect(JSON.stringify(first.report)).not.toContain('other-origin.invalid');

      const html = await readFile(join(cwd, '.clear-a11y', 'coverage', 'coverage.html'), 'utf-8');
      expect(html).toContain('<td><strong>Covered</strong></td>');
      expect(html).toContain('<td><strong>Not scanned</strong></td>');

      // A scan that ran only some engines checked the page, but not fully: partial.
      await scan('/static/missing-lang.html', 'scan-2', ['--engines', 'static']);
      const second = await coverage();
      expect(second.code).toBe(0);
      const lang = second.report.pages.find((p) => p.url.endsWith('/static/missing-lang.html'));
      expect(lang?.views.length).toBeGreaterThan(0);
      expect(lang?.views.every((v) => v.status === 'partial')).toBe(true);
      expect(second.report.summary['not-scanned']).toBe(2);
    } finally {
      await site.close();
    }
  }, 300_000);
});
