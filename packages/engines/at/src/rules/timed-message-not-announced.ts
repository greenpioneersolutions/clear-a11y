import type { RuleMeta } from '@clear-a11y/core';
import {
  heardAnnouncements,
  isReadableText,
  looksLikeStatusText,
  messageWords,
  textsMatch,
} from '../lib/announcements.js';
import type { Announcement } from '../lib/recorder.js';
import { isLoadingText } from './message-disappears-too-quickly.js';

export const timedMessageNotAnnouncedRule: RuleMeta = {
  id: 'at/timed-message-not-announced',
  engine: 'engine-at',
  wcag: ['4.1.3'],
  tier: 'likely',
  title: 'Status message started by a timer not announced',
  description:
    'With no action from the user, a timer on the page shows a short status message or changes one ("Draft saved", "Your session expires in 2 minutes", "3 new results"), but it is not in a live region and nothing a screen reader announces says it. Screen reader users are never told: they miss that their work was saved, that new results came in, or that their time is running out.',
  fix: 'Put an empty container with role="status" (or aria-live="polite") in the page when it loads, and have the timer write the message into it. Use role="alert" (or aria-live="assertive") for warnings the user must hear right away, such as a session about to expire.',
};

/** Longest text judged; a status message is short, longer text is cut before matching. */
const MAX_TEXT = 300;
/** Longer text than this (characters) is content, not a status message. */
const MAX_MESSAGE_CHARS = 150;
/** More words than this is content, not a status message. */
const MAX_MESSAGE_WORDS = 20;
/**
 * An interval this short (ms) or shorter updates continuously, like a clock or a countdown: on its
 * own that is content that changes, not a status message.
 */
export const CONTINUOUS_INTERVAL_MS = 5_000;

/**
 * Words that make text a status message when a timer shows it with no action from the user:
 * saving and syncing, a time limit, the connection, new items arriving, results, uploads, and
 * failures (Understanding 4.1.3: results, progress, waiting states and errors). Literal words in
 * one alternation, bounded by `\b`, over text cut to `MAX_TEXT`: no overlapping quantifiers.
 */
const TIMED_STATUS =
  /\b(saved|autosaved|saving|synced|syncing|updated|expires|expiring|expired|timed out|time out|timeout|signed out|logged out|sign you out|log you out|offline|back online|reconnected|reconnecting|connection lost|lost connection|new (message|messages|result|results|item|items|notification|notifications|comment|comments|post|posts|update|updates|order|orders|reply|replies)|results?|uploaded|uploading|downloaded|complete|completed|finished|failed|errors?|unsaved changes)\b/i;

/** Pure: the text names a status (saved, expires, new results, failed), not only a number. */
export function namesTimedStatus(text: string): boolean {
  return TIMED_STATUS.test(text.slice(0, MAX_TEXT));
}

/**
 * One element whose text a page timer showed or changed after load, with no user action,
 * recorded by the timed-message watcher (`installTimedMessageWatcher`).
 */
export interface TimedChange {
  selector: string;
  /** Its text the first time the timer showed or changed it. */
  text: string;
  /** Its text after the last change in the window. */
  lastText: string;
  /** ms after the page's load event when a timer first showed or changed it. */
  at: number;
  /** It was not on screen before (added, or revealed from hidden); otherwise its text changed. */
  appeared: boolean;
  /**
   * The timer added the element itself (rather than changing the text of one that was there, or
   * showing one that was hidden): new content, which may be a first render.
   */
  inserted: boolean;
  /**
   * It holds structure, not a message: it is a sectioning element, list or table, or contains a
   * heading, list, table, image, form or more than one paragraph (a rendered card or page part).
   */
  structured: boolean;
  /** How many times timers showed or changed it in the window. */
  changes: number;
  /** The timer's delay (ms); for a timer started inside another timer, the outer one's. */
  delay: number;
  /** A `setInterval` did it (or a timer started inside one). */
  interval: boolean;
  /** Inside, or containing, a live region (`role=status`, `alert`, `log`, `aria-live`, `<output>`). */
  inLiveRegion: boolean;
  /** Inside, or containing, a dialog, menu, listbox or tooltip. */
  isPopup: boolean;
  /** Contains links, buttons or form fields: new UI, not a message. */
  hasFocusable: boolean;
  /** Inside a carousel, slideshow, marquee or ticker. */
  inCarousel: boolean;
  /** A progress bar, spinner or loader, or inside one. */
  progressLike: boolean;
}

/** An announcement a page timer caused, with when and which timer. */
export interface TimedAnnouncement extends Announcement {
  /** ms after the page's load event. */
  at: number;
  delay: number;
  interval: boolean;
}

/** Why a timed message counts as not announced. */
export type TimedSilentReason = 'nothing-announced' | 'other-announced' | 'hidden-region';

export interface TimedSilentMessage {
  change: TimedChange;
  reason: TimedSilentReason;
  /** `likely` when the text names a status (`namesTimedStatus`); `needs-review` when only a number says so. */
  tier: 'likely' | 'needs-review';
  /** The element keeps updating (a countdown or a ticker), not a single message. */
  continuous: boolean;
}

/**
 * Pure: the element updates continuously, like a clock, a countdown or a ticker: a `setInterval`
 * of `CONTINUOUS_INTERVAL_MS` or shorter changed it, or its text changed more than once in the
 * window without it first appearing.
 */
export function isContinuous(c: Pick<TimedChange, 'interval' | 'delay' | 'changes'>): boolean {
  return (c.interval && c.delay <= CONTINUOUS_INTERVAL_MS) || c.changes > 1;
}

/**
 * Pure: a timer-shown change that reads like a status message but isn't exposed as one: visible
 * short text outside any live region, not new UI (popups, controls) or structure (a card, a list,
 * a heading: `structured`), not a carousel, progress indicator or loading text, with a number or
 * a status word (`looksLikeStatusText`, `namesTimedStatus`).
 *
 * - An element the timer added itself (`inserted`) may be a first render after load (Storybook's
 *   preview, an app that boots on a timer), so it counts only when it names a status, as a toast
 *   "Draft saved" does. A number alone is enough only for an update: new text in an element that
 *   was already there, or one that was hidden and is shown.
 * - Something that updates continuously (`isContinuous`) counts only when it names a status, as
 *   in a session countdown ("Your session expires in 1:59"); a plain clock or a count that ticks
 *   does not.
 */
export function isTimedStatusCandidate(c: TimedChange): boolean {
  const text = c.text.slice(0, MAX_TEXT);
  if (c.inLiveRegion || c.isPopup || c.hasFocusable || c.inCarousel || c.progressLike) return false;
  if (c.structured) return false;
  if (!isReadableText(text) || text.length > MAX_MESSAGE_CHARS) return false;
  if (messageWords(text).length > MAX_MESSAGE_WORDS) return false;
  if (isLoadingText(text)) return false;
  const named = namesTimedStatus(text);
  if (named) return true;
  if (c.inserted || !looksLikeStatusText(text)) return false;
  return !isContinuous(c);
}

/** At most this many timed messages are reported per page. */
const MAX_REPORTED = 3;

/**
 * Pure analysis for at/timed-message-not-announced: of the changes page timers made after load
 * with no user action, the status-like ones (`isTimedStatusCandidate`) that nothing a screen
 * reader heard from a timer says (`textsMatch` with `heardAnnouncements`). A message whose text
 * went into a hidden live region is reported as `hidden-region`. One finding per text, at most
 * three per page. Whether timer-shown text is a status message is a judgment, so the tier is
 * `likely` when the text names a status and `needs-review` when only a number suggests one; never
 * `violation`.
 */
export function detectTimedMessageNotAnnounced(
  changes: readonly TimedChange[],
  announcements: readonly Announcement[],
): TimedSilentMessage[] {
  const heard = heardAnnouncements(announcements);
  const hidden = announcements.filter((a) => a.hidden);
  const texts = new Set<string>();
  const out: TimedSilentMessage[] = [];
  for (const change of changes) {
    if (!isTimedStatusCandidate(change)) continue;
    if (texts.has(change.text)) continue;
    texts.add(change.text);
    const said = (a: Announcement) =>
      textsMatch(change.text, a.text) ||
      (change.lastText !== change.text && textsMatch(change.lastText, a.text));
    if (heard.some(said)) continue;
    const reason: TimedSilentReason = hidden.some(said)
      ? 'hidden-region'
      : heard.length
        ? 'other-announced'
        : 'nothing-announced';
    out.push({
      change,
      reason,
      tier: namesTimedStatus(change.text) ? 'likely' : 'needs-review',
      continuous: isContinuous(change),
    });
    if (out.length >= MAX_REPORTED) break;
  }
  return out;
}
