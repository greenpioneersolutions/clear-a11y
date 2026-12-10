import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveInside } from '@clear-a11y/browser';
import { CoverageReportSchema } from '@clear-a11y/core';
import { appendIndexEntry, parseScanResult } from '@clear-a11y/reporter';
import { buildIndexEntry, scanNarrowing } from '@clear-a11y/runner';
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
  it('maps covered and not-scanned pages of the fixture site after one CLI scan', async () => {
    const site = await startSiteWithSitemap();
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-coverage-int-'));
    const quiet = { out: () => undefined, err: () => undefined, setExitCode: () => undefined };
    try {
      const config = join(dir, 'config.json');
      // The test writes the index entry itself below, so the scan keeps no index of its own.
      await writeFile(config, JSON.stringify({ index: { enabled: false } }));
      const reportDir = join(dir, 'scan-1');
      await run(
        [
          'scan',
          `${site.origin}/static/ok.html`,
          '--config',
          config,
          '--out',
          reportDir,
          '--no-screenshots',
        ],
        quiet,
      );
      // What the CLI's index writer does after a scan (RFC 0002): build the entry, then append it.
      const result = parseScanResult(await readFile(join(reportDir, 'report.json'), 'utf-8'));
      const index = join(dir, 'index.jsonl');
      const narrowed = scanNarrowing({});
      await appendIndexEntry(index, {
        ...buildIndexEntry(result, {
          source: 'cli',
          target: 'url',
          optIn: [],
          ...(narrowed ? { narrowed } : {}),
        }),
        report: 'scan-1/report.json',
      });

      const out = join(dir, 'coverage');
      const stdout: string[] = [];
      const code = await run(['coverage', `${site.origin}/`, '--index', index, '--out', out], {
        ...quiet,
        out: (t) => stdout.push(t),
      });
      expect(code).toBe(0);
      expect(stdout.join('')).toMatch(
        /: 4 pages, \d+ page views\. [1-9]\d* covered, 0 partial, 0 stale, 3 not scanned\./,
      );

      const report = CoverageReportSchema.parse(
        JSON.parse(await readFile(join(out, 'coverage.json'), 'utf-8')),
      );
      expect(report.discovery).toEqual({ method: 'crawl', capped: false });
      expect(
        report.pages.map((p) => [p.url.slice(site.origin.length), p.views.map((v) => v.status)]),
      ).toEqual([
        ['/', ['not-scanned']],
        ['/static/img-missing-alt.html', ['not-scanned']],
        ['/static/missing-lang.html', ['not-scanned']],
        // Its default state, plus any state engine-states opened there and the index recorded.
        ['/static/ok.html', expect.arrayContaining(['covered'])],
      ]);
      const ok = report.pages.find((p) => p.url.endsWith('/static/ok.html'));
      expect(ok?.views[0]).toMatchObject({
        state: 'default',
        status: 'covered',
        sources: ['cli'],
        report: 'scan-1/report.json',
      });
      expect(ok?.views.every((v) => v.status === 'covered')).toBe(true);
      expect(report.summary.covered).toBe(ok?.views.length);
      // Discovery read the test sitemap and never left the site.
      expect(site.requests).toContain('/sitemap.xml');
      expect(JSON.stringify(report)).not.toContain('other-origin.invalid');

      const html = await readFile(join(out, 'coverage.html'), 'utf-8');
      expect(html).toContain('<td><strong>Covered</strong></td>');
      expect(html).toContain('<td><strong>Not scanned</strong></td>');
    } finally {
      await site.close();
    }
  }, 240_000);
});
