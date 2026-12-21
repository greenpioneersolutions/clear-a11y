import type { RuleMeta } from '@clear-a11y/core';
import { hasWords, plainWords } from '../lib/alt-words.js';

export const backgroundImageContentRule: RuleMeta = {
  id: 'at/background-image-content',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Background image that may carry information',
  description:
    'A CSS background image is the only content of an element (no text, no accessible name), or it is a small icon set beside text (a warning sign before a message). CSS images have no text alternative, so screen reader users, and anyone whose browser drops background images (Windows high contrast, reader modes, user style sheets), miss whatever the picture says. This is W3C failure F3 when the image carries information.',
  fix: 'If the picture carries information, put it in the HTML: an `<img>` with alt text, or the words themselves ("Warning:"), visually hidden if needed. A purely decorative background image can stay in CSS.',
};

export type BackgroundImageKind = 'only-content' | 'icon-beside-text';

export interface BackgroundImageInput {
  /** Visible text inside the element. */
  text: string;
  /** Accessible name from aria-labelledby, aria-label or title. */
  name: string;
  /** Rendered size of the element in CSS pixels. */
  width: number;
  height: number;
  /**
   * Rendered size of one tile of the background image in CSS pixels, or null when unknown
   * (`cover`, `contain`, percentages, or an image that didn't load).
   */
  imageWidth: number | null;
  imageHeight: number | null;
  /** `background-repeat` repeats the image (a pattern or texture). */
  repeats: boolean;
  /** The image's file name (`important.png`), or "" for a data: URI. */
  fileName: string;
}

/** Smallest side of an element whose only content is a background image, in CSS pixels. */
const MIN_SIDE = 24;
/** Largest side of a background image that reads as an icon beside text, in CSS pixels. */
const MAX_ICON_SIDE = 64;
/** Smallest side of such an icon: bullets and arrows are smaller. */
const MIN_ICON_SIDE = 16;
/** Words in an icon's file name that say it means something: a warning, a status, a file type. */
const MEANING =
  /^(warning|warn|important|alert|error|danger|caution|attention|info|information|notice|success|tick|check|checkmark|cross|required|new|sale|tip|external|pdf|lock|locked|secure|star|rating|status|verified|approved|rejected|failed|fail)$/;

/** The words of the file name that say what the icon means (`important.png`, `icon-warning.svg`). */
export function meaningWords(fileName: string): string[] {
  const stem = fileName.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  return stem.split(/[^a-z]+/).filter((w) => MEANING.test(w));
}

/**
 * Pure analysis for at/background-image-content (F3). `only-content`: an element at least 24 px on
 * each side whose only content is a background image (no text, no name). `icon-beside-text`: an
 * element with text and a single, non-repeating background image of 16 to 64 px on its sides (an
 * icon before a message) whose file name says what it means (`important.png`, `icon-warning.svg`),
 * and that the text doesn't already say ("Warning: …"), the GDS "background image that conveys
 * information" case. Heading ornaments and bullets
 * (`headline_middle.png`, as on the W3C BAD pages) are decoration, and nothing in code tells them
 * from a warning sign except the name. Repeating patterns, and images sized with `cover` or
 * `contain`, are taken as decoration when there is text.
 * Controls, form fields, list items, hidden elements and `role="img"`/`"none"` are filtered out by
 * the caller.
 */
export function detectBackgroundImageContent(
  input: BackgroundImageInput,
): BackgroundImageKind | null {
  if (hasWords(input.name)) return null;
  if (!hasWords(input.text)) {
    return Math.min(input.width, input.height) >= MIN_SIDE ? 'only-content' : null;
  }
  if (input.repeats || input.imageWidth === null || input.imageHeight === null) return null;
  const meaning = meaningWords(input.fileName);
  // "Warning: …" beside a warning sign: the text already says it.
  if (meaning.length === 0 || meaning.some((w) => plainWords(input.text).split(' ').includes(w))) {
    return null;
  }
  const small = Math.min(input.imageWidth, input.imageHeight);
  const large = Math.max(input.imageWidth, input.imageHeight);
  if (small < MIN_ICON_SIDE || large > MAX_ICON_SIDE) return null;
  // The icon is a small part of the element: the element holds text beside it.
  if (input.width < input.imageWidth * 2) return null;
  return 'icon-beside-text';
}
