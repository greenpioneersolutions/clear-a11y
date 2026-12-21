import type { RgbaImage } from './png.js';

/** One colour a canvas paints a lot of, and how many pixels it covers (with its close shades). */
export interface DominantColor {
  /** The most common exact colour of the group, as `rgb(r, g, b)`. */
  color: string;
  pixels: number;
}

/** Pixels whose channels are less than this far apart are grey, white or black: text and axes. */
const MIN_CHROMA = 40;
/** Shades this close (each channel) count as one colour: anti-aliasing and compression noise. */
const MERGE = 32;
/** A colour must cover this share of the canvas, and at least `MIN_PIXELS`, to be a series. */
const MIN_SHARE = 0.002;
const MIN_PIXELS = 30;
/** Exact colours with fewer pixels than this are anti-aliasing: they never start a group. */
const MIN_SEED = 3;
/** Most groups tracked; a canvas with more colours than this is a picture or a heat map. */
const MAX_GROUPS = 64;

interface Group {
  r: number;
  g: number;
  b: number;
  pixels: number;
}

/** Shades within this of a mix of a colour and the background are that colour's soft edge. */
const BLEND_DISTANCE = 20;

/**
 * Pure: `c` is a mix of `a` and the background `bg` (the soft edge of an anti-aliased line in
 * colour `a`), within `BLEND_DISTANCE` per channel of the straight line between the two.
 */
function isBlend(c: Group, a: Group, bg: Group): boolean {
  const d = [a.r - bg.r, a.g - bg.g, a.b - bg.b];
  const v = [c.r - bg.r, c.g - bg.g, c.b - bg.b];
  const len = d[0]! * d[0]! + d[1]! * d[1]! + d[2]! * d[2]!;
  if (len === 0) return false;
  const t = (v[0]! * d[0]! + v[1]! * d[1]! + v[2]! * d[2]!) / len;
  if (t <= 0 || t >= 1) return false;
  return [0, 1, 2].every((i) => Math.abs(v[i]! - t * d[i]!) <= BLEND_DISTANCE);
}

/**
 * Pure: the colours a canvas paints most, for states/chart-color-only. A canvas is a bitmap, so the
 * engine reads a chart drawn on one from its pixels:
 *
 * - grey, white and black pixels (channels under 40 apart) are left out: background, axes, grid
 *   lines and text;
 * - the other exact colours are grouped, most common first, with shades within 32 per channel;
 * - a group is a colour of the chart when it covers at least 0.2% of the canvas (and 30 pixels)
 *   and isn't a mix of a bigger group and the background (the most common pixel): the soft edges
 *   of anti-aliased lines are not colours of their own.
 *
 * Returned most common first, at most `max`. Line styles, markers and patterns can't be told from
 * pixels this way, which is why canvas charts are only ever `needs-review`.
 */
export function dominantColors(img: RgbaImage, max = 12): DominantColor[] {
  const total = img.width * img.height;
  if (total === 0) return [];
  const counts = new Map<number, number>();
  const d = img.data;
  let bgKey = -1;
  let bgCount = 0;
  for (let o = 0; o + 3 < d.length; o += 4) {
    if (d[o + 3]! < 128) continue;
    const key = (d[o]! << 16) | (d[o + 1]! << 8) | d[o + 2]!;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > bgCount) {
      bgCount = n;
      bgKey = key;
    }
  }
  const unpack = (key: number, pixels: number): Group => ({
    r: (key >> 16) & 255,
    g: (key >> 8) & 255,
    b: key & 255,
    pixels,
  });
  const groups: Group[] = [];
  const chromatic = [...counts.entries()].filter(([key]) => {
    const c = unpack(key, 0);
    return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) >= MIN_CHROMA;
  });
  chromatic.sort((a, b) => b[1] - a[1]);
  for (const [key, n] of chromatic) {
    const c = unpack(key, n);
    const near = groups.find(
      (g) => Math.max(Math.abs(g.r - c.r), Math.abs(g.g - c.g), Math.abs(g.b - c.b)) <= MERGE,
    );
    if (near) near.pixels += n;
    else if (n >= MIN_SEED && groups.length < MAX_GROUPS) groups.push(c);
  }
  const min = Math.max(MIN_PIXELS, total * MIN_SHARE);
  const bg = bgKey < 0 ? undefined : unpack(bgKey, bgCount);
  const kept: Group[] = [];
  for (const g of groups.filter((x) => x.pixels >= min).sort((a, b) => b.pixels - a.pixels)) {
    if (bg && kept.some((k) => isBlend(g, k, bg))) continue;
    kept.push(g);
    if (kept.length >= max) break;
  }
  return kept.map((c) => ({ color: `rgb(${c.r}, ${c.g}, ${c.b})`, pixels: c.pixels }));
}
