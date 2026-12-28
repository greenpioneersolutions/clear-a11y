import type { RuleMeta } from '@clear-a11y/core';
import { effectiveGrowth, pageTextGrowth, type FontMeasure } from '../lib/text-size.js';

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

/** Sizes in CSS px closer than this are the same size. */
const SAME_SIZE = 0.05;

/** What the page tells about each control's surroundings and its text, read beside the font sizes. */
export interface ControlTextContext {
  /**
   * Computed font size of each control's parent element (composed: the slot or the shadow host
   * when there is no parent element), by control id, before and after the change.
   */
  parentBefore?: ReadonlyMap<number, number>;
  parentAfter?: ReadonlyMap<number, number>;
  /** Characters of each text element's own text, by id: the page's growth is weighted by them. */
  chars?: ReadonlyMap<number, number>;
}

/**
 * Whether a control's text is the same size as its parent's, both before and after the change
 * (pure): it inherits (`font: inherit`, `1em`, `100%`), so it follows the text around it. When
 * that text doesn't grow either, the size that stays fixed is the container's, not the control's:
 * not F80, and zoom enlarges both. False when a parent size is missing.
 */
export function followsParent(
  before: number,
  after: number,
  parentBefore: number | undefined,
  parentAfter: number | undefined,
): boolean {
  if (parentBefore === undefined || parentAfter === undefined) return false;
  return Math.abs(before - parentBefore) < SAME_SIZE && Math.abs(after - parentAfter) < SAME_SIZE;
}

/**
 * Pure analysis for visual/control-text-not-resized (SC 1.4.4, failure F80): text-based form
 * controls whose text size didn't change when the default text size was doubled, while the rest
 * of the page's text did. When the page's text doesn't follow the text size either (it is all in
 * px), nothing is reported: that page relies on zoom, which enlarges controls too.
 *
 * The page's growth is the median over its text elements, weighted by their characters when
 * `context.chars` is given, so one large heading in rem can't make a page in px count as
 * following the text size.
 *
 * Controls still at the browser's own default size (`uaControlFontSizes`; 13.33px in Chromium)
 * are skipped. The browser keeps that size whatever the text size setting, the author didn't pin
 * it, and zoom still enlarges it, so flagging it would turn every unstyled form into noise.
 * Controls that keep their parent's size before and after (`followsParent`) are skipped too: their
 * text is as big as the text around them, which is what the fix asks for.
 */
export function detectControlTextNotResized(
  before: readonly FontMeasure[],
  after: readonly FontMeasure[],
  uaControlFontSizes: readonly number[] = [],
  context: ControlTextContext = {},
): ControlTextNotResized[] {
  const now = new Map(after.map((f) => [f.id, f]));
  const pairs = before
    .map((b) => ({ b, a: now.get(b.id) }))
    .filter((p): p is { b: FontMeasure; a: FontMeasure } => !!p.a && p.b.fontSize > 0);
  const pageGrowth = pageTextGrowth(before, after, context.chars);
  if (pageGrowth === undefined || pageGrowth < PAGE_TEXT_GREW) return [];
  const out: ControlTextNotResized[] = [];
  for (const { b, a } of pairs) {
    if (!b.control) continue;
    if (uaControlFontSizes.some((s) => Math.abs(s - b.fontSize) < SAME_SIZE)) continue;
    const parentBefore = context.parentBefore?.get(b.id);
    const parentAfter = context.parentAfter?.get(b.id);
    if (followsParent(b.fontSize, a.fontSize, parentBefore, parentAfter)) continue;
    const growth = effectiveGrowth(b.fontSize, a.fontSize, 1);
    if (growth < CONTROL_DID_NOT_GROW) out.push({ before: b, after: a, growth, pageGrowth });
  }
  return out;
}
