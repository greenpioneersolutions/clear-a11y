import type { Tier } from '@clear-a11y/core';

/**
 * Measured overflow of an element that clips its content (`overflow: hidden | clip`), collected in
 * the page before and after a change such as text spacing or text resize.
 */
export interface ClipMeasure {
  /** Stable per-page element id (from the in-page probe). */
  id: number;
  selector: string;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  /** `text-overflow: ellipsis` is in effect on this element. */
  ellipsis?: boolean;
  /** Computed `white-space` (or `text-wrap-mode`) is `nowrap`: the text stays on one line. */
  nowrap?: boolean;
  /** Used line height in px; absent when it is `normal` (font-dependent, not measurable here). */
  lineHeight?: number;
  /** Height of the element's border box in px. */
  boxHeight?: number;
}

/** Pixels of content hidden by the clipping box, per axis (0 when nothing is cut off). */
export function hiddenOverflow(m: ClipMeasure, tolerance = 1): { x: number; y: number } {
  const x = m.scrollWidth - m.clientWidth;
  const y = m.scrollHeight - m.clientHeight;
  return { x: x > tolerance ? x : 0, y: y > tolerance ? y : 0 };
}

export interface NewClip {
  /**
   * The baseline measure. When the element only started clipping after the change (see
   * `NewClipOptions.renderedBefore`), this stands for "nothing hidden": its scroll size equals its
   * client size, both taken from `after`, and `startedClipping` is true.
   */
  before: ClipMeasure;
  after: ClipMeasure;
  /** Extra content hidden after the change, in px. */
  extra: { x: number; y: number };
  /**
   * The element didn't clip at all before the change (no `overflow: hidden | clip` then), for
   * example because the fixed height and `overflow: hidden` come from a media query that only
   * matches the narrower layout.
   */
  startedClipping?: true;
}

export interface NewClipOptions {
  /** Growth must exceed this many px (sub-pixel and rounding noise stays below it). Default 2. */
  minExtra?: number;
  /**
   * Ids of the elements that were rendered with visible text before the change (the probe's
   * `renderedTextIds()` at the baseline). An element that clips after the change but had no
   * clipping measure before is compared with "nothing hidden" when its id is here: it was on
   * screen and didn't clip. Without this set, such elements are ignored.
   */
  renderedBefore?: ReadonlySet<number>;
}

/**
 * Elements that hide more content after a change than before it. Text that was already cut off
 * and is cut off even more also counts: the change made content disappear. An element that only
 * clips after the change counts when `renderedBefore` says it was on screen before (it started
 * clipping); other elements that only exist on one side are ignored (the page created or
 * re-rendered them, so there is nothing to compare).
 *
 * Pure and change-agnostic: text resize (1.4.4), text spacing (1.4.12) and reflow (1.4.10) all
 * compare a baseline with a changed layout the same way.
 */
export function newlyClipped(
  before: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  options: NewClipOptions | number = {},
): NewClip[] {
  // A number is the old `minExtra` argument, kept so existing callers keep working.
  const { minExtra = 2, renderedBefore } =
    typeof options === 'number' ? { minExtra: options } : options;
  const base = new Map(before.map((m) => [m.id, m]));
  const out: NewClip[] = [];
  for (const a of after) {
    const known = base.get(a.id);
    const started = !known && renderedBefore?.has(a.id) === true;
    if (!known && !started) continue;
    const b = known ?? notClipping(a);
    const hb = hiddenOverflow(b);
    const ha = hiddenOverflow(a);
    const extra = { x: Math.max(0, ha.x - hb.x), y: Math.max(0, ha.y - hb.y) };
    if (extra.x > minExtra || extra.y > minExtra)
      out.push({
        before: b,
        after: a,
        extra,
        ...(started ? { startedClipping: true as const } : {}),
      });
  }
  return out;
}

/** A baseline that hides nothing, for an element that didn't clip before the change. */
function notClipping(after: ClipMeasure): ClipMeasure {
  return {
    id: after.id,
    selector: after.selector,
    clientWidth: after.clientWidth,
    clientHeight: after.clientHeight,
    scrollWidth: after.clientWidth,
    scrollHeight: after.clientHeight,
  };
}

export interface CleanTruncationOptions {
  /**
   * The one-line exception also needs that line to fit in the box. Text spacing makes the line
   * itself taller (line height 1.5), so a box one line tall can cut through the glyphs of its only
   * line; that is not a clean edge. Zoom and text resize grow the line and its em-sized box
   * together, so they keep the plain ACT 59br37 test.
   */
  wholeLine?: boolean;
}

/**
 * Clipping that cuts text at a clean edge, per the exceptions in W3C ACT rule 59br37 ("Zoomed text
 * node is not clipped with CSS overflow"): horizontal clipping of a single `nowrap` line that ends
 * in an ellipsis, and vertical clipping by a box no taller than one line. Whether that loses
 * content depends on whether the full text is available another way, which the page's CSS can't
 * tell us. Every axis that hides more content must be clean.
 */
export function isCleanTruncation(c: NewClip, options: CleanTruncationOptions = {}): boolean {
  const { after, extra } = c;
  const xClean = extra.x === 0 || (after.nowrap === true && after.ellipsis === true);
  const yClean =
    extra.y === 0 ||
    (after.lineHeight !== undefined &&
      after.boxHeight !== undefined &&
      after.lineHeight >= after.boxHeight - 0.5 &&
      // clientHeight is rounded to whole px.
      (!options.wholeLine || after.lineHeight <= after.clientHeight + 1));
  return xClean && yClean;
}

/** A newly clipped box with the tier it gets: see `classifyNewClips`. */
export type ClassifiedClip = NewClip & { tier: Tier; truncated: boolean };

export interface ClassifyOptions extends Pick<NewClipOptions, 'renderedBefore'> {
  /** Tier for text cut off mid-line (not at a clean edge). */
  cutTier: Tier;
  /** See `CleanTruncationOptions.wholeLine`. */
  wholeLine?: boolean;
}

/**
 * The clipping decision shared by text resize (1.4.4), reflow (1.4.10) and text spacing (1.4.12):
 * boxes that hide more text after the change (`newlyClipped`, including boxes that only start
 * clipping when `renderedBefore` is given), where text truncated at a clean edge
 * (`isCleanTruncation`) is `needs-review`, because it only loses content when the full text isn't
 * available another way, and text cut off mid-line gets `cutTier`.
 */
export function classifyNewClips(
  before: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  options: ClassifyOptions,
): ClassifiedClip[] {
  const { cutTier, wholeLine, renderedBefore } = options;
  return newlyClipped(before, after, renderedBefore ? { renderedBefore } : {}).map((c) => {
    const truncated = isCleanTruncation(c, { wholeLine });
    return { ...c, tier: truncated ? 'needs-review' : cutTier, truncated };
  });
}
