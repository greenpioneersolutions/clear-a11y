import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ocrClip, MAX_CAPTURE_SIDE } from './capture.js';
import {
  createTesseractReader,
  ENGLISH_MODEL,
  isRemotePath,
  offlineWorkerPath,
  resolveLangPath,
  wordsOfPage,
} from './reader.js';

describe('offline model path (ADR 0037)', () => {
  it('uses the best_int English model shipped in @tesseract.js-data/eng', () => {
    const path = resolveLangPath();
    expect(path.endsWith(ENGLISH_MODEL)).toBe(true);
    expect(existsSync(join(path, 'eng.traineddata.gz'))).toBe(true);
  });

  it('treats any URL as remote, and plain paths as local', () => {
    for (const p of [
      'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int',
      'http://localhost/models',
      'file:///tmp/models',
      'data:application/octet-stream;base64,AAAA',
      'blob:abc',
      '//cdn.example/models',
      '  HTTPS://example.com',
    ])
      expect(isRemotePath(p), p).toBe(true);
    for (const p of ['/opt/models', './models', 'models', 'C:\\models', 'D:/models'])
      expect(isRemotePath(p), p).toBe(false);
  });

  it('refuses a remote or empty langPath before any worker starts', async () => {
    expect(() => resolveLangPath('https://cdn.example/eng')).toThrow(/local folder only/);
    expect(() => resolveLangPath('  ')).toThrow(/local folder only/);
    await expect(createTesseractReader({ langPath: 'https://cdn.example/eng' })).rejects.toThrow(
      /local folder only/,
    );
    expect(resolveLangPath('/opt/models')).toBe('/opt/models');
  });

  it('starts the worker from the offline wrapper, which closes fetch before tesseract.js loads', () => {
    const path = offlineWorkerPath();
    expect(path.endsWith(join('worker', 'offline-worker.cjs'))).toBe(true);
    const script = readFileSync(path, 'utf-8');
    const closed = script.indexOf('globalThis.fetch = refuse');
    const loaded = script.indexOf("require('tesseract.js/src/worker-script/node/index.js')");
    expect(closed).toBeGreaterThan(-1);
    expect(loaded).toBeGreaterThan(closed);
  });
});

describe('wordsOfPage', () => {
  it('flattens blocks, paragraphs, lines and words in reading order, skipping blanks', () => {
    expect(
      wordsOfPage({
        blocks: [
          {
            paragraphs: [
              { lines: [{ words: [{ text: 'Fresh', confidence: 96 }, { text: ' ' }] }] },
              { lines: [{ words: [{ text: 'bread', confidence: 95.5 }] }, {}] },
            ],
          },
          {},
        ],
      }),
    ).toEqual([
      { text: 'Fresh', confidence: 96 },
      { text: 'bread', confidence: 95.5 },
    ]);
    expect(wordsOfPage({ blocks: null })).toEqual([]);
    expect(wordsOfPage({})).toEqual([]);
  });
});

describe('ocrClip', () => {
  it('renders at 2x, or 3x under 48 CSS px tall', () => {
    expect(ocrClip({ x: 10, y: 20, width: 600, height: 150 })).toEqual({
      x: 10,
      y: 20,
      width: 600,
      height: 150,
      scale: 2,
    });
    expect(ocrClip({ x: 0, y: 0, width: 340, height: 40 })?.scale).toBe(3);
  });

  it('clips to the page and scales down huge images', () => {
    expect(ocrClip({ x: -20, y: 0, width: 100, height: 60 })).toMatchObject({ x: 0, width: 80 });
    const big = ocrClip({ x: 0, y: 0, width: 4000, height: 500 });
    expect((big?.width ?? 0) * (big?.scale ?? 0)).toBeLessThanOrEqual(MAX_CAPTURE_SIDE);
    expect(ocrClip({ x: -200, y: 0, width: 100, height: 60 })).toBeNull();
    expect(ocrClip({ x: 0, y: 0, width: 0, height: 60 })).toBeNull();
  });
});
