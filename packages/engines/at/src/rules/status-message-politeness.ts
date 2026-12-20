import type { RuleMeta } from '@clear-a11y/core';
import { heardAnnouncements } from '../lib/announcements.js';
import type { Announcement } from '../lib/recorder.js';

export const statusMessagePolitenessRule: RuleMeta = {
  id: 'at/status-message-politeness',
  engine: 'engine-at',
  wcag: ['4.1.3'],
  tier: 'needs-review',
  title: 'Status message announced with the wrong urgency',
  description:
    'A status message is announced, but with an urgency that may not fit it. A routine confirmation ("Saved", "Added to basket", "12 results") goes into role="alert" or aria-live="assertive", which cuts off whatever a screen reader is reading. Or a time-sensitive warning ("Your session expires in 2 minutes", "Connection lost") goes into a polite region, which waits until the screen reader has finished and may come too late. Screen reader users lose their place for messages that could wait, or hear urgent ones late.',
  fix: 'Put routine messages in role="status" (or aria-live="polite"), and keep role="alert" (or aria-live="assertive") for messages the user must hear right away: a time limit about to run out, a lost connection, or work about to be lost.',
};

/** How urgent a message reads: time-sensitive, routine, or neither (errors, anything else). */
export type Urgency = 'urgent' | 'routine' | 'unknown';

/** Longest text classified; longer text is cut (a status message is short). */
const MAX_TEXT = 300;

/**
 * Time-sensitive warnings a user must hear right away: a time limit running out, a lost
 * connection, work about to be lost (ARIA19, and the session warnings of Understanding 2.2.1).
 * Errors that answer the user's own action ("Could not save", "Email is required") are left out:
 * nothing else is being read just then, so a polite region speaks them at once.
 */
const URGENT =
  /\b(expire|expires|expiring|expired|timed out|time out|timeout|signed out|logged out|sign you out|log you out|connection lost|lost connection|lost your connection|you are offline|you're offline|unsaved changes|will be lost)\b/i;

/** Words that make a message an error or a warning, or negate a routine word ("Not saved"). */
const NOT_ROUTINE =
  /\b(not|no|never|cannot|can't|can’t|couldn't|couldn’t|didn't|didn’t|wasn't|wasn’t|won't|won’t|unable|fail|failed|fails|failure|error|errors|invalid|incorrect|problem|problems|warning|required|denied|wrong|missing|unsuccessful)\b/i;

/** Routine confirmations and updates (G199 success feedback, ARIA22 status messages). */
const ROUTINE =
  /\b(saved|added|removed|deleted|updated|copied|sent|success|successful|successfully|done|complete|completed|loaded|loading|uploaded|downloaded|results?|found|showing|sorted|filtered|selected|applied|subscribed|thanks|thank you|welcome|characters? (left|remaining))\b/i;

/**
 * Pure: how urgent a status message reads. `urgent` for time-sensitive warnings, `routine` for
 * confirmations, results and progress, `unknown` for errors and anything else (either politeness
 * can be right for them).
 */
export function messageUrgency(text: string): Urgency {
  const t = text.slice(0, MAX_TEXT);
  if (URGENT.test(t)) return 'urgent';
  if (NOT_ROUTINE.test(t)) return 'unknown';
  return ROUTINE.test(t) ? 'routine' : 'unknown';
}

/** An announcement whose politeness doesn't fit how urgent its text reads. */
export interface PolitenessMismatch {
  announcement: Announcement;
  /** `routine` said assertively, or `urgent` said politely. */
  urgency: 'routine' | 'urgent';
}

/** At most this many mismatches are reported per action. */
const MAX_MISMATCHES = 3;

/**
 * Pure analysis for at/status-message-politeness: of what a screen reader heard after one action
 * (`heardAnnouncements`: rendered regions only, the text they would read), the announcements
 * whose politeness doesn't fit the text, one per region. Whether a message is urgent depends on
 * the page, so it is a question, never a violation.
 */
export function detectStatusMessagePoliteness(
  announcements: readonly Announcement[],
): PolitenessMismatch[] {
  const seen = new Set<string>();
  const out: PolitenessMismatch[] = [];
  for (const a of heardAnnouncements(announcements)) {
    if (seen.has(a.selector)) continue;
    const urgency = messageUrgency(a.text);
    const mismatch =
      (urgency === 'routine' && a.politeness === 'assertive') ||
      (urgency === 'urgent' && a.politeness === 'polite');
    if (!mismatch) continue;
    seen.add(a.selector);
    out.push({ announcement: a, urgency });
  }
  return out.slice(0, MAX_MISMATCHES);
}
