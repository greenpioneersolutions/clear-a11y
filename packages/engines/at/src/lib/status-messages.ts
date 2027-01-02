import type { PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  detectLiveRegionInsertedWithContent,
  liveRegionInsertedWithContentRule,
} from '../rules/live-region-inserted-with-content.js';
import { isLoadingText } from '../rules/message-disappears-too-quickly.js';
import {
  detectStatusMessageNotAnnounced,
  statusMessageNotAnnouncedRule,
  type SilentMessage,
} from '../rules/status-message-not-announced.js';
import {
  detectStatusMessagePartial,
  statusMessagePartialRule,
} from '../rules/status-message-partial.js';
import {
  detectStatusMessagePoliteness,
  statusMessagePolitenessRule,
} from '../rules/status-message-politeness.js';
import { formatAnnouncements, heardAnnouncements } from './announcements.js';
import { atFinding, quote } from './findings.js';
import type { Announcement, ChangedElement, ProbeReport } from './recorder.js';
import type { WatchedMessage } from './transient-messages.js';

/** At most this many messages are reported per action. */
const MAX_MESSAGES = 3;
/** A message that shows up later than this after the action (ms) is reported as late. */
const LATE_MS = 1_500;

/** What one action did: the announcement recorder's report and the transient watcher's list. */
export interface StatusObservation {
  report: ProbeReport;
  /** Messages the transient-message watcher saw appear (and maybe go) after the action. */
  messages: WatchedMessage[];
}

/** The action a status probe took. */
export interface StatusAction {
  /** The control acted on. */
  selector: string;
  /** How the action happened: a press, typing into a field, or a change of select or checkbox. */
  kind: 'press' | 'input' | 'change';
  /** Sentence start for messages, such as `Pressing "Save"` or `Typing into "Search"`. */
  phrase: string;
  /** The control's accessible name, when it has one (see `StatusMessageInput.triggerName`). */
  name?: string;
}

/**
 * Pure: the messages the watcher saw go again before the probe ended, as candidates for
 * at/status-message-not-announced. Re-renders, views the user moved on from, loading indicators
 * and text still shown elsewhere are left out.
 */
export function vanishedMessages(messages: readonly WatchedMessage[]): ChangedElement[] {
  return messages
    .filter(
      (m) =>
        m.goneAt !== null &&
        !m.replaced &&
        !m.viewChanged &&
        !m.progressLike &&
        !m.inCarousel &&
        !m.stillShownElsewhere &&
        !isLoadingText(m.text),
    )
    .map((m) => ({
      selector: m.selector,
      text: m.text,
      isPopup: m.isPopup,
      hasFocusable: m.hasFocusable,
      insideTrigger: m.insideTrigger,
      inLiveRegion: m.inLiveRegion,
      hasFocus: false,
    }));
}

/** Pure: when the watcher saw this message appear and go, in ms after the action. */
export function messageTiming(
  msg: Pick<ChangedElement, 'selector' | 'text'>,
  messages: readonly WatchedMessage[],
): { shownAtMs: number; hiddenAtMs: number | null } | undefined {
  const m =
    (msg.selector ? messages.find((w) => w.selector === msg.selector) : undefined) ??
    messages.find((w) => w.text === msg.text);
  return m ? { shownAtMs: m.appearedAt, hiddenAtMs: m.goneAt } : undefined;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function silentMessageText(
  action: StatusAction,
  msg: SilentMessage,
  heard: string,
  timing: ReturnType<typeof messageTiming>,
): string {
  const shows = `${action.phrase} shows ${quote(msg.text)}`;
  const why =
    msg.reason === 'hidden-region'
      ? ', and the same text goes into a live region that is hidden (display: none, visibility: hidden or aria-hidden), which screen readers do not read, so screen reader users are not told.'
      : msg.reason === 'other-announced'
        ? `, but what screen readers announce (${heard.replace(/\n/g, '; ')}) does not say it, and focus does not move to it, so screen reader users are not told.`
        : ', but it is not in a live region and focus does not move to it, so screen reader users are not told.';
  let when = '';
  if (timing && msg.vanished && timing.hiddenAtMs !== null)
    when = ` It was on screen from ${seconds(timing.shownAtMs)} to ${seconds(timing.hiddenAtMs)} after the action, then went away.`;
  else if (timing && timing.shownAtMs > LATE_MS)
    when = ` It appeared ${seconds(timing.shownAtMs)} after the action.`;
  return `${shows}${why}${when}`;
}

/**
 * Judges what one action did for 4.1.3: silent status messages (each matched with what was
 * announced), live regions inserted with their message, and live regions read only in part.
 */
export function judgeStatusMessages(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  obs: StatusObservation,
  action: StatusAction,
  o: { revealsSection: boolean },
): Finding[] {
  const out: Finding[] = [];
  const { report } = obs;
  const fieldTrigger = action.kind !== 'press';
  const heard = formatAnnouncements(heardAnnouncements(report.announcements));

  const silent = detectStatusMessageNotAnnounced({
    report,
    revealsSection: o.revealsSection,
    vanished: vanishedMessages(obs.messages),
    fieldTrigger,
    ...(action.name ? { triggerName: action.name } : {}),
  });
  for (const msg of silent.slice(0, MAX_MESSAGES)) {
    const timing = messageTiming(msg, obs.messages);
    out.push(
      atFinding(ctx, statusMessageNotAnnouncedRule, {
        // A removed message has no selector any more: point at the control that showed it.
        selector: msg.selector || action.selector,
        confidence: msg.vanished ? 0.7 : msg.reason === 'other-announced' ? 0.65 : 0.8,
        message: silentMessageText(action, msg, heard, timing),
        evidence: {
          announcement: formatAnnouncements(report.announcements),
          data: {
            trigger: action.selector,
            action: action.kind,
            text: msg.text,
            reason: msg.reason,
            focusAfter: report.focus.after,
            ...(timing ? timing : {}),
            ...(msg.vanished ? { removed: !msg.selector } : {}),
          },
        },
      }),
    );
  }

  for (const region of detectLiveRegionInsertedWithContent(report.insertedWithContent).slice(
    0,
    MAX_MESSAGES,
  )) {
    out.push(
      atFinding(ctx, liveRegionInsertedWithContentRule, {
        selector: region.selector,
        confidence: 0.75,
        message: `${action.phrase} inserts a ${region.politeness} live region that already contains ${quote(region.text)}. Screen readers usually ignore live regions that arrive with their message, so it is probably never spoken.`,
        evidence: {
          announcement: formatAnnouncements(report.announcements),
          data: { trigger: action.selector, text: region.text },
        },
      }),
    );
  }

  out.push(...judgePoliteness(ctx, report.announcements, action));

  for (const a of detectStatusMessagePartial(report.announcements)) {
    const spoken = a.spoken ?? '';
    out.push(
      atFinding(ctx, statusMessagePartialRule, {
        selector: a.selector,
        confidence: 0.6,
        message: `${action.phrase} changes only ${quote(spoken)} inside the ${a.politeness} live region ${quote(a.text)}. The region is not atomic, so screen readers read just ${quote(spoken)}, without the words that say what it is.`,
        question: `Is ${quote(spoken)} on its own enough for a screen reader user to understand what changed?`,
        evidence: {
          announcement: `${a.politeness}: ${quote(spoken, 300)}`,
          data: { trigger: action.selector, action: action.kind, spoken, regionText: a.text },
        },
      }),
    );
  }
  return out;
}

/**
 * at/status-message-politeness for one action: questions about announcements whose politeness
 * doesn't fit how urgent their text reads. Used after presses, typing and changes, after a form
 * submit, and for what page timers announce with no action (`judgeTimedMessages`).
 */
export function judgePoliteness(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  announcements: readonly Announcement[],
  action: { selector: string; kind: StatusAction['kind'] | 'submit' | 'timer'; phrase: string },
): Finding[] {
  return detectStatusMessagePoliteness(announcements).map(({ announcement: a, urgency }) => {
    const said = quote(a.text);
    const routine = urgency === 'routine';
    return atFinding(ctx, statusMessagePolitenessRule, {
      selector: a.selector,
      confidence: 0.5,
      message: routine
        ? `${action.phrase} announces ${said} assertively (role="alert" or aria-live="assertive"), which cuts off whatever a screen reader is reading. It reads like a routine message (a confirmation, a result count or progress), which belongs in role="status" (ARIA22); role="alert" is for important, time-sensitive messages (ARIA19).`
        : `${action.phrase} announces ${said} politely (role="status" or aria-live="polite"), so a screen reader waits until it has finished reading before saying it. It reads like a time-sensitive warning, which belongs in role="alert" (ARIA19) so it is heard right away.`,
      question: routine
        ? `The message ${said} interrupts whatever the screen reader is reading. Is it urgent enough to interrupt the user?`
        : `The message ${said} waits until the screen reader has finished reading. Can it wait that long?`,
      fix: routine
        ? 'Write routine messages into a role="status" (or aria-live="polite") region that is on the page from load, and keep role="alert" for messages the user must hear right away.'
        : 'Write time-sensitive warnings into a role="alert" (or aria-live="assertive") region that is on the page from load, so they are spoken right away.',
      evidence: {
        announcement: `${a.politeness}: ${quote(a.text, 300)}`,
        data: {
          trigger: action.selector,
          action: action.kind,
          text: a.text,
          politeness: a.politeness,
          urgency,
        },
      },
    });
  });
}
