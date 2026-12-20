import type { Finding } from '@clear-a11y/core';
import { escapeHtml, idFrom } from './escape.js';

/** At most this many items per list: the evidence is capped at 30 already. */
export const MAX_ITEMS = 30;
/** Longer item text is cut, so one long paragraph doesn't push the other list off screen. */
export const MAX_TEXT = 200;

/** Which pair of orders the finding carries; it decides the labels. */
export type OrderKind = 'reading' | 'name' | 'table';

/**
 * The two orders a 1.3.2 finding compares (#199 item 6): the order a screen reader reads, and
 * the order the page shows. `shown` is empty when the evidence has only the reading order
 * (a layout table whose sentence runs on across cells).
 */
export interface OrderComparison {
  kind: OrderKind;
  read: string[];
  shown: string[];
  /** The CSS that moved the items, when the engine named it (`float: right`). */
  cause?: string;
  /** `rtl` when the container reads right to left. */
  direction?: 'ltr' | 'rtl';
}

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string')
    ? (v as string[]).slice(0, MAX_ITEMS)
    : undefined;

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_TEXT) : undefined;

/**
 * The two orders from the evidence the findings already carry. Pure.
 * - `at/reading-order` (and its float-columns case): `spokenOrder` and `visualOrder`. When
 *   `spokenOrder` is missing, the announcement (`a / b / c`) is the reading order.
 * - `at/announcement-order`: `spokenParts` and `visualParts`, the pieces of a control's name.
 * - `at/layout-table-reading-order`: `linearReading` (row by row) and `columnOrder` (down the
 *   columns), or the linear reading alone.
 * Anything else, or data of the wrong shape, gives `undefined`.
 */
export function orderComparisonOf(f: Pick<Finding, 'evidence'>): OrderComparison | undefined {
  const data = f.evidence.data;
  if (!data) return undefined;
  const visual = strings(data['visualOrder']);
  if (visual) {
    const announced = f.evidence.announcement?.split(' / ').filter(Boolean);
    const read = strings(data['spokenOrder']) ?? strings(announced);
    if (!read) return undefined;
    const cause = text(data['reorderedBy']);
    const dir = data['direction'];
    return {
      kind: 'reading',
      read,
      shown: visual,
      ...(cause ? { cause } : {}),
      ...(dir === 'rtl' || dir === 'ltr' ? { direction: dir } : {}),
    };
  }
  const parts = strings(data['spokenParts']);
  const shownParts = strings(data['visualParts']);
  if (parts && shownParts) return { kind: 'name', read: parts, shown: shownParts };
  const linear = strings(data['linearReading']);
  if (linear) return { kind: 'table', read: linear, shown: strings(data['columnOrder']) ?? [] };
  return undefined;
}

/**
 * For each item of `from`, its 1-based position in `to`, or undefined when `to` doesn't have it.
 * Repeated text is matched in order, so two "More" items map to two different positions. Pure.
 */
export function positionsIn(
  from: readonly string[],
  to: readonly string[],
): Array<number | undefined> {
  const free = new Map<string, number[]>();
  to.forEach((s, i) => {
    const list = free.get(s);
    if (list) list.push(i + 1);
    else free.set(s, [i + 1]);
  });
  return from.map((s) => free.get(s)?.shift());
}

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". Pure. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const suffix = ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

interface Labels {
  title: string;
  read: string;
  shown: string;
  /** Tag on a reading-order item: where the page shows it. */
  inShown(n: number): string;
  /** Tag on an on-screen item: where it is read. */
  inRead(n: number): string;
  noun: string;
}

const LABELS: Record<OrderKind, Labels> = {
  reading: {
    title: 'Reading order and on-screen order',
    read: 'Screen reader order',
    shown: 'On-screen order',
    inShown: (n) => `shown ${ordinal(n)}`,
    inRead: (n) => `read ${ordinal(n)}`,
    noun: 'item',
  },
  name: {
    title: 'Name as announced and as shown',
    read: 'Announced order',
    shown: 'On-screen order',
    inShown: (n) => `shown ${ordinal(n)}`,
    inRead: (n) => `read ${ordinal(n)}`,
    noun: 'piece',
  },
  table: {
    title: 'Table read row by row and down the columns',
    read: 'Row by row (how a screen reader reads it)',
    shown: 'Down the columns',
    inShown: (n) => `${ordinal(n)} down the columns`,
    inRead: (n) => `read ${ordinal(n)}`,
    noun: 'cell',
  },
};

const cut = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s);

function list(
  id: string,
  label: string,
  items: readonly string[],
  where: ReadonlyArray<number | undefined>,
  tag: (n: number) => string,
): string {
  const rows = items
    .map((s, i) => {
      const at = where[i];
      // The tag says in words whether the item moved, so nothing depends on colour.
      const mark =
        at === undefined
          ? ''
          : at === i + 1
            ? ` <span class="oc-tag">same place</span>`
            : ` <span class="oc-tag oc-moved">${escapeHtml(tag(at))}</span>`;
      return `<li><span class="oc-text">${escapeHtml(cut(s))}</span>${mark}</li>`;
    })
    .join('');
  return (
    `<div class="oc-col"><h5 class="oc-label" id="${id}">${escapeHtml(label)}</h5>` +
    `<ol class="oc-list" aria-labelledby="${id}">${rows}</ol></div>`
  );
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One sentence for the caption: what is compared and how many items moved. Pure. */
export function comparisonSummary(c: OrderComparison): string {
  const l = LABELS[c.kind];
  if (!c.shown.length)
    return `How a screen reader reads this table: ${count(c.read.length, l.noun)}, row by row.`;
  const where = positionsIn(c.read, c.shown);
  const moved = where.filter((at, i) => at !== undefined && at !== i + 1).length;
  const cause = c.cause ? ` Moved by ${c.cause}.` : '';
  const rtl = c.direction === 'rtl' ? ' The container reads right to left.' : '';
  return `${l.title}: ${moved} of ${count(c.read.length, l.noun)} in a different place.${cause}${rtl}`;
}

/**
 * The side-by-side view: the reading order next to the on-screen order, each item tagged with
 * where it sits in the other order. Two labelled ordered lists in a figure, so it needs no
 * script, reflows to one column at 320 px, and the list numbers are the positions. Empty when
 * the finding carries no orders.
 */
export function renderOrderComparison(f: Pick<Finding, 'evidence'>, key: string): string {
  const c = orderComparisonOf(f);
  if (!c) return '';
  const id = `oc-${idFrom(key)}`;
  const l = LABELS[c.kind];
  const read = list(`${id}-read`, l.read, c.read, positionsIn(c.read, c.shown), l.inShown);
  const shown = c.shown.length
    ? list(`${id}-shown`, l.shown, c.shown, positionsIn(c.shown, c.read), l.inRead)
    : '';
  return (
    `<figure class="order-compare">` +
    `<figcaption>${escapeHtml(comparisonSummary(c))}</figcaption>` +
    `<div class="oc-cols">${read}${shown}</div>` +
    `</figure>`
  );
}
