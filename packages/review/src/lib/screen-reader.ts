import type { Finding } from '@clear-a11y/core';
import { clipAxSnapshot } from './evidence.js';
import { MANUAL_RULE_ID } from './manual.js';

/**
 * What a screen reader would say for the finding under review (#182 item 3), shown in the review
 * overlay and the audit report. Built only from evidence the finding already carries: the
 * announcement text (`evidence.announcement`), the accessibility-tree snippet (`evidence.axTree`)
 * and what engine-at's virtual screen reader wrote in `evidence.data` (the order it read things
 * in, the landmarks it listed, and `confirmedBy` when the opt-in real screen reader said the same,
 * ADR 0015). Nothing is run again. Display only: nothing here creates, changes or clears a finding.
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
    ...(axTree ? { axTree } : {}),
  };
}

/** "VoiceOver said the same words ...": the sentence for a confirmed virtual finding. Pure. */
export function confirmedSentence(reader: string): string {
  return `${reader} said the same words in the same order when the scan ran with the real screen reader check turned on.`;
}
