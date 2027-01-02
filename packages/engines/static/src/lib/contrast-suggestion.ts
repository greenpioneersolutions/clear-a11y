import { contrastRatio, type Rgb } from '@clear-a11y/core';
import type { NodeResult } from 'axe-core';

/**
 * A suggested passing color for an axe `color-contrast` violation (#188 item 4): the nearest color
 * with the same hue whose contrast ratio against the other color is above the ratio axe asked for.
 *
 * engine-visual suggests colors for its own pixel measurements the same way (OkLab lightness only,
 * chroma reduced only to stay inside sRGB). Engines don't import each other, so this small pure
 * copy works on the two flat colors axe reports instead of real background pixels.
 */

type Triple = [number, number, number];

/** What axe reported for one `color-contrast` node: both colors and the ratio it needed. */
export interface AxeContrastData {
  /** Text color, opaque (axe has already applied the element's opacity and alpha). */
  fg: Rgb;
  /** Background color, opaque. */
  bg: Rgb;
  /** The ratio axe asked for: 4.5, or 3 for large text (or an author's custom `options`). */
  threshold: number;
}

export interface ContrastSuggestion {
  /** Which color to change: the text color, or the background when no text color works. */
  part: 'text' | 'background';
  /** `#rrggbb`. */
  hex: string;
  /** Contrast ratio with the suggestion, rounded down to two decimals. */
  ratio: number;
  /** Darker or lighter than the color it replaces. */
  direction: 'darker' | 'lighter';
  /** The color it replaces, `#rrggbb`. */
  from: string;
  /** The color that stays, `#rrggbb`. */
  other: string;
  threshold: number;
}

/** Parses `#rrggbb` or `#rgb`, the only forms axe's `toHexString` writes. Anything else: undefined. */
export function parseHex(value: unknown): Rgb | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.trim().toLowerCase();
  if (!/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/.test(s)) return undefined;
  const h =
    s.length === 4
      ? s
          .slice(1)
          .split('')
          .map((c) => c + c)
          .join('')
      : s.slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

/** `#rrggbb` for channels 0..255 (rounded and clamped). */
export function toHex(c: Rgb): string {
  const h = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Parses axe's `expectedContrastRatio` (`"4.5:1"`, or a number). Undefined unless it is 1..21. */
export function parseRatio(value: unknown): number | undefined {
  let n: number | undefined;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string') {
    const m = /^(\d{1,2}(?:\.\d{1,3})?):1$/.exec(value.trim());
    n = m ? Number(m[1]) : undefined;
  }
  return n !== undefined && Number.isFinite(n) && n > 1 && n <= 21 ? n : undefined;
}

/**
 * Pure: the colors and required ratio from an axe `color-contrast` node, when axe reported all
 * three and nothing else took part. Undefined when a color is missing or isn't a plain hex, and
 * when a text shadow was part of axe's calculation (the ratio is then not the text against the
 * background alone).
 */
export function axeContrastData(
  node: Pick<NodeResult, 'any' | 'all' | 'none'>,
): AxeContrastData | undefined {
  for (const check of [...(node.any ?? []), ...(node.all ?? []), ...(node.none ?? [])]) {
    const data: unknown = check.data;
    if (!data || typeof data !== 'object' || !('fgColor' in data)) continue;
    const d = data as Record<string, unknown>;
    if (d['shadowColor'] !== undefined && d['shadowColor'] !== null) return undefined;
    const fg = parseHex(d['fgColor']);
    const bg = parseHex(d['bgColor']);
    const threshold = parseRatio(d['expectedContrastRatio']);
    return fg && bg && threshold !== undefined ? { fg, bg, threshold } : undefined;
  }
  return undefined;
}

const toLinear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number): number =>
  v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;

/** sRGB 0..255 to OkLab (Björn Ottosson's published matrices, as CSS Color 4 uses). */
export function rgbToOklab(c: Rgb): Triple {
  const [r, g, b] = [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (v: Triple) => v.every((x) => x >= -1e-6 && x <= 1 + 1e-6);

/**
 * The color with OkLab lightness `l` and the hue of `(a, b)`, as whole sRGB channels. When that
 * lightness can't hold the chroma inside sRGB, the chroma is reduced until it fits (same hue).
 */
function atLightness(l: number, a: number, b: number): Rgb {
  let lin = oklabToLinear([l, a, b]);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinear([l, a * mid, b * mid]))) lo = mid;
      else hi = mid;
    }
    lin = oklabToLinear([l, a * lo, b * lo]);
  }
  const enc = (v: number) => Math.round(Math.max(0, Math.min(1, fromLinear(v))) * 255);
  return { r: enc(lin[0]), g: enc(lin[1]), b: enc(lin[2]) };
}

/** Lightness steps searched each way before the nearest passing lightness is narrowed down. */
const STEP = 0.01;

/**
 * Pure: the nearest lightness of `color` (same hue) whose contrast ratio against `other` is above
 * `threshold`. Searches darker and lighter; the smaller change wins. Undefined when neither way
 * gets there.
 */
function nearest(
  color: Rgb,
  other: Rgb,
  threshold: number,
): { color: Rgb; ratio: number; direction: 'darker' | 'lighter' } | undefined {
  const [l0, a0, b0] = rgbToOklab(color);
  // A gray stays exactly gray: the published matrices leave a trace of chroma (about 1e-8) that
  // can tip one channel's rounding at the boundary the search lands on.
  const gray = color.r === color.g && color.g === color.b;
  const [a, b] = gray ? [0, 0] : [a0, b0];
  // axe passes a ratio strictly above the threshold (`contrast > expected`), so the suggestion does too.
  const passes = (c: Rgb) => contrastRatio(c, other) > threshold;
  const search = (sign: -1 | 1) => {
    let prev = l0;
    for (let i = 1; ; i++) {
      const l = Math.max(0, Math.min(1, l0 + sign * i * STEP));
      if (passes(atLightness(l, a, b))) {
        // Narrow down between the last lightness that failed and the first that passes.
        let fail = prev;
        let pass = l;
        for (let j = 0; j < 20; j++) {
          const mid = (fail + pass) / 2;
          if (passes(atLightness(mid, a, b))) pass = mid;
          else fail = mid;
        }
        const found = atLightness(pass, a, b);
        return { color: found, ratio: contrastRatio(found, other), delta: Math.abs(pass - l0) };
      }
      if (l === 0 || l === 1) return undefined;
      prev = l;
    }
  };
  const darker = search(-1);
  const lighter = search(1);
  const best = darker && (!lighter || darker.delta <= lighter.delta) ? darker : lighter;
  if (!best) return undefined;
  return {
    color: best.color,
    ratio: best.ratio,
    direction: best === darker ? 'darker' : 'lighter',
  };
}

const floor2 = (n: number) => Math.floor(n * 100) / 100;

/**
 * Pure: the nearest passing color for an axe contrast failure. First the text color: only its
 * OkLab lightness moves, darker or lighter, whichever is the smaller change. When no text color of
 * that hue gets above the threshold (only possible above about 4.58:1, such as a custom AAA ratio
 * on a mid-gray background), the background color is moved the same way instead. Undefined when
 * the pair is already above the threshold or neither color can get there.
 */
export function suggestContrastColor(input: AxeContrastData): ContrastSuggestion | undefined {
  const { fg, bg, threshold } = input;
  if (contrastRatio(fg, bg) > threshold) return undefined;
  const text = nearest(fg, bg, threshold);
  if (text)
    return {
      part: 'text',
      hex: toHex(text.color),
      ratio: floor2(text.ratio),
      direction: text.direction,
      from: toHex(fg),
      other: toHex(bg),
      threshold,
    };
  const back = nearest(bg, fg, threshold);
  if (!back) return undefined;
  return {
    part: 'background',
    hex: toHex(back.color),
    ratio: floor2(back.ratio),
    direction: back.direction,
    from: toHex(bg),
    other: toHex(fg),
    threshold,
  };
}

/** The fix sentence for a suggestion. Never claims the page passes: it names the ratio reached. */
export function contrastSuggestionFix(s: ContrastSuggestion): string {
  if (s.part === 'text')
    return `Change the text color to one with a contrast ratio of at least ${s.threshold}:1 against its background (${s.other}). The nearest color with the same hue as the text color now (${s.from}) is ${s.hex}, ${s.direction}: ${s.ratio}:1.`;
  return `No color with the same hue as the text color now (${s.other}) gets above ${s.threshold}:1 on this background, so change the background color instead. The nearest background color with the same hue as now (${s.from}) is ${s.hex}, ${s.direction}: ${s.ratio}:1 against the text color.`;
}

/** The `evidence.data` keys for a suggestion, in the shape engine-visual uses. */
export function contrastSuggestionData(s: ContrastSuggestion): Record<string, string | number> {
  return {
    suggestedColor: s.hex,
    suggestedRatio: s.ratio,
    ...(s.part === 'background' ? { suggestedFor: 'background' } : {}),
  };
}
