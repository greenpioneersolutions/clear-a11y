import type { RuleMeta } from '@clear-a11y/core';
import { normalizeSpeech } from '../lib/speech.js';
import type { VoiceControl } from '../lib/types.js';

export const noVisibleLabelRule: RuleMeta = {
  id: 'voice/no-visible-label',
  engine: 'engine-voice',
  // Not 2.5.3: Label in Name applies only to controls that show text. The icon is the control's
  // label, and whether it tells people what to say is a 2.4.6 Headings and Labels question (#205).
  wcag: ['2.4.6'],
  tier: 'needs-review',
  title: 'Icon-only control: no visible label to say',
  description:
    'Finds buttons and links that show only an icon, whose accessible name is not a conventional icon word ("Close", "Menu", "Search"...). A voice control user has to guess the name from the picture ("click ruler"? "click sizes"?) or fall back to "show numbers". WCAG 2.5.3 Label in Name applies only to controls that show text, so this is reported under 2.4.6 Headings and Labels (does the label describe the purpose?), and a person decides whether the icon is clear enough.',
  fix: 'Show a short text label next to the icon ("Size guide") and use it as the accessible name. If space is tight, at least make the accessible name the word people would use for the icon.',
};

/**
 * Words people use for common icons. An icon-only control whose name uses one of these is
 * guessable ("click close", "click menu", "click GitHub") and is not reported.
 */
export const CONVENTIONAL_ICON_WORDS: ReadonlySet<string> = new Set([
  ...['close', 'dismiss', 'clear', 'cancel', 'x', 'menu', 'navigation', 'search', 'home'],
  ...['back', 'forward', 'next', 'previous', 'prev', 'up', 'down', 'left', 'right', 'top'],
  ...['play', 'pause', 'stop', 'mute', 'unmute', 'volume', 'fullscreen', 'captions'],
  ...['settings', 'options', 'preferences', 'account', 'profile', 'user', 'login', 'logout'],
  ...['cart', 'basket', 'bag', 'share', 'print', 'download', 'upload', 'delete', 'remove'],
  ...['trash', 'edit', 'add', 'plus', 'minus', 'more', 'expand', 'collapse', 'zoom'],
  ...['bold', 'italic', 'underline', 'strikethrough', 'help', 'info', 'information'],
  ...['notifications', 'refresh', 'reload', 'filter', 'sort', 'copy', 'paste', 'undo'],
  ...['redo', 'send', 'attach', 'like', 'favourite', 'favorite', 'bookmark', 'save'],
  ...['calendar', 'email', 'mail', 'phone', 'call', 'location', 'map', 'language', 'theme'],
  ...['github', 'gitlab', 'twitter', 'facebook', 'linkedin', 'instagram', 'youtube'],
  ...['mastodon', 'discord', 'slack', 'reddit', 'bluesky', 'rss', 'logo'],
]);

/** Roles a voice user would name with "click ...". Fields are named by their labels. */
const ICON_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'ToggleButton', 'PopUpButton']);

/** A picture this many times wider than tall, or more, is shaped like a line of words. */
const WORDS_RATIO = 2;
/** Shortest and tallest picture read as a line of words, and the narrowest, in CSS pixels. */
const WORDS_MIN_HEIGHT = 12;
const WORDS_MAX_HEIGHT = 100;
const WORDS_MIN_WIDTH = 40;

/**
 * True when a control's only picture is shaped like a line of words: at least twice as wide as
 * tall, 12 to 100 px tall and at least 40 px wide (a "Submit" image button, a nav link drawn as
 * a graphic, a logo wordmark). Icons are about square. A picture of words shows its words, and a
 * voice user says them; whether the name matches them, and whether the words should be real
 * text, are 2.5.3 and 1.4.5 questions other rules ask. Pure.
 */
export function isPictureOfWords(box: { width: number; height: number }): boolean {
  return (
    box.height >= WORDS_MIN_HEIGHT &&
    box.height <= WORDS_MAX_HEIGHT &&
    box.width >= WORDS_MIN_WIDTH &&
    box.width >= box.height * WORDS_RATIO
  );
}

/**
 * Pure analysis for voice/no-visible-label: a button or link with no speakable visible text (an
 * icon, or a single symbol such as "×"), an accessible name to say, and a name that is not a
 * conventional icon word. Not reported: a visible digit, a visible letter the name says ("a" on
 * an A-Z index link, named "a"), and a picture shaped like a line of words (`isPictureOfWords`).
 * Unnamed controls are left to axe-core's button-name and link-name.
 */
export function detectNoVisibleLabel(
  control: Pick<VoiceControl, 'role' | 'name' | 'visibleLabel' | 'picture'>,
): boolean {
  if (!ICON_ROLES.has(control.role)) return false;
  const visible = normalizeSpeech(control.visibleLabel).replace(/\s/g, '');
  // Two or more letters, or any digit ("2" on a pager link), is a label people can say.
  if (visible.length >= 2 || /\p{N}/u.test(visible)) return false;
  const words = normalizeSpeech(control.name).split(' ').filter(Boolean);
  if (words.length === 0) return false;
  // A letter the name says is a label people read and say ("click a" on an A-Z index). A letter
  // the name doesn't say ("i" named "Pricing details") reads as a symbol, so it is still asked.
  if (/\p{L}/u.test(visible) && words.includes(visible)) return false;
  if (!visible && control.picture && isPictureOfWords(control.picture)) return false;
  return !words.some((w) => CONVENTIONAL_ICON_WORDS.has(w));
}
