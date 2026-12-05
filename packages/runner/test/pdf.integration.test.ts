import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScanResultSchema } from '@clear-a11y/core';
import { createVeraPdfValidator } from '@clear-a11y/engine-pdf';
import { fixturesSiteDir, startFixtureServer } from '@clear-a11y/test-utils';
import { createScanner, scanRepo, scanUrls } from '../src/index.js';

// PDF checks need veraPDF (and Java). CI runs these in the PDF job; without veraPDF they skip.
const vera = await createVeraPdfValidator().available();

describe.skipIf(!vera.ok)('PDF checks (integration, needs veraPDF)', () => {
  it('validates PDFs linked from scanned pages and lists them as scanned', async () => {
    const server = await startFixtureServer();
    const scanner = await createScanner({ config: { engines: { pdf: true } }, only: ['pdf'] });
    try {
      const urls = ['pdf/reports.html', 'pdf/ok.html'].map((p) => server.url(p));
      const result = await scanUrls(scanner, urls);
      expect(() => ScanResultSchema.parse(result)).not.toThrow();
      const barriers = server.url('pdf/barriers.pdf');
      const accessible = server.url('pdf/accessible.pdf');
      expect(result.pages.map((p) => [p.url, p.viewport, p.states.join()])).toEqual([
        [server.url('pdf/reports.html'), 'desktop', 'default'],
        [barriers, 'none', 'document'],
        [accessible, 'none', 'document'],
        [server.url('pdf/ok.html'), 'desktop', 'default'],
      ]);
      expect(new Set(result.findings.map((f) => f.page.url))).toEqual(new Set([barriers]));
      expect(result.summary.byTier).toMatchObject({ violation: 1, likely: 7 });
      expect(result.errors).toEqual([]);
    } finally {
      await scanner.close();
      await server.close();
    }
  });

  it('validates PDFs kept in a repo and reports them at their file', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'clear-a11y-pdf-repo-'));
    try {
      await mkdir(join(repo, 'docs'));
      await copyFile(
        join(fixturesSiteDir(), 'pdf', 'barriers.pdf'),
        join(repo, 'docs', 'guide.pdf'),
      );
      await copyFile(
        join(fixturesSiteDir(), 'pdf', 'accessible.pdf'),
        join(repo, 'docs', 'report.pdf'),
      );
      const { result, notices } = await scanRepo({
        path: repo,
        config: { engines: { pdf: true } },
      });
      expect(notices.filter((n) => /PDF/.test(n))).toEqual([]);
      const pdfFindings = result.findings.filter((f) => f.engine === 'engine-pdf');
      expect(new Set(pdfFindings.map((f) => f.source?.file))).toEqual(new Set(['docs/guide.pdf']));
      expect(pdfFindings.map((f) => f.ruleId)).toContain('pdf/figure-alt');
      expect(result.pages.filter((p) => p.url.endsWith('.pdf')).map((p) => p.url)).toEqual([
        'repo:docs/guide.pdf',
        'repo:docs/report.pdf',
      ]);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
