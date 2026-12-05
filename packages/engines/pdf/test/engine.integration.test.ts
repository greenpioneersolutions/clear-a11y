import { fixtureHarness } from '@clear-a11y/test-utils';
import { createPdfEngine, createVeraPdfValidator, downloadPdf } from '../src/index.js';

// veraPDF is opt-in and needs Java. Without it, the tests that validate PDFs skip (CI runs them
// in the PDF job, which installs veraPDF); the rest still run.
const vera = await createVeraPdfValidator().available();
const quiet = { debug: () => undefined, info: () => undefined, error: () => undefined };

describe('engine-pdf (integration)', () => {
  const harness = fixtureHarness();
  afterAll(() => harness.close());
  const config = { engines: { pdf: true } };

  it.skipIf(!vera.ok)('finds the seeded failures in a PDF linked from the page', async () => {
    const fx = await harness.open('pdf/reports.html', { config });
    const engine = createPdfEngine();
    const findings = await engine.run(fx.ctx);
    const base = await harness.baseUrl();
    expect(findings.map((f) => `${f.ruleId} ${f.target.selector}`).sort()).toEqual([
      'pdf/document-title document',
      'pdf/figure-alt document',
      'pdf/language page 1',
      'pdf/language page 2',
      'pdf/link page 1',
      'pdf/tab-order page 1',
      'pdf/table-structure document',
      'pdf/untagged page 2',
    ]);
    for (const f of findings) {
      expect(f.page.url).toBe(new URL('pdf/barriers.pdf', base).href);
      expect(f.evidence.data?.['linkedFrom']).toBe(fx.url);
    }
    // Both same-origin PDFs were checked; the one on example.com was never requested.
    expect(engine.takeDocuments().map((d) => d.url)).toEqual([
      new URL('pdf/barriers.pdf', base).href,
      new URL('pdf/accessible.pdf', base).href,
    ]);
    expect(engine.takeDocuments()).toEqual([]);
  });

  it.skipIf(!vera.ok)(
    'reports nothing for an accessible PDF, and checks each PDF once',
    async () => {
      const engine = createPdfEngine();
      const ok = await harness.open('pdf/ok.html', { config });
      expect(await engine.run(ok.ctx)).toEqual([]);
      expect(engine.takeDocuments()).toEqual([
        { url: new URL('accessible.pdf', ok.url).href, viewport: 'none', states: ['document'] },
      ]);
      const again = await harness.open('pdf/ok.html', { config });
      expect(await engine.run(again.ctx)).toEqual([]);
      expect(engine.takeDocuments()).toEqual([]);
    },
  );

  it('skips with one warning, and no error, when veraPDF is not installed', async () => {
    const fx = await harness.open('pdf/reports.html', {
      config: { ...config, pdf: { verapdf: 'clear-a11y-no-such-verapdf' } },
    });
    const warnings: string[] = [];
    fx.ctx.log = { ...quiet, warn: (m: string) => void warnings.push(m) };
    expect(await createPdfEngine().run(fx.ctx)).toEqual([]);
    expect(warnings).toEqual([
      expect.stringMatching(
        /^PDF checks skipped: veraPDF not found \("clear-a11y-no-such-verapdf"\)/,
      ),
    ]);
  });

  it('downloads with the page context and refuses what is not a PDF', async () => {
    const fx = await harness.open('pdf/ok.html', { config });
    const options = { maxBytes: 1_000_000, timeoutMs: 10_000 };
    const pdf = await downloadPdf(fx.page, new URL('accessible.pdf', fx.url).href, options);
    expect(pdf.ok && pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await downloadPdf(fx.page, new URL('missing.pdf', fx.url).href, options)).toEqual({
      ok: false,
      error: 'could not download: HTTP 404',
    });
    expect(await downloadPdf(fx.page, fx.url, options)).toEqual({
      ok: false,
      error: 'not checked: the response is not a PDF',
    });
    expect(
      await downloadPdf(fx.page, new URL('accessible.pdf', fx.url).href, {
        ...options,
        maxBytes: 100,
      }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/larger than pdf\.maxBytes/) });
  });
});
