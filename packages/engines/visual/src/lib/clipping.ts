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
  before: ClipMeasure;
  after: ClipMeasure;
  /** Extra content hidden after the change, in px. */
  extra: { x: number; y: number };
}

/**
 * Elements that hide more content after a change than before it. Text that was already cut off
 * and is cut off even more also counts: the change made content disappear. Elements that only
 * exist on one side are ignored (the page re-rendered them; we can't compare).
 */
export function newlyClipped(
  before: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  /** Growth must exceed this many px (sub-pixel and rounding noise stays below it). */
  minExtra = 2,
): NewClip[] {
  const base = new Map(before.map((m) => [m.id, m]));
  const out: NewClip[] = [];
  for (const a of after) {
    const b = base.get(a.id);
    if (!b) continue;
    const hb = hiddenOverflow(b);
    const ha = hiddenOverflow(a);
    const extra = { x: Math.max(0, ha.x - hb.x), y: Math.max(0, ha.y - hb.y) };
    if (extra.x > minExtra || extra.y > minExtra) out.push({ before: b, after: a, extra });
  }
  return out;
}

/**
 * Clipping that cuts text at a clean edge, per the exceptions in W3C ACT rule 59br37 ("Zoomed text
 * node is not clipped with CSS overflow"): horizontal clipping of a single `nowrap` line that ends
 * in an ellipsis, and vertical clipping by a box no taller than one line. Whether that loses
 * content depends on whether the full text is available another way, which the page's CSS can't
 * tell us. Every axis that hides more content must be clean.
 */
export function isCleanTruncation(c: NewClip): boolean {
  const { after, extra } = c;
  const xClean = extra.x === 0 || (after.nowrap === true && after.ellipsis === true);
  const yClean =
    extra.y === 0 ||
    (after.lineHeight !== undefined &&
      after.boxHeight !== undefined &&
      after.lineHeight >= after.boxHeight - 0.5);
  return xClean && yClean;
}
