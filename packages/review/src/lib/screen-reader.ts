import type { Finding } from '@clear-a11y/core';
import {
  ANNOUNCEMENT_TIMEOUT_MS,
  clipAxSnapshot,
  MAX_ANNOUNCEMENT_CHARS,
  MAX_ANNOUNCEMENT_LINES,
} from './evidence.js';
import { MANUAL_RULE_ID } from './manual.js';

/**
 * What a screen reader would say for the finding under review (#182 item 3), shown in the review
 * overlay and the audit report. Built only from evidence the finding already carries: the
 * announcement text (`evidence.announcement`), the accessibility-tree snippet (`evidence.axTree`)
 * and what engine-at's virtual screen reader wrote in `evidence.data` (the order it read things
 * in, the landmarks it listed, and `confirmedBy` and `confirmedSpeech` when the opt-in real screen
 * reader said the same, ADR 0015). Nothing is run again. Display only: nothing here creates, changes or clears a finding.
 */

/** `evidence.data.source` of findings from engine-at's virtual screen reader. */
export const VIRTUAL_READER_SOURCE = 'virtual-screen-reader';

/** Spoken lines shown; the rest are counted. */
export const MAX_SPEECH_LINES = 30;
/** Entries of each order list and of the landmark list; the rest are counted. */
export const MAX_ORDER_ITEMS = 30;
const MAX_LINE = 300;
/** Announcement text read at most: bounds the work on untrusted text before it is split. */
const MAX_ANNOUNCEMENT = 12_000;

/** Real screen readers the opt-in confirmation can drive (engine-at `guidepup.ts`). */
const REAL_READERS: Readonly<Record<string, string>> = { voiceover: 'VoiceOver', nvda: 'NVDA' };

/** A list cut to its cap, with how many entries were left out. */
export interface CappedList {
  items: string[];
  more: number;
}

export interface ScreenReaderView {
  /**
   * `virtual`: engine-at's offline virtual screen reader read it. `recorded`: the scan recorded
   * it in the browser (live-region announcements, or a name the engine computed). `tree`: only
   * the accessibility tree is known. `logged`: an issue a tester logged, with what the virtual
   * screen reader said for the element and its neighbours when it was logged (#182).
   */
  source: 'virtual' | 'logged' | 'recorded' | 'tree';
  /** One sentence on where this comes from and what it is not. */
  note: string;
  /** What it says, one phrase or announcement per line. */
  speech?: CappedList;
  /** The order a screen reader reads the parts in, next to the order the page shows them. */
  order?: { read: CappedList; shown: CappedList };
  /** The landmarks a screen reader lists, in page order. */
  landmarks?: CappedList;
  /** The real screen reader that said the same thing during the scan ("VoiceOver"). */
  confirmedBy?: string;
  /** The sentence that says so, when `confirmedBy` is set. */
  confirmed?: string;
  /**
   * What the real screen reader said when it confirmed the finding (`evidence.data.confirmedSpeech`,
   * #398): the phrases that held the matched words, one per line. Only with `confirmedBy`, and kept
   * apart from `speech`, which is the virtual screen reader's.
   */
  confirmedSpeech?: CappedList;
  /** The label for `confirmedSpeech`, naming the reader ("What VoiceOver said"). */
  confirmedSpeechLabel?: string;
  /** The accessibility-tree snippet, clipped. */
  axTree?: string;
}

const clean = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > MAX_LINE ? `${one.slice(0, MAX_LINE - 1)}…` : one;
};

/** Strings of an evidence array, cleaned and capped. Entries of another type are skipped. */
function capped(value: unknown, max = MAX_ORDER_ITEMS): CappedList | undefined {
  if (!Array.isArray(value)) return undefined;
  const all = (value as unknown[])
    .filter((v): v is string => typeof v === 'string')
    .map(clean)
    .filter(Boolean);
  if (!all.length) return undefined;
  return { items: all.slice(0, max), more: Math.max(0, all.length - max) };
}

/**
 * The announcement as lines. The virtual screen reader joins the phrases it spoke with " / "
 * (`phrases`); the announcement recorder writes one announcement per line (`polite: "Saved"`).
 * Pure.
 */
export function speechLines(announcement: string | undefined, phrases: boolean): CappedList {
  const text = (announcement ?? '').slice(0, MAX_ANNOUNCEMENT);
  const lines = text
    .split('\n')
    .flatMap((line) => (phrases ? line.split(' / ') : [line]))
    .map(clean)
    .filter(Boolean);
  return {
    items: lines.slice(0, MAX_SPEECH_LINES),
    more: Math.max(0, lines.length - MAX_SPEECH_LINES),
  };
}

const NOTE: Record<ScreenReaderView['source'], string> = {
  virtual:
    "From Clear A11Y's virtual screen reader during the scan: an offline model of how a screen reader reads the page, not a specific screen reader. Real screen readers word things differently.",
  logged:
    "From Clear A11Y's virtual screen reader when the issue was logged: the element and the items just before and after it. It is an offline model of how a screen reader reads the page, not a specific screen reader. Real screen readers word things differently.",
  recorded:
    'Recorded in the browser during the scan: what the page gives assistive technology here. Not the output of a specific screen reader.',
  tree: 'The accessibility tree the scan read for this element: the roles, names and states a screen reader works from. Not the output of a specific screen reader.',
};

/**
 * The screen reader panel for a finding, or undefined when its evidence has nothing a screen
 * reader would say (no announcement, no reading order, no landmark list and no accessibility
 * tree). Evidence is read defensively: entries of the wrong shape are skipped. Pure.
 */
export function screenReaderView(
  f: Pick<Finding, 'evidence'> & Partial<Pick<Finding, 'ruleId'>>,
  options: { axTree?: boolean } = {},
): ScreenReaderView | undefined {
  const e = f.evidence;
  const data = e.data ?? {};
  const virtual = data['source'] === VIRTUAL_READER_SOURCE;
  // A logged issue's announcement is the virtual screen reader's reading around the element,
  // one stop per line (engine-at `formatSpokenAround`).
  const logged = f.ruleId === MANUAL_RULE_ID && !!e.announcement;
  const read = capped(data['spokenOrder']) ?? capped(data['spokenParts']);
  // A reading order's announcement is its phrases joined with " / ", as the virtual reader's.
  const speech = speechLines(e.announcement, virtual || Array.isArray(data['spokenOrder']));
  const shown = capped(data['visualOrder']) ?? capped(data['visualParts']);
  const landmarks = capped(data['landmarks']);
  const axTree = options.axTree === false ? undefined : clipAxSnapshot(e.axTree);
  const reader = data['confirmedBy'];
  const confirmedBy =
    virtual && typeof reader === 'string' && Object.hasOwn(REAL_READERS, reader)
      ? REAL_READERS[reader]
      : undefined;
  const realSpeech = confirmedBy ? confirmedSpeechLines(data['confirmedSpeech']) : undefined;
  const hasSpeech = speech.items.length > 0;
  const order = read && shown ? { read, shown } : undefined;
  if (!hasSpeech && !order && !landmarks && !axTree) return undefined;
  const source: ScreenReaderView['source'] = virtual
    ? 'virtual'
    : logged && hasSpeech
      ? 'logged'
      : hasSpeech || order || landmarks
        ? 'recorded'
        : 'tree';
  return {
    source,
    note: NOTE[source],
    ...(hasSpeech ? { speech } : {}),
    ...(order ? { order } : {}),
    ...(landmarks ? { landmarks } : {}),
    ...(confirmedBy ? { confirmedBy, confirmed: confirmedSentence(confirmedBy) } : {}),
    ...(confirmedBy && realSpeech
      ? { confirmedSpeech: realSpeech, confirmedSpeechLabel: `What ${confirmedBy} said` }
      : {}),
    ...(axTree ? { axTree } : {}),
  };
}

/**
 * The real screen reader's phrases (`evidence.data.confirmedSpeech`, one per line) as lines, clipped
 * as a logged issue's virtual reading is (`MAX_ANNOUNCEMENT_LINES` lines, `MAX_ANNOUNCEMENT_CHARS`
 * characters). Undefined when it is not a string or holds no text. Pure.
 */
export function confirmedSpeechLines(value: unknown): CappedList | undefined {
  if (typeof value !== 'string') return undefined;
  const clipped = clipAxSnapshot(
    value.slice(0, MAX_ANNOUNCEMENT),
    MAX_ANNOUNCEMENT_LINES,
    MAX_ANNOUNCEMENT_CHARS,
  );
  const lines = speechLines(clipped, false);
  return lines.items.length ? lines : undefined;
}

/** "VoiceOver said the same words ...": the sentence for a confirmed virtual finding. Pure. */
export function confirmedSentence(reader: string): string {
  return `${reader} said the same words in the same order when the scan ran with the real screen reader check turned on.`;
}

/**
 * How a reading the tester asked for in the overlay ended (#398). `read`: the virtual screen reader
 * reached the element. `not-reached`: it read the page without reaching it (hidden from screen
 * readers, or past its 1,500 stops). `timeout`: no answer within the time limit. `failed`: the
 * virtual screen reader could not run on the page. `busy`: an earlier reading is still running in
 * the page. `none`: there is no element to read (nothing focused or chosen, or it left the page).
 */
export type LiveReadStatus = 'read' | 'not-reached' | 'timeout' | 'failed' | 'busy' | 'none';

/** A reading the tester asked for in the overlay, ready to show. Plain data: it crosses into the page. */
export interface LiveReading {
  status: LiveReadStatus;
  /** One sentence on what happened, shown in the panel and announced. */
  message: string;
  /** What produced the lines, and what it is not. Set with `speech`. */
  note?: string;
  /** What it says: "Before: …", "This element: …", "After: …", one stop per line. */
  speech?: CappedList;
}

/** The note shown with a live reading in the overlay. */
export const LIVE_READING_NOTE =
  "Read just now by Clear A11Y's virtual screen reader: an offline model of how a screen reader reads the page, not a real screen reader such as VoiceOver, NVDA or JAWS. Real screen readers word things differently.";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What the overlay shows for a reading the tester asked for (#398). `announcement` is the reading
 * as engine-at's `formatSpokenAround` writes it; it is clipped as a logged issue's is
 * (`MAX_ANNOUNCEMENT_LINES` lines, `MAX_ANNOUNCEMENT_CHARS` characters) before it is split into
 * lines, so the overlay never holds more page text than the issue would store. A `read` with no
 * text left is shown as `not-reached`. Display only. Pure.
 */
export function liveReading(
  status: LiveReadStatus,
  announcement?: string,
  timeoutMs: number = ANNOUNCEMENT_TIMEOUT_MS,
): LiveReading {
  if (status === 'read') {
    const clipped = clipAxSnapshot(announcement, MAX_ANNOUNCEMENT_LINES, MAX_ANNOUNCEMENT_CHARS);
    const speech = speechLines(clipped, false);
    if (speech.items.length) {
      return {
        status,
        message: `Read ${plural(speech.items.length + speech.more, 'line', 'lines')}: the element and the items just before and after it.`,
        note: LIVE_READING_NOTE,
        speech,
      };
    }
    status = 'not-reached';
  }
  const seconds = Math.max(1, Math.round(timeoutMs / 1000));
  const message: Record<Exclude<LiveReadStatus, 'read'>, string> = {
    'not-reached':
      'The virtual screen reader read the page but never reached this element. It may be hidden from screen readers, or too far down a very long page.',
    timeout: `The virtual screen reader gave no answer within ${plural(seconds, 'second', 'seconds')}. Try again, or check this element with a real screen reader.`,
    failed: 'The virtual screen reader could not run on this page.',
    busy: 'The last reading is still running in the page. Try again in a few seconds.',
    none: 'No element to read. Move focus to an element on the page with Tab, or choose one for a new issue, then read again.',
  };
  return { status, message: message[status] };
}
