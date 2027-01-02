import { contrastRatio, NON_TEXT_CONTRAST_THRESHOLD, type Rgba } from './color.js';
import { percentile, pixelAt, type RgbaImage, sampleEvenly } from './pixels.js';

/**
 * Pure helpers for SC 1.4.11 on informative graphics (#194 item 4): named inline SVG, SVG icons
 * shown with `<img>`, and `role="img"` elements. Kept apart from the browser I/O in
 * `graphic-contrast.ts` so they unit-test on synthetic images.
 */

/** A per-channel difference above this is a pixel of the graphic (PNG shots are lossless). */
const GRAPHIC_PIXEL_GAP = 2;
/** Most graphic pixels rated per graphic: a large chart is sampled evenly. */
const MAX_GRAPHIC_SAMPLES = 20_000;
/** Colors listed in the evidence: the most common ones in the graphic. */
const MAX_COLORS = 3;

/** One of the graphic's main colors, for the reviewer. */
export interface GraphicColor {
  /** `#rrggbb`, rounded to steps of 16 per channel so anti-aliased edges fold into their color. */
  hex: string;
  /** Share of the graphic's pixels in this color, 0..1. */
  share: number;
  /** Median contrast of those pixels against the colors behind them. */
  ratio: number;
}

/** Share of a part's pixels that must reach a ratio for the part to count as reaching it. */
export const PART_SHARE = 0.05;

/** Fewest pixels that count as a part of a graphic: a map pin or a status dot is enough. */
export const MIN_PART_PIXELS = 10;

/**
 * Pure: how many of the graphic's strongest pixels must reach a ratio for its strongest part to
 * count as reaching it: 10, or one in a thousand of a large graphic. A small part (a map pin on a
 * pale map, about 1% of the pixels) still counts; a few anti-aliased edge pixels don't.
 */
export function partPixels(samples: number): number {
  return Math.max(MIN_PART_PIXELS, Math.ceil(samples / 1000));
}

/** What the two shots of a graphic (shown, and hidden) measure. */
export interface GraphicMeasure {
  /** Pixels that differ between the two shots: the graphic's own pixels. */
  samples: number;
  /**
   * The contrast its strongest part reaches against the pixels behind it: the ratio of the
   * `partPixels`-th strongest pixel rated. Under 3:1, no part of the graphic reaches 3:1.
   */
  strongest: number;
  /**
   * The contrast the strongest 5% of the rated pixels reach (at least `partPixels` of them): what
   * one part drawn in one colour shows past its anti-aliased edges and the few pixels where it
   * crosses another part, such as a pale data line over a dark axis (#562).
   */
  partRatio: number;
  /** Rated pixels with at least 3:1 against the pixel behind them. */
  strongPixels: number;
  /** Median contrast of those pixels against the pixel behind each one. */
  median: number;
  /** The most common colors, most common first. */
  colors: GraphicColor[];
  /** The most common color of the graphic, exact (not rounded). */
  main?: Rgba;
  /** A sample of the pixels behind the graphic, for a color suggestion. */
  behind: Rgba[];
}

const hex2 = (v: number) =>
  Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0');
/** Rounds a channel to the nearest step of 16 (0, 16, ... 240, 255). */
const bucket = (v: number) => Math.min(255, Math.round(v / 16) * 16);

/**
 * Pure: compares a graphic's region shot twice, with the graphic shown (`shown`) and hidden with
 * `visibility: hidden` (`hidden`). Pixels that differ are the graphic's; the hidden shot gives the
 * exact color behind each one (the page, a card, an image), which is what SC 1.4.11 calls the
 * adjacent color of a graphic's outer parts. Each graphic pixel is rated by its contrast against
 * the pixel behind it. Undefined when the two shots differ in size.
 */
export function measureGraphic(shown: RgbaImage, hidden: RgbaImage): GraphicMeasure | undefined {
  if (shown.width !== hidden.width || shown.height !== hidden.height) return undefined;
  const indexes: number[] = [];
  for (let i = 0; i < shown.width * shown.height; i++) {
    const o = i * 4;
    const d = Math.max(
      Math.abs((shown.data[o] ?? 0) - (hidden.data[o] ?? 0)),
      Math.abs((shown.data[o + 1] ?? 0) - (hidden.data[o + 1] ?? 0)),
      Math.abs((shown.data[o + 2] ?? 0) - (hidden.data[o + 2] ?? 0)),
    );
    if (d > GRAPHIC_PIXEL_GAP) indexes.push(i);
  }
  const picked = sampleEvenly(indexes, MAX_GRAPHIC_SAMPLES);
  const ratios: number[] = [];
  const behind: Rgba[] = [];
  const groups = new Map<string, { count: number; ratios: number[]; exact: Rgba }>();
  for (const i of picked) {
    const x = i % shown.width;
    const y = Math.floor(i / shown.width);
    const fg = pixelAt(shown, x, y);
    const bg = pixelAt(hidden, x, y);
    const ratio = contrastRatio(fg, bg);
    ratios.push(ratio);
    behind.push(bg);
    const key = `#${hex2(bucket(fg.r))}${hex2(bucket(fg.g))}${hex2(bucket(fg.b))}`;
    const g = groups.get(key);
    if (g) {
      g.count++;
      g.ratios.push(ratio);
    } else groups.set(key, { count: 1, ratios: [ratio], exact: fg });
  }
  const sorted = [...groups.entries()].sort((a, b) => b[1].count - a[1].count);
  const colors = sorted.slice(0, MAX_COLORS).map(([hex, g]) => ({
    hex,
    share: Math.round((g.count / Math.max(1, picked.length)) * 100) / 100,
    ratio: Math.round(percentile(g.ratios, 50) * 100) / 100,
  }));
  const main = sorted[0]?.[1].exact;
  const desc = [...ratios].sort((a, b) => b - a);
  return {
    samples: indexes.length,
    strongest: desc[Math.min(desc.length, partPixels(picked.length)) - 1] ?? 1,
    partRatio:
      desc[
        Math.min(
          desc.length,
          Math.max(partPixels(picked.length), Math.ceil(picked.length * PART_SHARE)),
        ) - 1
      ] ?? 1,
    strongPixels: ratios.filter((r) => r >= NON_TEXT_CONTRAST_THRESHOLD).length,
    median: ratios.length ? percentile(ratios, 50) : 1,
    colors,
    ...(main ? { main } : {}),
    behind: sampleEvenly(behind, 400),
  };
}

/** Longest name, source or class list read by `looksLikeLogo`: longer values are cut. */
const MAX_HINT_LENGTH = 300;

/**
 * Pure: true when a graphic looks like a logo or brand mark, which SC 1.4.11 leaves out (like
 * logotypes in 1.4.3): its name, file name, id or classes say "logo", "brand", "wordmark" or
 * "trademark". Each hint is cut to a bounded length first; the test is a plain substring search.
 */
export function looksLikeLogo(hints: readonly (string | null | undefined)[]): boolean {
  return hints.some((h) => {
    const t = (h ?? '').slice(0, MAX_HINT_LENGTH).toLowerCase();
    return (
      t.includes('logo') || t.includes('brand') || t.includes('wordmark') || t.includes('trademark')
    );
  });
}

/** Longest CSS pixel side of an SVG image shown with `<img>` that is still measured as an icon. */
export const MAX_IMG_ICON_SIDE = 64;

/**
 * Pure: true when an `<img>` is measured as an informative graphic. Only vector sources (an
 * `.svg` file or a `data:image/svg+xml` URL) are drawn graphics; raster images are often photos or
 * screenshots, whose contrast SC 1.4.11 doesn't cover. And only icon-sized ones (both sides at
 * most 64 CSS px): a large SVG shown with `<img>` is often an illustration of a real thing.
 */
export function isSvgIconImage(src: string, width: number, height: number): boolean {
  if (width > MAX_IMG_ICON_SIDE || height > MAX_IMG_ICON_SIDE) return false;
  const s = src.slice(0, 2048).trim().toLowerCase();
  if (s.startsWith('data:')) return s.startsWith('data:image/svg+xml');
  const path = s.split('#')[0]?.split('?')[0] ?? '';
  return path.endsWith('.svg');
}
