import type { Rect } from '@clear-a11y/core';

export type Rgb = [number, number, number];

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8Array;
}

export interface TextContrast {
  ratio: number;
  foreground: Rgb;
  background: Rgb;
}

/** Decodes an 8-bit PNG (gray, gray+alpha, RGB, RGBA, palette; non-interlaced). Implemented in Task 7. */
export function decodePng(_bytes: Uint8Array): RgbaImage {
  throw new Error('decodePng: not implemented');
}

/** Encodes RGBA pixels as a PNG. Implemented in Task 7. */
export function encodePng(_image: RgbaImage): Uint8Array {
  throw new Error('encodePng: not implemented');
}

/** Crops to `rect` (pixels), clamped to the image. Implemented in Task 7. */
export function cropImage(_image: RgbaImage, _rect: Rect): RgbaImage {
  throw new Error('cropImage: not implemented');
}

/** WCAG 2.x relative luminance of an sRGB color. Implemented in Task 7. */
export function relativeLuminance(_rgb: Rgb): number {
  throw new Error('relativeLuminance: not implemented');
}

/** WCAG 2.x contrast ratio, 1..21. Implemented in Task 7. */
export function contrastRatio(_a: Rgb, _b: Rgb): number {
  throw new Error('contrastRatio: not implemented');
}

/**
 * Text contrast inside `rect` (pixels): background = the most common color, foreground = the
 * color farthest in luminance from it among pixels covering at least 2% of the area.
 * Undefined when the region is empty or a single color. Implemented in Task 7.
 */
export function textContrast(_image: RgbaImage, _rect: Rect): TextContrast | undefined {
  throw new Error('textContrast: not implemented');
}

/** Fraction (0..1) of pixels that differ by more than `tolerance` per channel; images of different sizes are 1. Implemented in Task 7. */
export function imageDifference(_a: RgbaImage, _b: RgbaImage, _tolerance?: number): number {
  throw new Error('imageDifference: not implemented');
}
