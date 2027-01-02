import type { RuleMeta } from '@clear-a11y/core';
import { hasWords, plainWords } from '../lib/alt-words.js';
import { altTextSuspicion } from './alt-text-suspicious.js';

export const imageOfTextRule: RuleMeta = {
  id: 'at/image-of-text',
  engine: 'engine-at',
  wcag: ['1.4.5'],
  tier: 'needs-review',
  title: 'Image that may show text',
  description:
    "The markup says an image probably shows words: an SVG picture that draws text, a canvas a script drew a phrase on, a short wide image that is a link's, button's or heading's only content, a banner whose alt text is a sentence, a file name that says it is text, or a banner whose pixels look like printed words (few colours, two strong tones, lines of thin strokes). Text in a picture can't be resized without blurring, recoloured, respaced, reflowed or translated, so people with low vision who change how text looks get none of it. Logos, brand names and text whose look is essential are allowed.",
  fix: 'Use real text styled with CSS (web fonts, colours, backgrounds, shadows) instead of a picture of the words (technique C22). For a link, button or heading, put the words in the element and style them. For a canvas, put the words in HTML over it. Where the shape of a few words is the point (a round badge), draw them with `<text>` in an inline `<svg>` named by a `<title>`, not in an SVG file. Keep an image only for a logo or brand name, or when the particular look of the text is essential.',
};

/** The end of every at/image-of-text question, after what the image seems to show. */
export const IMAGE_OF_TEXT_QUESTION =
  'Logos, brand names and text whose particular look is essential are allowed. Could the words in this image be real text styled with CSS?';

/** What told the engine an image probably shows text. */
export type ImageOfTextSignal =
  | 'svg-text'
  | 'sole-content'
  | 'sentence-alt'
  | 'file-name'
  | 'repeats-nearby'
  | 'canvas-text'
  | 'pixel-text';

export interface ImageOfTextInput {
  /** The kind of element: `<img>`, `<input type="image">`, `<object>`, an SVG `<image>` or a CSS background image. */
  element: 'img' | 'input-image' | 'object' | 'svg-image' | 'background';
  /** Text alternative (aria-labelledby, aria-label, alt); null when the image has none at all. */
  alt: string | null;
  /** The `title` attribute. */
  title: string;
  /** The source's file name (`nav_home.gif`), or "" for a data: URI. */
  fileName: string;
  /** Words an SVG source draws in `<text>` or `<foreignObject>`; "" when none or not an SVG. */
  svgText: string;
  /** Rendered size in CSS pixels. */
  width: number;
  height: number;
  /** The link, button or heading whose only content is this image, if any. */
  soleContentOf: 'link' | 'button' | 'heading' | null;
  /** In a link to the site's home page. */
  linkedHome: boolean;
  /** The first image in the page's header or banner landmark (where the logo goes). */
  firstInHeader: boolean;
  /** Inside a `<figure>` (charts and diagrams, left out in this version). */
  inFigure: boolean;
  /** The `id` and `class` of the image and its link or button, to spot "logo". */
  hints: string;
  /** Visible text next to the image (its parent, grandparent or great-grandparent). */
  nearbyText: string;
  /** The site's name, from `og:site_name`, `application-name` and the parts of the page title. */
  siteNames: readonly string[];
}

export interface ImageOfTextHit {
  signal: ImageOfTextSignal;
  /** The words the image seems to show, when known (SVG or canvas text, or the alt). */
  text: string;
}

/** Smallest side of an image that can show readable words, in CSS pixels. */
const MIN_SIDE = 12;
/** Narrowest image worth asking about, in CSS pixels. */
const MIN_WIDTH = 32;
/** Wide and short: a line of words is at least this many times wider than tall. */
const WIDE_RATIO = 1.6;
/** Tallest image read as a line of words in a link, button or heading, in CSS pixels. */
const MAX_LINE_HEIGHT = 100;
/** Banner-shaped: an image at least twice as wide as tall. */
const BANNER_RATIO = 2;
/** Alt text of one to six words: what a link, button or heading would say. */
const MAX_LABEL_WORDS = 6;
/** A sentence: at least six words. */
const MIN_SENTENCE_WORDS = 6;

/** Words that say the look is the point (a logo) or that left out in this version (charts, photos). */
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
  // A CAPTCHA's distorted characters can't be real text (1.1.1's CAPTCHA exception); the
  // at/captcha-* rules ask about its purpose text and alternatives instead (#232).
  'captcha',
  'captchas',
]);

/** Words an alt text uses to describe a picture rather than to repeat the words in it. */
const DESCRIBES = new Set([
  'image',
  'images',
  'picture',
  'pictures',
  'illustration',
  'drawing',
  'painting',
  'written',
  'lettering',
  'letters',
  'font',
  'typeface',
  'colored',
  'coloured',
  'background',
  'shows',
  'showing',
  'depicts',
  'depicting',
  'icon',
]);

/** Words in a file name that say the picture is text: `nav_home.gif`, `btn-subscribe.png`, `heading-offers.svg`. */
const TEXT_FILE_WORDS = new Set([
  'text',
  'txt',
  'heading',
  'headline',
  'title',
  'caption',
  'slogan',
  'tagline',
  'btn',
  'button',
  'nav',
  'navigation',
  'wordart',
]);
/** The picture part of a joined file-name word: `textimage`, `titlebanner`, `navimg`. */
const PICTURE_WORDS = ['image', 'img', 'pic', 'graphic', 'gfx', 'banner'];

/** Words in an id or class that mark the logo slot (`navbar-brand`, `site-branding`). */
const EXEMPT_HINTS = new Set(['brand', 'branding', 'masthead']);

const words = (text: string) => plainWords(text).split(' ').filter(Boolean);

/** Letters in a string, counted one by one (no regular expression over untrusted text). */
function letterCount(text: string): number {
  let n = 0;
  for (const ch of text) if (/\p{L}/u.test(ch)) n++;
  return n;
}

/**
 * The words of a file name, without its extension, split at separators, digits and camel case:
 * `navHome_2.gif` -> ["nav", "home"]. Long names are cut at 200 characters.
 */
export function fileNameWords(fileName: string): string[] {
  const stem = fileName.slice(0, 200).replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const spaced = stem.replace(/([a-z])([A-Z])/g, '$1 $2');
  return spaced
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** True when a file name says the picture is text (`nav_home.gif`, `textimage.jpg`, `btn-buy.png`). */
export function fileNameSaysText(fileName: string): boolean {
  return fileNameWords(fileName).some(
    (w) =>
      TEXT_FILE_WORDS.has(w) ||
      PICTURE_WORDS.some((p) => {
        if (w.length <= p.length) return false;
        if (w.endsWith(p)) return TEXT_FILE_WORDS.has(w.slice(0, -p.length));
        if (w.startsWith(p)) return TEXT_FILE_WORDS.has(w.slice(p.length));
        return false;
      }),
  );
}

/**
 * True when the text reads as a sentence someone would print, not a description of a picture:
 * six or more words, a capital first letter, a full stop, question mark or exclamation mark at
 * the end, and none of the words alt text uses to describe a picture ("written", "background").
 */
export function readsAsSentence(alt: string): boolean {
  const text = alt.replace(/\s+/g, ' ').trim();
  if (text.length > 1000) return false;
  const first = text.charAt(0);
  if (!/\p{Lu}/u.test(first) || !/[.!?]$/.test(text)) return false;
  const list = words(text);
  if (list.length < MIN_SENTENCE_WORDS) return false;
  return !list.some((w) => DESCRIBES.has(w));
}

/**
 * True when every word of the file name (three letters or more, at least one of five or more)
 * is in the text next to the image: `welcome.png` beside "Welcome to our website".
 */
export function fileNameRepeatsNearby(fileName: string, nearby: string): boolean {
  const name = fileNameWords(fileName).filter((w) => w.length >= 3);
  if (!name.some((w) => w.length >= 5)) return false;
  const around = new Set(words(nearby));
  return name.every((w) => around.has(w));
}

/** True when the alt, title, file name or id and class say this is a logo, chart, map or photo. */
export function isExempt(input: Pick<ImageOfTextInput, 'alt' | 'title' | 'fileName' | 'hints'>) {
  const hints = fileNameWords(input.hints);
  const all = [
    ...words(input.alt ?? ''),
    ...words(input.title),
    ...fileNameWords(input.fileName),
    ...hints,
  ];
  // File names and classes join words: `toplogo.png`, `sitelogo`, `logo2x`.
  const logoish = [...fileNameWords(input.fileName), ...hints].some(
    (w) => w.startsWith('logo') || w.endsWith('logo'),
  );
  return logoish || all.some((w) => EXEMPT.has(w)) || hints.some((w) => EXEMPT_HINTS.has(w));
}

/** True when the alt is the site's name, alone or with "home" or "logo" ("Trail Shop home"). */
export function namesSite(alt: string, siteNames: readonly string[]): boolean {
  const said = plainWords(alt);
  if (!said) return false;
  return siteNames.some((site) => {
    const name = plainWords(site);
    return !!name && (said === name || said === `${name} home` || said === `${name} homepage`);
  });
}

const wide = (input: { width: number; height: number }, ratio: number) =>
  input.height > 0 && input.width >= input.height * ratio;

/**
 * True when an image is left out of at/image-of-text whatever it shows: too small to hold
 * readable words, in a `<figure>`, the first image in the header, a logo, brand, chart, map,
 * photo or screenshot by its alt, title, file name, id or class, linked home, or named after the
 * site. A logo's or brand name's look is essential (Understanding 1.4.5).
 */
export function leftOut(input: ImageOfTextInput): boolean {
  if (Math.min(input.width, input.height) < MIN_SIDE || input.width < MIN_WIDTH) return true;
  if (input.inFigure || input.firstInHeader || isExempt(input)) return true;
  const alt = (input.alt ?? '').replace(/\s+/g, ' ').trim();
  if (input.linkedHome && plainWords(alt) !== 'home') return true;
  return namesSite(alt, input.siteNames) || namesSite(input.title, input.siteNames);
}

/**
 * Pure analysis for at/image-of-text (1.4.5; ACT rule 0va7u6). Returns what suggests the image
 * shows text, or null. In order:
 *
 * 1. `svg-text`: the source is an SVG (a file or a data: URI) that draws words in `<text>`.
 * 2. `sole-content`: a wide, short image (1.6:1 or wider, at most 100 px tall) that is the only
 *    content of a link, button or heading, with alt text of one to six words or a file name that
 *    says it is text: navigation, image buttons and headings drawn as graphics.
 * 3. `sentence-alt`: a banner-shaped image (2:1 or wider) whose alt text is a printed sentence.
 * 4. `file-name`: a wide image whose file name says it is text (`nav_home.gif`, `textimage.jpg`).
 * 5. `repeats-nearby`: a banner-shaped image marked as decoration (`alt=""`) whose file name
 *    repeats the words next to it (`welcome.png` beside "Welcome to our website").
 *
 * CSS background images count only for 1 and 4. Logos, brand names and the site's name (in alt,
 * title, file name, id or class, a link to the home page, or the first image in the header) are
 * left out, because their look may be essential; so are charts, maps, diagrams, photos,
 * screenshots and images in a `<figure>` in this version. The tier is `needs-review`: whether the
 * look is essential is a person's call.
 */
export function detectImageOfText(input: ImageOfTextInput): ImageOfTextHit | null {
  if (leftOut(input)) return null;
  const alt = (input.alt ?? '').replace(/\s+/g, ' ').trim();

  const svgText = input.svgText.replace(/\s+/g, ' ').trim();
  if (letterCount(svgText) >= 2) return { signal: 'svg-text', text: svgText.slice(0, 200) };

  const fileText = fileNameSaysText(input.fileName);
  if (input.element === 'background') {
    return fileText && wide(input, WIDE_RATIO) ? { signal: 'file-name', text: alt } : null;
  }
  const altWords = words(alt).length;
  if (
    input.soleContentOf &&
    wide(input, WIDE_RATIO) &&
    input.height <= MAX_LINE_HEIGHT &&
    ((altWords >= 1 && altWords <= MAX_LABEL_WORDS) || fileText)
  ) {
    return { signal: 'sole-content', text: alt };
  }
  if (wide(input, BANNER_RATIO) && hasWords(alt) && readsAsSentence(alt)) {
    return { signal: 'sentence-alt', text: alt };
  }
  if (!wide(input, WIDE_RATIO)) return null;
  if (fileText) return { signal: 'file-name', text: alt };
  if (
    input.alt === '' &&
    wide(input, BANNER_RATIO) &&
    fileNameRepeatsNearby(input.fileName, input.nearbyText)
  ) {
    return { signal: 'repeats-nearby', text: '' };
  }
  return null;
}

/** Widest an image scored from its pixels alone must be, as a multiple of its height: a banner. */
const PIXEL_RATIO = 2;
/** Smallest image scored from its pixels alone, in CSS pixels. */
const PIXEL_MIN_WIDTH = 64;
const PIXEL_MIN_HEIGHT = 16;
/** Longest alt text read as the words an image shows. */
const PIXEL_MAX_ALT_WORDS = 25;
/**
 * Tallest `<img>` with a one-word alt that is still the size of a brand mark (a logo, a partner's
 * or a social network's mark in a row of them), in CSS pixels. A single word standing alone at
 * that size, outside a link, button or heading, is far more often a logotype than a picture of
 * words that could be text.
 */
export const WORDMARK_MAX_HEIGHT = 32;
/** A pixel score at or above this asks about an image no markup signal caught. */
export const PIXEL_TEXT_MIN = 0.7;
/** A pixel score at or above this raises a markup signal's confidence; below `PIXEL_LOW`, lowers it. */
export const PIXEL_HIGH = 0.6;
export const PIXEL_LOW = 0.2;

/**
 * Words in an alt, title, file name, id or class that keep an image away from the pixel score:
 * ornaments and dividers (thin strokes that can look like letters), and pictures of a screen,
 * whose interface text is part of what the picture shows.
 */
const PIXEL_SKIP = new Set([
  'decorative',
  'decoration',
  'ornament',
  'ornamental',
  'divider',
  'separator',
  'flourish',
  'clipart',
  'border',
  'pattern',
  'texture',
  'screen',
  'screens',
  'capture',
  'mockup',
  'wireframe',
  'preview',
  'interface',
  'dashboard',
]);

/**
 * True when an image that no markup signal caught may be scored from its pixels (`pixel-text`):
 * an `<img>` or `<input type="image">` that isn't left out (logos, brands, charts, photos,
 * screenshots, figures, the header's first image, images linked home), banner-shaped (2:1 or
 * wider, at least 64 × 16 CSS px), whose alt text is one to 25 words that read like the words
 * shown rather than a description of a picture ("written", "lettering", "background") or of an
 * ornament or a screen. Alt text that is a file name, a URL or a placeholder doesn't read like
 * the words shown, and a one-word `<img>` at most 32 px tall is the size of a brand mark, so
 * both are left out (#210, item 6). Only then can the pixels say the alt is printed in the
 * picture.
 */
export function pixelTextCandidate(input: ImageOfTextInput): boolean {
  if (input.element !== 'img' && input.element !== 'input-image') return false;
  if (input.width < PIXEL_MIN_WIDTH || input.height < PIXEL_MIN_HEIGHT) return false;
  if (!wide(input, PIXEL_RATIO) || leftOut(input)) return false;
  const alt = (input.alt ?? '').replace(/\s+/g, ' ').trim();
  if (!hasWords(alt)) return false;
  const altWords = words(alt);
  if (altWords.length > PIXEL_MAX_ALT_WORDS || altWords.some((w) => DESCRIBES.has(w))) return false;
  // A file name, URL or placeholder for alt text ("bbc-blocks-dark.png") says nothing about the
  // words shown; at/alt-text-suspicious asks about it under 1.1.1.
  const kind = input.element === 'input-image' ? 'image-button' : 'img';
  if (altTextSuspicion({ alt, src: input.fileName, kind })) return false;
  // One word in a small picture: the size of a logo or brand mark ("Twitter" on an 84 × 24 mark).
  if (input.element === 'img' && altWords.length === 1 && input.height <= WORDMARK_MAX_HEIGHT) {
    return false;
  }
  const names = [
    ...altWords,
    ...words(input.title),
    ...fileNameWords(input.fileName),
    ...fileNameWords(input.hints),
  ];
  return !names.some((w) => PIXEL_SKIP.has(w));
}

/**
 * The confidence of an at/image-of-text finding once the image's pixels are scored (0 to 1, or
 * null when they couldn't be read, such as a cross-origin image): a text-like score raises it by
 * 0.1, a score that looks nothing like words lowers it by 0.1. The pixels only rank what the
 * markup found; the tier stays `needs-review`.
 */
export function confidenceWithPixels(confidence: number, score: number | null): number {
  if (score === null) return confidence;
  const adjusted =
    score >= PIXEL_HIGH ? confidence + 0.1 : score < PIXEL_LOW ? confidence - 0.1 : confidence;
  return Math.round(Math.min(0.8, Math.max(0.3, adjusted)) * 100) / 100;
}

export interface CanvasTextInput {
  /** The strings the page drew with `fillText` and `strokeText`. */
  drawnText: readonly string[];
  /** Accessible name (aria-labelledby, aria-label, title) and fallback content. */
  name: string;
  fallbackText: string;
  /** The `id` and `class` of the canvas. */
  hints: string;
  /** Inside a `<figure>`. */
  inFigure: boolean;
  /** Rendered size in CSS pixels. */
  width: number;
  height: number;
}

/** Smallest side of a canvas worth asking about, in CSS pixels. */
const MIN_CANVAS_SIDE = 24;
/** A canvas that drew this many different strings is a chart, a game or a gauge. */
const MAX_CANVAS_STRINGS = 6;
/** A phrase: at least three words of two or more characters. */
const MIN_PHRASE_WORDS = 3;

const hasDigit = (s: string) => /\d/.test(s);

/**
 * Pure analysis for the canvas part of at/image-of-text. Returns the phrases a script drew on a
 * canvas, or null. A phrase is a string of three or more words: short labels, scores and ticks
 * ("Q1: 50", "Rated 4.8 of 5") are what charts, games and gauges draw. A canvas that drew more
 * than six strings, or three or more mostly with digits, is taken as a chart and left out, as are
 * canvases in a `<figure>` and those whose name, fallback, id or class says logo, chart or map.
 * A text alternative doesn't change the answer: alternative text helps screen reader users, but
 * people who restyle text still get pixels.
 */
export function detectCanvasImageOfText(input: CanvasTextInput): string[] | null {
  if (Math.min(input.width, input.height) < MIN_CANVAS_SIDE || input.inFigure) return null;
  const texts = [
    ...new Set(input.drawnText.map((t) => t.replace(/\s+/g, ' ').trim()).filter(hasWords)),
  ];
  if (texts.length === 0 || texts.length > MAX_CANVAS_STRINGS) return null;
  if (texts.length >= 3 && texts.filter(hasDigit).length * 2 >= texts.length) return null;
  if (isExempt({ alt: input.name, title: input.fallbackText, fileName: '', hints: input.hints })) {
    return null;
  }
  const phrases = texts.filter(
    (t) => words(t).filter((w) => w.length >= 2 && letterCount(w) > 0).length >= MIN_PHRASE_WORDS,
  );
  return phrases.length > 0 ? phrases : null;
}
