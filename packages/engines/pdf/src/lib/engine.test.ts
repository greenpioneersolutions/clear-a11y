import { resolveConfig } from '@clear-a11y/core';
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
});
