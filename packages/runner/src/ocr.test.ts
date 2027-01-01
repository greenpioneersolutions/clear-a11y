import type { Engine, Observation, PageContext } from '@clear-a11y/browser';
import { createFinding, resolveConfig, type Finding } from '@clear-a11y/core';
import { createEngines } from './engines.js';
import {
  attachImageText,
  attachImageTextTo,
  createLazyOcrEngine,
  isMissingPackage,
  loadOcrModule,
  OCR_ENGINE,
  OCR_MISSING_MESSAGE,
  ocrRules,
} from './ocr.js';
import { allRules } from './rules.js';

const page = { url: 'http://localhost/p', state: 'default', viewport: 'desktop' };

const finding = (ruleId: string, selector: string, view = page): Finding =>
  createFinding({
    ruleId,
    wcag: ['1.4.5'],
    tier: 'needs-review',
    confidence: 0.5,
    engine: 'engine-at',
    page: view,
    target: { selector },
    message: 'Image that may show text.',
    question: 'Could the words in this image be real text styled with CSS?',
    evidence: { data: { signal: 'file-name' } },
  });

const seen = (selector: string, text = 'Winter coats half price'): Observation => ({
  kind: 'image-text',
  selector,
  text,
  confidence: 93,
});

const missing = () =>
  Object.assign(new Error("Cannot find package '@clear-a11y/engine-ocr' imported from /x.js"), {
    code: 'ERR_MODULE_NOT_FOUND',
  });

function fakeCtx() {
  const warn = vi.fn();
  const reportIncomplete = vi.fn();
  const ctx = {
    ...page,
    viewport: { name: 'desktop', width: 1280, height: 800 },
    log: { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() },
    reportIncomplete,
  } as unknown as PageContext;
  return { ctx, warn, reportIncomplete };
}

describe('the OCR engine registration', () => {
  it('runs only when asked: engines.ocr or --engines ocr, read-only', () => {
    const names = (config: Parameters<typeof resolveConfig>[0], only?: string[]) =>
      createEngines(resolveConfig(config), only).map((e) => e.name);
    expect(names({})).not.toContain(OCR_ENGINE);
    expect(names({ engines: { ocr: true } })).toContain(OCR_ENGINE);
    expect(names({}, ['ocr'])).toEqual([OCR_ENGINE]);
    expect(createEngines(resolveConfig(), ['ocr'])[0]?.mutatesPage).toBe(false);
  });

  it('lists the rules in allRules() with the metadata the engine package exports', async () => {
    const pkg = await import('@clear-a11y/engine-ocr');
    expect(ocrRules).toEqual(pkg.rules);
    expect(allRules().map((r) => r.id)).toContain('ocr/image-text-not-in-alt');
  });
});

describe('loadOcrModule', () => {
  it('loads the installed package', async () => {
    const mod = await loadOcrModule();
    expect(typeof mod?.createOcrEngine).toBe('function');
  });

  it('returns undefined only when the package itself is missing', async () => {
    await expect(loadOcrModule(() => Promise.reject(missing()))).resolves.toBeUndefined();
    const broken = Object.assign(new Error("Cannot find package 'tesseract.js'"), {
      code: 'ERR_MODULE_NOT_FOUND',
    });
    await expect(loadOcrModule(() => Promise.reject(broken))).rejects.toThrow('tesseract.js');
    expect(isMissingPackage(missing())).toBe(true);
    expect(isMissingPackage(new Error('boom'))).toBe(false);
    expect(isMissingPackage(undefined)).toBe(false);
  });
});

describe('createLazyOcrEngine', () => {
  it('without the package: logs one line per scan and reports every page view incomplete', async () => {
    const engine = createLazyOcrEngine(() => Promise.reject(missing()));
    const a = fakeCtx();
    const b = fakeCtx();
    expect(await engine.run(a.ctx)).toEqual([]);
    expect(await engine.run(b.ctx)).toEqual([]);
    expect(a.warn).toHaveBeenCalledWith(OCR_MISSING_MESSAGE);
    expect(b.warn).not.toHaveBeenCalled();
    expect(a.reportIncomplete).toHaveBeenCalledWith('incomplete');
    expect(b.reportIncomplete).toHaveBeenCalledWith('incomplete');
    await expect(engine.close?.()).resolves.toBeUndefined();
  });

  it('loads the package once, delegates run and close, and keeps the engine name', async () => {
    const run = vi.fn(async () => []);
    const close = vi.fn(async () => undefined);
    const load = vi.fn(async () => ({
      createOcrEngine: (): Engine => ({ name: OCR_ENGINE, mutatesPage: false, run, close }),
    }));
    const engine = createLazyOcrEngine(load);
    expect(engine.name).toBe(OCR_ENGINE);
    await engine.run(fakeCtx().ctx);
    await engine.run(fakeCtx().ctx);
    await engine.close?.();
    expect(load).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes nothing when it never ran', async () => {
    const load = vi.fn();
    await createLazyOcrEngine(load).close?.();
    expect(load).not.toHaveBeenCalled();
  });
});

describe('attachImageText', () => {
  it('adds the OCR text to at/image-of-text findings on the same selector, marked untrusted', () => {
    const f = finding('at/image-of-text', '#sale');
    const other = finding('at/image-of-text', '#other');
    const alt = finding('at/alt-text-suspicious', '#sale');
    expect(attachImageText([f, other, alt], [seen('#sale')])).toBe(1);
    expect(f.evidence.data).toEqual({
      signal: 'file-name',
      ocr: { text: 'Winter coats half price', confidence: 93, untrusted: true },
    });
    expect(other.evidence.data?.['ocr']).toBeUndefined();
    expect(alt.evidence.data?.['ocr']).toBeUndefined();
    // Tier and confidence stay: the OCR text is evidence, not a verdict.
    expect(f.tier).toBe('needs-review');
    expect(f.confidence).toBe(0.5);
  });

  it('keeps text already attached, uses the first observation of a selector, and ignores other kinds', () => {
    const f = finding('at/image-of-text', '#sale');
    const announcement: Observation = {
      kind: 'announcement',
      politeness: 'polite',
      text: 'Saved',
      region: '#status',
    };
    expect(attachImageText([f], [announcement])).toBe(0);
    expect(attachImageText([f], [seen('#sale', 'first'), seen('#sale', 'second')])).toBe(1);
    expect(f.evidence.data?.['ocr']).toMatchObject({ text: 'first' });
    expect(attachImageText([f], [seen('#sale', 'third')])).toBe(0);
  });

  it('caps the text at 500 characters', () => {
    const f = finding('at/image-of-text', '#long');
    attachImageText([f], [seen('#long', 'word '.repeat(400))]);
    expect((f.evidence.data?.['ocr'] as { text: string }).text.length).toBe(500);
  });

  it('only touches the findings of the page view the observations belong to', () => {
    const here = finding('at/image-of-text', '#sale');
    const otherState = finding('at/image-of-text', '#sale', { ...page, state: 'dialog:open#x' });
    expect(attachImageTextTo([here, otherState], page, [seen('#sale')])).toBe(1);
    expect(otherState.evidence.data?.['ocr']).toBeUndefined();
    expect(attachImageTextTo([here], page, [])).toBe(0);
  });
});
