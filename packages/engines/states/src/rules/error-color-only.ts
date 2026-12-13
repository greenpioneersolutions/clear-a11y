import type { RuleMeta } from '@clear-a11y/core';

export const errorColorOnlyRule: RuleMeta = {
  id: 'states/error-color-only',
  engine: 'engine-states',
  wcag: ['1.4.1', '3.3.1'],
  tier: 'likely',
  title: 'Form error shown by colour alone',
  description:
    'A form field in error is marked only by turning red (its border, background, outline, shadow or text colour). Some text on the page may say that something is wrong, but no text, icon or linked message says which field. People who cannot tell red from other colours, and screen reader users, cannot find the field that needs fixing.',
  fix: 'Identify every field in error in text: a message next to the field that says what is wrong, linked with aria-describedby (and aria-invalid="true" on the field), and an error summary at the top that names and links each field. Keep the red as an extra cue.',
};

/** Computed styles of a form control, as `getComputedStyle` returns them. */
export interface RawLook {
  /** Top, right, bottom and left border. */
  border: { color: string; style: string; width: string }[];
  outline: { color: string; style: string; width: string };
  backgroundColor: string;
  color: string;
  boxShadow: string;
  backgroundImage: string;
}

/** The parts of a control's look that can carry an error colour. */
export interface FieldLook {
  /** Colours of the border sides that are drawn. */
  borderColors: string[];
  /** Outline colour when an outline is drawn. */
  outlineColor: string | null;
  backgroundColor: string;
  color: string;
  shadowColors: string[];
  /** Thickness of the visible edge in px: widest border side + outline + widest shadow spread. */
  edgeWidth: number;
  backgroundImage: string;
}

export type ErrorChannel = 'border' | 'outline' | 'background' | 'shadow' | 'text';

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
export function parseColor(
  color: string,
): { r: number; g: number; b: number; a: number } | undefined {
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

const STOPWORDS = new Set([
  'your',
  'with',
  'this',
  'that',
  'from',
  'have',
  'enter',
  'please',
  'field',
  'must',
  'there',
  'what',
  'when',
  'which',
  'will',
  'would',
  'about',
  'required',
  'optional',
  'select',
  'choose',
]);

/**
 * True when `text` (an error summary, an alert, text that appeared after a submit) names the field
 * labelled `name`: one of the label's significant words (4 letters or more, not a filler word) is
 * a whole word of the text, so "Email is required" names "Email address". A label with no such word
 * ("Age") must appear whole. Matching on words errs towards "named", so it can miss a barrier but
 * not invent one.
 */
export function namesField(name: string, text: string): boolean {
  const norm = (t: string) =>
    ` ${t
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()} `;
  const label = norm(name);
  const hay = norm(text);
  if (label.trim() === '' || hay.trim() === '') return false;
  const words = label
    .trim()
    .split(' ')
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  if (words.length > 0) return words.some((w) => hay.includes(` ${w} `));
  return label.trim().length >= 2 && hay.includes(label);
}

/**
 * True for the colours sites use to mark errors: a visible red (hue from 20° on the pink side to
 * 15° on the orange side of pure red, and clearly more red than green or blue, so not a warm grey).
 * Pale pinks count, because error backgrounds use them; orange, purple and greys don't.
 */
export function isErrorColor(color: string): boolean {
  const c = parseColor(color);
  if (!c || c.a < 0.3) return false;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  if (max !== c.r || max === min) return false;
  if (c.r - Math.max(c.g, c.b) < 16) return false;
  let hue = (60 * (c.g - c.b)) / (max - min);
  if (hue < 0) hue += 360;
  return hue <= 15 || hue >= 340;
}

const px = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const drawn = (style: string, width: string) =>
  style !== 'none' && style !== 'hidden' && px(width) > 0;

/** Splits a computed `box-shadow` into its shadows (commas inside `rgb()` don't split). */
function shadows(boxShadow: string): { color: string; spread: number }[] {
  if (!boxShadow || boxShadow === 'none') return [];
  const out: { color: string; spread: number }[] = [];
  let depth = 0;
  let start = 0;
  const parts: string[] = [];
  for (let i = 0; i < boxShadow.length; i++) {
    const ch = boxShadow[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(boxShadow.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(boxShadow.slice(start));
  for (const part of parts) {
    const color = /rgba?\([^)]*\)/i.exec(part)?.[0] ?? '';
    const lengths = part.replace(/rgba?\([^)]*\)/i, '').match(/-?[\d.]+px/g) ?? [];
    out.push({ color, spread: lengths[3] ? px(lengths[3]) : 0 });
  }
  return out;
}

/** Turns computed styles into the parts of the look that can carry an error colour. */
export function toLook(raw: RawLook): FieldLook {
  const sides = raw.border.filter((s) => drawn(s.style, s.width));
  const outline = drawn(raw.outline.style, raw.outline.width) ? raw.outline : null;
  const sh = shadows(raw.boxShadow);
  return {
    borderColors: sides.map((s) => s.color),
    outlineColor: outline ? outline.color : null,
    backgroundColor: raw.backgroundColor,
    color: raw.color,
    shadowColors: sh.map((s) => s.color),
    edgeWidth:
      Math.max(0, ...sides.map((s) => px(s.width))) +
      (outline ? px(outline.width) : 0) +
      Math.max(0, ...sh.map((s) => s.spread)),
    backgroundImage: raw.backgroundImage || 'none',
  };
}

/** The channels that show an error colour in `error` but not in `valid`, in a fixed order. */
export function errorColorChannels(valid: FieldLook, error: FieldLook): ErrorChannel[] {
  const red = (colors: readonly (string | null)[]) =>
    colors.some((c) => c !== null && isErrorColor(c));
  const pairs: [ErrorChannel, (l: FieldLook) => (string | null)[]][] = [
    ['border', (l) => l.borderColors],
    ['outline', (l) => [l.outlineColor]],
    ['background', (l) => [l.backgroundColor]],
    ['shadow', (l) => l.shadowColors],
    ['text', (l) => [l.color]],
  ];
  return pairs.filter(([, get]) => red(get(error)) && !red(get(valid))).map(([ch]) => ch);
}

/** What the engine saw for one field in its error state, compared with its valid look. */
export interface ErrorColorOnlyInput {
  /** The field's valid look: before submitting, or a field of the same kind with no error colour. */
  valid: FieldLook;
  /** The field's look in the error state. */
  error: FieldLook;
  /** The field has focus (focus styles change colours too). */
  focused: boolean;
  ariaInvalid: string | null;
  /** aria-describedby or aria-errormessage points at visible, non-empty text. */
  linkedMessage: boolean;
  /** Text next to the field (in its own container, outside its label) that may describe the error. */
  nearbyText: boolean;
  /** An icon next to the field (img, svg, role="img" or CSS generated content). */
  icon: boolean;
  /** Text elsewhere on the page names the field's label or links to it (an error summary entry). */
  namedElsewhere: boolean;
}

/**
 * Pure check for states/error-color-only. Reports (with the channels that turned red) when the
 * field's error look differs from its valid look only by an error colour, and nothing that isn't
 * colour identifies the field: no text next to it or naming it, no icon, no thicker edge, and not
 * aria-invalid with a linked visible message. `likely`: red is a strong but not certain sign of an
 * error, and the engine can't read what an icon or a nearby text means.
 */
export function detectErrorColorOnly(
  input: ErrorColorOnlyInput,
): { channels: ErrorChannel[] } | undefined {
  if (input.focused) return undefined;
  const channels = errorColorChannels(input.valid, input.error);
  if (channels.length === 0) return undefined;
  if (input.error.edgeWidth >= input.valid.edgeWidth + 1) return undefined; // a shape cue
  if (
    input.error.backgroundImage !== 'none' &&
    input.error.backgroundImage !== input.valid.backgroundImage
  )
    return undefined; // an icon drawn inside the field
  if (input.icon || input.nearbyText || input.namedElsewhere) return undefined;
  if (input.ariaInvalid === 'true' && input.linkedMessage) return undefined;
  return { channels };
}

/** A form control on a page that may load with its errors already shown. */
export interface RenderedField {
  selector: string;
  /** Fields are compared only within a group: the same form and the same kind of control. */
  group: string;
  look: RawLook;
  /**
   * The page shows some sign of an error state for this field: it is aria-invalid, it or its
   * wrapper has an error class or id, or an alert with text is visible.
   */
  errorSign: boolean;
  /** Fails native constraint validation in a form that validates (the browser describes it). */
  nativeInvalid: boolean;
  focused: boolean;
}

/** A field that shows an error colour, with the look of a field in the same group that doesn't. */
export interface RenderedCandidate {
  selector: string;
  /** The field whose look stands for the valid look. */
  reference: string;
  valid: FieldLook;
  error: FieldLook;
}

/**
 * Picks the fields of a page that loads in an error state: in each group, fields that show an
 * error colour are compared with the most common look among the fields that don't. A group where
 * every field is red (or the only field) has no valid look to compare with, so it is skipped.
 */
export function pickRenderedErrors(fields: readonly RenderedField[]): RenderedCandidate[] {
  const NEUTRAL = toLook({
    border: [],
    outline: { color: '', style: 'none', width: '0px' },
    backgroundColor: 'rgba(0, 0, 0, 0)',
    color: 'rgb(0, 0, 0)',
    boxShadow: 'none',
    backgroundImage: 'none',
  });
  const groups = new Map<string, { field: RenderedField; look: FieldLook; red: boolean }[]>();
  for (const field of fields) {
    if (field.focused) continue;
    const look = toLook(field.look);
    const list = groups.get(field.group) ?? [];
    list.push({ field, look, red: errorColorChannels(NEUTRAL, look).length > 0 });
    groups.set(field.group, list);
  }
  const out: RenderedCandidate[] = [];
  for (const list of groups.values()) {
    const plain = list.filter((f) => !f.red);
    if (plain.length === 0) continue;
    const counts = new Map<string, { n: number; first: (typeof plain)[number] }>();
    for (const f of plain) {
      const key = JSON.stringify(f.look);
      const c = counts.get(key);
      if (c) c.n++;
      else counts.set(key, { n: 1, first: f });
    }
    const ref = [...counts.values()].reduce((a, b) => (b.n > a.n ? b : a)).first;
    for (const f of list) {
      if (!f.red || !f.field.errorSign || f.field.nativeInvalid) continue;
      out.push({
        selector: f.field.selector,
        reference: ref.field.selector,
        valid: ref.look,
        error: f.look,
      });
    }
  }
  return out;
}
