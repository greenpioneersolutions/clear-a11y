/**
 * WCAG 2.x relative luminance and contrast ratio for colours already parsed into channels (see
 * `parseColor` in `@clear-a11y/core`). Pure.
 *
 * Same maths and signature as `contrastRatio` in #287, which moves it into `@clear-a11y/core`;
 * once that merges, import it from there and delete this file.
 */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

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
