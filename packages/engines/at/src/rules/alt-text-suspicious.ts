import type { RuleMeta } from '@clear-a11y/core';

export const altTextSuspiciousRule: RuleMeta = {
  id: 'at/alt-text-suspicious',
  engine: 'engine-at',
  wcag: ['1.1.1', '4.1.2'],
  tier: 'likely',
  title: 'Alt text is a file name, URL or placeholder',
  description:
    'An image has alt text, so rules scanners pass it, but the text is a file name ("IMG_2041.jpg"), a URL, or a placeholder word ("image", "photo", "spacer", or "click" on an image button). Screen reader users hear that text instead of a description and learn nothing about the image. When the image is an image button, or the only content of a link or button, the alt text is also the control\'s name, so they don\'t learn what the control does either (4.1.2).',
  fix: 'Replace the alt text with a short description of what the image shows or does in this context. If the image is decorative, use alt="" so screen readers skip it. On an image button, say what the button does ("Search", "Submit order").',
};

export type AltSuspicion = 'file-name' | 'url' | 'placeholder';

/**
 * The control whose accessible name the image's alt text is: `button` for an image button
 * (`<input type="image">`) or a button whose only content is the image, `link` for such a link,
 * null when the image doesn't name a control.
 */
export type ControlNamedByImage = 'link' | 'button' | null;

/**
 * Pure: the success criteria an at/alt-text-suspicious finding cites. Always 1.1.1; also 4.1.2
 * when the alt text is a link's or button's name, because the control then has no name that
 * says what it does.
 */
export function altTextSuspiciousWcag(names: ControlNamedByImage): string[] {
  return names ? ['1.1.1', '4.1.2'] : ['1.1.1'];
}

export interface AltTextSuspiciousInput {
  /** The alt (or aria-label) text. */
  alt: string;
  /** The image's src, to recognise alt text that repeats the file name. */
  src?: string;
  /** `image-button` for `<input type="image">`, whose placeholders include "click" and "button". */
  kind?: 'img' | 'image-button';
}

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'gif',
  'webp',
  'svg',
  'bmp',
  'tif',
  'tiff',
  'avif',
  'heic',
  'heif',
  'ico',
]);
/** Names cameras, phones and screenshot tools give files ("IMG_2041", "Screenshot 2026-05-12"). */
const CAMERA_PREFIX =
  /^(?:image|img|dscn|dscf|dsc|dcim|pxl|mvimg|vid|gopr|screenshot|screen shot|scan|photo|pic)[\s_-]?/i;
const URL_LIKE = /^(https?:\/\/|www\.)\S+$/i;
const PLACEHOLDER =
  /^(image|img|photo|photograph|picture|pic|graphic|spacer|icon|logo|banner|placeholder|untitled|blank|alt|alt text|alt tag|alt image|image alt|image description|description|caption|default|dummy|insert alt text|enter alt text|add alt text|alt text here|thumbnail|thumb|null|undefined|none|todo)( ?\d+)?$/;
/** On an image button: text that says it is something to press, not what it does. */
const BUTTON_PLACEHOLDER = /^(click|click here|click me|button|image button|img button|press)$/;
/** Alt text made only of punctuation ("-", "*", "...", "|"): read aloud as symbols. */
const PUNCTUATION_ONLY = /^[-_.*|~,;:#]+$/;
/** Alt text with no spaces joined by underscores ("hero_banner", "IMG_20260512_143022"). */
const IDENTIFIER = /^[\p{L}\p{N}_.-]+$/u;

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function fileBase(src: string): string {
  if (!src || src.startsWith('data:')) return '';
  const last = (src.split(/[?#]/)[0] ?? '').split('/').filter(Boolean).pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** "IMG_2041.jpg", "images/team.png", "My photo.JPG": a short text ending in an image extension. */
export function hasImageExtension(alt: string): boolean {
  const dot = alt.lastIndexOf('.');
  if (dot <= 0) return false;
  if (!IMAGE_EXTENSIONS.has(alt.slice(dot + 1).toLowerCase())) return false;
  return alt.split(' ').length <= 6;
}

/** A camera, phone or screenshot name: a known prefix, then only digits and separators. */
export function isCameraName(alt: string): boolean {
  const prefix = CAMERA_PREFIX.exec(alt);
  if (!prefix) return false;
  const rest = alt.slice(prefix[0].length).replace(/ at /gi, ' ');
  return /^\d{3}/.test(rest) && /^[\d\s_.:-]+$/.test(rest);
}

/**
 * True when the alt text keeps the shape of a file name: an image extension, a camera prefix,
 * underscores, a run of six or more digits, or words joined by two or more hyphens or dots with
 * no spaces ("red-wool-jacket"). Words with spaces ("W3C logo", "Red wool jacket") read as a
 * description even when they match a well-named file (`w3c-logo.png`).
 */
export function keepsFileShape(alt: string): boolean {
  if (hasImageExtension(alt) || isCameraName(alt)) return true;
  if (alt.includes('_') || /\d{6}/.test(alt)) return true;
  return !/\s/.test(alt) && (alt.match(/[-.]/g)?.length ?? 0) >= 2;
}

/** Why the alt text describes nothing, or undefined when it may be meaningful. */
export function altTextSuspicion(input: AltTextSuspiciousInput): AltSuspicion | undefined {
  const alt = input.alt.replace(/\s+/g, ' ').trim();
  if (!alt) return undefined;
  if (URL_LIKE.test(alt)) return 'url';
  if (hasImageExtension(alt) || isCameraName(alt)) return 'file-name';
  // "hero_banner", "IMG_20260512_143022": an identifier, not words.
  if (!alt.includes(' ') && alt.includes('_') && IDENTIFIER.test(alt)) return 'file-name';
  const base = fileBase(input.src ?? '');
  if (base) {
    const stem = base.replace(/\.[a-z0-9]+$/i, '');
    if (
      alt === base ||
      (stem.length >= 3 && normalize(alt) === normalize(stem) && keepsFileShape(alt))
    ) {
      return 'file-name';
    }
  }
  const words = normalize(alt);
  if (PLACEHOLDER.test(words) || PUNCTUATION_ONLY.test(alt)) return 'placeholder';
  if (input.kind === 'image-button' && BUTTON_PLACEHOLDER.test(words)) return 'placeholder';
  return undefined;
}

/** Pure analysis for at/alt-text-suspicious: alt text that is a file name, URL or placeholder. */
export function detectAltTextSuspicious(input: AltTextSuspiciousInput): boolean {
  return altTextSuspicion(input) !== undefined;
}
