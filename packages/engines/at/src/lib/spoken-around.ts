/**
 * What the virtual screen reader says for one element and the items just before and after it
 * (#182): the reading a tester's logged issue carries in `evidence.announcement`. Pure: the walk
 * that produces the stops is `read-around.ts`.
 */
import { withoutButtonValue } from './spoken.js';

/** One stop of the virtual cursor, in reading order, as `readSpokenAround` collects it. */
export interface AroundStop {
  /** What the virtual screen reader says there (untrusted page text). */
  phrase: string;
  /** The stop is the element or inside it. */
  at?: boolean;
  /** The `value` of a `<button>` element, which real screen readers don't say (see `withoutButtonValue`). */
  buttonValue?: string;
}

export interface SpokenAroundOptions {
  /** Stops kept before the element. */
  before?: number;
  /** Stops kept for the element itself (an element with a lot of content has many). */
  at?: number;
  /** Stops kept after the element. */
  after?: number;
}

/** The reading around an element, each phrase as real screen readers say it. */
export interface SpokenAround {
  /** The stops just before the element, in reading order. */
  before: string[];
  /** The element's own stops, in reading order (at most `options.at`). */
  at: string[];
  /** Stops of the element left out by the cap. */
  moreAt: number;
  /** The stops just after the element, in reading order. */
  after: string[];
}

export const AROUND_BEFORE = 3;
export const AROUND_AT = 10;
export const AROUND_AFTER = 3;
/** Longest phrase kept, in characters. A name can be a whole card of text. */
export const MAX_AROUND_PHRASE = 200;

/** One line: whitespace collapsed, clipped. Bounded before the regex runs. */
function line(stop: AroundStop): string {
  const raw = withoutButtonValue(stop.phrase, stop.buttonValue).slice(0, MAX_AROUND_PHRASE * 4);
  const one = raw.replace(/\s+/g, ' ').trim();
  return one.length > MAX_AROUND_PHRASE ? `${one.slice(0, MAX_AROUND_PHRASE - 1)}…` : one;
}

const count = (n: number | undefined, fallback: number) =>
  Number.isInteger(n) && (n as number) >= 0 ? (n as number) : fallback;

/**
 * The element's stops (the first run of stops marked `at`) and up to `before`/`after` stops on
 * each side, without empty phrases. Undefined when the reading never reached the element (it is
 * hidden from screen readers, or the walk stopped first).
 */
export function spokenAround(
  stops: readonly AroundStop[],
  options: SpokenAroundOptions = {},
): SpokenAround | undefined {
  const maxBefore = count(options.before, AROUND_BEFORE);
  const maxAt = Math.max(1, count(options.at, AROUND_AT));
  const maxAfter = count(options.after, AROUND_AFTER);
  const first = stops.findIndex((s) => s.at);
  if (first < 0) return undefined;
  let end = first;
  while (end < stops.length && stops[end]!.at) end++;

  const at = stops.slice(first, end).map(line).filter(Boolean);
  if (!at.length) return undefined;
  const before: string[] = [];
  for (let i = first - 1; i >= 0 && before.length < maxBefore; i--) {
    const l = line(stops[i]!);
    if (l) before.unshift(l);
  }
  const after: string[] = [];
  for (let i = end; i < stops.length && after.length < maxAfter; i++) {
    const l = line(stops[i]!);
    if (l) after.push(l);
  }
  return {
    before,
    at: at.slice(0, maxAt),
    moreAt: Math.max(0, at.length - maxAt),
    after,
  };
}

/**
 * The reading as text, one stop per line, each line saying where it is: "Before: link, Home",
 * "This element: button, Menu", "After: heading, Shop, level 1". Used as `evidence.announcement`
 * of a logged issue, so it reads the same in the audit report and in a ticket.
 */
export function formatSpokenAround(around: SpokenAround): string {
  return [
    ...around.before.map((p) => `Before: ${p}`),
    ...around.at.map((p) => `This element: ${p}`),
    ...(around.moreAt > 0
      ? [`This element: (${around.moreAt} more ${around.moreAt === 1 ? 'item' : 'items'})`]
      : []),
    ...around.after.map((p) => `After: ${p}`),
  ].join('\n');
}
