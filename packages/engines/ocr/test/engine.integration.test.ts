import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Observation, PageContext } from '@clear-a11y/browser';
import { fixtureHarness, fixturesSiteDir } from '@clear-a11y/test-utils';
import { createOcrEngine, createTesseractReader, type OcrReader } from '../src/index.js';

// Real tesseract.js on the fixture PNGs, offline: the model comes from @tesseract.js-data/eng in
// node_modules, and the worker thread can't fetch (worker/offline-worker.cjs).

const config = { engines: { ocr: true } };
const png = (name: string) => readFileSync(join(fixturesSiteDir(), '_assets', 'ocr', name));

describe('engine-ocr (integration)', () => {
  const harness = fixtureHarness();
  let reader: OcrReader | undefined;
  const fetchSpy = vi.fn(() => {
    throw new Error('engine-ocr made a network request');
  });

  beforeAll(async () => {
    // Any request from this thread fails the test (ADR 0037: no network at run time).
    vi.stubGlobal('fetch', fetchSpy);
    reader = await createTesseractReader();
  });
  afterAll(async () => {
    await reader?.close();
    await harness.close();
    vi.unstubAllGlobals();
  });
  const shared = async () => {
    if (!reader) throw new Error('no reader');
    return reader;
  };
  /** The reader is shared across tests; the engine's close() must not end it. */
  const sharedReader = async (): Promise<OcrReader> => {
    const r = await shared();
    return { read: (p) => r.read(p), close: async () => undefined };
  };

  it('reads the fixture banners offline, with no network request and no model file written', async () => {
    const r = await shared();
    const words = await r.read(png('coats-offer-text.png'));
    expect(words.map((w) => w.text).join(' ')).toBe('Winter coats half price this week');
    expect(Math.min(...words.map((w) => w.confidence))).toBeGreaterThanOrEqual(80);
    expect(fetchSpy).not.toHaveBeenCalled();
    // cacheMethod 'none': tesseract.js would otherwise write eng.traineddata here.
    expect(() => readFileSync(join(process.cwd(), 'eng.traineddata'))).toThrow();
  });

  it('finds the seeded barriers and shares the words it read', async () => {
    const fx = await harness.open('ocr/image-text-not-in-alt.html', { config });
    const observations: Observation[] = [];
    const ctx: PageContext = { ...fx.ctx, recordObservation: (o) => observations.push(o) };
    const engine = createOcrEngine({ createReader: sharedReader });
    const findings = await engine.run(ctx);
    expect(findings.map((f) => `${f.target.selector} ${f.tier}`).sort()).toEqual([
      '#coats-offer likely',
      '#free-delivery needs-review',
      '#join likely',
    ]);
    for (const f of findings) {
      expect(f.ruleId).toBe('ocr/image-text-not-in-alt');
      expect(f.wcag).toEqual(['1.1.1']);
      expect(f.evidence.data?.['ocr']).toMatchObject({ untrusted: true });
    }
    const coats = findings.find((f) => f.target.selector === '#coats-offer');
    expect((coats?.evidence.data?.['ocr'] as { text: string }).text).toBe(
      'Winter coats half price this week',
    );
    // The greeting's alt says its words and the opening hours are in the caption: no finding, but
    // both images' words are shared for at/image-of-text.
    const seen = observations.flatMap((o) => (o.kind === 'image-text' ? [o] : []));
    expect(seen.map((o) => o.selector)).toEqual(
      expect.arrayContaining(['#coats-offer', '#free-delivery', '#join', '#greeting', '#hours']),
    );
    expect(seen.find((o) => o.selector === '#greeting')?.text).toBe(
      'Happy new year all our customers',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reports nothing on the correct-pattern page', async () => {
    const fx = await harness.open('ocr/ok.html', { config });
    const engine = createOcrEngine({ createReader: sharedReader });
    expect(await engine.run(fx.ctx)).toEqual([]);
  });

  it('reports nothing on the blank fixture page, and starts no OCR there', async () => {
    const fx = await harness.open('blank.html', { config });
    const createReader = vi.fn(sharedReader);
    expect(await createOcrEngine({ createReader }).run(fx.ctx)).toEqual([]);
    expect(createReader).not.toHaveBeenCalled();
  });
});
