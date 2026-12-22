import type { Finding } from '@clear-a11y/core';
import {
  canvasNoAlternativeRule,
  canvasUnlabelled,
  detectCanvasNoAlternative,
} from '../rules/canvas-no-alternative.js';
import {
  detectCanvasImageOfText,
  IMAGE_OF_TEXT_QUESTION,
  imageOfTextRule,
} from '../rules/image-of-text.js';
import { atFinding, quote } from './findings.js';
import type { CanvasCandidate } from './hidden-alternatives.js';
import type { Prober } from './probes.js';

export interface CanvasTextRecorder {
  /** The distinct strings drawn on the canvas with `fillText` or `strokeText`, in order. */
  texts(canvas: Element): string[];
}

declare global {
  interface Window {
    __clearA11yCanvasText?: CanvasTextRecorder;
  }
}

/**
 * Canvas text recorder. Installed with `page.addInitScript` before the page's scripts run, it
 * wraps `CanvasRenderingContext2D.prototype.fillText` and `strokeText` and remembers, per canvas,
 * the strings drawn on it. A canvas is a bitmap: this is the only way to know it shows words.
 * The page's drawing is unchanged. It keeps at most 50 distinct strings per canvas (an animated
 * chart redraws the same labels each frame). Self-contained: runs in the page.
 */
export function installCanvasTextRecorder(): void {
  if (window.__clearA11yCanvasText) return;
  const drawn = new WeakMap<HTMLCanvasElement, string[]>();
  const proto = window.CanvasRenderingContext2D?.prototype;
  if (proto) {
    for (const method of ['fillText', 'strokeText'] as const) {
      const original = proto[method] as (
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) => void;
      Object.defineProperty(proto, method, {
        configurable: true,
        writable: true,
        value: function (this: CanvasRenderingContext2D, ...args: unknown[]) {
          try {
            const list = drawn.get(this.canvas) ?? [];
            const text = String(args[0] ?? '').slice(0, 200);
            if (list.length < 50 && text.trim() && !list.includes(text)) {
              list.push(text);
              drawn.set(this.canvas, list);
            }
          } catch {
            // Recording must never break the page's drawing.
          }
          return original.apply(this, args);
        },
      });
    }
  }
  Object.defineProperty(window, '__clearA11yCanvasText', {
    configurable: true,
    value: {
      texts: (el: Element) => (el instanceof HTMLCanvasElement ? [...(drawn.get(el) ?? [])] : []),
    } satisfies CanvasTextRecorder,
  });
}

/** Most findings per rule and page from canvases. */
const MAX_CANVAS_FINDINGS = 10;

/**
 * at/canvas-no-alternative and at/image-of-text: reloads the page with the canvas recorder
 * (installed by the prober) and reads what each visible canvas drew. It asks about canvases with
 * no alternative that drew words not in the text around them (1.1.1), and about canvases that
 * drew a phrase that could be real text (1.4.5). Charts often draw on the next animation frames,
 * so it waits up to half a second for the first words.
 */
export async function probeCanvasText(
  prober: Prober,
  canvases: readonly CanvasCandidate[],
): Promise<Finding[]> {
  if (canvases.length === 0 || prober.outOfTime()) return [];
  try {
    await prober.fresh(false);
  } catch {
    return [];
  }
  const drawn = await prober.page
    .evaluate(
      async (selectors: string[]) => {
        const read = () =>
          selectors.map((s) => {
            const el = window.__clearA11y?.query(s) ?? null;
            return el && window.__clearA11yCanvasText ? window.__clearA11yCanvasText.texts(el) : [];
          });
        let out = read();
        for (let i = 0; i < 5 && out.every((t) => t.length === 0); i++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          out = read();
        }
        return out;
      },
      canvases.map((c) => c.selector),
    )
    .catch(() => [] as string[][]);
  const findings: Finding[] = [];
  let unlabelled = 0;
  let pictures = 0;
  canvases.forEach((canvas, i) => {
    const phrases = detectCanvasImageOfText({ ...canvas, drawnText: drawn[i] ?? [] });
    if (phrases && pictures < MAX_CANVAS_FINDINGS) {
      pictures++;
      const said = phrases.map((t) => quote(t, 60)).join(', ');
      findings.push(
        atFinding(prober.ctx, imageOfTextRule, {
          selector: canvas.selector,
          confidence: 0.65,
          message: `The page drew ${said} on this ${canvas.width} × ${canvas.height} px canvas. Words drawn on a canvas are pixels: they can't be enlarged without blurring, recoloured, respaced, reflowed or translated, so people with low vision who change how text looks get none of it.`,
          question: `This canvas shows ${said}. ${IMAGE_OF_TEXT_QUESTION}`,
          evidence: {
            html: canvas.html,
            data: {
              signal: 'canvas-text',
              element: 'canvas',
              text: phrases.join(' '),
              drawnText: phrases,
              width: canvas.width,
              height: canvas.height,
            },
          },
        }),
      );
    }
    if (!canvasUnlabelled(canvas) || unlabelled >= MAX_CANVAS_FINDINGS) return;
    const texts = detectCanvasNoAlternative({ ...canvas, drawnText: drawn[i] ?? [] });
    if (!texts) return;
    unlabelled++;
    const words = texts.map((t) => quote(t, 60)).join(', ');
    findings.push(
      atFinding(prober.ctx, canvasNoAlternativeRule, {
        selector: canvas.selector,
        confidence: 0.65,
        message: `The page drew ${words} on this canvas, but the canvas has no accessible name and no fallback content, and those words aren't in the text around it. Screen readers can't read what is drawn on a canvas, so their users miss it.`,
        question: `This canvas shows ${words}. Does it give information that screen reader users can't get anywhere else on the page?`,
        evidence: {
          html: canvas.html,
          data: { drawnText: texts, width: canvas.width, height: canvas.height },
        },
      }),
    );
  });
  return findings;
}
