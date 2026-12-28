import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { GlyphContrast } from '../lib/pixels.js';

export const symbolContrastRule: RuleMeta = {
  id: 'visual/symbol-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.11'],
  tier: 'likely',
  title: 'Low contrast symbol used as an icon',
  description:
    'An element shows only symbols, such as an arrow link (→), a check mark (✓), a close cross (×) or a close button that shows the letter "X" while its name says "Close", and the real pixels of the symbol reach less than 3:1 against what is behind it. WCAG counts characters used as symbols as non-text content, so the 3:1 bar of SC 1.4.11 applies. People with low vision may not see the symbol or what it means.',
  fix: 'Give the symbol a color with at least 3:1 contrast against its background (4.5:1 if you want it to read like text), or add visible text next to it.',
};

/** SC 1.4.11: graphical objects need 3:1 against adjacent colors. */
export const SYMBOL_THRESHOLD = 3;

/** Longest content treated as a symbol: longer runs of characters are not an icon. */
const MAX_SYMBOL_LENGTH = 8;

/**
 * Pure: true when `text` is only symbols, the content axe-core leaves open ("contains only
 * non-text characters"): no letter and no digit in any script. Color emoji are left out, because
 * they are painted in their own colors, not the CSS color the measurement compares. The same test
 * runs in the page probe (`installVisualProbe`), which can't import it.
 */
export function isSymbolOnlyText(text: string): boolean {
  const t = text.trim();
  // A symbol can take two UTF-16 units: check the cheap length first, then the code points.
  if (!t || t.length > 2 * MAX_SYMBOL_LENGTH || [...t].length > MAX_SYMBOL_LENGTH) return false;
  return !/[\p{L}\p{N}\p{Emoji_Presentation}️]/u.test(t);
}

/** Longest accessible name read for `isIconLetter`: names longer than this are cut. */
const MAX_NAME_LENGTH = 200;

/**
 * Pure: true when `text`, all a control shows, is one letter used as an icon: a single character
 * of a letter category (not a digit), in a control whose author-given name (`aria-label` or
 * `aria-labelledby`) is not empty and doesn't hold that letter as a word. The close button that
 * shows "X" and is named "Close" is the common case. Its "X" says nothing in human language, so
 * the text contrast rule (ACT afw4f7, 1.4.3) doesn't apply and 1.4.11's 3:1 does (afw4f7 Passed
 * Example 7). axe-core's own name checks also count one non-digit character as not readable text.
 * A digit ("2" named "Page 2") and a letter the name repeats ("A" named "Option A") stay text. The
 * same test runs in the page probe (`installVisualProbe`), which can't import it.
 */
export function isIconLetter(text: string, authorName: string): boolean {
  const t = text.trim();
  if (!t || t.length > 2 || [...t].length !== 1 || !/\p{L}/u.test(t)) return false;
  const name = authorName.slice(0, MAX_NAME_LENGTH).trim().toLocaleLowerCase();
  if (!name) return false;
  return !name.split(/[^\p{L}\p{N}]+/u).includes(t.toLocaleLowerCase());
}

/**
 * Pure: true when the symbols include a graphic character (an arrow, check mark, cross, star)
 * rather than only punctuation and separators such as `|`, `·` or `…`, which are mostly
 * decoration between links and are not reported.
 */
export function hasGraphicSymbol(text: string): boolean {
  return [...text.trim()].some((ch) => /\p{S}/u.test(ch) && ch !== '|' && ch !== '¦');
}

export interface SymbolContrastInput {
  /** The element's own text. */
  text: string;
  /**
   * The symbol is the only visible content of its link, button, cell, list item or parent, so it
   * carries the meaning on its own (an arrow link, a check mark that is a column's only heading).
   */
  alone: boolean;
  /** The content is one letter used as an icon (`isIconLetter`), such as a close button's "X". */
  iconLetter?: boolean;
}

/**
 * Pure analysis for visual/symbol-contrast. `contrast` holds per-glyph-pixel ratios of the symbol
 * against the real pixels behind it. Under 3:1 for most of the symbol, a symbol that carries the
 * meaning on its own is `likely` (SC 1.4.11 exempts symbols that are not needed to understand the
 * content, which pixels can't judge); one beside other visible content, or failing only on part
 * of a busy background, is `needs-review`. Punctuation-only content is not reported; a letter used
 * as an icon (`iconLetter`) is reported like a graphic symbol. Undefined when the symbol reaches
 * 3:1 or too few glyph pixels were measured.
 */
export function detectSymbolContrast(
  contrast: GlyphContrast | undefined,
  input: SymbolContrastInput,
): Tier | undefined {
  if (!contrast || contrast.samples < 20) return undefined;
  if (contrast.p10 >= SYMBOL_THRESHOLD) return undefined;
  if (!input.iconLetter && !hasGraphicSymbol(input.text)) return undefined;
  return contrast.median < SYMBOL_THRESHOLD && input.alone ? 'likely' : 'needs-review';
}

/** Pure: true when the measured symbol reaches 3:1 across its glyph pixels (a pass, ADR 0003). */
export function symbolMeetsContrast(contrast: GlyphContrast | undefined): boolean {
  return !!contrast && contrast.samples >= 20 && contrast.p10 >= SYMBOL_THRESHOLD;
}
