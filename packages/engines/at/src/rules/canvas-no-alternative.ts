import type { RuleMeta } from '@clear-a11y/core';
import { hasWords, wordsAllNearby } from '../lib/alt-words.js';

export const canvasNoAlternativeRule: RuleMeta = {
  id: 'at/canvas-no-alternative',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Canvas with drawn text and no text alternative',
  description:
    "A script drew words on a `<canvas>` (a chart's labels, a title, a score), but the canvas has no accessible name and no fallback content, and the words are not in the text around it. A canvas is a bitmap: screen readers can't read what is drawn on it, so their users miss the information. Rules scanners have nothing to check here: the markup is an empty `<canvas>`.",
  fix: 'Give the canvas a text alternative: `role="img"` with an `aria-label` that says what it shows, or fallback content between `<canvas>` and `</canvas>` (a sentence, or the data as a table). For a chart, also put the numbers in a table or text next to it. If the canvas is decoration, hide it with `aria-hidden="true"`.',
};

export interface CanvasInput {
  /** Accessible name: aria-labelledby, aria-label or title. */
  name: string;
  /** Text of the fallback content between `<canvas>` and `</canvas>`. */
  fallbackText: string;
  /** The fallback content holds elements (a table, links, controls). */
  hasFallbackElements: boolean;
  /** `aria-hidden="true"` (on it or an ancestor) or `role="none"`/`"presentation"`. */
  hidden: boolean;
  /** The strings the page drew with `fillText` and `strokeText`. */
  drawnText: string[];
  /** Visible text next to the canvas (its figure or parent, without the canvas). */
  nearbyText: string;
  /** Rendered size in CSS pixels. */
  width: number;
  height: number;
}

/** Smallest side of a canvas worth asking about, in CSS pixels. */
const MIN_CANVAS_SIDE = 24;
/** Most drawn strings kept as evidence. */
const MAX_TEXTS = 12;

/**
 * True for a canvas at least 24 px on each side with no accessible name, no fallback content and
 * nothing hiding it: what it drew is the only way to know what it shows.
 */
export function canvasUnlabelled(input: Omit<CanvasInput, 'drawnText'>): boolean {
  if (input.hidden || hasWords(input.name)) return false;
  if (hasWords(input.fallbackText) || input.hasFallbackElements) return false;
  return Math.min(input.width, input.height) >= MIN_CANVAS_SIDE;
}

/**
 * Pure analysis for at/canvas-no-alternative (ACT e88epe, failed example 5). Returns the words
 * drawn on a visible canvas with no name, no fallback and not hidden, when those words are not all
 * in the text next to it; null otherwise. A canvas that only drew shapes or pictures may be
 * decoration (the ACT example's star), so it is left to a person or the AI layer.
 */
export function detectCanvasNoAlternative(input: CanvasInput): string[] | null {
  if (!canvasUnlabelled(input)) return null;
  const texts = [
    ...new Set(input.drawnText.map((t) => t.replace(/\s+/g, ' ').trim()).filter(hasWords)),
  ];
  if (texts.length === 0) return null;
  if (wordsAllNearby(texts, input.nearbyText)) return null;
  return texts.slice(0, MAX_TEXTS);
}
