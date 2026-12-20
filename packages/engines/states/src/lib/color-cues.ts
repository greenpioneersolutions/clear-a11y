import { contrastRatio, parseColor, type HueName, type Rgb } from '@clear-a11y/core';

/**
 * How one item (a tab, a nav link, a label, a list item) looks, as far as telling it apart from
 * its siblings goes. `collectColorCandidates` reads it in the page; the pure checks compare it.
 */
export interface ItemStyle {
  /** Colour of the item's text. */
  color: string;
  /** The first painted background behind the text (the item's own, or an ancestor's). */
  background: string;
  fontWeight: number;
  fontStyle: string;
  fontSize: number;
  fontFamily: string;
  textTransform: string;
  /** An underline, overline or line-through is drawn on the text. */
  decorated: boolean;
  /** Visible border width per side (top, right, bottom, left): drawn and not transparent. */
  borders: [number, number, number, number];
  /** Colour per side of the borders that are visible ('' for a side with no visible border). */
  borderColors: [string, string, string, string];
  /** Visible outline width (0 when none or transparent). */
  outline: number;
  /** Colour of the first box-shadow that paints, '' when none. */
  shadow: string;
  backgroundImage: boolean;
  /** What ::before and ::after draw: their content strings, or "box" for an empty, painted box. */
  marker: string;
  /** Visible images, SVGs and role="img" elements inside. */
  icons: number;
  opacity: number;
  /** Height of the item's box in px (a raised or taller tab); 0 when not compared. */
  height: number;
}

/** Something other than colour that sets an item apart from another. */
export type NonColorCue =
  | 'underline'
  | 'border'
  | 'outline'
  | 'shadow'
  | 'weight'
  | 'style'
  | 'size'
  | 'font'
  | 'case'
  | 'background-image'
  | 'marker'
  | 'icon'
  | 'opacity'
  | 'shape';

/** The parts of an item's look that are colour only. */
export type ColorChannel = 'text' | 'background' | 'border' | 'shadow';

const sameFont = (a: string, b: string) =>
  a.replace(/["'\s]/g, '').toLowerCase() === b.replace(/["'\s]/g, '').toLowerCase();

/**
 * Pure: the cues other than colour that set `a` apart from `b`. A border, outline or shadow that
 * appears (from none or transparent) is a shape cue; one that only changes colour is not. A weight
 * step of 100 or more (normal to semibold) counts, and so does a box 4px or more taller or shorter
 * (a raised tab).
 */
export function nonColorCues(a: ItemStyle, b: ItemStyle): NonColorCue[] {
  const cues: NonColorCue[] = [];
  if (a.decorated !== b.decorated) cues.push('underline');
  if (a.borders.some((w, i) => Math.abs(w - b.borders[i]!) >= 1)) cues.push('border');
  if (Math.abs(a.outline - b.outline) >= 1) cues.push('outline');
  if (Boolean(a.shadow) !== Boolean(b.shadow)) cues.push('shadow');
  if (Math.abs(a.fontWeight - b.fontWeight) >= 100) cues.push('weight');
  if (a.fontStyle !== b.fontStyle) cues.push('style');
  if (Math.abs(a.fontSize - b.fontSize) >= Math.max(1, b.fontSize * 0.15)) cues.push('size');
  if (!sameFont(a.fontFamily, b.fontFamily)) cues.push('font');
  if (a.textTransform !== b.textTransform) cues.push('case');
  if (a.backgroundImage !== b.backgroundImage) cues.push('background-image');
  if (a.marker !== b.marker) cues.push('marker');
  if (a.icons !== b.icons) cues.push('icon');
  if (Math.abs(a.opacity - b.opacity) >= 0.3) cues.push('opacity');
  if (a.height > 0 && b.height > 0 && Math.abs(a.height - b.height) >= 4) cues.push('shape');
  return cues;
}

/**
 * Pure: the style without its box size, for comparing content (list items, labels) whose height
 * depends on how much text wraps, not on a cue.
 */
export function withoutBox(s: ItemStyle): ItemStyle {
  return { ...s, height: 0 };
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/** A colour made opaque over `under` (white by default). Undefined when it can't be parsed. */
export function opaque(color: string, under: Rgb = WHITE): Rgb | undefined {
  const c = parseColor(color);
  if (!c) return undefined;
  const a = Math.max(0, Math.min(1, c.a));
  return {
    r: c.r * a + under.r * (1 - a),
    g: c.g * a + under.g * (1 - a),
    b: c.b * a + under.b * (1 - a),
  };
}

/** Two colours a person with full colour vision tells apart (some channel 16 or more apart). */
function differ(a: Rgb | undefined, b: Rgb | undefined): boolean {
  if (!a || !b) return false;
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) >= 16;
}

/** The text colour as painted on its background. */
function textRgb(s: ItemStyle): Rgb | undefined {
  const bg = opaque(s.background);
  return bg ? opaque(s.color, bg) : opaque(s.color);
}

/**
 * Pure: the colour-only channels in which `a` differs from `b`, each with the WCAG contrast ratio
 * between the two colours (a measure of their difference in lightness).
 */
export function colorDifferences(
  a: ItemStyle,
  b: ItemStyle,
): { channel: ColorChannel; ratio: number }[] {
  const out: { channel: ColorChannel; ratio: number }[] = [];
  const add = (ch: ColorChannel, x: Rgb | undefined, y: Rgb | undefined) => {
    if (x && y && differ(x, y)) {
      out.push({ channel: ch, ratio: Math.round(contrastRatio(x, y) * 100) / 100 });
    }
  };
  add('text', textRgb(a), textRgb(b));
  add('background', opaque(a.background), opaque(b.background));
  const bgA = opaque(a.background);
  const bgB = opaque(b.background);
  for (let i = 0; i < 4; i++) {
    if (a.borderColors[i] && b.borderColors[i]) {
      const before = out.length;
      add('border', opaque(a.borderColors[i]!, bgA), opaque(b.borderColors[i]!, bgB));
      if (out.length > before) break; // one border entry is enough
    }
  }
  if (a.shadow && b.shadow) add('shadow', opaque(a.shadow, bgA), opaque(b.shadow, bgB));
  return out;
}

/** A stable key for "these items look the same". */
export function lookKey(s: ItemStyle): string {
  return JSON.stringify(s);
}

/** English colour words and the hue names they can mean. */
const COLOR_WORDS: Record<string, readonly HueName[]> = {
  red: ['red'],
  crimson: ['red'],
  scarlet: ['red'],
  orange: ['orange'],
  amber: ['orange', 'yellow'],
  yellow: ['yellow'],
  gold: ['yellow', 'orange'],
  golden: ['yellow', 'orange'],
  green: ['green'],
  blue: ['blue'],
  teal: ['blue', 'green'],
  turquoise: ['blue', 'green'],
  cyan: ['blue'],
  navy: ['blue'],
  purple: ['purple'],
  violet: ['purple'],
  magenta: ['purple', 'pink'],
  pink: ['pink'],
  brown: ['brown', 'orange'],
  reds: ['red'],
  greens: ['green'],
  blues: ['blue'],
  reddish: ['red'],
  greenish: ['green'],
  bluish: ['blue'],
};

/** Longest text the word scanners read; longer text is cut, so the work stays linear and small. */
const MAX_TEXT = 2000;

/** Pure: lower-case words of `text` (letters only), at most `MAX_TEXT` characters read. */
export function words(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  const src = text.slice(0, MAX_TEXT).toLowerCase();
  for (const ch of src) {
    if (/\p{L}/u.test(ch)) cur += ch;
    else if (cur) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Pure: the hue names `word` can mean, or undefined when it isn't a colour word. */
export function colorWord(word: string): readonly HueName[] | undefined {
  return Object.prototype.hasOwnProperty.call(COLOR_WORDS, word) ? COLOR_WORDS[word] : undefined;
}

/** Pure: the hue names that colour words in `text` mean (English; other languages are planned). */
export function colorWordsIn(text: string): Set<HueName> {
  const out = new Set<HueName>();
  for (const w of words(text)) for (const h of colorWord(w) ?? []) out.add(h);
  return out;
}
