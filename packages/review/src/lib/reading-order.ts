import type { Finding } from '@clear-a11y/core';

/**
 * The reading-order view of the review overlay (#199 item 6): for a finding that carries the box
 * of each item in the order a screen reader reads them (`evidence.data.itemBoxes`, recorded by
 * engine-at for `at/reading-order`, `at/announcement-order` and `at/layout-table-reading-order`),
 * the overlay draws each item's number over the live page, where the scan saw it, so the tester
 * sees the spoken order on the layout and answers in seconds. The HTML report draws the same
 * numbers on the screenshot crop (`orderBadgesOf` in `@clear-a11y/reporter`).
 *
 * Display only: nothing here creates, changes or clears a finding.
 */

/** Numbered items drawn at most (engine-at records at most 30 boxes). */
export const MAX_ORDER_BOXES = 30;

/** Which order the numbers follow; it decides the words in the panel. */
export type OrderViewKind = 'reading' | 'name' | 'table';

/** One numbered item: its 1-based place in the reading order and its box in page CSS px. */
export interface OrderViewBox {
  n: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ReadingOrderView {
  kind: OrderViewKind;
  /** In reading order. Page (document) coordinates from the scan, not the viewport. */
  boxes: OrderViewBox[];
  /** One sentence for the panel: what the numbers mean and where they come from. */
  text: string;
}

const isBox = (v: unknown): v is { x: number; y: number; width: number; height: number } => {
  if (!v || typeof v !== 'object') return false;
  const { x, y, width, height } = v as Record<string, unknown>;
  return (
    typeof x === 'number' &&
    typeof y === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number' &&
    [x, y, width, height].every(Number.isFinite) &&
    width > 0 &&
    height > 0
  );
};

const listLength = (v: unknown): number | undefined =>
  Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string') ? v.length : undefined;

/**
 * Which order the evidence holds, read the same way as the HTML report reads it: `visualOrder`
 * (with `spokenOrder` or the announcement) for a container's items, `spokenParts` and
 * `visualParts` for the pieces of a control's name, `linearReading` for a layout table's cells.
 * Also returns how many items the reading order has, when known, so the boxes can be checked
 * against it.
 */
function orderKind(f: Pick<Finding, 'evidence'>): { kind: OrderViewKind; items?: number } {
  const data = f.evidence.data ?? {};
  if (listLength(data['visualOrder'])) {
    const spoken = listLength(data['spokenOrder']);
    return { kind: 'reading', ...(spoken ? { items: spoken } : {}) };
  }
  if (listLength(data['spokenParts']) && listLength(data['visualParts'])) {
    const parts = listLength(data['spokenParts']);
    return { kind: 'name', ...(parts ? { items: parts } : {}) };
  }
  const linear = listLength(data['linearReading']);
  if (linear) return { kind: 'table', items: linear };
  return { kind: 'reading' };
}

const MEANING: Record<OrderViewKind, (n: number) => string> = {
  reading: (n) => `${n} items are numbered on the page in the order a screen reader reads them`,
  name: (n) =>
    `${n} pieces of the control's name are numbered on the page in the order a screen reader announces them`,
  table: (n) =>
    `${n} cells are numbered on the page in the order a screen reader reads them, row by row`,
};

/**
 * The numbers to draw over the live page for a finding, from `evidence.data.itemBoxes`.
 * Undefined when the finding has no boxes, a box is not a usable rectangle, or there are more
 * boxes than items in its reading order (the list must line up with the order item for item, as
 * engine-at records it). Pure.
 */
export function readingOrderView(f: Pick<Finding, 'evidence'>): ReadingOrderView | undefined {
  const raw = f.evidence.data?.['itemBoxes'];
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const { kind, items } = orderKind(f);
  if (items !== undefined && raw.length > items) return undefined;
  const kept = raw.slice(0, MAX_ORDER_BOXES);
  if (!kept.every(isBox)) return undefined;
  const boxes = kept.map((b, i) => ({
    n: i + 1,
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height),
  }));
  return {
    kind,
    boxes,
    text: `${MEANING[kind](boxes.length)}, at the places the scan saw them.`,
  };
}
