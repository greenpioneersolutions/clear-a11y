/**
 * The OCR backend (ADR 0037): tesseract.js 7 with the English `4.0.0_best_int` model from
 * `@tesseract.js-data/eng`, offline by construction.
 *
 * - `langPath` is the model folder inside node_modules. A remote `langPath` (any URL, `file:`
 *   included, since tesseract.js fetches those) is refused before a worker starts.
 * - `cacheMethod: 'none'`: tesseract.js otherwise writes the model into the working directory.
 * - LSTM only, no legacy engine or data.
 * - The worker thread runs `worker/offline-worker.cjs`, which closes `fetch` in that thread before
 *   tesseract.js's own worker script loads, so a download could never happen even by mistake.
 *
 * One worker reads every image of a scan; `close()` ends its thread. tesseract.js is loaded with a
 * dynamic import, so importing this package for its rule metadata doesn't load it.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OcrWord } from './words.js';

/** Reads the words in one PNG image. */
export interface OcrReader {
  read(png: Uint8Array): Promise<OcrWord[]>;
  /** Ends the worker thread. The reader can't be used afterwards. */
  close(): Promise<void>;
}

export interface TesseractReaderOptions {
  /** A local folder holding `eng.traineddata.gz`. Default: the `4.0.0_best_int` model of `@tesseract.js-data/eng`. */
  langPath?: string;
}

/** The English model folder inside `@tesseract.js-data/eng`. */
export const ENGLISH_MODEL = '4.0.0_best_int';
/** tesseract.js's engine mode for the LSTM engine alone (`OEM.LSTM_ONLY`). */
const LSTM_ONLY = 1;

/**
 * True when `path` is not a plain local path: anything with a URL scheme (`https:`, `http:`,
 * `file:`, `data:`, `blob:`...) or a protocol-relative `//host`. A Windows drive (`C:\models`) is
 * local. tesseract.js fetches URLs, so only plain paths are allowed.
 */
export function isRemotePath(path: string): boolean {
  const p = path.trim();
  if (/^[A-Za-z]:[\\/]/.test(p)) return false;
  if (p.startsWith('//') || p.startsWith('\\\\')) return true;
  return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(p);
}

/** The local model folder to use: `langPath` when given (refused when remote), else the bundled one. */
export function resolveLangPath(langPath?: string): string {
  if (langPath !== undefined) {
    if (!langPath.trim() || isRemotePath(langPath)) {
      throw new Error(
        `engine-ocr reads its model from a local folder only; refusing langPath "${langPath.slice(0, 200)}" (ADR 0037)`,
      );
    }
    return langPath;
  }
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), ENGLISH_MODEL);
}

/** The worker script: tesseract.js's Node worker with `fetch` closed (see the file). */
export function offlineWorkerPath(): string {
  // src/lib/reader.ts and dist/lib/reader.js are both two folders below the package root.
  return fileURLToPath(new URL('../../worker/offline-worker.cjs', import.meta.url));
}

/** The words of a tesseract.js page, in reading order (blocks, paragraphs, lines, words). */
interface TesseractWordTree {
  blocks?: Array<{
    paragraphs?: Array<{
      lines?: Array<{ words?: Array<{ text?: string; confidence?: number }> }>;
    }>;
  }> | null;
}

/** Pure: the words of a recognition result, in reading order, with their confidence. */
export function wordsOfPage(page: TesseractWordTree): OcrWord[] {
  const out: OcrWord[] = [];
  for (const block of page.blocks ?? [])
    for (const paragraph of block.paragraphs ?? [])
      for (const line of paragraph.lines ?? [])
        for (const word of line.words ?? []) {
          const text = (word.text ?? '').trim();
          if (text) out.push({ text, confidence: Number(word.confidence ?? 0) });
        }
  return out;
}

interface TesseractWorker {
  recognize(
    image: Buffer,
    options?: Record<string, unknown>,
    output?: Record<string, boolean>,
  ): Promise<{ data: TesseractWordTree }>;
  terminate(): Promise<unknown>;
}
interface TesseractModule {
  createWorker(
    langs: string,
    oem: number,
    options: Record<string, unknown>,
  ): Promise<TesseractWorker>;
}

/** Starts one tesseract.js worker with the offline settings above. */
export async function createTesseractReader(
  options: TesseractReaderOptions = {},
): Promise<OcrReader> {
  const langPath = resolveLangPath(options.langPath);
  const loaded = (await import('tesseract.js')) as unknown as
    TesseractModule | { default: TesseractModule };
  const tesseract = 'createWorker' in loaded ? loaded : loaded.default;
  const worker = await tesseract.createWorker('eng', LSTM_ONLY, {
    langPath,
    cacheMethod: 'none',
    gzip: true,
    legacyCore: false,
    legacyLang: false,
    workerPath: offlineWorkerPath(),
  });
  let closed = false;
  return {
    async read(png) {
      if (closed) throw new Error('the OCR reader is closed');
      const { data } = await worker.recognize(Buffer.from(png), {}, { blocks: true, text: false });
      return wordsOfPage(data);
    },
    async close() {
      if (closed) return;
      closed = true;
      await worker.terminate();
    },
  };
}
