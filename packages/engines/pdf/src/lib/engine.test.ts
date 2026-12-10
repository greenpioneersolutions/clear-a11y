import { resolveConfig, type IncompletePageReason } from '@clear-a11y/core';
import type { PageContext } from '@clear-a11y/browser';
import { createPdfEngine, ENGINE_NAME } from './engine.js';
import type { PdfValidator } from './verapdf.js';

const silent = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const desktop = { name: 'desktop', width: 1280, height: 800 };
const mobile = { name: 'mobile', width: 390, height: 844 };

function ctx(over: Partial<PageContext> = {}, links: string[] = []): PageContext {
  const config = resolveConfig({
    engines: { pdf: true },
    viewports: [desktop, mobile],
  });
  const page = {
    url: () => 'http://127.0.0.1:4173/pdf/reports.html',
    evaluate: vi.fn(async () => links.map((url) => ({ url }))),
  };
  return {
    page: page as unknown as PageContext['page'],
    url: 'http://127.0.0.1:4173/pdf/reports.html',
    state: 'default',
    viewport: desktop,
    config,
    artifacts: { save: vi.fn() },
    log: { ...silent, warn: vi.fn() },
    ...over,
  } as PageContext;
}

/** A validator that finds every PDF compliant. */
const clean: PdfValidator = {
  available: async () => ({ ok: true, version: 'test' }),
  validate: async (files) => files.map((file) => ({ file, compliant: true, failures: [] })),
};

/** Gives the context's page a request API that serves a tiny PDF (or fails with `status`). */
function withDownloads(c: PageContext, status = 200): PageContext {
  const request = {
    get: vi.fn(async (url: string) => ({
      ok: () => status >= 200 && status < 300,
      status: () => status,
      url: () => url,
      headers: () => ({}),
      body: async () => Buffer.from('%PDF-1.7 test'),
      dispose: async () => undefined,
    })),
  };
  Object.assign(c.page, { context: () => ({ request }) });
  return c;
}

const unavailable: PdfValidator = {
  available: async () => ({ ok: false, reason: 'veraPDF not found ("verapdf")' }),
  validate: async () => {
    throw new Error('must not validate');
  },
};

describe('createPdfEngine', () => {
  it('is a read-only engine', () => {
    const engine = createPdfEngine();
    expect(engine.name).toBe(ENGINE_NAME);
    expect(engine.mutatesPage).toBe(false);
  });

  it('only looks for PDFs in the default state at the first viewport', async () => {
    const engine = createPdfEngine({ validator: unavailable });
    const c = ctx({ state: 'dialog:open#x' }, ['http://127.0.0.1:4173/pdf/a.pdf']);
    expect(await engine.run(c)).toEqual([]);
    expect(c.page.evaluate).not.toHaveBeenCalled();
    const m = ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']);
    m.viewport = mobile;
    expect(await engine.run(m)).toEqual([]);
    expect(m.page.evaluate).not.toHaveBeenCalled();
  });

  it('does not start veraPDF when the page links no PDF', async () => {
    const available = vi.fn(unavailable.available);
    const engine = createPdfEngine({ validator: { ...unavailable, available } });
    expect(await engine.run(ctx({}, ['http://127.0.0.1:4173/about.html']))).toEqual([]);
    expect(available).not.toHaveBeenCalled();
  });

  it('skips with one warning per scan when veraPDF is missing, and never throws', async () => {
    const engine = createPdfEngine({ validator: unavailable });
    const first = ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']);
    const second = ctx({}, ['http://127.0.0.1:4173/pdf/b.pdf']);
    second.log = first.log;
    expect(await engine.run(first)).toEqual([]);
    expect(await engine.run(second)).toEqual([]);
    expect(first.log.warn).toHaveBeenCalledTimes(1);
    expect(first.log.warn).toHaveBeenCalledWith(
      'PDF checks skipped: veraPDF not found ("verapdf").',
    );
    expect(engine.takeDocuments()).toEqual([]);
  });

  it('does not report the pdf family as incomplete when the page links no PDF', async () => {
    const engine = createPdfEngine({ validator: unavailable });
    await engine.run(ctx({}, ['http://127.0.0.1:4173/about.html']));
    expect(engine.incompleteFamilies()).toEqual([]);
  });

  it('reports the pdf family as incomplete when veraPDF is unavailable', async () => {
    const engine = createPdfEngine({ validator: unavailable });
    await engine.run(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']));
    expect(engine.incompleteFamilies()).toEqual(['pdf']);
  });

  it('reports the pdf family as incomplete when pdf.maxDocuments cuts the list', async () => {
    const engine = createPdfEngine({ validator: clean });
    const c = withDownloads(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']));
    await engine.run(c);
    expect(engine.incompleteFamilies()).toEqual([]);
    const capped = withDownloads(
      ctx({}, ['http://127.0.0.1:4173/pdf/b.pdf', 'http://127.0.0.1:4173/pdf/c.pdf']),
    );
    capped.config = { ...capped.config, pdf: { ...capped.config.pdf, maxDocuments: 2 } };
    await engine.run(capped);
    expect(engine.takeDocuments().map((d) => d.url)).toEqual([
      'http://127.0.0.1:4173/pdf/a.pdf',
      'http://127.0.0.1:4173/pdf/b.pdf',
    ]);
    expect(engine.incompleteFamilies()).toEqual(['pdf']);
  });

  it('reports the pdf family as incomplete when a download fails', async () => {
    const engine = createPdfEngine({ validator: clean });
    const c = withDownloads(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']), 404);
    expect(await engine.run(c)).toEqual([]);
    expect(engine.takeDocuments()).toEqual([
      expect.objectContaining({ error: 'could not download: HTTP 404' }),
    ]);
    expect(engine.incompleteFamilies()).toEqual(['pdf']);
  });

  it('reports the pdf family as incomplete when veraPDF fails on a document', async () => {
    const failing: PdfValidator = {
      ...clean,
      validate: async () => {
        throw new Error('veraPDF crashed');
      },
    };
    const engine = createPdfEngine({ validator: failing });
    await engine.run(withDownloads(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf'])));
    expect(engine.incompleteFamilies()).toEqual(['pdf']);
  });
});

describe('createPdfEngine: per-page gaps', () => {
  /** Records the context's `reportIncomplete` calls. */
  function recording(c: PageContext) {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    c.reportIncomplete = (reason, options) => reports.push({ reason, ...options });
    return reports;
  }

  it('reports cap when pdf.maxDocuments cuts the list', async () => {
    const engine = createPdfEngine({ validator: clean });
    const c = withDownloads(
      ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf', 'http://127.0.0.1:4173/pdf/b.pdf']),
    );
    c.config = { ...c.config, pdf: { ...c.config.pdf, maxDocuments: 1 } };
    const reports = recording(c);
    await engine.run(c);
    expect(reports).toEqual([{ reason: 'cap' }]);
  });

  it('reports incomplete when a download fails', async () => {
    const engine = createPdfEngine({ validator: clean });
    const c = withDownloads(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']), 404);
    const reports = recording(c);
    await engine.run(c);
    expect(reports).toEqual([{ reason: 'incomplete' }]);
  });

  it('reports incomplete when veraPDF is unavailable, on every page that links a PDF', async () => {
    const engine = createPdfEngine({ validator: unavailable });
    const first = ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']);
    const second = ctx({}, ['http://127.0.0.1:4173/pdf/b.pdf']);
    const firstReports = recording(first);
    const secondReports = recording(second);
    await engine.run(first);
    await engine.run(second);
    expect(firstReports).toEqual([{ reason: 'incomplete' }]);
    expect(secondReports).toEqual([{ reason: 'incomplete' }]);
  });

  it('reports incomplete when veraPDF fails on a document', async () => {
    const failing: PdfValidator = {
      ...clean,
      validate: async () => {
        throw new Error('veraPDF crashed');
      },
    };
    const engine = createPdfEngine({ validator: failing });
    const c = withDownloads(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']));
    const reports = recording(c);
    await engine.run(c);
    expect(reports).toEqual([{ reason: 'incomplete' }]);
  });

  it('reports nothing on a page with no PDFs or when every PDF was checked', async () => {
    const engine = createPdfEngine({ validator: unavailable });
    const none = ctx({}, ['http://127.0.0.1:4173/about.html']);
    const noneReports = recording(none);
    await engine.run(none);
    expect(noneReports).toEqual([]);
    const checked = withDownloads(ctx({}, ['http://127.0.0.1:4173/pdf/a.pdf']));
    const checkedReports = recording(checked);
    await createPdfEngine({ validator: clean }).run(checked);
    expect(checkedReports).toEqual([]);
  });
});
