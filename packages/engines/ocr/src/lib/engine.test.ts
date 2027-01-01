import type { Observation, PageContext } from '@clear-a11y/browser';
import { resolveConfig } from '@clear-a11y/core';
import type { OcrCandidate, OcrCandidates } from './collect.js';
import { createOcrEngine, ENGINE_NAME } from './engine.js';
import type { OcrReader } from './reader.js';
import type { OcrWord } from './words.js';

const { send, detach } = vi.hoisted(() => ({
  send: vi.fn(async () => ({ data: Buffer.from('png').toString('base64') })),
  detach: vi.fn(async () => undefined),
}));

vi.mock('@clear-a11y/browser', () => ({
  ensureHelpers: vi.fn(async () => undefined),
  getCdpSession: vi.fn(async () => ({ send, detach })),
  captureElement: vi.fn(async () => undefined),
}));

const candidate = (over: Partial<OcrCandidate> = {}): OcrCandidate => ({
  selector: '#sale',
  html: '<img id="sale" src="coats-offer-text.png" alt="Offer">',
  element: 'img',
  alt: 'Offer',
  decorative: false,
  title: '',
  fileName: 'coats-offer-text.png',
  hints: '',
  linkedHome: false,
  firstInHeader: false,
  figcaption: null,
  width: 600,
  height: 150,
  x: 0,
  y: 100,
  ...over,
});

const words = (...list: string[]): OcrWord[] => list.map((text) => ({ text, confidence: 95 }));
const SALE = words('Winter', 'coats', 'half', 'price', 'this', 'week');

function fakeCtx(read: OcrCandidates, over: Partial<PageContext> = {}) {
  const observations: Observation[] = [];
  const reportIncomplete = vi.fn();
  const warn = vi.fn();
  const ctx = {
    page: { evaluate: vi.fn(async () => read) },
    url: 'http://localhost/ocr/page.html',
    state: 'default',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    config: resolveConfig({ engines: { ocr: true } }),
    log: { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() },
    recordObservation: (o: Observation) => observations.push(o),
    reportIncomplete,
    ...over,
  } as unknown as PageContext;
  return { ctx, observations, reportIncomplete, warn };
}

function fakeReader(byCall: OcrWord[][]): OcrReader & { read: ReturnType<typeof vi.fn> } {
  let i = 0;
  return {
    read: vi.fn(async () => byCall[i++] ?? []),
    close: vi.fn(async () => undefined),
  };
}

beforeEach(() => {
  send.mockClear();
  detach.mockClear();
});

describe('createOcrEngine', () => {
  it('is a read-only engine named engine-ocr', () => {
    const engine = createOcrEngine({ createReader: async () => fakeReader([]) });
    expect(engine.name).toBe(ENGINE_NAME);
    expect(engine.mutatesPage).toBe(false);
  });

  it('reports a likely finding with the OCR text as untrusted evidence, and shares the words', async () => {
    const reader = fakeReader([SALE]);
    const engine = createOcrEngine({ createReader: async () => reader });
    const { ctx, observations } = fakeCtx({ images: [candidate()], siteNames: [] });
    const [finding, ...rest] = await engine.run(ctx);
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      ruleId: 'ocr/image-text-not-in-alt',
      wcag: ['1.1.1'],
      tier: 'likely',
      engine: ENGINE_NAME,
      target: { selector: '#sale', role: 'img', name: 'Offer' },
      evidence: {
        data: {
          element: 'img',
          ocr: { text: 'Winter coats half price this week', confidence: 95, untrusted: true },
        },
      },
    });
    expect(observations).toEqual([
      {
        kind: 'image-text',
        selector: '#sale',
        text: 'Winter coats half price this week',
        confidence: 95,
      },
    ]);
    // Captured at device scale 2 through the DevTools protocol, then the session is let go.
    expect(send).toHaveBeenCalledWith(
      'Page.captureScreenshot',
      expect.objectContaining({ clip: expect.objectContaining({ scale: 2 }) }),
    );
    expect(detach).toHaveBeenCalled();
  });

  it('asks about a decorative image with words, and stays quiet when the alt says them', async () => {
    const reader = fakeReader([words('Free', 'delivery', 'every', 'order'), SALE]);
    const engine = createOcrEngine({ createReader: async () => reader });
    const { ctx } = fakeCtx({
      images: [
        candidate({ selector: '#delivery', alt: '', decorative: true }),
        candidate({ selector: '#said', alt: 'Winter coats half price this week' }),
      ],
      siteNames: [],
    });
    const findings = await engine.run(ctx);
    expect(findings.map((f) => [f.target.selector, f.tier])).toEqual([
      ['#delivery', 'needs-review'],
    ]);
    expect(findings[0]?.question?.endsWith('?')).toBe(true);
  });

  it('leaves out logos before OCR, and figures whose caption holds the words after it', async () => {
    const reader = fakeReader([words('Open', 'every', 'day')]);
    const engine = createOcrEngine({ createReader: async () => reader });
    const { ctx, observations } = fakeCtx({
      images: [
        candidate({ selector: '#logo', firstInHeader: true }),
        candidate({ selector: '#hours', alt: '', decorative: true, figcaption: 'Open every day' }),
      ],
      siteNames: [],
    });
    expect(await engine.run(ctx)).toEqual([]);
    expect(reader.read).toHaveBeenCalledTimes(1);
    // The words are still shared: at/image-of-text may ask about the figure.
    expect(observations.map((o) => (o.kind === 'image-text' ? o.selector : ''))).toEqual([
      '#hours',
    ]);
  });

  it('records no observation and no finding when OCR finds no confident words', async () => {
    const engine = createOcrEngine({
      createReader: async () => fakeReader([[{ text: 'Bak', confidence: 40 }]]),
    });
    const { ctx, observations } = fakeCtx({ images: [candidate()], siteNames: [] });
    expect(await engine.run(ctx)).toEqual([]);
    expect(observations).toEqual([]);
  });

  it('reads at most maxImages images and reports the rest as a cap', async () => {
    const reader = fakeReader([]);
    const engine = createOcrEngine({ createReader: async () => reader, maxImages: 2 });
    const images = ['#a', '#b', '#c'].map((selector) => candidate({ selector }));
    const { ctx, reportIncomplete } = fakeCtx({ images, siteNames: [] });
    await engine.run(ctx);
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(reportIncomplete).toHaveBeenCalledWith('cap');
  });

  it('reads nothing on a masked flow step and says so', async () => {
    const reader = fakeReader([SALE]);
    const engine = createOcrEngine({ createReader: async () => reader });
    const { ctx, reportIncomplete } = fakeCtx(
      { images: [candidate()], siteNames: [] },
      { screenshotMasking: {} as PageContext['screenshotMasking'] },
    );
    expect(await engine.run(ctx)).toEqual([]);
    expect(reader.read).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(reportIncomplete).toHaveBeenCalledWith('incomplete');
  });

  it('starts no OCR on a page without images', async () => {
    const createReader = vi.fn(async () => fakeReader([]));
    const engine = createOcrEngine({ createReader });
    const { ctx } = fakeCtx({ images: [], siteNames: [] });
    expect(await engine.run(ctx)).toEqual([]);
    expect(createReader).not.toHaveBeenCalled();
  });

  it('logs once and reports incomplete when OCR cannot start, without failing the scan', async () => {
    const createReader = vi.fn(async (): Promise<OcrReader> => {
      throw new Error('no wasm');
    });
    const engine = createOcrEngine({ createReader });
    const first = fakeCtx({ images: [candidate()], siteNames: [] });
    const second = fakeCtx({ images: [candidate()], siteNames: [] });
    expect(await engine.run(first.ctx)).toEqual([]);
    expect(await engine.run(second.ctx)).toEqual([]);
    expect(createReader).toHaveBeenCalledTimes(1);
    expect(first.warn).toHaveBeenCalledTimes(1);
    expect(second.warn).not.toHaveBeenCalled();
    expect(second.reportIncomplete).toHaveBeenCalledWith('incomplete');
  });

  it('keeps one reader for the whole scan, and close() ends it', async () => {
    const reader = fakeReader([]);
    const createReader = vi.fn(async () => reader);
    const engine = createOcrEngine({ createReader });
    await engine.run(fakeCtx({ images: [candidate()], siteNames: [] }).ctx);
    await engine.run(fakeCtx({ images: [candidate()], siteNames: [] }).ctx);
    expect(createReader).toHaveBeenCalledTimes(1);
    await engine.close();
    expect(reader.close).toHaveBeenCalledTimes(1);
    await engine.close();
    expect(reader.close).toHaveBeenCalledTimes(1);
  });
});
