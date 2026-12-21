import type { Rect } from '@clear-a11y/core';
import type { RgbaImage } from './png.js';

/**
 * Pure image helpers for keyboard/focus-not-visible evidence (#192 item 3): the crop without
 * focus, the crop with focus and the pixels that changed, side by side, so a reviewer sees before
 * and after at a glance.
 */

/** White gap between the panels, in px. */
export const PANEL_GAP = 8;
/** Largest panel strip encoded (pixels); a bigger crop keeps only the focused crop as evidence. */
export const MAX_PANEL_PIXELS = 1_500_000;
/** Color of a changed pixel in the diff mask. */
const CHANGED: readonly [number, number, number] = [204, 0, 0];

/** Integer rect inside `width` x `height`, or null when nothing of it is inside. */
export function clampRect(rect: Rect, width: number, height: number): Rect | null {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.height));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The part of `img` inside `rect` (clamped to the image), or null when none of it is. */
export function cropImage(img: RgbaImage, rect: Rect): RgbaImage | null {
  const r = clampRect(rect, img.width, img.height);
  if (!r) return null;
  const data = new Uint8Array(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const from = ((r.y + y) * img.width + r.x) * 4;
    data.set(img.data.subarray(from, from + r.width * 4), y * r.width * 4);
  }
  return { width: r.width, height: r.height, data };
}

/**
 * A copy of `target` in which the pixels inside `rect` (in the images' own coordinates) are taken
 * from `source`, so a diff of the two ignores that area. Both images must be the same size.
 * Returns the copy and how many pixels were replaced.
 */
export function copyRegion(
  source: RgbaImage,
  target: RgbaImage,
  rect: Rect,
): { image: RgbaImage; masked: number } {
  const data = new Uint8Array(target.data);
  const r = clampRect(rect, target.width, target.height);
  if (!r || source.width !== target.width || source.height !== target.height) {
    return { image: { ...target, data }, masked: 0 };
  }
  for (let y = r.y; y < r.y + r.height; y++) {
    const from = (y * target.width + r.x) * 4;
    data.set(source.data.subarray(from, from + r.width * 4), from);
  }
  return {
    image: { width: target.width, height: target.height, data },
    masked: r.width * r.height,
  };
}

/**
 * The diff mask: the focused crop faded to a light gray, with every pixel that differs from the
 * unfocused crop by more than `threshold` in some channel drawn solid red. Same size as the crops.
 */
export function diffMask(unfocused: RgbaImage, focused: RgbaImage, threshold = 8): RgbaImage {
  if (unfocused.width !== focused.width || unfocused.height !== focused.height) {
    throw new Error('image sizes differ');
  }
  const data = new Uint8Array(focused.data.length);
  for (let o = 0; o < data.length; o += 4) {
    const changed =
      Math.abs((unfocused.data[o] as number) - (focused.data[o] as number)) > threshold ||
      Math.abs((unfocused.data[o + 1] as number) - (focused.data[o + 1] as number)) > threshold ||
      Math.abs((unfocused.data[o + 2] as number) - (focused.data[o + 2] as number)) > threshold;
    if (changed) {
      data[o] = CHANGED[0];
      data[o + 1] = CHANGED[1];
      data[o + 2] = CHANGED[2];
    } else {
      const gray =
        0.2126 * (focused.data[o] as number) +
        0.7152 * (focused.data[o + 1] as number) +
        0.0722 * (focused.data[o + 2] as number);
      const faded = Math.round(255 - (255 - gray) * 0.25);
      data[o] = faded;
      data[o + 1] = faded;
      data[o + 2] = faded;
    }
    data[o + 3] = 255;
  }
  return { width: focused.width, height: focused.height, data };
}

/**
 * Three panels in a row, `gap` white pixels apart: the crop without focus, the crop with focus,
 * and the diff mask. Null when the strip would be larger than `maxPixels`.
 */
export function focusPanels(
  unfocused: RgbaImage,
  focused: RgbaImage,
  { gap = PANEL_GAP, maxPixels = MAX_PANEL_PIXELS }: { gap?: number; maxPixels?: number } = {},
): RgbaImage | null {
  if (unfocused.width !== focused.width || unfocused.height !== focused.height) return null;
  const w = focused.width;
  const width = w * 3 + gap * 2;
  if (w === 0 || focused.height === 0 || width * focused.height > maxPixels) return null;
  const mask = diffMask(unfocused, focused);
  const data = new Uint8Array(width * focused.height * 4).fill(255);
  const row = w * 4;
  for (let y = 0; y < focused.height; y++) {
    const from = y * row;
    const to = y * width * 4;
    data.set(unfocused.data.subarray(from, from + row), to);
    data.set(focused.data.subarray(from, from + row), to + (w + gap) * 4);
    data.set(mask.data.subarray(from, from + row), to + (w + gap) * 8);
  }
  return { width, height: focused.height, data };
}
