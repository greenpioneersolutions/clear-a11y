import type { RuleMeta, Tier } from '@clear-a11y/core';

export const messageDisappearsTooQuicklyRule: RuleMeta = {
  id: 'at/message-disappears-too-quickly',
  engine: 'engine-at',
  wcag: ['2.2.1'],
  tier: 'likely',
  title: 'Message disappears too quickly',
  description:
    'A message appears after the user does something (focuses a field, presses a button) and disappears again on its own before there is time to read it, with no way to make it stay. People who read slowly, use screen magnification or need more time to notice and take in a message miss it completely.',
  fix: 'Keep the message on screen until the user dismisses it or moves on, or put the same information somewhere it stays (next to the field, in the page). If a toast must hide itself, give it at least 20 seconds plus a setting or a button to keep it, and pause the timer while it has hover or focus.',
};

/** Time to notice a new message and move the eyes (or the magnifier) to it, in ms. */
export const NOTICE_MS = 2_000;
/**
 * Reading time per word, in ms: 120 words a minute, half of a typical adult's silent reading
 * speed (about 240), for people who read slowly, use magnification or read in a second language.
 */
export const MS_PER_WORD = 500;
/** Longer messages aren't watched longer than this: a message that stays 10 s isn't reported. */
export const MAX_READING_MS = 10_000;

/** A word: letters or digits in any script, with inner apostrophes, dots and hyphens. */
export const WORD_PATTERN = /[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu;

/** Pure: words in a message, counting digits and words in any script. */
export function wordCount(text: string): number {
  return (text.match(new RegExp(WORD_PATTERN.source, 'gu')) ?? []).length;
}

/**
 * Pure: the shortest time a message must stay on screen to be read once: time to notice it plus
 * time to read it at 120 words a minute, capped at `MAX_READING_MS`.
 */
export function readingTimeMs(text: string): number {
  return Math.min(MAX_READING_MS, NOTICE_MS + wordCount(text) * MS_PER_WORD);
}

/** A message that appeared after an action and disappeared, as the probe saw it. */
export interface TransientMessage {
  text: string;
  /** Time on screen, in ms. */
  visibleMs: number;
  /** Inside, or containing, a dialog, menu, listbox or tooltip (1.4.13 is checked elsewhere). */
  isPopup: boolean;
  /** Contains links, buttons or form fields (the message may pause while it has focus). */
  hasFocusable: boolean;
  /** Reads like a loading indicator ("Loading…", `aria-busy`, a spinner). */
  progressLike: boolean;
  /** Inside a carousel, slideshow, ticker or marquee (motion is checked elsewhere). */
  inCarousel: boolean;
  /** The same text is still visible somewhere else on the page afterwards. */
  stillShownElsewhere: boolean;
  /**
   * It went at the same moment as other text around it (in the same section, card, form or
   * dialog) changed: the action moved the view on (the next question, step or item), so the
   * user, not a timer, removed it. SC 2.2.1 counts only what happens "without user initiation".
   */
  viewChanged?: boolean;
}

/** Messages longer than this are sections of content, not a message. */
const MAX_TEXT = 300;

/**
 * Pure verdict for at/message-disappears-too-quickly. A message that was on screen for less than
 * its reading time is `likely`, or `needs-review` when it holds a control (it may stop its timer
 * while focused or hovered, which the probe doesn't test). Loading text, popups, carousels,
 * text that stays visible elsewhere and text replaced along with the view the user moved on from
 * are not messages that vanished.
 */
export function judgeTransientMessage(m: TransientMessage): Tier | null {
  const text = m.text.replace(/\s+/g, ' ').trim();
  if (!text || text.length > MAX_TEXT || wordCount(text) === 0) return null;
  if (m.isPopup || m.progressLike || m.inCarousel || m.stillShownElsewhere) return null;
  if (m.viewChanged) return null;
  if (m.visibleMs >= readingTimeMs(text)) return null;
  return m.hasFocusable ? 'needs-review' : 'likely';
}

/**
 * Text that reads like a loading or progress indicator: a known word ("Loading", "Saving"), a
 * percentage, or a short phrase ending in an ellipsis ("Adding to basket…").
 */
export const LOADING_TEXT =
  /^(loading|saving|sending|submitting|uploading|processing|please wait|searching|updating)\b.{0,20}$|^\d{1,3}\s?%$|^.{1,40}(…|\.\.\.)$/i;

/** Pure: does this text read like a loading indicator rather than a message? */
export function isLoadingText(text: string): boolean {
  return LOADING_TEXT.test(text.replace(/\s+/g, ' ').trim());
}
