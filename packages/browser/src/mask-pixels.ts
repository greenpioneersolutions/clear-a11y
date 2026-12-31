import { decodePng, type RgbaImage } from './png.js';

/**
 * The check on the captured image of a masked screenshot (ADR 0035, Amendment 5). The DOM checks
 * read the page, not the image: a page's own CSS can hide or restyle Playwright's mask overlay
 * (`x-pw-glass { display: none }`, `:not(:defined) { visibility: hidden }`, opacity, a clip-path)
 * or the boxes drawn over text, and the page would still read as masked. So the image itself is
 * decoded, and every box that should be painted must be the mask colour in it, or the screenshot
 * is dropped. Everything here is pure.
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
 * 4. **Sampling.** In a larger box every pixel on its four edges (after shrinking) is checked, and
 *    inside it every 4th pixel on each axis (`MASK_PIXEL_GRID`). A hidden or transparent overlay
 *    fails at every sampled pixel, not only some, so a grid finds it at a bounded cost; text
 *    showing through a painted box would need a gap at least 4 pixels wide and tall to slip
 *    through. At most `MASK_PIXEL_BUDGET` pixels are checked per image, or the shot is refused.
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

/** Inside a box, every this many pixels on each axis are checked (all edge pixels are). */
export const MASK_PIXEL_GRID = 4;

/** Most pixels checked in one image; past it the screenshot is refused. */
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
 * The part of the viewport Playwright captures: `clip` cut to the viewport, as Playwright trims it,
 * or the whole viewport without one. Undefined when nothing is left.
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
  return right - x > 0 && bottom - y > 0
    ? { x, y, width: right - x, height: bottom - y }
    : undefined;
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
  grid?: number;
  budget?: number;
}

/**
 * True when every box in `rects` (image pixels) is painted `color` in `img`, by the rule in this
 * file's comment. Identical boxes are checked once. Pure.
 */
export function checkMaskPixels(
  img: RgbaImage,
  rects: readonly MaskBox[],
  color: readonly [number, number, number],
  options: MaskPixelOptions = {},
): MaskPixelCheck {
  const tol = options.tolerance ?? MASK_PIXEL_TOLERANCE;
  const grid = Math.max(1, Math.floor(options.grid ?? MASK_PIXEL_GRID));
  const budget = options.budget ?? MASK_PIXEL_BUDGET;
  const { width: W, height: H, data } = img;
  if (W < 1 || H < 1 || data.length !== W * H * 4) {
    return { ok: false, reason: 'the image has the wrong size' };
  }
  const [R, G, B] = color;
  let spent = 0;
  let bad: { x: number; y: number } | undefined;
  const painted = (x: number, y: number): boolean => {
    const i = (y * W + x) * 4;
    const ok =
      Math.abs((data[i] as number) - R) <= tol &&
      Math.abs((data[i + 1] as number) - G) <= tol &&
      Math.abs((data[i + 2] as number) - B) <= tol &&
      (data[i + 3] as number) >= 255 - tol;
    if (!ok) bad = { x, y };
    return ok;
  };
  const refuse = (): MaskPixelCheck => ({
    ok: false,
    reason: `a masked area is not the mask colour at image pixel (${bad?.x}, ${bad?.y})`,
  });
  const seen = new Set<string>();
  for (const r of rects) {
    if (![r.left, r.top, r.right, r.bottom].every(Number.isFinite)) {
      return { ok: false, reason: 'a masked box has no position' };
    }
    const key = `${r.left},${r.top},${r.right},${r.bottom}`;
    if (seen.has(key)) continue;
    seen.add(key);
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
    const cols = x1 - x0;
    const rows = y1 - y0;
    if (cols < MASK_PIXEL_SMALL || rows < MASK_PIXEL_SMALL) {
      if (++spent > budget) return { ok: false, reason: 'too many masked pixels to check' };
      const cx = Math.min(W - 1, Math.floor((vl + vr) / 2));
      const cy = Math.min(H - 1, Math.floor((vt + vb) / 2));
      if (!painted(cx, cy)) return refuse();
      continue;
    }
    // Edges whole, the inside on a grid.
    const innerCols = Math.max(0, Math.ceil((cols - 1) / grid) - 1);
    const innerRows = Math.max(0, Math.ceil((rows - 1) / grid) - 1);
    const cost = 2 * cols + 2 * (rows - 2) + innerCols * innerRows;
    if (spent + cost > budget) return { ok: false, reason: 'too many masked pixels to check' };
    spent += cost;
    const last = y1 - 1;
    for (let x = x0; x < x1; x++) {
      if (!painted(x, y0) || !painted(x, last)) return refuse();
    }
    for (let y = y0 + 1; y < last; y++) {
      if (!painted(x0, y) || !painted(x1 - 1, y)) return refuse();
      if ((y - y0) % grid !== 0) continue;
      for (let x = x0 + grid; x < x1 - 1; x += grid) {
        if (!painted(x, y)) return refuse();
      }
    }
  }
  return { ok: true, checked: spent };
}

/**
 * Decodes the PNG `png` captured from `clip` (or the whole viewport) and checks every box in
 * `boxes` (CSS px, viewport coordinates) is painted `color` in it. Refuses (never throws) when the
 * image can't be decoded, its size doesn't fit the area, or the colour can't be read. Pure.
 */
export function checkMaskedImage(
  png: Uint8Array,
  clip: ScreenshotArea | undefined,
  viewport: { width: number; height: number },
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
  const area = capturedArea(clip, viewport);
  if (!area) return { ok: false, reason: 'the captured area is empty' };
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
