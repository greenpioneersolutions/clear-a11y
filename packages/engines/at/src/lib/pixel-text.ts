/**
 * A cheap, offline score of how much an image's pixels look like printed words (#210, item 2).
 * No OCR and no model: a few measurements that pictures of text share and photos, illustrations
 * and charts mostly don't.
 *
 * - Few colours: words are drawn in one or two colours on a flat background, so a handful of
 *   colour bins covers almost every pixel. A photo needs hundreds.
 * - Flat areas: most pixels sit in an even background, with sharp steps only at the letters.
 * - Two-tone contrast: the darker and lighter halves of the picture are far apart.
 * - Lines of strokes: rows that cross a line of words cross many thin strokes of a similar
 *   width, and lines are separated by rows that cross none (a horizontal projection profile).
 *
 * The score is a number from 0 to 1. It never raises a finding on its own: at/image-of-text uses
 * it to rank what the markup suggests, and asks about an image from its pixels only when the
 * markup also says it could be words (see `pixelTextCandidate`).
 */

/** RGBA pixels, 4 bytes per pixel, row-major. */
export interface PixelImage {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** The most pixels scored. Larger images are averaged down first, so a score stays fast. */
export const MAX_SCORE_PIXELS = 120_000;

export interface TextLikelihood {
  /** 0 (nothing like words) to 1 (looks like printed words). */
  score: number;
  /** The measurements behind the score, rounded, for evidence. */
  features: {
    /** Colour bins (16 levels a channel) that cover 90% of the pixels. */
    colours: number;
    /** Share of pixels in an even area (no step of more than a few levels to the next pixel). */
    flat: number;
    /** Distance between the darker and the lighter half's mean brightness, 0 to 1. */
    contrast: number;
    /** Share of pixels on the minority side of the two tones (the letters). */
    ink: number;
    /** Bands of rows that cross several strokes: lines of words. */
    lines: number;
    /** Median stroke width over the line height. */
    stroke: number;
    /** Strokes crossed per line height of the lines' width. */
    density: number;
    /** Share of rows in the lines that repeat the row above exactly (bars and boxes do; letters don't). */
    repeat: number;
    /** Blank columns between letters and words, per line height of the lines' width. */
    gaps: number;
  };
}

interface Gray {
  width: number;
  height: number;
  /** Luminance 0..255, one byte a pixel. */
  lum: Uint8Array;
  /** Colour bin (4 bits a channel), one per pixel. */
  bin: Uint16Array;
}

/**
 * Averages the image down to at most `maxPixels` pixels, blends transparent pixels over white (as
 * a page background would show them), and returns luminance and colour bins.
 */
export function toGray(img: PixelImage, maxPixels = MAX_SCORE_PIXELS): Gray {
  const scale = Math.max(1, Math.sqrt((img.width * img.height) / maxPixels));
  const width = Math.max(1, Math.floor(img.width / scale));
  const height = Math.max(1, Math.floor(img.height / scale));
  const lum = new Uint8Array(width * height);
  const bin = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * scale);
    const y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * scale)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * scale);
      const x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * scale)));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * img.width + sx) * 4;
          const a = (img.data[i + 3] ?? 255) / 255;
          r += (img.data[i] ?? 0) * a + 255 * (1 - a);
          g += (img.data[i + 1] ?? 0) * a + 255 * (1 - a);
          b += (img.data[i + 2] ?? 0) * a + 255 * (1 - a);
          n++;
        }
      }
      r /= n;
      g /= n;
      b /= n;
      const o = y * width + x;
      lum[o] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      bin[o] = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    }
  }
  return { width, height, lum, bin };
}

/** Colour bins needed to cover `share` of the pixels. */
export function coloursCovering(bins: Uint16Array, share = 0.9): number {
  const counts = new Map<number, number>();
  for (const b of bins) counts.set(b, (counts.get(b) ?? 0) + 1);
  const sorted = [...counts.values()].sort((a, b) => b - a);
  const need = bins.length * share;
  let sum = 0;
  let n = 0;
  for (const c of sorted) {
    sum += c;
    n++;
    if (sum >= need) break;
  }
  return n;
}

/** Otsu's threshold over a luminance histogram: the level that best splits it into two tones. */
export function otsuThreshold(lum: Uint8Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of lum) hist[v] = (hist[v] ?? 0) + 1;
  const total = lum.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * (hist[i] ?? 0);
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t] ?? 0;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * (hist[t] ?? 0);
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      best = t;
    }
  }
  return best;
}

/** 1 inside [lo, hi], falling linearly to 0 at `lo - fadeLo` and `hi + fadeHi`. */
function band(v: number, lo: number, hi: number, fadeLo: number, fadeHi: number): number {
  if (v >= lo && v <= hi) return 1;
  if (v < lo) return fadeLo <= 0 ? 0 : Math.max(0, 1 - (lo - v) / fadeLo);
  return fadeHi <= 0 ? 0 : Math.max(0, 1 - (v - hi) / fadeHi);
}

const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

const NOTHING: TextLikelihood = {
  score: 0,
  features: {
    colours: 0,
    flat: 0,
    contrast: 0,
    ink: 0,
    lines: 0,
    stroke: 0,
    density: 0,
    repeat: 0,
    gaps: 0,
  },
};

/** Smallest scored side: below it there is no room for a readable line of words. */
const MIN_SIDE = 8;
/** Steps of at most this many luminance levels count as an even area. */
const FLAT_STEP = 6;
/** A row crosses a line of words when it crosses at least two strokes (four edges). */
const MIN_ROW_EDGES = 4;
/** A line of words is at least this many rows tall. */
const MIN_LINE_ROWS = 3;

/**
 * How much the pixels look like printed words, from 0 to 1. Pure and bounded: the image is
 * averaged down to at most 120,000 pixels before anything is measured.
 */
export function textLikelihood(img: PixelImage): TextLikelihood {
  if (img.width < MIN_SIDE || img.height < MIN_SIDE) return NOTHING;
  if (img.data.length < img.width * img.height * 4) return NOTHING;
  const g = toGray(img);
  const { width: w, height: h, lum } = g;
  if (w < MIN_SIDE || h < MIN_SIDE) return NOTHING;
  const n = w * h;

  const colours = coloursCovering(g.bin);

  let flatCount = 0;
  let measured = 0;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const v = lum[y * w + x] as number;
      const right = Math.abs(v - (lum[y * w + x + 1] as number));
      const down = Math.abs(v - (lum[(y + 1) * w + x] as number));
      if (right <= FLAT_STEP && down <= FLAT_STEP) flatCount++;
      measured++;
    }
  }
  const flat = measured > 0 ? flatCount / measured : 0;

  const t = otsuThreshold(lum);
  let dark = 0;
  let darkSum = 0;
  let lightSum = 0;
  for (const v of lum) {
    if (v <= t) {
      dark++;
      darkSum += v;
    } else lightSum += v;
  }
  const light = n - dark;
  if (dark === 0 || light === 0) return NOTHING;
  const contrast = (lightSum / light - darkSum / dark) / 255;
  // The letters are the smaller of the two tones.
  const inkIsDark = dark <= light;
  const ink = Math.min(dark, light) / n;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = lum[i] as number;
    mask[i] = (inkIsDark ? v <= t : v > t) ? 1 : 0;
  }

  // Edges crossed in each row, and the stroke widths (ink runs between two edges) of each row.
  const edges = new Array<number>(h).fill(0);
  const runsByRow: number[][] = [];
  for (let y = 0; y < h; y++) {
    const runs: number[] = [];
    let prev = mask[y * w] === 1;
    let run = 0;
    let closed = false;
    for (let x = 1; x < w; x++) {
      const cur = mask[y * w + x] === 1;
      if (cur !== prev) {
        edges[y] = (edges[y] as number) + 1;
        // A run that starts at the image's left edge isn't a whole stroke.
        if (prev && closed) runs.push(run);
        closed = true;
        run = 0;
      }
      if (cur) run++;
      prev = cur;
    }
    runsByRow.push(runs);
  }

  // Lines of words: bands of rows that cross several strokes, allowing one-row gaps.
  const lines: Array<{ top: number; bottom: number }> = [];
  let start = -1;
  let gap = 0;
  for (let y = 0; y <= h; y++) {
    const texty = y < h && (edges[y] as number) >= MIN_ROW_EDGES;
    if (texty) {
      if (start < 0) start = y;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap > 1 || y === h) {
        const bottom = y - gap;
        if (bottom - start + 1 >= MIN_LINE_ROWS) lines.push({ top: start, bottom });
        start = -1;
        gap = 0;
      }
    }
  }
  if (lines.length === 0) {
    return { ...NOTHING, features: { ...NOTHING.features, colours, flat: round(flat) } };
  }

  const runs: number[] = [];
  let same = 0;
  let edgeSum = 0;
  let lineRows = 0;
  let extent = 0;
  let gaps = 0;
  let gapSpan = 0;
  for (const line of lines) {
    const rows = line.bottom - line.top + 1;
    const column = new Uint8Array(w);
    for (let y = line.top; y <= line.bottom; y++) {
      runs.push(...(runsByRow[y] as number[]));
      edgeSum += edges[y] as number;
      lineRows++;
      let repeats = y > line.top;
      for (let x = 0; x < w; x++) {
        const m = mask[y * w + x] as number;
        if (m) column[x] = 1;
        if (repeats && m !== mask[(y - 1) * w + x]) repeats = false;
      }
      if (repeats) same++;
    }
    let left = 0;
    while (left < w && !column[left]) left++;
    let right = w - 1;
    while (right > left && !column[right]) right--;
    const width = Math.max(1, right - left + 1);
    extent += width * rows;
    // Blank columns between letters and words: each run of them inside the line is one gap.
    for (let x = left + 1; x <= right; x++) if (!column[x] && column[x - 1]) gaps++;
    gapSpan += width / rows;
  }
  const lineHeight = lineRows / lines.length;
  const sorted = runs.sort((a, b) => a - b);
  const medianRun = sorted.length > 0 ? (sorted[Math.floor(sorted.length / 2)] as number) : 0;
  const stroke = lineHeight > 0 ? medianRun / lineHeight : 0;
  // Strokes crossed (edges / 2) per line height of horizontal extent.
  const meanExtent = extent / lineRows;
  const density = meanExtent > 0 ? (edgeSum / lineRows / 2) * (lineHeight / meanExtent) : 0;
  const repeat = same / Math.max(1, lineRows - lines.length);
  const spacing = gapSpan > 0 ? gaps / gapSpan : 0;

  const colourScore =
    colours <= 12 ? 1 : colours >= 160 ? 0 : 1 - Math.log(colours / 12) / Math.log(160 / 12);
  const parts = [
    colourScore,
    band(flat, 0.55, 1, 0.3, 0),
    band(contrast, 0.35, 1, 0.2, 0),
    band(ink, 0.025, 0.42, 0.02, 0.12),
    band(lines.length, 1, 8, 1, 12),
    band(stroke, 0.06, 0.35, 0.05, 0.25),
    band(density, 1.2, 10, 0.8, 14),
    band(repeat, 0, 0.6, 0, 0.3),
    band(spacing, 0.35, 4, 0.3, 4),
  ];
  const score = parts.reduce((a, b) => a * b, 1);
  return {
    score: round(score),
    features: {
      colours,
      flat: round(flat),
      contrast: round(contrast),
      ink: round(ink),
      lines: lines.length,
      stroke: round(stroke),
      density: round(density),
      repeat: round(repeat),
      gaps: round(spacing),
    },
  };
}
