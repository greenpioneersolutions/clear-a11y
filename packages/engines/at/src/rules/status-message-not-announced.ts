import type { RuleMeta } from '@clear-a11y/core';
import {
  announcesTrigger,
  heardAnnouncements,
  inControlDescription,
  isReadableText,
  looksLikeStatusText,
  messageAnnounced,
  messageWords,
  silentMessages,
  textsMatch,
} from '../lib/announcements.js';
import type { ChangedElement, ProbeReport } from '../lib/recorder.js';

export const statusMessageNotAnnouncedRule: RuleMeta = {
  id: 'at/status-message-not-announced',
  engine: 'engine-at',
  wcag: ['4.1.3'],
  tier: 'likely',
  title: 'Status message not announced',
  description:
    'After pressing a button, typing into a search or filter field, or changing a select or checkbox, a short message appears on screen ("Added to cart", "12 results", "Saved") but nothing a screen reader user hears says it: it is not in a live region (or in one that is hidden), what was announced is about something else, and focus does not move to it. They get no feedback and may repeat the action or assume it failed.',
  fix: 'Put an empty container with role="status" (or aria-live="polite") in the page when it loads, then write the message into it. Use role="alert" only for urgent messages.',
};

/** Why a message counts as not announced. */
export type SilentReason =
  /** Nothing at all was announced. */
  | 'nothing-announced'
  /** Something was announced, but none of it says this message. */
  | 'other-announced'
  /** The message went into a live region that was hidden (`display: none`) when it changed. */
  | 'hidden-region';

export interface SilentMessage extends ChangedElement {
  reason: SilentReason;
  /** It was gone again before the probe ended (seen by the transient-message watcher). */
  vanished: boolean;
}

export interface StatusMessageInput {
  report: Pick<
    ProbeReport,
    'announcements' | 'changedText' | 'shown' | 'nativeSubmit' | 'descriptions'
  >;
  /**
   * The button is a disclosure (a second press undid the first) or declares its own state
   * (aria-expanded, aria-controls): content it reveals is not a status message.
   */
  revealsSection: boolean;
  /**
   * Messages that appeared after the action and were gone again before the probe ended (a
   * removed one has no selector).
   */
  vanished?: readonly ChangedElement[];
  /**
   * The action typed into a field or changed a select, checkbox or radio: only text that reads
   * like a status message (`looksLikeStatusText`) counts, not content the change revealed.
   */
  fieldTrigger?: boolean;
  /**
   * The accessible name of the control acted on. An announcement that speaks about it ("Removed
   * report.html" after "Remove report.html") is the action's own feedback, so the visible changes
   * that came with it (a count in a heading, the next question) are taken as details of it.
   */
  triggerName?: string;
}

/** A message that vanished counts like one still shown, when it reads as a message. */
const vanishedMessage = (c: ChangedElement): boolean =>
  !c.inLiveRegion &&
  !c.isPopup &&
  !c.hasFocusable &&
  !c.insideTrigger &&
  isReadableText(c.text) &&
  c.text.length <= 200;

/**
 * Pure analysis for at/status-message-not-announced. Candidates are the silent messages
 * (visible, short, no controls, outside live regions, not focused, not the acted-on or focused
 * control's own description: `inControlDescription`), plus messages that vanished before the
 * probe ended. Each is matched with what a screen reader heard (`messageAnnounced`):
 *
 * - If any candidate was announced, or something heard speaks about the control acted on
 *   (`announcesTrigger`), the action's feedback reached the user: nothing is reported (other
 *   changes are taken as details of it).
 * - A candidate whose text went into a hidden live region is reported as `hidden-region`.
 * - With nothing heard at all, every candidate is reported (`nothing-announced`).
 * - With something else heard, candidates of two or more words are reported (`other-announced`);
 *   a bare count or single word may be a detail of what was said.
 */
export function detectStatusMessageNotAnnounced(input: StatusMessageInput): SilentMessage[] {
  const { report } = input;
  if (report.nativeSubmit) return [];
  // One candidate per text: a message and the container it appeared in are the same message.
  // Focused elements are dropped first, so an unfocused message is never deduplicated away
  // against a focused element that happens to show the same text.
  const texts = new Set<string>();
  const once = (c: ChangedElement) => (texts.has(c.text) ? false : (texts.add(c.text), true));
  const still = silentMessages({
    changedText: report.changedText,
    shown: input.revealsSection ? [] : report.shown,
  }).filter((c) => !c.hasFocus && once(c));
  const gone = (input.vanished ?? []).filter((c) => !c.hasFocus && vanishedMessage(c) && once(c));
  let candidates = [
    ...still.map((c) => ({ c, vanished: false })),
    ...gone.map((c) => ({ c, vanished: true })),
  ];
  if (input.fieldTrigger) candidates = candidates.filter(({ c }) => looksLikeStatusText(c.text));
  // The control's own description (a hint shown while its button has focus) is read with the
  // control, so it counts as announced. It isn't the action's feedback, so it is dropped here and
  // doesn't stand for the other messages.
  candidates = candidates.filter(({ c }) => !inControlDescription(c.text, report.descriptions));
  if (!candidates.length) return [];

  const heard = heardAnnouncements(report.announcements);
  if (candidates.some(({ c }) => messageAnnounced(c, heard))) return [];
  const name = input.triggerName?.trim();
  if (name && heard.some((a) => announcesTrigger(name, a.text))) return [];
  const hidden = report.announcements.filter((a) => a.hidden);
  return candidates.flatMap(({ c, vanished }): SilentMessage[] => {
    if (hidden.some((a) => textsMatch(c.text, a.text)))
      return [{ ...c, reason: 'hidden-region', vanished }];
    if (!heard.length) return [{ ...c, reason: 'nothing-announced', vanished }];
    if (messageWords(c.text).length < 2) return [];
    return [{ ...c, reason: 'other-announced', vanished }];
  });
}
