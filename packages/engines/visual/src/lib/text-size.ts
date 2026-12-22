/**
 * Computed text size of an element with its own visible text, or of a text-based form control,
 * collected in the page before and after a change such as zoom or a larger default text size.
 */
export interface FontMeasure {
  /** Stable per-page element id (from the in-page probe). */
  id: number;
  selector: string;
  /** Computed `font-size` in CSS px. */
  fontSize: number;
  /** A text-based form control: a text input, `select`, `textarea` or button. */
  control?: true;
  /** Id of the nearest measured composed ancestor, when there is one. */
  parent?: number;
}

/** One way of enlarging text, and the text sizes measured with it. */
export interface TextSizeSample {
  /**
   * `zoom`: browser zoom, simulated by laying the page out in a smaller CSS viewport.
   * `text-size`: the browser's default text size, raised (Chromium's font size setting).
   */
  method: 'zoom' | 'text-size';
  /**
   * How much one CSS px is enlarged on screen: the zoom factor for `zoom` (2 for half the
   * viewport width), 1 for `text-size` (CSS px stay the same size; the text's CSS size changes).
   */
  scale: number;
  /** The layout it was measured in, for evidence: "640x400", "1280x800". */
  layout: string;
  fonts: readonly FontMeasure[];
}

/** On-screen size after the change divided by the size before: 2 means the text doubled. */
export function effectiveGrowth(before: number, after: number, scale: number): number {
  return before > 0 ? (scale * after) / before : 0;
}

export function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Median growth of the page's own text (not form controls) between two measures of the same
 * elements in the same layout, such as before and after the browser's default text size is
 * doubled (pure). Undefined when no element was measured both times.
 */
export function pageTextGrowth(
  before: readonly FontMeasure[],
  after: readonly FontMeasure[],
): number | undefined {
  const now = new Map(after.map((f) => [f.id, f]));
  const growth: number[] = [];
  for (const b of before) {
    const a = now.get(b.id);
    if (!a || b.control || !(b.fontSize > 0)) continue;
    growth.push(effectiveGrowth(b.fontSize, a.fontSize, 1));
  }
  return median(growth);
}

/**
 * The line height to force when font sizes are forced to `factor` times their size (pure): the
 * used `line-height` (as `getComputedStyle` gives it) times `factor`, in px, or undefined when it
 * follows the font by itself (`normal`) or isn't a px length. A fixed line height (`font:
 * 12px/12px`) doesn't follow a forced font size, so doubled letters would sit on the old lines and
 * run into the next one. No browser enlarges text that way: zoom scales every length, and Firefox's
 * text-only zoom scales a fixed line height with the font.
 */
export function scaledLineHeight(lineHeight: string, factor: number): number | undefined {
  if (!lineHeight.endsWith('px')) return undefined;
  const px = Number(lineHeight.slice(0, -2));
  return Number.isFinite(px) && px > 0 ? px * factor : undefined;
}
