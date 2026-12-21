import type { RuleMeta } from '@clear-a11y/core';
import { hasWords } from '../lib/alt-words.js';
import { parseContent } from './css-generated-content.js';

export const iconFontNoNameRule: RuleMeta = {
  id: 'at/icon-font-no-name',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'likely',
  title: 'Name made only of icon-font characters',
  description:
    'A link, button or image is drawn with an icon font (Font Awesome, Material Symbols, a custom icon set), and its only name is the icon\'s character: a private-use code point such as U+F07A that has no meaning. The name isn\'t empty, so rules scanners pass it, but screen readers announce nothing useful ("link", "button", or a garbled sound), and voice control users have no word to say.',
  fix: 'Give the control a real name: visible text, visually hidden text (`<span class="visually-hidden">Basket</span>`), or `aria-label="Basket"`. Hide the icon itself with `aria-hidden="true"`. For an icon inserted with CSS, an empty alternative also hides it: `content: "\\f07a" / "";`.',
};

/** Private-use code points: icon fonts put their pictures here. */
const PRIVATE_USE = /[\u{E000}-\u{F8FF}\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu;

export interface IconFontNameInput {
  /** Name from aria-labelledby or aria-label. */
  labelled: string;
  /** The title attribute (a name of last resort). */
  title: string;
  /** Text of the element's contents as the name is built from them (text nodes and img alts). */
  contents: string;
  /** Computed `content` of the `::before`/`::after` of the element and its exposed descendants. */
  pseudoContents: string[];
}

/** "U+F07A" for each private-use character. */
const codePoints = (s: string) =>
  [...s].map((c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`);

/**
 * Pure analysis for at/icon-font-no-name. Returns the private-use code points that make up the
 * whole name, or null when the name has words (from aria-label, aria-labelledby, title, text or
 * CSS content with an alternative text) or has no private-use character at all (an empty name is
 * axe's `button-name` and `link-name`). CSS content with an empty alternative (`/ ""`) is hidden
 * and adds nothing.
 */
export function detectIconFontName(input: IconFontNameInput): string[] | null {
  if (hasWords(input.labelled) || hasWords(input.title)) return null;
  let text = input.contents;
  for (const content of input.pseudoContents) {
    if (content === 'none' || content === 'normal') continue;
    const parsed = parseContent(content);
    text += ` ${parsed.alt ?? parsed.text}`;
  }
  const icons = text.match(PRIVATE_USE) ?? [];
  if (icons.length === 0) return null;
  if (hasWords(text.replace(PRIVATE_USE, ''))) return null;
  return [...new Set(codePoints(icons.join('')))];
}
