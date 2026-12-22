import type { RgbaImage } from './png.js';

export type Rgb = readonly [number, number, number];

/** WCAG relative luminance of an sRGB color (0..255 channels). */
export function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two colors, 1..21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const pixel = (img: RgbaImage, i: number): Rgb => [
  img.data[i * 4] as number,
  img.data[i * 4 + 1] as number,
  img.data[i * 4 + 2] as number,
];

export interface DiffStats {
  total: number;
  /** Pixels whose largest channel difference exceeds the noise threshold. */
  changed: number;
  ratio: number;
  /** Bounding box of the changed pixels, or null when nothing changed. */
  bbox: { x: number; y: number; width: number; height: number } | null;
}

function assertSameSize(a: RgbaImage, b: RgbaImage) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`image sizes differ: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
}

const changedAt = (a: RgbaImage, b: RgbaImage, i: number, threshold: number) => {
  const o = i * 4;
  return (
    Math.max(
      Math.abs((a.data[o] as number) - (b.data[o] as number)),
      Math.abs((a.data[o + 1] as number) - (b.data[o + 1] as number)),
      Math.abs((a.data[o + 2] as number) - (b.data[o + 2] as number)),
    ) > threshold
  );
};

/** Counts pixels that differ between two same-size images (ignoring tiny encoder noise). */
export function diffStats(a: RgbaImage, b: RgbaImage, threshold = 8): DiffStats {
  assertSameSize(a, b);
  const total = a.width * a.height;
  let changed = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let i = 0; i < total; i++) {
    if (!changedAt(a, b, i, threshold)) continue;
    changed++;
    const x = i % a.width;
    const y = Math.floor(i / a.width);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return {
    total,
    changed,
    ratio: total === 0 ? 0 : changed / total,
    bbox: changed ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
  };
}

export interface FocusChange extends DiffStats {
  /** Changed pixels whose focused color has at least 3:1 contrast with the unfocused color. */
  strong: number;
  /** Largest contrast between a pixel's unfocused and focused color. */
  maxContrast: number;
}

/**
 * Compares the unfocused and focused crops of the same area. A focus indicator is the set of
 * changed pixels; each one is rated by the contrast between its before and after colors
 * (the WCAG 2.4.13 / 1.4.11 "change of contrast" idea).
 */
export function focusChange(unfocused: RgbaImage, focused: RgbaImage, threshold = 8): FocusChange {
  const stats = diffStats(unfocused, focused, threshold);
  let strong = 0;
  let maxContrast = 1;
  if (stats.changed) {
    for (let i = 0; i < stats.total; i++) {
      if (!changedAt(unfocused, focused, i, threshold)) continue;
      const c = contrastRatio(pixel(unfocused, i), pixel(focused, i));
      if (c >= 3) strong++;
      if (c > maxContrast) maxContrast = c;
    }
  }
  return { ...stats, strong, maxContrast: Math.round(maxContrast * 100) / 100 };
}

/** Largest before/after contrast among changed pixels (1 when nothing changed). */
export function maxContrastChange(a: RgbaImage, b: RgbaImage): number {
  return focusChange(a, b).maxContrast;
}

const sameColor = (a: RgbaImage, i: number, b: RgbaImage, j: number, threshold: number) => {
  const o = i * 4;
  const p = j * 4;
  return (
    Math.abs((a.data[o] as number) - (b.data[p] as number)) <= threshold &&
    Math.abs((a.data[o + 1] as number) - (b.data[p + 1] as number)) <= threshold &&
    Math.abs((a.data[o + 2] as number) - (b.data[p + 2] as number)) <= threshold
  );
};

/** True when pixel `i` of `a` has the same color as some pixel of `b` within `radius` px of it. */
function foundNearby(a: RgbaImage, b: RgbaImage, i: number, radius: number, threshold: number) {
  const x = i % a.width;
  const y = Math.floor(i / a.width);
  for (let dy = -radius; dy <= radius; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= b.height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      if (nx < 0 || nx >= b.width) continue;
      if (sameColor(a, i, b, ny * b.width + nx, threshold)) return true;
    }
  }
  return false;
}

/** The most common color of an image (its background, for a crop around one control). */
function dominantColor(img: RgbaImage): number {
  const counts = new Map<number, number>();
  let best = 0;
  let bestCount = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    const key =
      ((img.data[o] as number) << 16) |
      ((img.data[o + 1] as number) << 8) |
      (img.data[o + 2] as number);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > bestCount) {
      best = key;
      bestCount = n;
    }
  }
  return best;
}

/** Pixels that differ from the background color `bg` by more than `threshold` in some channel. */
function inkCount(img: RgbaImage, bg: number, threshold: number): number {
  const r = (bg >> 16) & 0xff;
  const g = (bg >> 8) & 0xff;
  const b = bg & 0xff;
  let ink = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (
      Math.abs((img.data[o] as number) - r) > threshold ||
      Math.abs((img.data[o + 1] as number) - g) > threshold ||
      Math.abs((img.data[o + 2] as number) - b) > threshold
    ) {
      ink++;
    }
  }
  return ink;
}

export interface ShiftOptions {
  /** Farthest a pixel may have moved, in px, in each direction (default 2). */
  maxShift?: number;
  /** Largest channel difference still counted as the same color (default 8, as `diffStats`). */
  threshold?: number;
}

/**
 * True when the only change between the unfocused and focused crops is content moving by a
 * pixel or two, with nothing drawn that wasn't there before. That is what a focus style that
 * only swaps a 2 px border for a 1 px border plus a 1 px outline of the same color looks like
 * (GDS "Focus not visible"): the box looks the same, but the text inside moves, so a plain
 * pixel diff counts the moved text as a visible change.
 *
 * Three things must hold, each allowing for a little anti-aliasing noise:
 * - every changed pixel's focused color is found within `maxShift` px in the unfocused crop
 *   (nothing new appeared: no ring, underline or new color);
 * - every changed pixel's unfocused color is found within `maxShift` px in the focused crop
 *   (nothing went away, such as a background that changed color);
 * - the number of pixels that differ from the background is about the same in both crops (a
 *   ring the same color as the border next to it is new ink, even though its color is nearby).
 *
 * False when nothing changed at all: that is no indicator, not a shift.
 */
export function isOnlyShift(
  unfocused: RgbaImage,
  focused: RgbaImage,
  { maxShift = 2, threshold = 8 }: ShiftOptions = {},
): boolean {
  assertSameSize(unfocused, focused);
  const total = unfocused.width * unfocused.height;
  let changed = 0;
  let appeared = 0;
  let vanished = 0;
  for (let i = 0; i < total; i++) {
    if (!changedAt(unfocused, focused, i, threshold)) continue;
    changed++;
    if (!foundNearby(focused, unfocused, i, maxShift, threshold)) appeared++;
    if (!foundNearby(unfocused, focused, i, maxShift, threshold)) vanished++;
  }
  if (changed === 0) return false;
  const noise = Math.max(4, Math.ceil(changed * 0.05));
  if (appeared > noise || vanished > noise) return false;
  const bg = dominantColor(unfocused);
  const inkDelta = Math.abs(inkCount(focused, bg, threshold) - inkCount(unfocused, bg, threshold));
  return inkDelta <= Math.max(4, Math.ceil(changed * 0.1));
}

/** A box in image pixels (the focused element's border box, inside a crop). */
export interface PixelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RingContrast {
  /** Pixels that changed between the unfocused and focused crops: the focus indicator. */
  changed: number;
  /**
   * Changed pixels whose focused color has at least 3:1 contrast with the fill inside the element
   * or the background outside it (either is enough: Understanding 1.4.11, "Relationship with
   * Focus Visible").
   */
  contrasting: number;
  /** The most common focused color among the changed pixels, or null when nothing changed. */
  ring: Rgb | null;
  /**
   * The most common unchanged color inside the element's box (its fill), or null when no color
   * covers at least a fifth of the box: the indicator covers the box, or the box holds a picture.
   */
  inside: Rgb | null;
  /** The same for the crop outside the element's box: the background the element sits on. */
  outside: Rgb | null;
  /** Contrast between `ring` and `inside`, rounded down to 2 decimals, or null. */
  insideRatio: number | null;
  /** Contrast between `ring` and `outside`, rounded down to 2 decimals, or null. */
  outsideRatio: number | null;
}

/** A fill must cover at least this share of its side (inside the box, or the rest of the crop). */
const MIN_FILL_SHARE = 0.2;

const colorKey = (img: RgbaImage, i: number): number =>
  ((img.data[i * 4] as number) << 16) |
  ((img.data[i * 4 + 1] as number) << 8) |
  (img.data[i * 4 + 2] as number);

const keyRgb = (k: number): Rgb => [(k >> 16) & 0xff, (k >> 8) & 0xff, k & 0xff];

const bump = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);

/** The most common key and its count, or null for an empty map. */
function mostCommon(m: Map<number, number>): { key: number; count: number } | null {
  let best: { key: number; count: number } | null = null;
  for (const [key, count] of m) if (!best || count > best.count) best = { key, count };
  return best;
}

const floor2 = (n: number) => Math.floor(n * 100) / 100;

/**
 * Measures the focus indicator against the colors next to it, the WCAG 1.4.11 test for focus
 * indicators: the pixels that changed on focus are the indicator; the fill inside the element's
 * box and the background outside it are its adjacent colors, read from the pixels that didn't
 * change. Unlike `focusChange`, this doesn't compare a pixel with its own unfocused color (1.4.11
 * "does not directly compare the focused and unfocused states"). `box` is the element's border box
 * in crop pixels. Text and other small marks never count as a fill: a fill must cover at least a
 * fifth of its side. Pure.
 */
export function ringContrast(
  unfocused: RgbaImage,
  focused: RgbaImage,
  box: PixelBox,
  threshold = 8,
): RingContrast {
  assertSameSize(unfocused, focused);
  const w = focused.width;
  const h = focused.height;
  const clampX = (v: number) => Math.min(w, Math.max(0, Math.round(v)));
  const clampY = (v: number) => Math.min(h, Math.max(0, Math.round(v)));
  const x0 = clampX(box.x);
  const y0 = clampY(box.y);
  const x1 = clampX(box.x + box.width);
  const y1 = clampY(box.y + box.height);
  const insideArea = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const outsideArea = w * h - insideArea;
  const ringCounts = new Map<number, number>();
  const insideCounts = new Map<number, number>();
  const outsideCounts = new Map<number, number>();
  const changedIdx: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (changedAt(unfocused, focused, i, threshold)) {
      changedIdx.push(i);
      bump(ringCounts, colorKey(focused, i));
      continue;
    }
    const x = i % w;
    const y = Math.floor(i / w);
    const inBox = x >= x0 && x < x1 && y >= y0 && y < y1;
    bump(inBox ? insideCounts : outsideCounts, colorKey(focused, i));
  }
  const fill = (m: Map<number, number>, area: number): Rgb | null => {
    const top = mostCommon(m);
    return top && area > 0 && top.count >= area * MIN_FILL_SHARE ? keyRgb(top.key) : null;
  };
  const inside = fill(insideCounts, insideArea);
  const outside = fill(outsideCounts, outsideArea);
  let contrasting = 0;
  for (const i of changedIdx) {
    const c = pixel(focused, i);
    if ((inside && contrastRatio(c, inside) >= 3) || (outside && contrastRatio(c, outside) >= 3)) {
      contrasting++;
    }
  }
  const topRing = mostCommon(ringCounts);
  const ring = topRing ? keyRgb(topRing.key) : null;
  return {
    changed: changedIdx.length,
    contrasting,
    ring,
    inside,
    outside,
    insideRatio: ring && inside ? floor2(contrastRatio(ring, inside)) : null,
    outsideRatio: ring && outside ? floor2(contrastRatio(ring, outside)) : null,
  };
}
