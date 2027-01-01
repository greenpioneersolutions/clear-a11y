/**
 * The opt-in OCR engine (ADR 0037), wired without a static import: `@clear-a11y/engine-ocr` and
 * its roughly 60 MB of tesseract.js and model data are an optional peer dependency, so the default
 * install doesn't carry them. With `engines.ocr` on (or `--engines ocr`) the runner loads the
 * package on the first page; when it isn't installed the scan logs one line, carries on without
 * it, and reports every page view incomplete for the engine, so OCR findings missing from that run
 * never count as fixed (ADR 0026).
 */
import type { Engine, ImageTextObservation, Observation, PageContext } from '@clear-a11y/browser';
import type { Finding, RuleMeta } from '@clear-a11y/core';

/** The engine's name, as `@clear-a11y/engine-ocr` reports it. */
export const OCR_ENGINE = 'engine-ocr';

/**
 * Not a literal in `import()`, so bundlers (the GitHub Action's esbuild bundle) leave it to Node at
 * run time instead of inlining tesseract.js: it is resolved from this module's location.
 */
const OCR_PACKAGE = '@clear-a11y/engine-ocr';

type OcrModule = typeof import('@clear-a11y/engine-ocr');

/** The engine's rule metadata, kept here so `allRules()` lists it without loading the package. */
export const ocrRules: RuleMeta[] = [
  {
    id: 'ocr/image-text-not-in-alt',
    engine: OCR_ENGINE,
    wcag: ['1.1.1'],
    tier: 'likely',
    title: 'Image text missing from its alt text',
    description:
      'OCR read words in an image that its text alternative doesn\'t say: a banner, a button or a notice drawn as a picture whose alt text names the picture ("Sale banner") instead of repeating its words. Screen reader users, and everyone whose browser can\'t show the image, get the alt text instead of the picture, so they miss the offer, the instruction or the warning in it. An image marked as decoration (`alt=""`) that holds words becomes a question, because the same words may be on the page as text. Only opt-in OCR scans (`engines.ocr`) run this check.',
    fix: 'Put the words the image shows in its alt text (`alt="Winter coats half price this week"`), or better, use real text styled with CSS and keep the picture as decoration. If the image is decoration and the words are already on the page as text, keep `alt=""`.',
  },
];

/** Error codes Node uses when a package isn't installed. */
const NOT_FOUND = new Set(['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND']);

/** True when `err` says the OCR package itself couldn't be found (not a failure inside it). */
export function isMissingPackage(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const message = String((err as { message?: unknown }).message ?? '');
  return typeof code === 'string' && NOT_FOUND.has(code) && message.includes(OCR_PACKAGE);
}

/**
 * Loads `@clear-a11y/engine-ocr`, or returns undefined when it isn't installed. Any other failure
 * (a broken install) is thrown, so it shows as an engine error instead of a quiet skip.
 */
export async function loadOcrModule(
  load: () => Promise<unknown> = () => import(/* @vite-ignore */ OCR_PACKAGE),
): Promise<OcrModule | undefined> {
  try {
    return (await load()) as OcrModule;
  } catch (err) {
    if (isMissingPackage(err)) return undefined;
    throw err;
  }
}

/** The line logged once per scan when OCR is on but the package isn't installed. */
export const OCR_MISSING_MESSAGE =
  'OCR is on (engines.ocr) but @clear-a11y/engine-ocr is not installed; OCR checks are skipped. Install it next to Clear A11Y (npm install --save-dev @clear-a11y/engine-ocr) to run them.';

/**
 * The OCR engine as the registry creates it: loaded on the first page it runs on. Without the
 * package every page view it should have read is reported incomplete, and the message is logged
 * once.
 */
export function createLazyOcrEngine(load?: () => Promise<unknown>): Engine {
  let engine: Promise<Engine | undefined> | undefined;
  let warned = false;
  const get = () => (engine ??= loadOcrModule(load).then((mod) => mod?.createOcrEngine()));
  return {
    name: OCR_ENGINE,
    mutatesPage: false,
    async run(ctx: PageContext): Promise<Finding[]> {
      const real = await get();
      if (!real) {
        if (!warned) {
          warned = true;
          ctx.log.warn(OCR_MISSING_MESSAGE);
        }
        ctx.reportIncomplete?.('incomplete');
        return [];
      }
      return real.run(ctx);
    },
    async close() {
      if (!engine) return;
      const real = await engine.catch(() => undefined);
      await real?.close?.();
    },
  };
}

/** The rule whose findings get the OCR text of the same image (ADR 0037). */
export const IMAGE_OF_TEXT_RULE = 'at/image-of-text';

/**
 * Pure: adds the words OCR read in an image (`image-text` observations, ADR 0018) to the
 * `at/image-of-text` findings on the same selector, in `evidence.data.ocr`, marked as untrusted
 * page content. The finding's tier and confidence don't change: whether text in a picture could be
 * real text stays a person's call. Findings that already carry OCR text are left alone. Changes
 * `findings` in place and returns how many it changed.
 */
export function attachImageText(
  findings: readonly Finding[],
  observations: readonly Observation[],
): number {
  const bySelector = new Map<string, ImageTextObservation>();
  for (const o of observations)
    if (o.kind === 'image-text' && !bySelector.has(o.selector)) bySelector.set(o.selector, o);
  if (bySelector.size === 0) return 0;
  let changed = 0;
  for (const f of findings) {
    if (f.ruleId !== IMAGE_OF_TEXT_RULE || f.evidence.data?.['ocr']) continue;
    const seen = bySelector.get(f.target.selector);
    if (!seen) continue;
    f.evidence.data = {
      ...f.evidence.data,
      ocr: { text: seen.text.slice(0, 500), confidence: seen.confidence, untrusted: true },
    };
    changed++;
  }
  return changed;
}

/** `attachImageText` for the findings of one page view among `findings`. */
export function attachImageTextTo(
  findings: readonly Finding[],
  view: { url: string; state: string; viewport: string },
  observations: readonly Observation[],
): number {
  if (!observations.some((o) => o.kind === 'image-text')) return 0;
  return attachImageText(
    findings.filter(
      (f) =>
        f.page.url === view.url && f.page.state === view.state && f.page.viewport === view.viewport,
    ),
    observations,
  );
}
