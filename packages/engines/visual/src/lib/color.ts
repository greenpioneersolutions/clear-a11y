import {
  hslToSrgb,
  hwbToSrgb,
  labToXyzD50,
  oklabToLinearSrgb,
  polarToRect,
  predefinedToLinearSrgb,
  PREDEFINED_SPACES,
  toSrgb255,
  type Triple,
  xyzD50ToLinearSrgb,
} from './color-spaces.js';

/** An sRGB color with 0..255 channels and 0..1 alpha. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2.x relative luminance of an opaque sRGB color (0 = black, 1 = white). */
export function relativeLuminance(c: Pick<Rgba, 'r' | 'g' | 'b'>): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/** WCAG contrast ratio between two opaque colors, 1..21. */
export function contrastRatio(
  a: Pick<Rgba, 'r' | 'g' | 'b'>,
  b: Pick<Rgba, 'r' | 'g' | 'b'>,
): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Composites `fg` (with `fg.a * opacity`) over an opaque background. */
export function blend(fg: Rgba, bg: Pick<Rgba, 'r' | 'g' | 'b'>, opacity = 1): Rgba {
  const a = Math.max(0, Math.min(1, fg.a * opacity));
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

/** A component of a color function: a number with an optional unit, or `none` (read as 0). */
interface Component {
  value: number;
  unit: '' | '%' | 'deg' | 'grad' | 'rad' | 'turn';
}

// `\d+(?:\.\d*)?` rather than `\d+\.?\d*`: the two digit runs must not overlap, or a long run of
// digits backtracks in quadratic time (page CSS is untrusted input).
const COMPONENT = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/i;

function parseComponent(token: string): Component | undefined {
  if (token.toLowerCase() === 'none') return { value: 0, unit: '' };
  const m = COMPONENT.exec(token);
  if (!m) return undefined;
  return { value: Number(m[1]), unit: (m[2] ?? '').toLowerCase() as Component['unit'] };
}

/** A number, or a percentage of `full` (`50%` of 0.4 is 0.2). Angles are not numbers here. */
const num = (c: Component, full: number): number | undefined =>
  c.unit === '' ? c.value : c.unit === '%' ? (c.value / 100) * full : undefined;

/** A hue in degrees (`<number>` is degrees too). Percentages are not hues. */
const hue = (c: Component): number | undefined => {
  switch (c.unit) {
    case '':
    case 'deg':
      return c.value;
    case 'grad':
      return c.value * 0.9;
    case 'rad':
      return (c.value * 180) / Math.PI;
    case 'turn':
      return c.value * 360;
    default:
      return undefined;
  }
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const rgba = ([r, g, b]: Triple, a: number): Rgba => ({ r, g, b, a: clamp01(a) });
const all3 = (a: (number | undefined)[]): Triple | undefined =>
  a.length === 3 && a.every((v) => v !== undefined && Number.isFinite(v))
    ? (a as unknown as Triple)
    : undefined;

/** Splits the inside of `fn( ... )` into its channels and its alpha (legacy commas or `/`). */
function splitArgs(inner: string): { channels: string[]; alpha?: string } | undefined {
  const slash = inner.split('/');
  if (slash.length > 2) return undefined;
  const head = (slash[0] ?? '').trim();
  const tokens = head.includes(',')
    ? head.split(',').map((t) => t.trim())
    : head.split(/\s+/).filter(Boolean);
  if (slash.length === 2) return { channels: tokens, alpha: (slash[1] ?? '').trim() };
  // Legacy `rgba(r, g, b, a)` and `hsla(h, s, l, a)`.
  if (head.includes(',') && tokens.length === 4)
    return { channels: tokens.slice(0, 3), alpha: tokens[3] };
  return { channels: tokens };
}

/**
 * Splits `name( inner )` by hand, in linear time. A regex such as `^([a-z]+)\(\s*(.*?)\s*\)$`
 * backtracks in quadratic time on a long run of whitespace with no closing parenthesis, and page
 * CSS is untrusted input.
 */
function splitFunction(v: string): { name: string; inner: string } | undefined {
  const open = v.indexOf('(');
  if (open <= 0 || !v.endsWith(')')) return undefined;
  const name = v.slice(0, open);
  if (!/^[a-z]+$/.test(name)) return undefined;
  return { name, inner: v.slice(open + 1, -1).trim() };
}

function parseHex(hex: string): Rgba | undefined {
  if (!/^[\da-f]+$/i.test(hex) || ![3, 4, 6, 8].includes(hex.length)) return undefined;
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
  const byte = (i: number) => parseInt(full.slice(i, i + 2), 16);
  return { r: byte(0), g: byte(2), b: byte(4), a: full.length === 8 ? byte(6) / 255 : 1 };
}

/**
 * Parses a CSS color as `getComputedStyle` reports it, into sRGB 0..255 channels and 0..1 alpha:
 * `rgb()`/`rgba()` (legacy and space syntax), `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`,
 * `oklch()`, `color(<space> ...)` for every CSS Color 4 predefined space (`srgb`, `srgb-linear`,
 * `display-p3`, `a98-rgb`, `prophoto-rgb`, `rec2020`, `xyz`, `xyz-d50`, `xyz-d65`), `#hex` and
 * `transparent`. `none` reads as 0. Chromium reports `color-mix()` and relative colors in one of
 * these forms. A color outside the sRGB gamut is clipped per channel. Anything else (`calc()`,
 * system colors, an unknown space) is undefined: the caller skips it.
 */
export function parseCssColor(value: string): Rgba | undefined {
  const v = value.trim().toLowerCase();
  if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (v.startsWith('#')) return parseHex(v.slice(1));
  const fn = splitFunction(v);
  if (!fn) return undefined;
  const { name } = fn;
  const args = splitArgs(fn.inner);
  if (!args) return undefined;
  let alpha = 1;
  if (args.alpha !== undefined) {
    const a = parseComponent(args.alpha);
    const n = a && num(a, 1);
    if (n === undefined || !Number.isFinite(n)) return undefined;
    alpha = n;
  }

  if (name === 'color') {
    const [space, ...rest] = args.channels;
    if (!space || !PREDEFINED_SPACES.has(space)) return undefined;
    const ch = all3(rest.map((t) => parseComponent(t)).map((c) => c && num(c, 1)));
    const linear = ch && predefinedToLinearSrgb(space, ch);
    return linear && rgba(toSrgb255(linear), alpha);
  }

  const parts = args.channels.map(parseComponent);
  if (parts.length !== 3 || parts.some((p) => !p)) return undefined;
  const [c0, c1, c2] = parts as [Component, Component, Component];
  switch (name) {
    case 'rgb':
    case 'rgba': {
      const ch = all3([num(c0, 255), num(c1, 255), num(c2, 255)]);
      return ch && rgba(ch.map((c) => Math.max(0, Math.min(255, c))) as unknown as Triple, alpha);
    }
    case 'hsl':
    case 'hsla':
    case 'hwb': {
      // Saturation, lightness, whiteness and blackness are percentages; a bare number counts as one.
      const pct = (c: Component) => (c.unit === '' ? c.value / 100 : num(c, 1));
      const ch = all3([hue(c0), pct(c1), pct(c2)]);
      if (!ch) return undefined;
      const srgb =
        name === 'hwb' ? hwbToSrgb(ch) : hslToSrgb([ch[0], clamp01(ch[1]), clamp01(ch[2])]);
      return rgba(srgb.map((c) => clamp01(c) * 255) as unknown as Triple, alpha);
    }
    case 'lab':
    case 'lch': {
      const l = num(c0, 100);
      const ch =
        name === 'lab' ? all3([l, num(c1, 125), num(c2, 125)]) : all3([l, num(c1, 150), hue(c2)]);
      if (!ch) return undefined;
      const lab: Triple = name === 'lab' ? ch : polarToRect(ch);
      return rgba(toSrgb255(xyzD50ToLinearSrgb(labToXyzD50(lab))), alpha);
    }
    case 'oklab':
    case 'oklch': {
      const l = num(c0, 1);
      const ch =
        name === 'oklab' ? all3([l, num(c1, 0.4), num(c2, 0.4)]) : all3([l, num(c1, 0.4), hue(c2)]);
      if (!ch) return undefined;
      const lab: Triple = name === 'oklab' ? ch : polarToRect(ch);
      return rgba(toSrgb255(oklabToLinearSrgb(lab)), alpha);
    }
    default:
      return undefined;
  }
}

/**
 * WCAG "large scale" text: at least 18pt (24px), or 14pt (18.66px) and bold.
 * Large text needs 3:1 instead of 4.5:1 (SC 1.4.3).
 */
export function isLargeText(fontSizePx: number, fontWeight: number): boolean {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
}

/** Minimum contrast for text under SC 1.4.3. */
export function textContrastThreshold(fontSizePx: number, fontWeight: number): number {
  return isLargeText(fontSizePx, fontWeight) ? 3 : 4.5;
}

/** Minimum contrast for user interface components and graphics under SC 1.4.11. */
export const NON_TEXT_CONTRAST_THRESHOLD = 3;
