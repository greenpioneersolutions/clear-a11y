import { contrastRatio, NON_TEXT_CONTRAST_THRESHOLD, type Rgba } from './color.js';
import type { Box } from './geometry.js';
import { percentile, pixelAt, type RgbaImage } from './pixels.js';

/**
 * Pure pixel analysis for `visual/state-indicator-contrast` (#194 item 2b): two same-size shots
 * of the same area, one with an ARIA widget in its "on" state (selected, checked, pressed,
 * current) and one in its "off" state. No browser I/O here.
 */
export interface StateIndicatorMeasure {
  /** Pixels whose color differs between the two shots (beyond encoder noise). */
  changed: number;
  /** Changed pixels whose two colors have at least 3:1 contrast with each other. */
  strong: number;
  /** Largest contrast between a pixel's two colors (1 when nothing changed). */
  maxChange: number;
  /**
   * 90th percentile contrast, in the "on" shot, of the changed pixels against `adjacent`: how far
   * the indicator stands out from the colors right next to it. 1 when nothing changed.
   */
  adjacentRatio: number;
  /** The most common color among the unchanged pixels next to the change (undefined: none). */
  adjacent?: Rgba;
  /** The most common color of the changed pixels in the "on" shot (undefined: nothing changed). */
  indicator?: Rgba;
  /** Share of the changed pixels ("on" shot) taken by their three most common colors (0..1). */
  solidShare: number;
  /**
   * The change covers the widget's surface edge to edge (`isFill`): its background color changed,
   * rather than a mark (an underline, a thumb, a dot) appearing or moving on it.
   */
  fill: boolean;
}

/** Per-channel difference at or below which two pixels count as the same (PNG and AA noise). */
export const CHANGE_THRESHOLD = 8;
/** How far from the change (px, in any direction) a pixel counts as next to it. */
export const ADJACENT_DISTANCE = 3;
/** How far inside the widget's edges (px) `isFill` looks for the change. */
export const FILL_INSET = 3;
/** Share of such a line that must have changed for its side to count as filled. */
export const FILL_SIDE_SHARE = 0.6;

const channelGap = (a: Rgba, b: Rgba): number =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

/** A color packed to 24 bits, with each channel cut to `bits` bits (8: exact). */
const pack = (c: Rgba, bits = 8): number => {
  const s = 8 - bits;
  return ((c.r >> s) << 16) | ((c.g >> s) << 8) | (c.b >> s);
};
const unpack = (n: number): Rgba => ({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 });

/** The key seen most often (the first one on a tie); undefined for an empty map. */
function mostCommon(counts: Map<number, number>): number | undefined {
  let best: number | undefined;
  let most = 0;
  for (const [k, n] of counts)
    if (n > most) {
      best = k;
      most = n;
    }
  return best;
}

/**
 * Pure: true when at least one pixel within `chebyshev` of (x, y), in any direction, is set in
 * `mask`. `mask` is row-major, `width` x `height`.
 */
function nearSet(
  mask: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  chebyshev: number,
): boolean {
  const x0 = Math.max(0, x - chebyshev);
  const x1 = Math.min(width - 1, x + chebyshev);
  const y0 = Math.max(0, y - chebyshev);
  const y1 = Math.min(height - 1, y + chebyshev);
  for (let yy = y0; yy <= y1; yy++)
    for (let xx = x0; xx <= x1; xx++) if (mask[yy * width + xx]) return true;
  return false;
}

/**
 * Pure: true when the changed pixels (`mask`, row-major, `width` wide) run along at least three of
 * the four lines `FILL_INSET` px inside the widget's `box` (image coordinates), each for at least
 * `FILL_SIDE_SHARE` of its length. A new background color does; an underline (one side at most), a
 * thumb moving inside its track or a dot appearing in a box don't. False for a box too small to
 * have such lines.
 */
export function isFill(mask: Uint8Array, width: number, height: number, box: Box): boolean {
  const x0 = Math.max(0, Math.round(box.x));
  const y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(width - 1, Math.round(box.x + box.width) - 1);
  const y1 = Math.min(height - 1, Math.round(box.y + box.height) - 1);
  if (x1 - x0 < 2 * FILL_INSET + 2 || y1 - y0 < 2 * FILL_INSET + 2) return false;
  const share = (points: Array<[number, number]>) =>
    points.filter(([x, y]) => mask[y * width + x]).length / points.length;
  const row = (y: number) => {
    const pts: Array<[number, number]> = [];
    for (let x = x0 + FILL_INSET; x <= x1 - FILL_INSET; x++) pts.push([x, y]);
    return pts;
  };
  const column = (x: number) => {
    const pts: Array<[number, number]> = [];
    for (let y = y0 + FILL_INSET; y <= y1 - FILL_INSET; y++) pts.push([x, y]);
    return pts;
  };
  const sides = [
    row(y0 + FILL_INSET),
    row(y1 - FILL_INSET),
    column(x0 + FILL_INSET),
    column(x1 - FILL_INSET),
  ];
  return sides.filter((pts) => share(pts) >= FILL_SIDE_SHARE).length >= 3;
}

/**
 * Pure: compares the widget's "on" and "off" shots pixel by pixel. Each changed pixel is rated by
 * the contrast between its two colors (the "change of contrast" engine-keyboard uses for focus
 * indicators). The changed part is also measured, in the "on" shot, against the most common
 * unchanged color within `ADJACENT_DISTANCE` px of it: the track around a moved thumb, the page
 * around a new underline. `box` is the widget's border box in the shots, for `fill`. Shots of
 * different sizes compare as nothing changed.
 */
export function measureStateIndicator(
  on: RgbaImage,
  off: RgbaImage,
  box: Box = { x: 0, y: 0, width: on.width, height: on.height },
): StateIndicatorMeasure {
  const empty: StateIndicatorMeasure = {
    changed: 0,
    strong: 0,
    maxChange: 1,
    adjacentRatio: 1,
    solidShare: 1,
    fill: false,
  };
  if (on.width !== off.width || on.height !== off.height) return empty;
  const { width, height } = on;
  const mask = new Uint8Array(width * height);
  const out = { ...empty };
  const shades = new Map<number, number>();
  const exact = new Map<number, number>();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = pixelAt(on, x, y);
      const b = pixelAt(off, x, y);
      if (channelGap(a, b) <= CHANGE_THRESHOLD) continue;
      mask[y * width + x] = 1;
      out.changed++;
      const ratio = contrastRatio(a, b);
      if (ratio >= NON_TEXT_CONTRAST_THRESHOLD) out.strong++;
      if (ratio > out.maxChange) out.maxChange = ratio;
      const shade = pack(a, 4);
      shades.set(shade, (shades.get(shade) ?? 0) + 1);
      const key = pack(a);
      exact.set(key, (exact.get(key) ?? 0) + 1);
    }
  if (!out.changed) return empty;
  out.fill = isFill(mask, width, height, box);
  const top = [...shades.values()].sort((p, q) => q - p).slice(0, 3);
  out.solidShare = top.reduce((s, n) => s + n, 0) / out.changed;

  // The colors right next to the change, unchanged in both shots.
  const around = new Map<number, number>();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) continue;
      if (!nearSet(mask, width, height, x, y, ADJACENT_DISTANCE)) continue;
      const key = pack(pixelAt(on, x, y));
      around.set(key, (around.get(key) ?? 0) + 1);
    }
  const adjacentKey = mostCommon(around);
  if (adjacentKey === undefined) {
    // The change fills the whole shot: nothing to compare it with, so it can't be judged faint.
    const indicator = mostCommon(exact);
    if (indicator !== undefined) out.indicator = unpack(indicator);
    out.adjacentRatio = Infinity;
    return out;
  }
  const adjacent = unpack(adjacentKey);
  out.adjacent = adjacent;
  // The indicator's color: the most common changed color that isn't the color next to it (a
  // moved thumb leaves the track's color where it was).
  const marks = new Map(
    [...exact].filter(([k]) => channelGap(unpack(k), adjacent) > CHANGE_THRESHOLD),
  );
  const indicator = mostCommon(marks.size ? marks : exact);
  if (indicator !== undefined) out.indicator = unpack(indicator);
  const ratios: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    ratios.push(contrastRatio(pixelAt(on, i % width, Math.floor(i / width)), adjacent));
  }
  out.adjacentRatio = percentile(ratios, 90);
  return out;
}

/**
 * Pure: true when two shots of the same area are the same, up to `tolerance` pixels that differ
 * by more than `CHANGE_THRESHOLD` per channel. Used to see that a widget is not animating and
 * that it was put back exactly as it was.
 */
export function sameShot(a: RgbaImage, b: RgbaImage, tolerance = 2): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  let differ = 0;
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      if (channelGap(pixelAt(a, x, y), pixelAt(b, x, y)) <= CHANGE_THRESHOLD) continue;
      if (++differ > tolerance) return false;
    }
  return true;
}
