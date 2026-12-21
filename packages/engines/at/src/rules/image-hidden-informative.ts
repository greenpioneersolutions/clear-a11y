import type { RuleMeta } from '@clear-a11y/core';
import { hasWords, repeatsNearby, saysDecorative } from '../lib/alt-words.js';

export const imageHiddenInformativeRule: RuleMeta = {
  id: 'at/image-hidden-informative',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Informative image hidden from screen readers',
  description:
    'An image is hidden from assistive technology although its markup says it carries meaning: it has alt text but also `aria-hidden="true"` or `role="none"`/`"presentation"`, or it has `alt=""` together with a `title` or `aria-describedby`. The markup is valid, so rules scanners pass it, but screen reader users get nothing, while the author wrote words for the image.',
  fix: 'If the image carries information, expose it: remove `aria-hidden="true"` and `role="none"`/`"presentation"`, and put the words in the alt attribute (not only in `title` or a description). If it is decoration, use `alt=""` and remove the `title` and `aria-describedby`, so the markup agrees with itself.',
};

export type HiddenImageReason =
  'hidden-with-alt' | 'empty-alt-with-title' | 'empty-alt-with-description';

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
}

export interface HiddenImage {
  reason: HiddenImageReason;
  /** The words the author wrote for the image. */
  text: string;
  /** How it is hidden. */
  hiddenBy: 'aria-hidden' | 'role' | 'empty-alt';
}

const isPresentational = (role: string) =>
  /^(none|presentation)$/.test(role.trim().toLowerCase().split(/\s+/)[0] ?? '');

/** Words the author wrote that aren't decoration and aren't already in the text next to it. */
const meaningful = (text: string, nearby: string) =>
  hasWords(text) && !saysDecorative(text) && !repeatsNearby(text, nearby);

/**
 * Pure analysis for at/image-hidden-informative. An image whose own markup says it means something
 * while hiding it from screen readers:
 *
 * - non-empty alt text, hidden with `aria-hidden="true"` (on it or an ancestor) or with
 *   `role="none"`/`"presentation"` that the browser honours (ACT e88epe, failed examples 2 and 3);
 * - `alt=""` (or a presentational role and no alt) with a `title` or `aria-describedby` text
 *   (the GDS "empty alt and non-empty title" case).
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
  return null;
}
