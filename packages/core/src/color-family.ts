/**
 * Colour families that mark a form field's state (red and amber for errors, green for success),
 * shared by engine-states (`states/error-color-only`, `states/valid-color-only`) and engine-at
 * (`at/error-not-identified`), which may not import each other, and the everyday hue names
 * engine-states uses for colour-coded content (`hueName`). Pure: no browser or AI deps.
 */

/** A colour as channels 0..255 and alpha 0..1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NUM = '[-+]?[\\d.]+(?:e[-+]?\\d+)?%?';
const RGB_RE = new RegExp(
  `rgba?\\(\\s*(${NUM})[,\\s]+(${NUM})[,\\s]+(${NUM})(?:\\s*[,/]\\s*(${NUM}))?\\s*\\)`,
  'i',
);
const FN_RE = new RegExp(
  `(oklch|oklab|color)\\(\\s*(?:srgb\\s+)?(${NUM})\\s+(${NUM})\\s+(${NUM})(?:\\s*/\\s*(${NUM}))?\\s*\\)`,
  'i',
);

const num = (v: string, percentOf = 1): number =>
  v.endsWith('%') ? (parseFloat(v) / 100) * percentOf : Number(v);

/** OKLab to sRGB 0..255 (Björn Ottosson's matrices), clamped to the sRGB gamut. */
function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((v) => {
    const c = Math.min(1, Math.max(0, v));
    return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  }) as [number, number, number];
}

/**
 * Parses a computed colour into channels 0..255 and alpha 0..1. Chrome keeps the author's colour
 * space in computed styles, so besides `rgb()`/`rgba()` this reads `oklch()`, `oklab()` and
 * `color(srgb ...)` (Tailwind v4 and `color-mix()` produce those).
 */
export function parseColor(color: string): Rgba | undefined {
  const rgb = RGB_RE.exec(color);
  if (rgb) {
    return {
      r: num(rgb[1]!, 255),
      g: num(rgb[2]!, 255),
      b: num(rgb[3]!, 255),
      a: rgb[4] === undefined ? 1 : num(rgb[4]),
    };
  }
  const fn = FN_RE.exec(color);
  if (!fn) return undefined;
  const kind = fn[1]!.toLowerCase();
  const [x, y, z] = [fn[2]!, fn[3]!, fn[4]!];
  const a = fn[5] === undefined ? 1 : num(fn[5]);
  if (kind === 'color') {
    if (!/color\(\s*srgb\s/i.test(color)) return undefined;
    return { r: num(x) * 255, g: num(y) * 255, b: num(z) * 255, a };
  }
  const L = num(x);
  let A: number;
  let B: number;
  if (kind === 'oklch') {
    const C = num(y, 0.4);
    const h = (parseFloat(z) * Math.PI) / 180;
    A = C * Math.cos(h);
    B = C * Math.sin(h);
  } else {
    A = num(y, 0.4);
    B = num(z, 0.4);
  }
  const [r, g, b] = oklabToRgb(L, A, B);
  return { r, g, b, a };
}

/**
 * HSL-style measures of a colour: the largest channel, chroma (largest minus smallest channel,
 * 0..255), hue in degrees 0..360 (NaN when chroma is 0), lightness 0..1 and HSL saturation 0..1.
 */
function hsl(c: Rgba): {
  max: number;
  chroma: number;
  hue: number;
  light: number;
  saturation: number;
} {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const chroma = max - min;
  let hue: number;
  if (max === c.r) hue = (60 * (c.g - c.b)) / chroma;
  else if (max === c.g) hue = 60 * ((c.b - c.r) / chroma) + 120;
  else hue = 60 * ((c.r - c.g) / chroma) + 240;
  if (hue < 0) hue += 360;
  const light = (max + min) / 2 / 255;
  const saturation = chroma / 255 / (1 - Math.abs(2 * light - 1) || 1);
  return { max, chroma, hue, light, saturation };
}

/** The colour families that mark a field's state: errors (red, orange, amber) and success (green). */
export type ColorFamily = 'red' | 'amber' | 'green';

/**
 * Sorts a colour that is already parsed into channels (see `colorFamily`). For callers that parse
 * colours their own way, such as engine-at, which reads only the `rgb()` form its probe returns.
 */
export function rgbaColorFamily(c: Rgba): ColorFamily | undefined {
  if (c.a < 0.3) return undefined;
  const { max, chroma, hue, saturation } = hsl(c);
  if (chroma === 0) return undefined;
  if (max === c.r && c.r - Math.max(c.g, c.b) >= 16 && (hue <= 15 || hue >= 340)) return 'red';
  if (max === c.r && hue > 15 && hue <= 45 && chroma >= 40 && saturation >= 0.6) return 'amber';
  if (max === c.g && hue >= 75 && hue <= 165 && chroma >= 24 && saturation >= 0.25) return 'green';
  return undefined;
}

/**
 * Sorts a computed colour (any form `parseColor` reads) into the families sites use to mark a
 * field's state, or `undefined` for any other colour (greys, blues, purples, teals, browns,
 * near-whites, nearly transparent).
 *
 * - `red`: a hue from 20° on the pink side to 15° on the orange side of pure red, clearly more red
 *   than green or blue, so not a warm grey. Pale pinks count, because error backgrounds use them.
 * - `amber`: orange to amber, hue above 15° up to 45°, saturated (HSL saturation 0.6 or more) and
 *   not pale (channels at least 40 apart), so tan, brown, cream and the yellow of focus styles
 *   (GOV.UK's #ffdd00 is 52°) don't count. Pale orange and amber warning backgrounds do.
 * - `green`: hue 75° to 165°, green the largest channel, saturation 0.25 or more and channels at
 *   least 24 apart, so pale green success backgrounds count and sage greys and teal don't.
 */
export function colorFamily(color: string): ColorFamily | undefined {
  const c = parseColor(color);
  return c ? rgbaColorFamily(c) : undefined;
}

/** Colour names people use in instructions and legends. */
export type HueName = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'brown';

/**
 * The everyday name of a computed colour's hue (any form `parseColor` reads), or `undefined` for
 * greys, black, white, nearly transparent and colours too dull to name (channels less than 24
 * apart or HSL saturation under 0.2). Hue bands: red 345° to 15°, orange to 40°, yellow to 70°,
 * green to 170°, blue to 255°, purple to 290°, pink to 345°. Dark oranges and reds (lightness
 * under 0.3, saturation under 0.75) are brown. Used by engine-states to match colour-coded content
 * with the colour words that explain it.
 */
export function hueName(color: string): HueName | undefined {
  const c = parseColor(color);
  if (!c || c.a < 0.3) return undefined;
  const { chroma, hue, light, saturation } = hsl(c);
  if (chroma < 24) return undefined;
  if (saturation < 0.2) return undefined;
  if (hue >= 345 || hue <= 15) return 'red';
  if (hue <= 40) return light < 0.3 && saturation < 0.75 ? 'brown' : 'orange';
  if (hue <= 70) return 'yellow';
  if (hue <= 170) return 'green';
  if (hue <= 255) return 'blue';
  if (hue <= 290) return 'purple';
  return 'pink';
}
