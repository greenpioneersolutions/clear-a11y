import { contrastRatio, relativeLuminance, type Rgb } from '@clear-a11y/core';
import { opaque } from './color-cues.js';
import type { RgbaImage } from './png.js';

/**
 * Grayscale: what a person who sees no colour (or a monochrome display) sees. Each colour becomes
 * the grey with the same WCAG relative luminance, so two colours keep their contrast ratio and
 * lose only their hue. Understanding 1.4.1 counts a 3:1 difference in lightness as a cue that isn't
 * colour, so a colour difference "survives" grayscale when its two colours are 3:1 or more apart.
 * https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
 */
export const GRAYSCALE_THRESHOLD = 3;

/** The sRGB channel value (0..255) whose linear light is `l` (0..1). */
function encode(l: number): number {
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

/** Pure: the grey with the same relative luminance as `c`. */
export function grayOf(c: Rgb): Rgb {
  const g = encode(relativeLuminance(c));
  return { r: g, g, b: g };
}

const css = (c: Rgb) => `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;

/** Pure: the grey a CSS colour turns into, painted over `under` (white by default). */
export function grayCss(color: string, under?: Rgb): string | undefined {
  const c = opaque(color, under);
  return c ? css(grayOf(c)) : undefined;
}

export interface GrayscaleColor {
  color: string;
  gray: string;
}

export interface GrayscalePair {
  a: string;
  b: string;
  /** Contrast between the two greys (the same as between the two colours). */
  ratio: number;
}

export interface GrayscaleTest {
  /** Each distinct colour and the grey it becomes. */
  grays: GrayscaleColor[];
  /** The pairs of colours that end up under 3:1 apart in grayscale (they look alike). */
  collapsed: GrayscalePair[];
  /** The lowest contrast between any two of the colours. */
  minRatio: number;
  /** Every pair stays 3:1 or more apart: the distinction the colours carry survives grayscale. */
  survives: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Pure: renders `colors` in grayscale and tests whether they can still be told apart: every pair
 * 3:1 or more apart in lightness. Colours that can't be parsed are left out; undefined when fewer
 * than two distinct colours remain.
 */
export function grayscaleTest(colors: readonly string[], under?: Rgb): GrayscaleTest | undefined {
  const parsed: { color: string; rgb: Rgb }[] = [];
  const seen = new Set<string>();
  for (const color of colors) {
    const rgb = opaque(color, under);
    if (!rgb) continue;
    const key = css(rgb);
    if (seen.has(key)) continue;
    seen.add(key);
    parsed.push({ color, rgb });
  }
  if (parsed.length < 2) return undefined;
  const collapsed: GrayscalePair[] = [];
  let minRatio = Infinity;
  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      const ratio = round2(contrastRatio(parsed[i]!.rgb, parsed[j]!.rgb));
      minRatio = Math.min(minRatio, ratio);
      if (ratio < GRAYSCALE_THRESHOLD)
        collapsed.push({ a: parsed[i]!.color, b: parsed[j]!.color, ratio });
    }
  }
  return {
    grays: parsed.map((p) => ({ color: p.color, gray: css(grayOf(p.rgb)) })),
    collapsed,
    minRatio,
    survives: collapsed.length === 0,
  };
}

/** Linear light of each sRGB channel value, for the pixel loop. */
const LINEAR = Array.from({ length: 256 }, (_, v) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

/** Pure: the image in grayscale, each pixel the grey with its relative luminance. Alpha is kept. */
export function grayscaleImage(img: RgbaImage): RgbaImage {
  const out = new Uint8Array(img.data.length);
  const cache = new Map<number, number>();
  for (let o = 0; o + 3 < img.data.length; o += 4) {
    const r = img.data[o]!;
    const g = img.data[o + 1]!;
    const b = img.data[o + 2]!;
    const key = (r << 16) | (g << 8) | b;
    let grey = cache.get(key);
    if (grey === undefined) {
      grey = encode(0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!);
      if (cache.size < 65_536) cache.set(key, grey);
    }
    out[o] = grey;
    out[o + 1] = grey;
    out[o + 2] = grey;
    out[o + 3] = img.data[o + 3]!;
  }
  return { width: img.width, height: img.height, data: out };
}

/**
 * Pure: the image with its grayscale copy to the right, `gap` white pixels apart, so a reviewer
 * sees the colour crop and what a person who sees no colour sees side by side.
 */
export function besideGrayscale(img: RgbaImage, gap = 8): RgbaImage {
  const gray = grayscaleImage(img);
  const width = img.width * 2 + gap;
  const data = new Uint8Array(width * img.height * 4).fill(255);
  const row = img.width * 4;
  for (let y = 0; y < img.height; y++) {
    const from = y * row;
    data.set(img.data.subarray(from, from + row), y * width * 4);
    data.set(gray.data.subarray(from, from + row), (y * width + img.width + gap) * 4);
  }
  return { width, height: img.height, data };
}
