import type { Rect } from '@clear-a11y/core';

/**
 * One list item (or `<details>`) that holds a focus stop: where the stop sits in nested
 * navigation. Recorded per stop by the walk, outermost item first.
 */
export interface NestLevel {
  /** Selector of the item (`li`, `role=listitem`, `role=treeitem` or `details`). */
  item: string;
  /** Selector of the item's parent, the list it belongs to. */
  list: string;
  /** Position of the item among its parent's element children. */
  pos: number;
  /** Which element child of the item holds the stop; -1 when the stop is the item itself. */
  branch: number;
}

/** What the order check needs to know about one focus stop. Rects are in page coordinates. */
export interface StopGeometry {
  rect: Rect;
  /** Layout region (landmark, dialog or fixed container) the stop belongs to. */
  region?: string;
  /** Inside a position: fixed/sticky container, so its page position depends on scroll. */
  fixed?: boolean;
  /** Has a non-empty, on-page box when focused. */
  visible?: boolean;
  /** The list items that hold the stop, outermost first (see `NestLevel`). */
  nest?: readonly NestLevel[];
  /**
   * The stop's own computed `direction` is `rtl`. Set per stop by the walk; when unset, the
   * `rtl` option applies.
   */
  rtl?: boolean;
}

export interface BackwardJumpOptions {
  /** Right-to-left layout: horizontal checks are mirrored. Used for stops without their own `rtl`. */
  rtl?: boolean;
  /** Pixels a same-row stop must move against the reading direction to count. Default 8. */
  horizontalThreshold?: number;
}

const centerY = (r: Rect) => r.y + r.height / 2;

/** Two boxes are on the same row when their vertical centers are within half the smaller height. */
export function sameRow(a: Rect, b: Rect): boolean {
  const tolerance = Math.min(a.height, b.height) / 2;
  return Math.abs(centerY(a) - centerY(b)) <= tolerance;
}

/** Row index of each rect: rects whose centers fall within the row tolerance share a row. */
export function rowOf(rects: readonly Rect[]): number[] {
  const order = rects.map((r, i) => ({ r, i })).sort((a, b) => centerY(a.r) - centerY(b.r));
  const rows = new Array<number>(rects.length).fill(0);
  let row = -1;
  let anchor: Rect | undefined;
  for (const { r, i } of order) {
    if (!anchor || !sameRow(anchor, r)) {
      row++;
      anchor = r;
    }
    rows[i] = row;
  }
  return rows;
}

/** Indices of `rects` in visual reading order: rows top to bottom, then left to right (LTR). */
export function readingOrder(rects: readonly Rect[], rtl = false): number[] {
  const rows = rowOf(rects);
  return rects
    .map((r, i) => i)
    .sort(
      (a, b) =>
        (rows[a] as number) - (rows[b] as number) ||
        (rtl ? -1 : 1) * ((rects[a] as Rect).x - (rects[b] as Rect).x),
    );
}

/**
 * True when moving focus from `prev` to `next` goes backward against the visual reading order:
 * `next` is a row above `prev`, or on the same row but against the reading direction.
 *
 * The reading direction is each stop's own (`rtl`, else the `rtl` option). On the same row, a
 * left-to-right stop that moves left and a right-to-left stop that moves right (its right edge,
 * mirrored) are backward. When the two stops read in different directions (an English phrase in
 * an Arabic page), the same-row order is left to the AI judge and people.
 *
 * Not backward: jumps between different layout regions (landmarks, dialogs, fixed bars), stops
 * without a visible box, and a column wrap (moving up to a column that lies entirely after the
 * previous stop in the reading direction, like the top of the next column in a two-column form).
 */
export function isBackwardJump(
  prev: StopGeometry,
  next: StopGeometry,
  options: BackwardJumpOptions = {},
): boolean {
  if (!comparable(prev, next)) return false;
  const a = prev.rect;
  const b = next.rect;
  const prevRtl = prev.rtl ?? options.rtl ?? false;
  const nextRtl = next.rtl ?? options.rtl ?? false;
  const rtl = nextRtl;
  const threshold = options.horizontalThreshold ?? 8;

  if (sameRow(a, b)) {
    if (prevRtl !== nextRtl) return false; // mixed directions: left to the AI judge and people
    // Right to left: the mirror of the left-to-right check, on the right edges.
    return rtl ? b.x + b.width > a.x + a.width + threshold : b.x < a.x - threshold;
  }
  if (centerY(b) > centerY(a)) return false; // moved down: forward
  // Moved up. A column wrap lands entirely after the previous box in the reading direction.
  return !isColumnWrap(prev, next, options);
}

/** Both stops have a visible box in the same layout region and neither is fixed. */
function comparable(a: StopGeometry, b: StopGeometry): boolean {
  if (a.visible === false || b.visible === false) return false;
  if (a.fixed || b.fixed) return false;
  if ((a.region ?? '') !== (b.region ?? '')) return false;
  return a.rect.width > 0 && a.rect.height > 0 && b.rect.width > 0 && b.rect.height > 0;
}

/** `box` lies entirely before `ref` on its row, in the reading direction (within `threshold`). */
function entirelyBefore(box: Rect, ref: Rect, rtl: boolean, threshold: number): boolean {
  return rtl ? box.x >= ref.x + ref.width - threshold : box.x + box.width <= ref.x + threshold;
}

/**
 * True when focus moves up a row to a box that lies entirely after the previous one in the
 * reading direction: the top of the next column in a two-column form. `isBackwardJump` lets it
 * pass. Pure.
 */
export function isColumnWrap(
  prev: StopGeometry,
  next: StopGeometry,
  options: BackwardJumpOptions = {},
): boolean {
  if (!comparable(prev, next)) return false;
  const a = prev.rect;
  const b = next.rect;
  if (sameRow(a, b) || centerY(b) > centerY(a)) return false;
  const rtl = next.rtl ?? options.rtl ?? false;
  return entirelyBefore(a, b, rtl, options.horizontalThreshold ?? 8);
}

/**
 * For a column wrap to `stops[i]` (`isColumnWrap`), the index of the stop that started the row it
 * wraps back to, or null. That is the latest stop before the previous one that shares the row of
 * `stops[i]` and lies before it in the reading direction, with every stop after it lower on the
 * page. Like the W3C "Before and After" survey (#196): Mrs. (row 1), then eMail (row 2), then back
 * up to Name, drawn to the right of Mrs. on row 1. A real two-column form has the same shape, so
 * the caller decides with the page's structure (`classifyColumnRevisit`). Pure.
 */
export function columnRevisitStart(
  stops: readonly StopGeometry[],
  i: number,
  options: BackwardJumpOptions = {},
): number | null {
  const prev = stops[i - 1];
  const next = stops[i];
  if (!prev || !next || !isColumnWrap(prev, next, options)) return null;
  const rtl = next.rtl ?? options.rtl ?? false;
  for (let j = i - 2; j >= 0; j--) {
    const s = stops[j] as StopGeometry;
    if (!comparable(s, next)) return null;
    if (sameRow(s.rect, next.rect)) {
      return entirelyBefore(s.rect, next.rect, rtl, options.horizontalThreshold ?? 8) ? j : null;
    }
    if (centerY(s.rect) < centerY(next.rect)) return null; // came from above the row: no revisit
  }
  return null;
}

/**
 * True when the move to `stops[i]` is a return from nested content: Tab leaves a sub-menu or
 * sub-panel inside a list item and goes on to a later sibling of that item, like a header menu
 * whose current item holds a sub-panel drawn below the menu row (the W3C BAD demo header). The
 * jump up follows the menu's structure, so it is not a backward jump (#196).
 *
 * The return must still be forward from where focus was before it went into the nested content:
 * the item's own stops outside the nested part (its link or button, the "head"), or, when the item
 * has none, the stop before focus entered the item. So a sibling that CSS draws before the open
 * item (flex `order`, `row-reverse`) is still reported. Pure.
 */
export function isReturnFromNested(
  stops: readonly StopGeometry[],
  i: number,
  options: BackwardJumpOptions = {},
): boolean {
  const prev = stops[i - 1];
  const next = stops[i];
  if (!prev?.nest?.length || !next?.nest?.length) return false;
  for (let d = next.nest.length - 1; d >= 0; d--) {
    const b = next.nest[d] as NestLevel;
    const a = prev.nest.find((l) => l.list === b.list && l.item !== b.item);
    if (!a) continue;
    // Back to an earlier sibling, or `prev` is the item itself (nothing nested): not a return.
    if (a.pos >= b.pos || a.branch < 0) return false;
    const levelIn = (s: StopGeometry | undefined) => s?.nest?.find((l) => l.item === a.item);
    let start = i - 1;
    while (start > 0 && levelIn(stops[start - 1])) start--;
    const heads = stops.slice(start, i).filter((s) => levelIn(s)?.branch !== a.branch);
    const before = start > 0 ? stops[start - 1] : undefined;
    const refs = heads.length ? heads : before ? [before] : [];
    return refs.length > 0 && refs.every((r) => !isBackwardJump(r, next, options));
  }
  return false;
}
