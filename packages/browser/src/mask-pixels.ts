import { decodePng, encodePng, type RgbaImage } from './png.js';

/**
 * The check on the captured image of a masked screenshot (ADR 0035, Amendment 5). The DOM checks
 * read the page, not the image: a page's own CSS can hide or restyle the mask boxes (display,
 * opacity, a clip-path, a striped mask-image) and the page would still read as masked. So the
 * image itself is decoded, and every masked element's box, read on the frozen page right before
 * and right after the capture, must be the mask colour in it, or the screenshot is dropped. Every
 * other pixel is either painted over with the mask colour or shown unchanged by a second capture
 * with the masked content hidden (`checkMaskedDifference`), so a copy a paint effect draws
 * elsewhere is painted over or refuses the shot. Everything here is pure.
 *
 * The rule, in image pixels (device pixels, or CSS pixels for `scale: 'css'`):
 *
 * 1. **Placing a box.** A box (CSS px, viewport coordinates, as `getBoundingClientRect` gives it)
 *    becomes `[(left - area.x) × s, (right - area.x) × s) × [(top - area.y) × s, (bottom - area.y) × s)`,
 *    where `area` is the captured part of the viewport (`capturedArea`) and `s` is image pixels per
 *    CSS pixel, read from the image's own size (`imageScale`).
 * 2. **Edges.** The box is shrunk by 1 pixel on each side (`MASK_PIXEL_EDGE`), for anti-aliasing
 *    and rounding at its edges, and cut to the image. A pixel is checked when its centre lies in
 *    what is left. So every checked pixel lies at least half a pixel inside the box.
 * 3. **Small boxes.** When fewer than 3 columns or 3 rows (`MASK_PIXEL_SMALL`) are left, the one
 *    pixel at the centre of the box's part inside the image is checked instead. A box whose part
 *    inside the image is under 1 pixel wide or tall holds no pixel of its own and is skipped.
 * 4. **Every pixel.** In a larger box every pixel left after shrinking is checked: no sampling,
 *    so a pattern that leaves gaps between sample points (a striped `mask-image`) can't slip
 *    through. Overlapping boxes are checked as their union, so each image pixel is checked at most
 *    once and the work is bounded by the image's size, not by how many boxes overlap. More than
 *    `MASK_PIXEL_BUDGET` pixels to check refuses the shot.
 * 5. **Colour.** Each checked pixel must be the mask colour within `MASK_PIXEL_TOLERANCE` on each
 *    channel, and opaque.
 */

/** A box: CSS px in viewport coordinates, or image pixels once placed (`toImageRect`). */
export interface MaskBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A part of the viewport, CSS px. */
export interface ScreenshotArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pixels each box is shrunk by on every side before it is checked (anti-aliasing, rounding). */
export const MASK_PIXEL_EDGE = 1;

/** Below this many checked columns or rows, only the box's centre pixel is checked. */
export const MASK_PIXEL_SMALL = 3;

/**
 * Most pixels checked in one image (a 1920 × 1080 viewport at device pixel ratio 2 is about 8.3
 * million); past it the screenshot is refused.
 */
export const MASK_PIXEL_BUDGET = 16_000_000;

/**
 * Largest difference per channel from the mask colour. Chromium paints a solid fill with the exact
 * colour, and the default black is black in every colour space, so black needs none. A custom
 * mask colour can come back a unit or two off after colour-profile conversion in a headed browser
 * whose display profile isn't sRGB; 2 units are far too little for text to show (text needs
 * contrast), so the tolerance can't hide a value.
 */
export const MASK_PIXEL_TOLERANCE = 2;

/** `#rgb` or `#rrggbb` as `[r, g, b]`; undefined for anything else (then nothing can be checked). */
export function parseMaskColor(color: string): [number, number, number] | undefined {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  const hex = m?.[1];
  if (!hex) return undefined;
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/**
 * `clip` grown to whole CSS pixels (the enclosing rect: left and top rounded down, right and
 * bottom rounded up), as Chromium would capture a fractional clip. A masked shot passes this to
 * Playwright, so the captured area and the boxes placed in it agree to the pixel. Pure.
 */
export function enclosingClip(clip: ScreenshotArea): ScreenshotArea {
  const x = Math.floor(clip.x);
  const y = Math.floor(clip.y);
  return {
    x,
    y,
    width: Math.ceil(clip.x + clip.width) - x,
    height: Math.ceil(clip.y + clip.height) - y,
  };
}

/**
 * The part of the viewport Playwright captures: `clip` cut to the viewport, as Playwright trims it,
 * and grown to whole CSS pixels (`enclosingClip`), or the whole viewport without one. Undefined
 * when nothing is left.
 */
export function capturedArea(
  clip: ScreenshotArea | undefined,
  viewport: { width: number; height: number },
): ScreenshotArea | undefined {
  if (!clip) {
    return viewport.width > 0 && viewport.height > 0
      ? { x: 0, y: 0, width: viewport.width, height: viewport.height }
      : undefined;
  }
  const x = Math.max(0, Math.min(clip.x, viewport.width));
  const y = Math.max(0, Math.min(clip.y, viewport.height));
  const right = Math.max(0, Math.min(clip.x + clip.width, viewport.width));
  const bottom = Math.max(0, Math.min(clip.y + clip.height, viewport.height));
  if (right - x <= 0 || bottom - y <= 0) return undefined;
  const whole = enclosingClip({ x, y, width: right - x, height: bottom - y });
  return {
    ...whole,
    width: Math.min(whole.x + whole.width, viewport.width) - whole.x,
    height: Math.min(whole.y + whole.height, viewport.height) - whole.y,
  };
}

/**
 * Image pixels per CSS pixel for an image of `img`'s size captured from `area`, or undefined when
 * the size doesn't fit the area (then the boxes can't be placed). Chromium captures whole CSS
 * pixels of the area's width and height (rounded down, as Playwright does), times the device
 * pixel ratio, or times 1 for `scale: 'css'`. The height must agree with the width to 1 pixel.
 */
export function imageScale(
  img: { width: number; height: number },
  area: ScreenshotArea,
): number | undefined {
  const w = Math.floor(area.width + 1e-3);
  const h = Math.floor(area.height + 1e-3);
  if (w < 1 || h < 1 || img.width < 1 || img.height < 1) return undefined;
  const s = img.width / w;
  if (!Number.isFinite(s) || s <= 0 || s > 16) return undefined;
  return Math.abs(img.height - h * s) <= 1 ? s : undefined;
}

/** `box` (CSS px, viewport coordinates) in image pixels, as real numbers. */
export function toImageRect(box: MaskBox, area: ScreenshotArea, scale: number): MaskBox {
  return {
    left: (box.left - area.x) * scale,
    top: (box.top - area.y) * scale,
    right: (box.right - area.x) * scale,
    bottom: (box.bottom - area.y) * scale,
  };
}

/** The result of a check: the number of pixels checked, or why the image is refused. */
export type MaskPixelCheck = { ok: true; checked: number } | { ok: false; reason: string };

export interface MaskPixelOptions {
  tolerance?: number;
  budget?: number;
}

/**
 * True when every box in `rects` (image pixels) is painted `color` in `img`, by the rule in this
 * file's comment. Overlapping boxes are checked as their union. Pure.
 */
export function checkMaskPixels(
  img: RgbaImage,
  rects: readonly MaskBox[],
  color: readonly [number, number, number],
  options: MaskPixelOptions = {},
): MaskPixelCheck {
  const tol = options.tolerance ?? MASK_PIXEL_TOLERANCE;
  const budget = options.budget ?? MASK_PIXEL_BUDGET;
  const { width: W, height: H, data } = img;
  if (W < 1 || H < 1 || data.length !== W * H * 4) {
    return { ok: false, reason: 'the image has the wrong size' };
  }
  const [R, G, B] = color;
  const painted = (x: number, y: number): boolean => {
    const i = (y * W + x) * 4;
    return (
      Math.abs((data[i] as number) - R) <= tol &&
      Math.abs((data[i + 1] as number) - G) <= tol &&
      Math.abs((data[i + 2] as number) - B) <= tol &&
      (data[i + 3] as number) >= 255 - tol
    );
  };
  const refuse = (x: number, y: number): MaskPixelCheck => ({
    ok: false,
    reason: `a masked area is not the mask colour at image pixel (${x}, ${y})`,
  });
  const overBudget: MaskPixelCheck = { ok: false, reason: 'too many masked pixels to check' };
  let spent = 0;
  // Large boxes, as row events: at row y0 columns [x0, x1) start being covered, at row y1 they stop.
  const starts = new Map<number, [number, number][]>();
  const ends = new Map<number, [number, number][]>();
  const centres = new Set<number>();
  for (const r of rects) {
    if (![r.left, r.top, r.right, r.bottom].every(Number.isFinite)) {
      return { ok: false, reason: 'a masked box has no position' };
    }
    // The box's part inside the image.
    const vl = Math.max(r.left, 0);
    const vr = Math.min(r.right, W);
    const vt = Math.max(r.top, 0);
    const vb = Math.min(r.bottom, H);
    if (vr - vl < 1 || vb - vt < 1) continue;
    // Pixels whose centre lies at least MASK_PIXEL_EDGE inside each edge: x + 0.5 >= left + edge
    // and x + 0.5 < right - edge. End indexes are exclusive.
    const x0 = Math.max(0, Math.ceil(r.left + MASK_PIXEL_EDGE - 0.5));
    const x1 = Math.min(W, Math.ceil(r.right - MASK_PIXEL_EDGE - 0.5));
    const y0 = Math.max(0, Math.ceil(r.top + MASK_PIXEL_EDGE - 0.5));
    const y1 = Math.min(H, Math.ceil(r.bottom - MASK_PIXEL_EDGE - 0.5));
    if (x1 - x0 < MASK_PIXEL_SMALL || y1 - y0 < MASK_PIXEL_SMALL) {
      const cx = Math.min(W - 1, Math.floor((vl + vr) / 2));
      const cy = Math.min(H - 1, Math.floor((vt + vb) / 2));
      centres.add(cy * W + cx);
      continue;
    }
    const list = starts.get(y0) ?? [];
    list.push([x0, x1]);
    starts.set(y0, list);
    const endList = ends.get(y1) ?? [];
    endList.push([x0, x1]);
    ends.set(y1, endList);
  }
  for (const c of centres) {
    if (++spent > budget) return overBudget;
    const x = c % W;
    const y = (c - x) / W;
    if (!painted(x, y)) return refuse(x, y);
  }
  // Sweep the rows: `diff` holds the column starts and ends of the boxes covering the row, so a
  // running sum over it says whether a column is covered. Each pixel is checked at most once.
  const diff = new Int32Array(W + 1);
  let active = 0;
  for (let y = 0; y < H; y++) {
    for (const [x0, x1] of ends.get(y) ?? []) {
      diff[x0] = (diff[x0] as number) - 1;
      diff[x1] = (diff[x1] as number) + 1;
      active--;
    }
    for (const [x0, x1] of starts.get(y) ?? []) {
      diff[x0] = (diff[x0] as number) + 1;
      diff[x1] = (diff[x1] as number) - 1;
      active++;
    }
    if (active === 0) continue;
    let cover = 0;
    for (let x = 0; x < W; x++) {
      cover += diff[x] as number;
      if (cover <= 0) continue;
      if (++spent > budget) return overBudget;
      if (!painted(x, y)) return refuse(x, y);
    }
  }
  return { ok: true, checked: spent };
}

/**
 * Decodes the PNG `png` captured from `area` (whole CSS pixels of the viewport, `capturedArea`) and
 * checks every box in `boxes` (CSS px, viewport coordinates) is painted `color` in it. Refuses
 * (never throws) when the image can't be decoded, its size doesn't fit the area, or the colour
 * can't be read. Pure.
 */
export function checkMaskedImage(
  png: Uint8Array,
  area: ScreenshotArea,
  boxes: readonly MaskBox[],
  color: string,
  options: MaskPixelOptions = {},
): MaskPixelCheck {
  const rgb = parseMaskColor(color);
  if (!rgb) return { ok: false, reason: `the mask colour ${color} can't be checked` };
  let img: RgbaImage;
  try {
    img = decodePng(png);
  } catch (err) {
    return { ok: false, reason: `the image can't be decoded (${(err as Error).message})` };
  }
  const scale = imageScale(img, area);
  if (scale === undefined) {
    return { ok: false, reason: "the image's size doesn't match the captured area" };
  }
  return checkMaskPixels(
    img,
    boxes.map((b) => toImageRect(b, area, scale)),
    rgb,
    options,
  );
}

/**
 * One read of the masked elements' boxes, in the order the elements were found:
 * `[left, top, right, bottom]` (CSS px, viewport coordinates), or null for an element no longer on
 * the page.
 */
export type MaskRead = readonly (readonly [number, number, number, number] | null)[];

/** Largest move, in CSS px, of any edge of a masked box between two reads of a frozen page. */
export const MASK_READ_TOLERANCE = 0.5;

const hasArea = (r: readonly number[]) =>
  (r[2] as number) - (r[0] as number) > 0 && (r[3] as number) - (r[1] as number) > 0;

/**
 * Why the reads of the masked elements on a frozen page disagree, or undefined when they agree.
 * `reads[0]` is where the boxes were drawn; the others were taken around each capture. Every read
 * must list the same elements; an element must stay on the page; an element with a box in any read
 * must have one in every read (none may vanish, shrink to nothing or appear); and no edge may move
 * more than `tolerance` from one read to the next. Pure.
 */
export function compareMaskReads(
  reads: readonly MaskRead[],
  tolerance = MASK_READ_TOLERANCE,
): string | undefined {
  const first = reads[0];
  if (!first || reads.length < 2) return 'the masked elements were not read';
  if (reads.some((r) => r.length !== first.length)) {
    return 'the masked elements changed while the shot was taken';
  }
  const close = (a: readonly number[], b: readonly number[]) =>
    a.every((v, k) => Number.isFinite(v) && Math.abs(v - (b[k] as number)) <= tolerance);
  for (let i = 0; i < first.length; i++) {
    const boxes = reads.map((r) => r[i]);
    if (boxes.some((b) => !b)) return 'a masked element left the page while the shot was taken';
    const all = boxes as (readonly [number, number, number, number])[];
    const boxed = all.map(hasArea);
    if (boxed.some((x) => x !== boxed[0])) {
      return 'a masked box went missing, shrank to nothing or appeared while the shot was taken';
    }
    if (!boxed[0]) continue;
    for (let k = 1; k < all.length; k++) {
      if (!close(all[k - 1] as readonly number[], all[k] as readonly number[])) {
        return 'a masked element moved while the shot was taken';
      }
    }
  }
  return undefined;
}

/** The boxes with an area in `reads`, for the image check. Pure. */
export function readBoxes(...reads: MaskRead[]): MaskBox[] {
  const out: MaskBox[] = [];
  for (const read of reads) {
    for (const r of read) {
      if (r && hasArea(r)) out.push({ left: r[0], top: r[1], right: r[2], bottom: r[3] });
    }
  }
  return out;
}

/**
 * Image pixels around each masked box left out of the differential comparison, on top of the
 * box's enclosing whole pixels: the box's own anti-aliased edge blends with what lies under it,
 * which changes when the masked content is hidden.
 */
export const MASK_DIFF_MARGIN = 1;

/** Image pixels each area of changing content is grown by before it is painted over. */
export const MASK_NOISE_GROW = 2;

/**
 * Largest share of the image that may be painted over (changing content, and paint of masked
 * elements outside their boxes); past it the evidence would be useless and the shot is refused.
 */
export const MASK_FILL_LIMIT = 0.25;

/** Largest difference per channel for two captured pixels to count as the same. */
export const MASK_DIFF_TOLERANCE = 0;

/**
 * A map of the image's pixels (1 = left out) covered by `rects` (image pixels), each grown to its
 * enclosing whole pixels plus `margin` on every side. Undefined when a box has no position. Pure.
 */
export function maskedPixelMap(
  width: number,
  height: number,
  rects: readonly MaskBox[],
  margin = MASK_DIFF_MARGIN,
): Uint8Array | undefined {
  const map = new Uint8Array(width * height);
  const starts = new Map<number, [number, number][]>();
  const ends = new Map<number, [number, number][]>();
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  for (const r of rects) {
    if (![r.left, r.top, r.right, r.bottom].every(Number.isFinite)) return undefined;
    const x0 = clamp(Math.floor(r.left) - margin, width);
    const x1 = clamp(Math.ceil(r.right) + margin, width);
    const y0 = clamp(Math.floor(r.top) - margin, height);
    const y1 = clamp(Math.ceil(r.bottom) + margin, height);
    if (x1 <= x0 || y1 <= y0) continue;
    const s = starts.get(y0) ?? [];
    s.push([x0, x1]);
    starts.set(y0, s);
    const e = ends.get(y1) ?? [];
    e.push([x0, x1]);
    ends.set(y1, e);
  }
  // The same row sweep as `checkMaskPixels`: each pixel is visited once per row.
  const diff = new Int32Array(width + 1);
  let active = 0;
  for (let y = 0; y < height; y++) {
    for (const [x0, x1] of ends.get(y) ?? []) {
      diff[x0] = (diff[x0] as number) - 1;
      diff[x1] = (diff[x1] as number) + 1;
      active--;
    }
    for (const [x0, x1] of starts.get(y) ?? []) {
      diff[x0] = (diff[x0] as number) + 1;
      diff[x1] = (diff[x1] as number) - 1;
      active++;
    }
    if (active === 0) continue;
    let cover = 0;
    for (let x = 0; x < width; x++) {
      cover += diff[x] as number;
      if (cover > 0) map[y * width + x] = 1;
    }
  }
  return map;
}

/**
 * Pixels set in `map` grown by `r` on every side (a square), as a new map. Two passes, each a
 * running count over a window: linear in the image's size. Pure.
 */
export function growPixelMap(
  map: Uint8Array,
  width: number,
  height: number,
  r: number,
): Uint8Array {
  const rows = new Uint8Array(map.length);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    let count = 0;
    for (let x = 0; x < Math.min(r, width); x++) count += map[o + x] as number;
    for (let x = 0; x < width; x++) {
      if (x + r < width) count += map[o + x + r] as number;
      if (x - r - 1 >= 0) count -= map[o + x - r - 1] as number;
      if (count > 0) rows[o + x] = 1;
    }
  }
  const out = new Uint8Array(map.length);
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(r, height); y++) count += rows[y * width + x] as number;
    for (let y = 0; y < height; y++) {
      if (y + r < height) count += rows[(y + r) * width + x] as number;
      if (y - r - 1 >= 0) count -= rows[(y - r - 1) * width + x] as number;
      if (count > 0) out[y * width + x] = 1;
    }
  }
  return out;
}

/**
 * The bounding rects (image pixels, end exclusive) of the connected areas of set pixels in `map`
 * (4-connected). Each pixel is visited once. Pure.
 */
export function areaRects(map: Uint8Array, width: number, height: number): MaskBox[] {
  const seen = new Uint8Array(map.length);
  let set = 0;
  for (const v of map) set += v;
  const stack = new Int32Array(Math.max(1, set));
  const rects: MaskBox[] = [];
  for (let start = 0; start < map.length; start++) {
    if (!map[start] || seen[start]) continue;
    let top = 0;
    const visit = (q: number) => {
      if (!map[q] || seen[q]) return;
      seen[q] = 1;
      stack[top++] = q;
    };
    stack[top++] = start;
    seen[start] = 1;
    let l = width;
    let t = height;
    let r = -1;
    let b = -1;
    while (top > 0) {
      const p = stack[--top] as number;
      const x = p % width;
      const y = (p - x) / width;
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      if (y > b) b = y;
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (y > 0) visit(p - width);
      if (y < height - 1) visit(p + width);
    }
    rects.push({ left: l, top: t, right: r + 1, bottom: b + 1 });
  }
  return rects;
}

export interface MaskDiffOptions {
  tolerance?: number;
  margin?: number;
  grow?: number;
  fillLimit?: number;
}

/**
 * The result of the differential check: the image to store (the masked capture with the areas to
 * paint over painted the mask colour), or why the shot is refused. `retry` asks for two more
 * captures with nothing hidden (`plains`), to find content that changes by itself.
 */
export type MaskDiffCheck =
  { ok: true; png: Buffer; filled: number } | { ok: false; reason: string; retry?: true };

/**
 * The differential check (ADR 0035, Amendment 5). `shown` is the masked capture, `hidden` the same
 * area captured with the masked content hidden, `plains` further captures with nothing hidden
 * (none, or two), and `fills` (CSS px, viewport coordinates) the paint of masked elements hidden
 * whole that lies outside their boxes (shadows, outlines, list markers). Every pixel of the image
 * to store ends up in one of three kinds:
 *
 * 1. inside a masked box (`maskedPixelMap` of `boxes`): checked to be the mask colour by
 *    `checkMaskedImage`;
 * 2. painted over with `color`: the `fills`, and, when `plains` are given, every area of pixels
 *    that changes between any two of the captures with nothing hidden (`shown` and each of
 *    `plains`), grown by `grow` and taken to its bounding rect (`areaRects`); a copy of a value
 *    drawn there is painted over with it;
 * 3. identical (within `tolerance`, by default exactly) between `shown` and `hidden`: hiding the
 *    masked content didn't change it, so it shows nothing of it.
 *
 * A pixel outside 1 and 2 that differs between `shown` and `hidden` asks for `plains` (`retry`)
 * when none were given, and refuses the shot when they were. More than `fillLimit` of the image
 * painted over (outside the boxes) refuses the shot. Refuses (never throws) when an image can't be
 * decoded or the sizes don't agree. Pure.
 */
export function checkMaskedDifference(
  shown: Uint8Array,
  hidden: Uint8Array,
  plains: readonly Uint8Array[],
  area: ScreenshotArea,
  boxes: readonly MaskBox[],
  fills: readonly MaskBox[],
  color: string,
  options: MaskDiffOptions = {},
): MaskDiffCheck {
  const tol = options.tolerance ?? MASK_DIFF_TOLERANCE;
  const limit = options.fillLimit ?? MASK_FILL_LIMIT;
  const rgb = parseMaskColor(color);
  if (!rgb) return { ok: false, reason: `the mask colour ${color} can't be used` };
  let a: RgbaImage;
  let b: RgbaImage;
  let others: RgbaImage[];
  try {
    a = decodePng(shown);
    b = decodePng(hidden);
    others = plains.map((p) => decodePng(p));
  } catch (err) {
    return { ok: false, reason: `a capture can't be decoded (${(err as Error).message})` };
  }
  const { width: W, height: H } = a;
  if ([b, ...others].some((img) => img.width !== W || img.height !== H)) {
    return { ok: false, reason: 'the captures have different sizes' };
  }
  const scale = imageScale(a, area);
  if (scale === undefined) {
    return { ok: false, reason: "the image's size doesn't match the captured area" };
  }
  const toImage = (list: readonly MaskBox[]) => list.map((box) => toImageRect(box, area, scale));
  const margin = options.margin ?? MASK_DIFF_MARGIN;
  const inside = maskedPixelMap(W, H, toImage(boxes), margin);
  const painted = maskedPixelMap(W, H, toImage(fills), margin);
  if (!inside || !painted) return { ok: false, reason: 'a masked box has no position' };
  const differs = (x: Uint8Array, y: Uint8Array, i: number): boolean =>
    Math.abs((x[i] as number) - (y[i] as number)) > tol ||
    Math.abs((x[i + 1] as number) - (y[i + 1] as number)) > tol ||
    Math.abs((x[i + 2] as number) - (y[i + 2] as number)) > tol ||
    Math.abs((x[i + 3] as number) - (y[i + 3] as number)) > tol;
  const N = W * H;
  if (others.length > 0) {
    // Content that changes by itself: any pixel that differs between two plain captures.
    const plainImages = [a, ...others];
    const noise = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      if (inside[p]) continue;
      const i = p * 4;
      for (let m = 0; m < plainImages.length && !noise[p]; m++) {
        for (let n = m + 1; n < plainImages.length; n++) {
          if (differs((plainImages[m] as RgbaImage).data, (plainImages[n] as RgbaImage).data, i)) {
            noise[p] = 1;
            break;
          }
        }
      }
    }
    const grown = growPixelMap(noise, W, H, options.grow ?? MASK_NOISE_GROW);
    let grownCount = 0;
    for (const v of grown) grownCount += v;
    if (grownCount > limit * N) {
      return { ok: false, reason: 'too much of the area changes by itself to paint it over' };
    }
    for (const r of areaRects(grown, W, H)) {
      for (let y = r.top; y < r.bottom; y++) painted.fill(1, y * W + r.left, y * W + r.right);
    }
  }
  let filled = 0;
  for (let p = 0; p < N; p++) if (painted[p] && !inside[p]) filled++;
  if (filled > limit * N) {
    return { ok: false, reason: 'too much of the area would have to be painted over' };
  }
  for (let p = 0; p < N; p++) {
    if (inside[p] || painted[p]) continue;
    if (!differs(a.data, b.data, p * 4)) continue;
    if (others.length === 0) {
      return {
        ok: false,
        retry: true,
        reason: 'the area outside the masked boxes changed when the masked content was hidden',
      };
    }
    const x = p % W;
    return {
      ok: false,
      reason: `could not verify the area outside the masked boxes (it changed when the masked content was hidden, at image pixel (${x}, ${(p - x) / W}))`,
    };
  }
  const out = new Uint8Array(a.data);
  const [R, G, B] = rgb;
  for (let p = 0; p < N; p++) {
    if (!painted[p]) continue;
    out.set([R, G, B, 255], p * 4);
  }
  return {
    ok: true,
    png: painted.includes(1)
      ? encodePng({ width: W, height: H, data: out })
      : Buffer.isBuffer(shown)
        ? shown
        : Buffer.from(shown),
    filled,
  };
}
