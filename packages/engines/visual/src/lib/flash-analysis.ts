/**
 * Flash analysis for SC 2.3.1 Three Flashes or Below Threshold. Pure: no browser, no I/O.
 *
 * The per-frame method follows EA's IRIS (https://github.com/electronicarts/IRIS, BSD-3-Clause,
 * Copyright (c) 2023-2026 Electronic Arts Inc.; see NOTICE): relative luminance and IRIS's red
 * saturation value per pixel, the difference between consecutive frames, changes in one direction
 * added up until they reach the threshold (a transition), no second transition until the
 * direction changes, and a failure when more than six transitions (more than three flashes) fall
 * in any one second. The numbers are IRIS's defaults (`config/appsettings.json`): a luminance
 * change of 0.1 with the darker state below 0.8, a red change of 20, six transitions.
 *
 * What differs from IRIS, for web content:
 * - IRIS averages a whole video frame and needs 25% of the screen to change. WCAG 2.3.1 measures
 *   the flashing area against a 10 degree visual field instead, which the W3C "Understanding 2.3.1"
 *   document approximates as a 341 x 256 px rectangle at 1024 x 768. A quarter of that field
 *   (21,824 CSS px²) is the area limit. So the IRIS method runs on rectangles of that size (and
 *   of about 80% of it, for review), at every position, instead of on the whole frame. The frames
 *   are first reduced to cells of 8 x 8 CSS px.
 * - The darker state of a transition is the darker end of the whole change (WCAG: "the relative
 *   luminance of the darker image is below 0.80"), not the darker of the last two frames.
 * - IRIS's extended failure (four or more flashes a second for four seconds) and pattern detection
 *   are broadcast rules (Ofcom, ITU-R BT.1702), not WCAG 2.3.1, and are not ported.
 */
import type { RgbaImage } from './pixels.js';

export const FLASH = {
  /** Frames a second the page is recorded at. */
  fps: 30,
  /** Smallest change in relative luminance that is a general flash transition. */
  luminanceThreshold: 0.1,
  /** The darker state of a general flash transition must be below this relative luminance. */
  darkLimit: 0.8,
  /** Smallest change of IRIS's red value ((R - G - B) x 320 for saturated red) that counts. */
  redThreshold: 20,
  /** More than this many transitions in one second (more than three flashes) fails. */
  maxTransitions: 6,
  /** Side of one analysis cell, in CSS px. */
  cellPx: 8,
  /** The 10 degree visual field of "Understanding 2.3.1", in CSS px. */
  fieldWidth: 341,
  fieldHeight: 256,
  /** Share of the field a flash may cover (WCAG: 0.006 steradians, 25% of the field). */
  areaShare: 0.25,
  /** Below this coherence the change looks like moving content, not a flash: for review only. */
  minCoherence: 0.6,
} as const;

/** The area limit in CSS px²: a quarter of 341 x 256 (21,824). */
export const AREA_LIMIT_PX = FLASH.fieldWidth * FLASH.fieldHeight * FLASH.areaShare;

/** sRGB channel (0..255) to linear light (0..1), as in the WCAG relative luminance definition. */
export const LINEAR: Float32Array = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const s = i / 255;
    t[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }
  return t;
})();

/** WCAG relative luminance of an sRGB pixel (0..255 channels). */
export function pixelLuminance(r: number, g: number, b: number): number {
  return 0.2126 * (LINEAR[r] ?? 0) + 0.7152 * (LINEAR[g] ?? 0) + 0.0722 * (LINEAR[b] ?? 0);
}

/**
 * IRIS's red saturation value of an sRGB pixel: (R - G - B) x 320 in linear light when the pixel
 * is saturated red (R / (R + G + B) ≥ 0.8), else 0. Negative values count as 0. Pure red is 320.
 */
export function pixelRed(r: number, g: number, b: number): number {
  const R = LINEAR[r] ?? 0;
  const G = LINEAR[g] ?? 0;
  const B = LINEAR[b] ?? 0;
  const sum = R + G + B;
  if (sum <= 0 || R / sum < 0.8) return 0;
  return Math.max(0, (R - G - B) * 320);
}

/** One recorded frame reduced to cells: mean luminance and mean red value per cell. */
export interface CellFrame {
  lum: Float32Array;
  red: Float32Array;
}

/** A recording reduced to cells, frames at `FLASH.fps`. */
export interface CellRecording {
  cols: number;
  rows: number;
  /** Side of one cell in CSS px. */
  cellPx: number;
  frames: CellFrame[];
}

/**
 * Reduces an RGBA image to cells of `cell` x `cell` image pixels (partial cells at the right and
 * bottom edges are left out). Transparent pixels are composited over white.
 */
export function toCells(img: RgbaImage, cell: number): CellFrame & { cols: number; rows: number } {
  const cols = Math.floor(img.width / cell);
  const rows = Math.floor(img.height / cell);
  const lum = new Float32Array(cols * rows);
  const red = new Float32Array(cols * rows);
  const n = cell * cell;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let l = 0;
      let rd = 0;
      for (let y = cy * cell; y < (cy + 1) * cell; y++) {
        let i = (y * img.width + cx * cell) * 4;
        for (let x = 0; x < cell; x++, i += 4) {
          const a = (img.data[i + 3] ?? 255) / 255;
          const r = Math.round((img.data[i] ?? 0) * a + 255 * (1 - a));
          const g = Math.round((img.data[i + 1] ?? 0) * a + 255 * (1 - a));
          const b = Math.round((img.data[i + 2] ?? 0) * a + 255 * (1 - a));
          l += pixelLuminance(r, g, b);
          rd += pixelRed(r, g, b);
        }
      }
      lum[cy * cols + cx] = l / n;
      red[cy * cols + cx] = rd / n;
    }
  }
  return { cols, rows, lum, red };
}

/** Both numbers point the same way; 0 goes either way (IRIS `SameSign`: a steady frame). */
const sameSign = (a: number, b: number): boolean => (a <= 0 && b <= 0) || (a >= 0 && b >= 0);

export interface TransitionOptions {
  /** Smallest accumulated change that is a transition. */
  threshold: number;
  /** When set, the darker end of the change must be below it (general flashes). */
  darkLimit?: number;
  /** Frames a second: changes older than one second drop out of the running sum. */
  fps: number;
}

/**
 * Pure, after IRIS `Flash::CheckTransition` and `IsFlashTransition`: the frames (index k, the
 * change from frame k - 1 to k) at which a new transition completes in one cell's values.
 *
 * Changes in one direction (steady frames included) add up; a change the other way starts a new
 * sum. A transition is counted when the sum first reaches the threshold, and no other until the
 * direction changes. Only the last second of changes counts, so a slow fade is not a flash.
 */
export function transitionFrames(values: ArrayLike<number>, opts: TransitionOptions): number[] {
  const out: number[] = [];
  let acc = 0;
  let run: number[] = [];
  for (let k = 1; k < values.length; k++) {
    const d = (values[k] ?? 0) - (values[k - 1] ?? 0);
    const prev = acc;
    if (sameSign(acc, d)) {
      run.push(d);
      acc += d;
      while (run.length > opts.fps) acc -= run.shift() ?? 0;
    } else {
      run = [d];
      acc = d;
    }
    if (sameSign(prev, acc) && Math.abs(prev) >= opts.threshold) continue;
    if (Math.abs(acc) < opts.threshold) continue;
    if (opts.darkLimit !== undefined) {
      const start = values[k - run.length] ?? 0;
      if (Math.min(start, values[k] ?? 0) >= opts.darkLimit) continue;
    }
    out.push(k);
  }
  return out;
}

/**
 * Pure: for each frame k, how many of `frames` fall in the one second ending at k (the last `fps`
 * changes, k - fps < frame ≤ k).
 */
export function rollingCounts(frames: number[], length: number, fps: number): Uint16Array {
  const counts = new Uint16Array(length);
  let lo = 0;
  let hi = 0;
  for (let k = 0; k < length; k++) {
    while (hi < frames.length && (frames[hi] ?? Infinity) <= k) hi++;
    while (lo < hi && (frames[lo] ?? 0) <= k - fps) lo++;
    counts[k] = hi - lo;
  }
  return counts;
}

/** A CSS px rectangle. */
export interface FlashBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Rectangles the analysis averages over, in CSS px. Each "over" shape covers at least the area
 * limit (21,824 CSS px²) and fits in the 341 x 256 field; each "near" shape covers about 80% of
 * it. A flash of any of these shapes, or larger, is found; a flashing area split into pieces, or
 * thinner than these, is measured by the largest rectangle it fills.
 */
export const FLASH_SHAPES = {
  over: [
    [152, 152],
    [168, 136],
    [136, 168],
    [256, 88],
    [88, 256],
    [336, 72],
  ],
  near: [
    [136, 136],
    [152, 120],
    [120, 152],
    [224, 80],
    [80, 224],
    [320, 56],
  ],
} as const;

/** The worst flash of one kind found in a recording. */
export interface FlashMeasure {
  kind: 'general' | 'red';
  /** `over`: a rectangle of at least the area limit flashes; `near`: only one of about 80% of it. */
  level: 'over' | 'near';
  /** False when the flashing rectangle holds a cell that changed while page time was stopped. */
  controlled: boolean;
  /**
   * How much the cells of the 10 degree field around the rectangle change the same way at once,
   * 0..1: near 1 for a flash (they all get brighter, then darker), low for a moving pattern (some
   * get brighter while others get darker).
   */
  coherence: number;
  /** Most transitions in one second in that rectangle. */
  transitions: number;
  /** Area of the flashing rectangle (CSS px²). */
  areaPx: number;
  /** The area limit (CSS px²). */
  limitPx: number;
  /**
   * Where it flashes (CSS px, relative to the recording): the cells that change by at least the
   * threshold inside the flashing rectangles of the same kind.
   */
  box: FlashBox;
  /** End of the worst one-second stretch, in ms from the start of the recording. */
  atMs: number;
}

export interface AnalyzeOptions {
  /** Cells (1) that changed while page time was stopped: their timing isn't measured. */
  uncontrolled?: Uint8Array;
  fps?: number;
  /** Step between rectangle positions, in cells (default 2). */
  stride?: number;
}

/** Summed-area table of a `cols` x `rows` grid, `(cols + 1) x (rows + 1)`. */
export function summedArea(grid: ArrayLike<number>, cols: number, rows: number): Float64Array {
  const sat = new Float64Array((cols + 1) * (rows + 1));
  for (let y = 0; y < rows; y++) {
    let line = 0;
    for (let x = 0; x < cols; x++) {
      line += grid[y * cols + x] ?? 0;
      sat[(y + 1) * (cols + 1) + x + 1] = (sat[y * (cols + 1) + x + 1] ?? 0) + line;
    }
  }
  return sat;
}

/** Sum of the `w` x `h` cells at (x, y) from a summed-area table of a grid `cols` wide. */
export function areaSum(
  sat: Float64Array,
  cols: number,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  const at = (ax: number, ay: number) => sat[ay * (cols + 1) + ax] ?? 0;
  return at(x + w, y + h) - at(x, y + h) - at(x + w, y) + at(x, y);
}

/** Bounding box of the cells set in `mask` inside `area` (cells), or null. */
function maskBounds(
  mask: (c: number) => boolean,
  cols: number,
  area: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = area.y; y < area.y + area.h; y++)
    for (let x = area.x; x < area.x + area.w; x++) {
      if (!mask(y * cols + x)) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Pure: the worst general flash and the worst red flash in a recording (one entry per kind found).
 *
 * Each rectangle of `FLASH_SHAPES`, at every position, is treated the way IRIS treats a video
 * frame: its mean luminance (or mean red value) per frame, transitions of that mean, and more
 * than six transitions in one second fail. Averaging over a quarter of the field keeps most
 * moving content from counting: when text or a picture slides through, some cells get brighter
 * while others get darker, and the mean hardly moves; a flash changes them all the same way.
 * What still gets through (a large high-contrast pattern sliding fast) has a low `coherence`.
 * The worst is ranked by: rectangle of the full limit, timing controlled, coherent.
 */
export function analyzeFlashes(rec: CellRecording, opts: AnalyzeOptions = {}): FlashMeasure[] {
  const fps = opts.fps ?? FLASH.fps;
  const stride = Math.max(1, opts.stride ?? 2);
  const { cols, rows, cellPx } = rec;
  const n = rec.frames.length;
  if (n < FLASH.maxTransitions + 2 || cols * rows === 0) return [];
  const loose = opts.uncontrolled ? summedArea(opts.uncontrolled, cols, rows) : null;
  const out: FlashMeasure[] = [];
  const kinds = [
    { kind: 'general', pick: (f: CellFrame) => f.lum, threshold: FLASH.luminanceThreshold },
    { kind: 'red', pick: (f: CellFrame) => f.red, threshold: FLASH.redThreshold },
  ] as const;
  for (const { kind, pick, threshold } of kinds) {
    const sats = rec.frames.map((f) => summedArea(pick(f), cols, rows));
    // Per frame step: the cells' brightening and darkening, summed, for the coherence.
    const ups: Float64Array[] = [];
    const downs: Float64Array[] = [];
    const up = new Float64Array(cols * rows);
    const down = new Float64Array(cols * rows);
    for (let k = 1; k < n; k++) {
      const a = pick(rec.frames[k - 1] as CellFrame);
      const b = pick(rec.frames[k] as CellFrame);
      for (let c = 0; c < cols * rows; c++) {
        const d = (b[c] ?? 0) - (a[c] ?? 0);
        up[c] = d > 0 ? d : 0;
        down[c] = d < 0 ? -d : 0;
      }
      ups.push(summedArea(up, cols, rows));
      downs.push(summedArea(down, cols, rows));
    }
    // Measured over the 10 degree field around the rectangle: a pattern sliding through it
    // brightens about as much as it darkens, even where one rectangle happens to catch more of
    // one than the other.
    const fieldW = Math.min(cols, Math.floor(FLASH.fieldWidth / cellPx));
    const fieldH = Math.min(rows, Math.floor(FLASH.fieldHeight / cellPx));
    const coherenceOf = (x: number, y: number, w: number, h: number): number => {
      const fx = Math.max(0, Math.min(cols - fieldW, Math.round(x + w / 2 - fieldW / 2)));
      const fy = Math.max(0, Math.min(rows - fieldH, Math.round(y + h / 2 - fieldH / 2)));
      let net = 0;
      let all = 0;
      for (let k = 0; k < n - 1; k++) {
        const u = areaSum(ups[k] as Float64Array, cols, fx, fy, fieldW, fieldH);
        const d = areaSum(downs[k] as Float64Array, cols, fx, fy, fieldW, fieldH);
        net += Math.abs(u - d);
        all += u + d;
      }
      return all > 0 ? net / all : 0;
    };
    let best: { rank: number; m: FlashMeasure } | null = null;
    // The flashing rectangles of the best rank, joined (cells).
    let join = { x: 0, y: 0, w: 0, h: 0 };
    const series = new Float64Array(n);
    for (const level of ['over', 'near'] as const) {
      // A near rectangle matters only when no over rectangle failed.
      if (best && best.m.level === 'over') break;
      for (const [pw, ph] of FLASH_SHAPES[level]) {
        const w = Math.ceil(pw / cellPx);
        const h = Math.ceil(ph / cellPx);
        if (w > cols || h > rows) continue;
        const cells = w * h;
        for (let y = 0; y + h <= rows; y += stride) {
          for (let x = 0; x + w <= cols; x += stride) {
            let lo = Infinity;
            let hi = -Infinity;
            for (let k = 0; k < n; k++) {
              const v = areaSum(sats[k] as Float64Array, cols, x, y, w, h) / cells;
              series[k] = v;
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
            if (hi - lo < threshold) continue;
            const t = transitionFrames(series, {
              threshold,
              fps,
              ...(kind === 'general' ? { darkLimit: FLASH.darkLimit } : {}),
            });
            if (t.length <= FLASH.maxTransitions) continue;
            const counts = rollingCounts(t, n, fps);
            let peak = 0;
            let at = 0;
            counts.forEach((c, k) => {
              if (c > peak) {
                peak = c;
                at = k;
              }
            });
            if (peak <= FLASH.maxTransitions) continue;
            const controlled = !loose || areaSum(loose, cols, x, y, w, h) === 0;
            const coherence = coherenceOf(x, y, w, h);
            const rank =
              (level === 'over' ? 4 : 0) +
              (controlled ? 2 : 0) +
              (coherence >= FLASH.minCoherence ? 1 : 0);
            const m: FlashMeasure = {
              kind,
              level,
              controlled,
              coherence: Math.round(coherence * 100) / 100,
              transitions: peak,
              areaPx: cells * cellPx * cellPx,
              limitPx: AREA_LIMIT_PX,
              box: { x: 0, y: 0, width: 0, height: 0 },
              atMs: Math.round((at * 1000) / fps),
            };
            if (!best || rank > best.rank) {
              best = { rank, m };
              join = { x, y, w, h };
            } else if (rank === best.rank) {
              const x1 = Math.max(join.x + join.w, x + w);
              const y1 = Math.max(join.y + join.h, y + h);
              join.x = Math.min(join.x, x);
              join.y = Math.min(join.y, y);
              join.w = x1 - join.x;
              join.h = y1 - join.y;
              if (peak > best.m.transitions) {
                best.m.transitions = peak;
                best.m.atMs = m.atMs;
              }
              best.m.areaPx = Math.max(best.m.areaPx, m.areaPx);
              best.m.coherence = Math.max(best.m.coherence, m.coherence);
            }
          }
        }
      }
    }
    if (!best) continue;
    // Where it flashes: the cells inside the joined rectangles that change by the threshold.
    const range = (c: number): number => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const f of rec.frames) {
        const v = pick(f)[c] ?? 0;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      return hi - lo;
    };
    const cellsBox = maskBounds((c) => range(c) >= threshold, cols, join) ?? join;
    best.m.box = {
      x: cellsBox.x * cellPx,
      y: cellsBox.y * cellPx,
      width: cellsBox.w * cellPx,
      height: cellsBox.h * cellPx,
    };
    out.push(best.m);
  }
  return out;
}
