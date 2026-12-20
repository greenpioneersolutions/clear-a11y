import type { RuleMeta } from '@clear-a11y/core';
import { effectiveGrowth, median, type FontMeasure } from '../lib/text-size.js';

export const controlTextNotResizedRule: RuleMeta = {
  id: 'visual/control-text-not-resized',
  engine: 'engine-visual',
  wcag: ['1.4.4'],
  tier: 'likely',
  title: "Form control text that doesn't grow with the text size",
  description:
    "When people raise the browser's text size, the page's text grows but the text in this form control stays the same, because its size is fixed in px or pt (WCAG failure F80). People with low vision can read the labels but not what they type or choose.",
  fix: 'Let form controls follow the page text: set font: inherit (or font-size: 1rem or 100%) on input, select, textarea and button instead of a size in px or pt.',
};

/** The page's own text counts as resized when its median growth reaches this. */
export const PAGE_TEXT_GREW = 1.8;
/** A control whose text grows less than this didn't follow the text size. */
export const CONTROL_DID_NOT_GROW = 1.2;

export interface ControlTextNotResized {
  before: FontMeasure;
  after: FontMeasure;
  /** The control's own growth. */
  growth: number;
  /** Median growth of the page's other text. */
  pageGrowth: number;
}

/**
 * Pure analysis for visual/control-text-not-resized (SC 1.4.4, failure F80): text-based form
 * controls whose text size didn't change when the default text size was doubled, while the rest
 * of the page's text did. When the page's text doesn't follow the text size either (it is all in
 * px), nothing is reported: that page relies on zoom, which enlarges controls too.
 *
 * Controls still at the browser's own default size (`uaControlFontSizes`; 13.33px in Chromium)
 * are skipped. The browser keeps that size whatever the text size setting, the author didn't pin
 * it, and zoom still enlarges it, so flagging it would turn every unstyled form into noise.
 */
export function detectControlTextNotResized(
  before: readonly FontMeasure[],
  after: readonly FontMeasure[],
  uaControlFontSizes: readonly number[] = [],
): ControlTextNotResized[] {
  const now = new Map(after.map((f) => [f.id, f]));
  const pairs = before
    .map((b) => ({ b, a: now.get(b.id) }))
    .filter((p): p is { b: FontMeasure; a: FontMeasure } => !!p.a && p.b.fontSize > 0);
  const pageGrowth = median(
    pairs.filter((p) => !p.b.control).map((p) => effectiveGrowth(p.b.fontSize, p.a.fontSize, 1)),
  );
  if (pageGrowth === undefined || pageGrowth < PAGE_TEXT_GREW) return [];
  const out: ControlTextNotResized[] = [];
  for (const { b, a } of pairs) {
    if (!b.control) continue;
    if (uaControlFontSizes.some((s) => Math.abs(s - b.fontSize) < 0.05)) continue;
    const growth = effectiveGrowth(b.fontSize, a.fontSize, 1);
    if (growth < CONTROL_DID_NOT_GROW) out.push({ before: b, after: a, growth, pageGrowth });
  }
  return out;
}
