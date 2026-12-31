import { decodePng, type RgbaImage } from './png.js';

/**
 * The check on the captured image of a masked screenshot (ADR 0035, Amendment 5). The DOM checks
 * read the page, not the image: a page's own CSS can hide or restyle the mask boxes (display,
 * opacity, a clip-path, a striped mask-image) and the page would still read as masked. So the
 * image itself is decoded, and every masked element's box, read on the frozen page right before
 * and right after the capture, must be the mask colour in it, or the screenshot is dropped.
 * Everything here is pure.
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
 * Why three reads of the masked elements on a frozen page disagree, or undefined when they agree:
 * `drawn` (where the boxes were drawn), `before` and `after` (right before and right after the
 * capture). The reads must list the same elements; an element must stay on the page; an element
 * with a box in any read must have one in every read (none may vanish, shrink to nothing or
 * appear); and no edge may move more than `tolerance` between `drawn` and `before`, or between
 * `before` and `after`. Pure.
 */
export function compareMaskReads(
  drawn: MaskRead,
  before: MaskRead,
  after: MaskRead,
  tolerance = MASK_READ_TOLERANCE,
): string | undefined {
  if (drawn.length !== before.length || before.length !== after.length) {
    return 'the masked elements changed while the shot was taken';
  }
  const close = (a: readonly number[], b: readonly number[]) =>
    a.every((v, k) => Number.isFinite(v) && Math.abs(v - (b[k] as number)) <= tolerance);
  for (let i = 0; i < drawn.length; i++) {
    const d = drawn[i];
    const b = before[i];
    const a = after[i];
    if (!d || !b || !a) return 'a masked element left the page while the shot was taken';
    const boxed = [d, b, a].map(hasArea);
    if (boxed.some((x) => x !== boxed[0])) {
      return 'a masked box went missing, shrank to nothing or appeared while the shot was taken';
    }
    if (!boxed[0]) continue;
    if (!close(d, b) || !close(b, a)) {
      return 'a masked element moved while the shot was taken';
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
