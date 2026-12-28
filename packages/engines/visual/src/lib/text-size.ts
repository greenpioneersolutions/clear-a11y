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
 * Median of values that each count `weight` times (pure): the value at which half the total
 * weight is reached, or the mean of the two values either side of an exact half. With equal
 * weights it is `median`. Items with no weight are left out; undefined when none are left.
 */
export function weightedMedian(
  items: readonly { value: number; weight: number }[],
): number | undefined {
  const sorted = items.filter((i) => i.weight > 0).sort((a, b) => a.value - b.value);
  const half = sorted.reduce((sum, i) => sum + i.weight, 0) / 2;
  let reached = 0;
  for (const [n, item] of sorted.entries()) {
    reached += item.weight;
    if (reached > half) return item.value;
    if (reached === half) return (item.value + (sorted[n + 1]?.value ?? item.value)) / 2;
  }
  return undefined;
}

/**
 * Median growth of the page's own text (not form controls) between two measures of the same
 * elements in the same layout, such as before and after the browser's default text size is
 * doubled (pure). Undefined when no element was measured both times.
 *
 * With `chars` (characters of each element's own text, by id), each element counts once per
 * character, so the growth is that of most of the page's text, not of most of its elements: a few
 * short headings or menu items in rem can't outvote paragraphs in px. Elements missing from
 * `chars` count as one character.
 */
export function pageTextGrowth(
  before: readonly FontMeasure[],
  after: readonly FontMeasure[],
  chars?: ReadonlyMap<number, number>,
): number | undefined {
  const now = new Map(after.map((f) => [f.id, f]));
  const growth: { value: number; weight: number }[] = [];
  for (const b of before) {
    const a = now.get(b.id);
    if (!a || b.control || !(b.fontSize > 0)) continue;
    const weight = chars ? Math.max(1, chars.get(b.id) ?? 1) : 1;
    growth.push({ value: effectiveGrowth(b.fontSize, a.fontSize, 1), weight });
  }
  return chars ? weightedMedian(growth) : median(growth.map((g) => g.value));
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
