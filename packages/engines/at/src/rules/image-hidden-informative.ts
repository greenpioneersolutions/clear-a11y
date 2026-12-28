import type { RuleMeta } from '@clear-a11y/core';
import { hasWords, plainWords, repeatsNearby, saysDecorative } from '../lib/alt-words.js';

export const imageHiddenInformativeRule: RuleMeta = {
  id: 'at/image-hidden-informative',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Informative image hidden from screen readers',
  description:
    'An image is hidden from assistive technology although its markup says it carries meaning: it has alt text but also `aria-hidden="true"` or `role="none"`/`"presentation"`, or it has `alt=""` together with a `title` or `aria-describedby`, or it is a logo (by its file name, `id` or `class`) marked as decoration with `alt=""` and no text beside it names the brand. The markup is valid, so rules scanners pass it, but screen reader users get nothing.',
  fix: 'If the image carries information, expose it: remove `aria-hidden="true"` and `role="none"`/`"presentation"`, and put the words in the alt attribute (not only in `title` or a description). A logo that tells people who made, sponsors or certifies something gets the name as its alt (`alt="Fernway Trust"`). If it is decoration, use `alt=""` and remove the `title` and `aria-describedby`, so the markup agrees with itself.',
};

export type HiddenImageReason =
  'hidden-with-alt' | 'empty-alt-with-title' | 'empty-alt-with-description' | 'empty-alt-logo';

export interface HiddenImageInput {
  /** The text alternative: aria-labelledby text, aria-label or the alt attribute; null when none. */
  alt: string | null;
  /** The role attribute, as written. */
  role: string;
  /** `aria-hidden="true"` on the image or an ancestor. */
  ariaHidden: boolean;
  /**
   * The image is focusable or has a global ARIA attribute (`aria-label`, `aria-describedby`...),
   * so browsers ignore `role="none"`/`"presentation"` on it and expose it anyway.
   */
  presentationalConflict: boolean;
  /** The title attribute. */
  title: string;
  /** Text of the `aria-describedby` targets and `aria-description`. */
  description: string;
  /** Visible text next to the image (its parent's text, without the image). */
  nearbyText: string;
  /** The image's source URL (`currentSrc` or `src`); empty when it has none. */
  src: string;
  /** The image's own `id` and `class`, space-separated; empty when it has neither. */
  hints: string;
}

export interface HiddenImage {
  reason: HiddenImageReason;
  /** The words the author wrote for the image; for `empty-alt-logo`, the image's file name. */
  text: string;
  /** How it is hidden. */
  hiddenBy: 'aria-hidden' | 'role' | 'empty-alt';
  /** For `empty-alt-logo`: what says it is a logo, its file name or its `id`/`class`. */
  logoBy?: 'file-name' | 'class';
}

const isPresentational = (role: string) =>
  /^(none|presentation)$/.test(role.trim().toLowerCase().split(/\s+/)[0] ?? '');

/** Words the author wrote that aren't decoration and aren't already in the text next to it. */
const meaningful = (text: string, nearby: string) =>
  hasWords(text) && !saysDecorative(text) && !repeatsNearby(text, nearby);

/** Longest part of a URL path read, so a hostile `src` costs nothing. */
const MAX_PATH = 500;

/** The path of an image URL without scheme, host, query or fragment; '' for data: and blob:. */
function urlPath(src: string): string {
  const url = src.trim();
  if (/^(data|blob|javascript|vbscript):/i.test(url)) return '';
  let end = url.length;
  for (const c of ['?', '#']) {
    const at = url.indexOf(c);
    if (at >= 0 && at < end) end = at;
  }
  let path = url.slice(0, end);
  const scheme = path.indexOf('://');
  if (scheme >= 0) {
    const slash = path.indexOf('/', scheme + 3);
    path = slash >= 0 ? path.slice(slash) : '';
  } else if (path.startsWith('//')) {
    const slash = path.indexOf('/', 2);
    path = slash >= 0 ? path.slice(slash) : '';
  }
  return path.slice(-MAX_PATH);
}

/** Words of one path part: `AcmeLogo.png` -> ["acme", "logo", "png"]; `w3c-logo` -> ["w3c", "logo"]. */
const partWords = (part: string) =>
  part
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A word that names a logo: `logo`, `logos`, or `logo` with a digit suffix (`logo2x`). */
const isLogoWord = (word: string) => {
  const letters = word
    .replace(/[0-9]+/g, ' ')
    .trim()
    .split(' ');
  return letters.some((w) => w === 'logo' || w === 'logos');
};

/**
 * The file name of an image whose path names a logo (`logo.png`, `w3c-logo.svg`, `acme_logo.png`,
 * `AcmeLogo.svg`, `/img/logos/acme.png`), or null. `logo` must be a whole word, so `logout.png`,
 * `catalogue.jpg` and `logon.gif` don't count, and neither does `acmelogo.png`, where the word
 * isn't separated. The host is not read: `logo.example.com` names a server, not the picture.
 */
export function logoFileName(src: string): string | null {
  const parts = urlPath(src).split('/').filter(Boolean);
  const file = parts.at(-1);
  if (!file) return null;
  const stem = file.replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const named = [...parts.slice(0, -1), stem].some((part) => partWords(part).some(isLogoWord));
  return named ? file.slice(0, 120) : null;
}

/**
 * The `id` or `class` token of an image that names a logo (`class="logo"`, `class="partner-logo"`,
 * `id="siteLogo"`), or null. `logo` must be a whole word, as in file names.
 */
export function logoHint(hints: string): string | null {
  const token = hints
    .slice(0, 300)
    .split(' ')
    .find((t) => partWords(t).some(isLogoWord));
  return token ? token.slice(0, 60) : null;
}

/** File-name words that say nothing about whose logo it is. */
const NOT_BRAND = new Set([
  'logo',
  'logos',
  'img',
  'image',
  'icon',
  'site',
  'main',
  'header',
  'footer',
  'nav',
  'small',
  'large',
  'big',
  'full',
  'mini',
  'white',
  'black',
  'dark',
  'light',
  'color',
  'colour',
  'mono',
  'inverse',
  'inverted',
  'horizontal',
  'vertical',
  'stacked',
  'primary',
  'secondary',
  'retina',
  'transparent',
  'final',
  'new',
  'old',
  'default',
]);

/**
 * The words of a logo's file name that may name the brand: `fernway-logo-white.svg` ->
 * ["fernway"]; `w3c-logo.png` -> ["w3c"]; `logo.png` -> []. Numbers and sizes (`2x`, `200x80`,
 * `v2`) are left out.
 */
export function brandWords(fileName: string): string[] {
  const stem = fileName.slice(0, 200).replace(/\.[A-Za-z0-9]{1,5}$/, '');
  return partWords(stem).filter(
    (w) =>
      w.length >= 2 &&
      /[a-z]/.test(w) &&
      !/^(v[0-9]+|[0-9]+x[0-9]*)$/.test(w) &&
      !NOT_BRAND.has(w) &&
      !isLogoWord(w),
  );
}

/**
 * True when the text beside a logo may name its brand. With brand words in the file name, one of
 * them must be said nearby (`fernway-logo.svg` beside "Fernway Trust"). With none (`logo.png`),
 * any text beside it might be the name, so it counts.
 */
export function brandNamedNearby(fileName: string, nearby: string): boolean {
  const brand = brandWords(fileName);
  if (brand.length === 0) return hasWords(nearby);
  const around = ` ${plainWords(nearby)} `;
  // `QuillPressLogo.svg` beside "QuillPress" or "Quill Press".
  return [...brand, brand.join('')].some((w) => around.includes(` ${w} `));
}

/**
 * Pure analysis for at/image-hidden-informative. An image whose own markup says it means something
 * while hiding it from screen readers:
 *
 * - non-empty alt text, hidden with `aria-hidden="true"` (on it or an ancestor) or with
 *   `role="none"`/`"presentation"` that the browser honours (ACT e88epe, failed examples 2 and 3);
 * - `alt=""` (or a presentational role and no alt) with a `title` or `aria-describedby` text
 *   (the GDS "empty alt and non-empty title" case);
 * - `alt=""` on an image whose file name says it is a logo, when no text beside it names the brand
 *   (ACT e88epe, failed example 1), or whose `id`/`class` says it is a logo, when no text at all
 *   is beside it (with no brand in a file name to look for, any text nearby may be the name). Not
 *   when `aria-hidden="true"` or a presentational role also says it is decoration: the author said
 *   it twice. Images in links and controls never get here (the collector leaves them to the link
 *   and button name rules).
 *
 * Left alone: text that says it is decoration ("Decorative line", "ignore me"), and text already
 * said next to the image (a logo hidden beside the company name, an icon beside its word).
 */
export function detectHiddenInformativeImage(input: HiddenImageInput): HiddenImage | null {
  const alt = input.alt?.trim() ?? null;
  const presentational = isPresentational(input.role) && !input.presentationalConflict;
  if (alt) {
    if (!input.ariaHidden && !presentational) return null;
    if (!meaningful(alt, input.nearbyText)) return null;
    return {
      reason: 'hidden-with-alt',
      text: alt,
      hiddenBy: input.ariaHidden ? 'aria-hidden' : 'role',
    };
  }
  if (alt === null && !presentational) return null;
  const hiddenBy = input.ariaHidden ? 'aria-hidden' : alt === '' ? 'empty-alt' : 'role';
  const title = input.title.trim();
  if (meaningful(title, input.nearbyText)) {
    return { reason: 'empty-alt-with-title', text: title, hiddenBy };
  }
  const description = input.description.trim();
  if (meaningful(description, input.nearbyText)) {
    return { reason: 'empty-alt-with-description', text: description, hiddenBy };
  }
  if (alt === '' && !input.ariaHidden && !isPresentational(input.role)) {
    const file = logoFileName(input.src);
    if (file) {
      return brandNamedNearby(file, input.nearbyText)
        ? null
        : { reason: 'empty-alt-logo', text: file, hiddenBy: 'empty-alt', logoBy: 'file-name' };
    }
    const hint = logoHint(input.hints);
    if (hint && !hasWords(input.nearbyText)) {
      return { reason: 'empty-alt-logo', text: hint, hiddenBy: 'empty-alt', logoBy: 'class' };
    }
  }
  return null;
}
