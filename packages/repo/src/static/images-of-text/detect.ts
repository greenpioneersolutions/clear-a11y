/**
 * Images of text in source (WCAG 1.4.5, #210 lead 1): the markup signals of engine-at's runtime
 * check `at/image-of-text` that can be read without rendering the page. Uses engine-at's own pure
 * functions (`@clear-a11y/engine-at/images-of-text`) for file names, sentences and exemptions, so
 * an image gets the same reading in source as on the page. Pure: plain data in, plain data out.
 */
import {
  fileNameSaysText,
  fileNameWords,
  isExempt,
  plainWords,
  readsAsSentence,
} from '@clear-a11y/engine-at/images-of-text';

/** What told the repo layer an image probably shows text. */
export type SourceImageSignal = 'svg-text' | 'sole-content' | 'sentence-alt' | 'file-name';

export const SOURCE_IMAGE_SIGNALS: readonly SourceImageSignal[] = [
  'svg-text',
  'sole-content',
  'sentence-alt',
  'file-name',
];

/** One `<img>` (or `<input type="image">`, or next/image's `<Image>`) as the source writes it. */
export interface SourceImageInput {
  /** Literal alt text; null when there is no alt; undefined when it is an expression. */
  alt: string | null | undefined;
  /** Literal `title`, or "". */
  title: string;
  /** The source's file name (`btn-subscribe.png`), or "" when the source is an expression. */
  fileName: string;
  /** Words the source SVG file draws in `<text>` (read from the repo), or "". */
  svgText: string;
  /** Literal `width` and `height` in CSS pixels, when both are written. */
  width?: number;
  height?: number;
  /** The link, button or heading whose only content is this image, if any. */
  soleContentOf: 'link' | 'button' | 'heading' | null;
  /** In a link to the site's home page (`href="/"`). */
  linkedHome: boolean;
  /** The first image inside a `<header>` (where the logo goes). */
  firstInHeader: boolean;
  /** Inside a `<figure>` (charts and diagrams, left out like the runtime check does). */
  inFigure: boolean;
  /** The `id` and `class` of the image and of its link or button, to spot "logo". */
  hints: string;
}

export interface SourceImageHit {
  signal: SourceImageSignal;
  /** The words the image seems to show, when known (SVG text or the alt), else "". */
  text: string;
}

/** Wide and short: a line of words is at least this many times wider than tall. */
const WIDE_RATIO = 1.6;
/** Banner-shaped: at least twice as wide as tall. */
const BANNER_RATIO = 2;
/** Tallest image read as a line of words in a link, button or heading, in CSS pixels. */
const MAX_LINE_HEIGHT = 100;
/** Smallest side that can show readable words, in CSS pixels. */
const MIN_SIDE = 12;
/** Alt text of one to six words: what a link, button or heading would say. */
const MAX_LABEL_WORDS = 6;

/**
 * Words in a file name that say the picture is an icon or a decoration, not words: the runtime
 * check leaves these out by their size and shape, which source doesn't show (`btn-close.svg` in a
 * close button, `heading-bg.png`, `title-divider.svg`).
 */
const NOT_TEXT_FILE_WORDS = new Set([
  'icon',
  'icons',
  'ico',
  'glyph',
  'sprite',
  'arrow',
  'chevron',
  'caret',
  'close',
  'menu',
  'hamburger',
  'burger',
  'spinner',
  'loader',
  'loading',
  'avatar',
  'bg',
  'background',
  'pattern',
  'texture',
  'placeholder',
  'divider',
  'separator',
  'spacer',
  'bullet',
]);

/** True when the file name says it is an icon or a decoration (`nav-arrow.png`, `title-bg.jpg`). */
export function fileNameSaysIcon(fileName: string): boolean {
  return fileNameWords(fileName).some((w) => NOT_TEXT_FILE_WORDS.has(w));
}

/** Letters in a string, counted one by one (no regular expression over the whole string). */
function letterCount(text: string): number {
  let n = 0;
  for (const ch of text.slice(0, 1000)) if (/\p{L}/u.test(ch)) n++;
  return n;
}

const wordCount = (text: string) => plainWords(text).split(' ').filter(Boolean).length;

/**
 * Pure analysis for repo/images-of-text/image-of-text. Returns what suggests the image shows text,
 * or null. In order:
 *
 * 1. `svg-text`: the source is an SVG file in the repo that draws words in `<text>`.
 * 2. `sole-content`: the only content of a link, button or heading, and either its file name says
 *    it is text (`btn-subscribe.png`, `nav_home.gif`) or its written size is a wide line (1.6:1 or
 *    wider, at most 100 px tall) and its alt is one to six words.
 * 3. `sentence-alt`: alt text that is a printed sentence, on the only content of a heading or a
 *    button, or on an image whose written size is banner-shaped (2:1 or wider).
 * 4. `file-name`: a file name that says it is text (`heading-offers.png`, `textimage.jpg`), unless
 *    its written size is not wide.
 *
 * Logos, brand names, charts, maps, photos and screenshots (in alt, title, file name, id or class),
 * images in a link to the home page or first in a `<header>`, images in a `<figure>`, and file
 * names that say icon or decoration are left out. Without a written size the shape is unknown, so
 * an image is only left out for its shape when its size says so.
 */
export function detectSourceImageOfText(input: SourceImageInput): SourceImageHit | null {
  const { width, height } = input;
  const known = !!width && !!height && width > 0 && height > 0;
  if (known && Math.min(width, height) < MIN_SIDE) return null;
  const alt = typeof input.alt === 'string' ? input.alt.replace(/\s+/g, ' ').trim() : '';
  if (input.inFigure || input.firstInHeader) return null;
  if (isExempt({ alt, title: input.title, fileName: input.fileName, hints: input.hints }))
    return null;
  if (fileNameSaysIcon(input.fileName)) return null;
  if (input.linkedHome && plainWords(alt) !== 'home') return null;

  const svgText = input.svgText.replace(/\s+/g, ' ').trim();
  if (letterCount(svgText) >= 2) return { signal: 'svg-text', text: svgText.slice(0, 200) };

  const ratio = known ? width / height : undefined;
  const wideLine = ratio === undefined || ratio >= WIDE_RATIO;
  const fileText = fileNameSaysText(input.fileName);
  if (input.soleContentOf && wideLine && (!known || height <= MAX_LINE_HEIGHT)) {
    const words = wordCount(alt);
    if (fileText || (known && words >= 1 && words <= MAX_LABEL_WORDS))
      return { signal: 'sole-content', text: alt };
  }
  const headingOrButton = input.soleContentOf === 'heading' || input.soleContentOf === 'button';
  if ((headingOrButton || (ratio !== undefined && ratio >= BANNER_RATIO)) && readsAsSentence(alt))
    return { signal: 'sentence-alt', text: alt };
  if (fileText && wideLine) return { signal: 'file-name', text: alt };
  return null;
}

/** Image files a template can point at. */
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i;

/** The path part of an image source: no query, no hash, no `data:` or remote URL. */
export function imagePath(src: string): string | undefined {
  const s = src.slice(0, 500).trim();
  if (/^(data|blob|javascript|vbscript):/i.test(s) || /^[a-z][a-z0-9+.-]*:\/\//i.test(s))
    return undefined;
  let end = s.length;
  for (const c of ['?', '#']) {
    const i = s.indexOf(c);
    if (i >= 0 && i < end) end = i;
  }
  const path = s.slice(0, end);
  return IMAGE_EXTENSIONS.test(path) ? path : undefined;
}

/** The file name of an image path: `/img/btn-buy.png` -> `btn-buy.png`. */
export const fileNameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

const toPosix = (p: string) => p.replace(/\\/g, '/');

/** `a/b/../c/./d` -> `a/c/d`. */
function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return (path.startsWith('/') ? '/' : '') + out.join('/');
}

const commonPrefix = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
};

/**
 * The SVG file in the repo an image source points at, from the files the scan read. A relative
 * path (`./btn.svg`, `../assets/btn.svg`) is resolved from the template's own file. Any other path
 * (`/images/btn.svg` served from `public/`, `@/assets/btn.svg`, `~/assets/btn.svg`) matches the
 * files whose path ends with it; of several, the one nearest the template wins.
 */
export function resolveSvgFile(
  path: string,
  fromFile: string,
  svgFiles: readonly string[],
): string | undefined {
  if (!/\.svg$/i.test(path)) return undefined;
  const from = toPosix(fromFile);
  if (path.startsWith('./') || path.startsWith('../')) {
    const target = normalize(`${from.slice(0, from.lastIndexOf('/') + 1)}${path}`);
    return svgFiles.find((f) => toPosix(f) === target);
  }
  // Drop a leading slash or an alias segment (`@/`, `~/`, `~@/`, `@assets/`).
  let rel = path;
  if (rel.startsWith('/')) rel = rel.replace(/^\/+/, '');
  else if (rel.startsWith('@') || rel.startsWith('~')) rel = rel.slice(rel.indexOf('/') + 1);
  rel = normalize(rel).replace(/^\/+/, '');
  if (!rel) return undefined;
  const matches = svgFiles.filter((f) => toPosix(f).endsWith(`/${rel}`));
  return matches.sort(
    (a, b) => commonPrefix(toPosix(b), from) - commonPrefix(toPosix(a), from) || a.localeCompare(b),
  )[0];
}
