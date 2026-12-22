import type { RuleMeta } from '@clear-a11y/core';
import { focusMoved, reduceAnnouncements } from '../lib/announcements.js';
import { quote } from '../lib/findings.js';
import type { Announcement, ChangedElement, FocusInfo } from '../lib/recorder.js';

export const errorNotAnnouncedRule: RuleMeta = {
  id: 'at/error-not-announced',
  engine: 'engine-at',
  wcag: ['4.1.3'],
  tier: 'likely',
  title: 'Form error not announced',
  description:
    'Submitting the form shows error messages, but they are injected silently: they are not in a live region and focus does not move to them or to the fields. Screen reader users hear nothing and do not know the form was rejected.',
  fix: 'Do one of these after a failed submit: move focus to an error summary (tabindex="-1") or to the first invalid field whose error is linked with aria-describedby, or write a summary into a live region (role="alert") that exists from page load.',
};

export interface ErrorNotAnnouncedInput {
  /** Error messages that appeared after submitting (outside live regions). */
  errors: readonly ChangedElement[];
  announcements: readonly Announcement[];
  focus: FocusInfo;
  /** True when the engine pressed the submit button itself (so it knows the trigger). */
  knownTrigger: boolean;
}

/** At most this many error messages are reported per submit, one finding each. */
export const MAX_ERROR_MESSAGES = 5;

/**
 * Pure analysis for at/error-not-announced: the error messages to report, one finding each (at
 * most `MAX_ERROR_MESSAGES`), or none. Nothing is reported when no message appeared, when
 * anything was announced (an error summary in a live region tells the user the form was
 * rejected, and the field errors are details of it), when focus is on a message, or when focus
 * moved to a field, a summary or the message. Each message is its own element (one per
 * selector), so two fields that both say "Required" are two messages.
 */
export function detectErrorNotAnnounced(input: ErrorNotAnnouncedInput): ChangedElement[] {
  if (input.errors.length === 0) return [];
  if (reduceAnnouncements(input.announcements).length > 0) return [];
  if (input.errors.some((e) => e.hasFocus)) return [];
  if (focusMoved(input.focus, input.knownTrigger)) return [];
  const seen = new Set<string>();
  return input.errors
    .filter((e) => e.selector && !seen.has(e.selector) && (seen.add(e.selector), true))
    .slice(0, MAX_ERROR_MESSAGES);
}

/** Pure: the sentence for one silent error message out of `count` that appeared together. */
export function errorMessageText(text: string, count: number): string {
  const others =
    count > 1 ? ` It is one of ${count} error messages that appeared, none of them announced.` : '';
  return `After submitting, the error message ${quote(text, 80)} appeared without a live region or a focus move, so screen reader users are not told the form was rejected.${others}`;
}
