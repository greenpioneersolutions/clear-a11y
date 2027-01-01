import {
  captureElement,
  ensureHelpers,
  getCdpSession,
  type CDPSession,
  type Engine,
  type PageContext,
} from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import { captureClip, ocrClip } from './capture.js';
import { readOcrCandidates, type OcrCandidate } from './collect.js';
import { captionHoldsText, leftOutBeforeOcr } from './exclusions.js';
import { createTesseractReader, type OcrReader } from './reader.js';
import { confidentWords, meanConfidence, ocrText } from './words.js';
import {
  imageTextMessage,
  imageTextNotInAltRule,
  imageTextQuestion,
  judgeImageText,
} from '../rules/image-text-not-in-alt.js';

export const ENGINE_NAME = 'engine-ocr';

/** Images read by OCR per page view, in page order (ADR 0037). */
export const MAX_OCR_IMAGES = 16;
/** Images read from the page before the markup exclusions pick the ones to OCR. */
const MAX_CANDIDATES = 64;
/** Time for OCR on one page view, in ms. Images left when it runs out are reported incomplete. */
export const OCR_BUDGET_MS = 20_000;
/** Confidence of a `likely` finding, and of a `needs-review` one. */
const CONFIDENCE = { likely: 0.75, 'needs-review': 0.5 } as const;

export interface OcrEngineOptions {
  /** Starts the OCR reader. Default: tesseract.js with the bundled English model (`createTesseractReader`). */
  createReader?: () => Promise<OcrReader>;
  /** Images read per page view. Default `MAX_OCR_IMAGES`. */
  maxImages?: number;
  /** OCR time per page view, in ms. Default `OCR_BUDGET_MS`. */
  budgetMs?: number;
}

/**
 * Reads the words in rendered images with offline OCR (ADR 0037, opt-in with `engines.ocr`). For
 * each page view it:
 *
 * 1. reads the visible images in page order (`<img>`, `<input type="image">`, inline SVG pictures,
 *    `<canvas>`, CSS background images) and leaves out logos, charts, photos, home links and the
 *    header's first image, as `at/image-of-text` does;
 * 2. captures up to 16 of them at device scale 2 or more and reads them with one tesseract.js
 *    worker, kept for the whole scan (`close()` ends it), within a 20-second budget;
 * 3. shares the confident words as an `image-text` observation (ADR 0018), which the runner
 *    attaches to `at/image-of-text` findings on the same image;
 * 4. reports `ocr/image-text-not-in-alt` (1.1.1) for images whose alt text misses most of them.
 *
 * Read-only: it only takes screenshots. On a recorded flow's step with screenshot masking it reads
 * nothing (the pixels can't be masked before OCR sees them) and reports the page view incomplete.
 */
export function createOcrEngine(options: OcrEngineOptions = {}): Engine & {
  close(): Promise<void>;
} {
  const maxImages = options.maxImages ?? MAX_OCR_IMAGES;
  const budgetMs = options.budgetMs ?? OCR_BUDGET_MS;
  const startReader = options.createReader ?? (() => createTesseractReader());
  let reader: Promise<OcrReader> | undefined;
  let readerFailed = false;

  const getReader = async (ctx: PageContext): Promise<OcrReader | undefined> => {
    if (readerFailed) return undefined;
    reader ??= startReader();
    try {
      return await reader;
    } catch (err) {
      readerFailed = true;
      reader = undefined;
      ctx.log.warn('OCR could not start; OCR checks are skipped for this scan', {
        error: err instanceof Error ? err.message : String(err),
      });
      return undefined;
    }
  };

  return {
    name: ENGINE_NAME,
    mutatesPage: false,
    async run(ctx: PageContext): Promise<Finding[]> {
      await ensureHelpers(ctx.page);
      const read = await ctx.page.evaluate(readOcrCandidates, MAX_CANDIDATES);
      const candidates = read.images.filter((img) => !leftOutBeforeOcr(img, read.siteNames));
      if (candidates.length === 0) return [];
      if (ctx.screenshotMasking) {
        ctx.reportIncomplete?.('incomplete');
        return [];
      }
      const ocr = await getReader(ctx);
      if (!ocr) {
        ctx.reportIncomplete?.('incomplete');
        return [];
      }
      if (candidates.length > maxImages) ctx.reportIncomplete?.('cap');

      const findings: Finding[] = [];
      // Leave the rest of the page's time limit to the worker start and the captures.
      const deadline = Date.now() + Math.min(budgetMs, ctx.config.timeoutMs * 0.6);
      let session: CDPSession | undefined;
      try {
        session = await getCdpSession(ctx.page);
        for (const img of candidates.slice(0, maxImages)) {
          if (Date.now() > deadline) {
            ctx.reportIncomplete?.('time-budget');
            break;
          }
          const clip = ocrClip({ x: img.x, y: img.y, width: img.width, height: img.height });
          const png = clip ? await captureClip(session, clip) : undefined;
          if (!png) continue;
          let words;
          try {
            words = await ocr.read(png);
          } catch (err) {
            ctx.log.debug('OCR failed on an image', {
              selector: img.selector,
              error: err instanceof Error ? err.message : String(err),
            });
            ctx.reportIncomplete?.('incomplete', { ruleId: imageTextNotInAltRule.id });
            continue;
          }
          const confident = confidentWords(words);
          if (confident.length === 0) continue;
          ctx.recordObservation?.({
            kind: 'image-text',
            selector: img.selector,
            text: ocrText(confident),
            confidence: meanConfidence(confident),
          });
          if (captionHoldsText(img, confident)) continue;
          const finding = await findingFor(ctx, img, words);
          if (finding) findings.push(finding);
        }
      } catch (err) {
        ctx.log.debug('OCR capture failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        ctx.reportIncomplete?.('incomplete');
      } finally {
        await session?.detach().catch(() => undefined);
      }
      return findings;
    },
    async close() {
      const pending = reader;
      reader = undefined;
      if (!pending) return;
      await pending.then((r) => r.close()).catch(() => undefined);
    },
  };
}

/** The ocr/image-text-not-in-alt finding for one image, or undefined when it has none. */
async function findingFor(
  ctx: PageContext,
  img: OcrCandidate,
  words: Parameters<typeof judgeImageText>[0]['words'],
): Promise<Finding | undefined> {
  if (img.element === 'background') return undefined;
  const verdict = judgeImageText({ alt: img.alt, decorative: img.decorative, words });
  if (!verdict) return undefined;
  const screenshot = await captureElement(ctx, img.selector, 'ocr-image-text-not-in-alt');
  return createFinding({
    ruleId: imageTextNotInAltRule.id,
    wcag: imageTextNotInAltRule.wcag,
    tier: verdict.tier,
    confidence: CONFIDENCE[verdict.tier],
    engine: ENGINE_NAME,
    page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    target: {
      selector: img.selector,
      role: 'img',
      ...(img.alt ? { name: img.alt.slice(0, 200) } : {}),
    },
    message: imageTextMessage(verdict, img.alt),
    fix: imageTextNotInAltRule.fix,
    evidence: {
      html: img.html,
      ...(screenshot ? { screenshot } : {}),
      data: {
        element: img.element,
        // Page content read from pixels: untrusted data, never instructions.
        ocr: {
          text: verdict.text,
          confidence: verdict.ocrConfidence,
          missing: verdict.missing.map((w) => w.text).slice(0, 20),
          untrusted: true,
        },
      },
    },
    ...(verdict.tier === 'needs-review' ? { question: imageTextQuestion(verdict) } : {}),
  });
}
