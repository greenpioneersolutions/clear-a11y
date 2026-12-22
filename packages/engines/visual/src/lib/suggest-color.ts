import { blend, contrastRatio, type Rgba } from './color.js';
import { linearToSrgb, oklabToLinearSrgb, srgbToLinear, type Triple } from './color-spaces.js';
import { percentile } from './pixels.js';

/** Linear sRGB to OkLab (Björn Ottosson's published matrices, as CSS Color 4 uses). */
export function linearSrgbToOklab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** `#rrggbb` for an sRGB color (channels rounded, alpha dropped). */
export function toHex(c: Pick<Rgba, 'r' | 'g' | 'b'>): string {
  const h = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

const inGamut = (v: Triple) => v.every((x) => x >= -1e-6 && x <= 1 + 1e-6);

/**
 * The OkLab color with lightness `l` and the hue of `(a, b)`, as 0..255 sRGB channels. When that
 * lightness can't keep the chroma inside sRGB, the chroma is reduced until it fits (same hue), so
 * the suggestion is a color a screen shows as computed rather than a clipped one.
 */
function atLightness(l: number, a: number, b: number): Rgba {
  let lin = oklabToLinearSrgb([l, a, b]);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinearSrgb([l, a * mid, b * mid]))) lo = mid;
      else hi = mid;
    }
    lin = oklabToLinearSrgb([l, a * lo, b * lo]);
  }
  const enc = (v: number) => Math.round(Math.max(0, Math.min(1, linearToSrgb(v))) * 255);
  return { r: enc(lin[0]), g: enc(lin[1]), b: enc(lin[2]), a: 1 };
}

export interface ColorSuggestionInput {
  /** The text color now. */
  color: Rgba;
  /** The element's effective opacity, which a new color doesn't change. */
  opacity: number;
  /** The real background pixels under the glyphs (a sample). One color for a solid background. */
  backgrounds: readonly Rgba[];
  /** The ratio to reach: 4.5, 3 for large text or symbols. */
  threshold: number;
}

export interface ColorSuggestion {
  /** `#rrggbb`. */
  hex: string;
  color: Rgba;
  /** The contrast the suggestion reaches behind 90% of the glyph pixels, rounded down. */
  ratio: number;
  /**
   * Darker or lighter than the color now, or `same`: the color itself, fully opaque, already
   * reaches the threshold (its alpha, or the opacity the caller left out, was the problem).
   */
  direction: 'darker' | 'lighter' | 'same';
  /**
   * Set when no color works at the element's opacity (shown here) and the suggestion assumes the
   * opacity is removed.
   */
  withoutOpacity?: number;
}

/** Lightness steps searched each way (OkLab L runs 0..1). */
const STEP = 0.005;

/**
 * Pure: the nearest color with the same hue whose contrast ratio is at least `threshold` against
 * the background behind 90% of the glyph pixels (the bar under which the rule reports `likely`),
 * with the element's opacity applied. Only lightness moves (in OkLab, so the change looks even),
 * darker and lighter, and the smaller change wins; chroma is reduced only where sRGB can't hold
 * it. When the color itself, fully opaque, already reaches the threshold, that color comes back
 * (`same`). Undefined when no color of that hue reaches the threshold: a background with both light
 * and dark areas behind the text, or an opacity that is too low, needs a scrim or a new layout
 * instead.
 */
export function suggestTextColor(input: ColorSuggestionInput): ColorSuggestion | undefined {
  const { opacity, backgrounds, threshold } = input;
  if (!backgrounds.length || opacity <= 0) return undefined;
  const score = (c: Rgba) =>
    percentile(
      backgrounds.map((bg) => contrastRatio(blend(c, bg, opacity), bg)),
      10,
    );
  const [l0, a, b] = linearSrgbToOklab([
    srgbToLinear(input.color.r / 255),
    srgbToLinear(input.color.g / 255),
    srgbToLinear(input.color.b / 255),
  ]);
  const same = atLightness(Math.max(0, Math.min(1, l0)), a, b);
  const sameRatio = score(same);
  if (sameRatio >= threshold)
    return {
      hex: toHex(same),
      color: same,
      ratio: Math.floor(sameRatio * 100) / 100,
      direction: 'same',
    };
  const search = (sign: -1 | 1): { color: Rgba; ratio: number; delta: number } | undefined => {
    for (let l = l0 + sign * STEP; sign < 0 ? l > -STEP : l < 1 + STEP; l += sign * STEP) {
      const color = atLightness(Math.max(0, Math.min(1, l)), a, b);
      const ratio = score(color);
      if (ratio >= threshold) return { color, ratio, delta: Math.abs(l - l0) };
    }
    return undefined;
  };
  const darker = search(-1);
  const lighter = search(1);
  const best = darker && (!lighter || darker.delta <= lighter.delta) ? darker : lighter;
  if (!best) return undefined;
  return {
    hex: toHex(best.color),
    color: best.color,
    ratio: Math.floor(best.ratio * 100) / 100,
    direction: best === darker ? 'darker' : 'lighter',
  };
}
