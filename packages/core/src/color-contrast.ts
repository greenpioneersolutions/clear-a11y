/**
 * WCAG 2.x relative luminance and contrast ratio for colours already parsed into channels (see
 * `parseColor`). Shared by engines that compare computed CSS colours, such as engine-states'
 * colour-only checks, which may not import engine-visual. Pure: no browser or AI deps.
 *
 * engine-visual and engine-keyboard keep their own pixel maths: they linearise with the sRGB
 * threshold 0.04045, where this uses WCAG 2.x's 0.03928. The two agree for every whole-number
 * channel 0..255 and differ only for fractional channels between about 10.02 and 10.31.
 */
import type { Rgba } from './color-family.js';

/** An opaque colour as channels 0..255. Any alpha is ignored. */
export type Rgb = Pick<Rgba, 'r' | 'g' | 'b'>;

const channel = (v: number): number => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2.x relative luminance of an opaque colour: 0 for black, 1 for white. */
export function relativeLuminance(c: Rgb): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/** WCAG 2.x contrast ratio between two opaque colours, 1 to 21, in either order. Not rounded. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
