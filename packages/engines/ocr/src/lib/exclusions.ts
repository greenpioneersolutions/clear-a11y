/**
 * Which images OCR leaves out (ADR 0037), with the rules `at/image-of-text` uses: logos and brand
 * marks (by alt, title, file name, id or class, a link to the home page, the first image in the
 * header, or the site's name as the alt), charts, maps, diagrams, photos and screenshots, and images
 * too small to hold readable words. Engines never import each other, so these are written again
 * here; `packages/engines/at/src/rules/image-of-text.ts` is the reference, and a change to one
 * should be made to both. One rule differs on purpose: an image in a `<figure>` is left out only
 * when its caption holds the words OCR read, since then the text is on the page.
 */
import { missingFrom, wordsOf, type OcrWord } from './words.js';

/** What the engine reads about an image in the page. */
export interface OcrImageContext {
  /** The kind of element the pixels come from. */
  element: 'img' | 'input-image' | 'background' | 'canvas' | 'svg';
  /**
   * The text alternative: aria-labelledby, aria-label, then `alt` (or an SVG's `<title>`). "" for
   * an image marked as decoration; null when it has none at all.
   */
  alt: string | null;
  /** Marked as decoration: `alt=""`, `role="presentation"` or `"none"`, or `aria-hidden="true"`. */
  decorative: boolean;
  /** The `title` attribute. */
  title: string;
  /** The source's file name (`sale-banner.png`), or "" for a data: URI, a canvas or an inline SVG. */
  fileName: string;
  /** The `id` and `class` of the image and of the link or button around it. */
  hints: string;
  /** In a link to the site's home page. */
  linkedHome: boolean;
  /** The first image in the page's header or banner landmark, where the logo goes. */
  firstInHeader: boolean;
  /** The text of the caption of the `<figure>` the image is in; null outside a figure. */
  figcaption: string | null;
  /** Rendered size in CSS pixels. */
  width: number;
  height: number;
}

/** Smallest side that can hold readable words, and narrowest image read, in CSS pixels. */
export const MIN_SIDE = 12;
export const MIN_WIDTH = 32;

/** Words that say the look is the point (a logo) or that the picture is a chart, map or photo. */
const EXEMPT = new Set([
  'logo',
  'logos',
  'logotype',
  'wordmark',
  'brandmark',
  'chart',
  'charts',
  'graph',
  'graphs',
  'diagram',
  'diagrams',
  'flowchart',
  'infographic',
  'map',
  'maps',
  'plot',
  'photo',
  'photos',
  'photograph',
  'portrait',
  'screenshot',
  'screenshots',
]);
/** Words in an id or class that mark the logo slot (`navbar-brand`, `site-branding`). */
const EXEMPT_HINTS = new Set(['brand', 'branding', 'masthead']);

/**
 * The words of a file name or an id and class list, split at separators, digits and camel case:
 * `siteLogo_2x.png` -> ["site", "logo", "x", "png"]. Cut at 200 characters.
 */
export function nameWords(name: string): string[] {
  const spaced = name.slice(0, 200).replace(/([a-z])([A-Z])/g, '$1 $2');
  return spaced
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** True when the alt, title, file name, id or class say this is a logo, chart, map or photo. */
export function isExempt(
  input: Pick<OcrImageContext, 'alt' | 'title' | 'fileName' | 'hints'>,
): boolean {
  const file = nameWords(input.fileName);
  const hints = nameWords(input.hints);
  // File names and classes join words: `toplogo.png`, `sitelogo`, `logo2x`.
  if ([...file, ...hints].some((w) => w.startsWith('logo') || w.endsWith('logo'))) return true;
  if (hints.some((w) => EXEMPT_HINTS.has(w))) return true;
  const all = [...wordsOf(input.alt ?? ''), ...wordsOf(input.title), ...file, ...hints];
  return all.some((w) => EXEMPT.has(w));
}

/** True when the text is the site's name, alone or with "home" ("Trail Shop home"). */
export function namesSite(text: string, siteNames: readonly string[]): boolean {
  const said = wordsOf(text).join(' ');
  if (!said) return false;
  return siteNames.some((site) => {
    const name = wordsOf(site).join(' ');
    return !!name && (said === name || said === `${name} home` || said === `${name} homepage`);
  });
}

/**
 * True when the image is left out before OCR runs: too small for readable words, a logo or brand
 * mark, a chart, map, diagram, photo or screenshot, linked home (unless its alt is "Home"), the
 * first image in the header, or named after the site. A logo's or brand name's look is essential
 * (Understanding 1.4.5), and its alt names the brand, not the letters drawn.
 */
export function leftOutBeforeOcr(input: OcrImageContext, siteNames: readonly string[]): boolean {
  if (Math.min(input.width, input.height) < MIN_SIDE || input.width < MIN_WIDTH) return true;
  if (input.firstInHeader || isExempt(input)) return true;
  const alt = input.alt ?? '';
  if (input.linkedHome && wordsOf(alt).join(' ') !== 'home') return true;
  return namesSite(alt, siteNames) || namesSite(input.title, siteNames);
}

/**
 * True when the image is in a `<figure>` whose caption holds most of the words OCR read (at most a
 * third missing): the words are on the page as text, next to the picture.
 */
export function captionHoldsText(
  input: Pick<OcrImageContext, 'figcaption'>,
  words: readonly OcrWord[],
): boolean {
  if (input.figcaption === null || words.length === 0) return false;
  return missingFrom(words, input.figcaption).length * 3 <= words.length;
}
