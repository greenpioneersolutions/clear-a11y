import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  columnRevisitStart,
  isBackwardJump,
  isReturnFromNested,
  sameRow,
  type BackwardJumpOptions,
  type StopGeometry,
} from '../lib/geometry.js';

export const focusOrderBackwardRule: RuleMeta = {
  id: 'keyboard/focus-order-backward',
  engine: 'engine-keyboard',
  // 2.4.3 only: Tab order is not the reading order (#199, docs/decisions/2026-12-20-focus-order-backward-is-2-4-3-only.md).
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Focus order jumps backward',
  description:
    'Pressing Tab moves focus back up the page (or against the reading direction on the same row) instead of following the visual order. Keyboard and switch users lose their place, and screen magnifier users have to search for where focus went.',
  fix: 'Make the DOM order match the visual order. Avoid positive tabindex values and CSS (grid/flex order, absolute positioning) that moves controls away from their source position.',
};

/**
 * Pure analysis for keyboard/focus-order-backward: indices of stops that were reached by a
 * backward jump from the stop before them. A return from nested content (Tab leaving a sub-panel
 * inside a list item for the item's next sibling) follows the structure and is not reported.
 */
export function detectFocusOrderBackward(
  stops: readonly StopGeometry[],
  options: BackwardJumpOptions = {},
): number[] {
  const out: number[] = [];
  for (let i = 1; i < stops.length; i++) {
    if (
      isBackwardJump(stops[i - 1] as StopGeometry, stops[i] as StopGeometry, options) &&
      !isReturnFromNested(stops, i, options)
    ) {
      out.push(i);
    }
  }
  return out;
}

/** A column wrap back to a row that focus had already started (`columnRevisitStart`). */
export interface ColumnRevisit {
  /** Index of the stop reached by the jump up. */
  index: number;
  /** Index of the earlier stop on the same row, before it in the reading direction. */
  rowStop: number;
}

/**
 * Pure: the column wraps in a Tab walk that go back up to a row focus had already started (#196,
 * failure F85 as the W3C "Before and After" survey reports it). A return from nested content is
 * left out, as in `detectFocusOrderBackward`.
 */
export function detectColumnRevisits(
  stops: readonly StopGeometry[],
  options: BackwardJumpOptions = {},
): ColumnRevisit[] {
  const out: ColumnRevisit[] = [];
  for (let i = 2; i < stops.length; i++) {
    const rowStop = columnRevisitStart(stops, i, options);
    if (rowStop === null || isReturnFromNested(stops, i, options)) continue;
    out.push({ index: i, rowStop });
  }
  return out;
}

/** Roles of the form fields a column revisit is about (the walk's `role` for each stop). */
const FIELD_ROLES: ReadonlySet<string> = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'radio',
  'checkbox',
  'switch',
  'slider',
  'spinbutton',
]);

/** Pure: the stop is a form field (a text field, select, radio button, checkbox, slider...). */
export const isFormFieldRole = (role: string): boolean => FIELD_ROLES.has(role.toLowerCase());

/**
 * Pure: a column revisit is asked about only when the stop that started the row, the stop before
 * the jump and the stop after it are all form fields. The failure (F85 as the W3C "Before and
 * After" survey logs it) is a form filled in out of order. A column of links beside the content,
 * such as the site links beside the headlines on the survey's "before" home page, is read column
 * by column, so a wrap back up to the first headline is the expected order (#196).
 */
export function isFieldColumnRevisit(roles: readonly string[]): boolean {
  return roles.length > 0 && roles.every(isFormFieldRole);
}

/** What the page's structure says about a column revisit (read by `columnRevisitFacts`). */
export interface ColumnRevisitFacts {
  /** The stop that started the row sits in the same column box as the stop before the jump. */
  sameColumn: boolean;
  /**
   * One of the two column boxes (the children of the nearest element that holds both stops) is
   * a group of its own: a `fieldset`, list or list item, `section`, `article`, `aside`, `nav`,
   * `form`, table, a grouping role, or a box that holds a heading.
   */
  grouped: boolean;
}

/**
 * Pure: the tier for a column revisit. Two titled or grouped columns (billing and delivery
 * fieldsets, cards with headings) are read column by column, so the wrap is the expected order.
 * Columns with nothing to set them apart, such as two cells of a layout table, may be rows that
 * focus crosses down and back up: `needs-review`, since only a person can tell which way the
 * content reads (2.4.3 Understanding: "an order that preserves meaning and operability").
 */
export function classifyColumnRevisit(f: ColumnRevisitFacts): Tier | null {
  return f.sameColumn && !f.grouped ? 'needs-review' : null;
}

/**
 * What draws a stop away from its place in the Tab order (#196 item 5), so the fix can name it:
 * - `positive-tabindex`: `tabindex` above 0 on either stop puts it ahead of the page order (F44).
 * - `css-order`: CSS `order` on a flex or grid item (C27).
 * - `flex-reverse`: `flex-direction: row-reverse` or `column-reverse`, or `flex-wrap: wrap-reverse`,
 *   on a flex container that holds one of the stops.
 * - `grid-placement`: `grid-area`, `grid-row` or `grid-column` puts a grid item in another cell
 *   than its source position, or `grid-auto-flow: dense` fills earlier holes with later items.
 * - `absolute-position`: `position: absolute` lifts a box out of the flow.
 * - `float`: a floated box is drawn after content that follows it in the source.
 */
export type OrderCause =
  | 'positive-tabindex'
  | 'css-order'
  | 'flex-reverse'
  | 'grid-placement'
  | 'absolute-position'
  | 'float';

/** One property the page sets that can explain a backward jump (read by `orderCauseFacts`). */
export interface OrderCauseHit {
  cause: OrderCause;
  /** The element that carries the property: a stop, one of its containers, or a flex container. */
  selector: string;
  /** The property as written in CSS or HTML, e.g. `order: 2` or `tabindex="3"`. */
  property: string;
  /** The property is on one of the two stops itself, not on a container. */
  onStop?: boolean;
}

/** Strongest explanation first: a positive tabindex changes the Tab order itself. */
const CAUSE_RANK: readonly OrderCause[] = [
  'positive-tabindex',
  'css-order',
  'flex-reverse',
  'grid-placement',
  'absolute-position',
  'float',
];

/**
 * Pure: the cause to name in the evidence, from the properties found on the two stops and the
 * containers between them and their nearest common ancestor. Null when none was found (the
 * rule's own fix then covers it).
 */
export function pickOrderCause(hits: readonly OrderCauseHit[]): OrderCauseHit | null {
  let best: OrderCauseHit | null = null;
  for (const hit of hits) {
    if (!CAUSE_RANK.includes(hit.cause)) continue;
    if (!best || CAUSE_RANK.indexOf(hit.cause) < CAUSE_RANK.indexOf(best.cause)) best = hit;
  }
  return best;
}

/** Pure: one sentence about the cause, for the finding message. */
export function describeOrderCause(hit: OrderCauseHit): string {
  const where = `\`${hit.selector}\``;
  switch (hit.cause) {
    case 'positive-tabindex':
      return `${where} has \`${hit.property}\`, which takes it out of the page order.`;
    case 'flex-reverse':
      return `${where} has \`${hit.property}\`, so its items are drawn in the opposite order to the HTML.`;
    case 'css-order':
    case 'grid-placement':
      return `${where} has \`${hit.property}\`, which draws it away from its place in the HTML.`;
    case 'absolute-position':
    case 'float':
      return `${where} has \`${hit.property}\`, which takes it out of the normal flow.`;
  }
}

/**
 * Link names that place links in a sequence (pagers, steps, "back" and "next"): the order between
 * two such links carries meaning, so a swap of them is still reported. Word boundaries around one
 * alternation: linear on any input.
 */
const SEQUENCE_NAME =
  /\b(?:prev|previous|next|back|forward|first|last|older|newer|earlier|later|step|continue)\b/i;

/** What `isFloatedLinkSwap` reads about each stop: its box, role and accessible name. */
export interface SwapStop extends StopGeometry {
  role: string;
  name: string;
}

/**
 * Pure: a backward move on one row between two links that `float` swapped, with nothing else to
 * explain it. Both stops are links, each carries its own `float` (no positive tabindex, CSS
 * `order`, flex or grid placement, absolute positioning or floated container is involved), and
 * neither is named as a step in a sequence (`SEQUENCE_NAME`). Two independent links read the
 * same in either order, so the order keeps its meaning and operability (Understanding 2.4.3:
 * only an order that changes meaning or operability fails), like the GDS "Content identified by
 * location" page, where Tab reaches "Taylor Swift" (floated right) before "Ed Sheeran" (floated
 * left). The rule doesn't report these (#196).
 */
export function isFloatedLinkSwap(
  prev: SwapStop,
  next: SwapStop,
  hits: readonly OrderCauseHit[],
): boolean {
  if (prev.role !== 'link' || next.role !== 'link') return false;
  if (!sameRow(prev.rect, next.rect)) return false;
  if (SEQUENCE_NAME.test(prev.name.slice(0, 200)) || SEQUENCE_NAME.test(next.name.slice(0, 200)))
    return false;
  if (!hits.every((h) => h.cause === 'float' && h.onStop === true)) return false;
  // Each link carries its own float: one floated link beside one in normal flow is a real
  // backward jump (GDS "focus order in wrong order": only the second of three links floats).
  return new Set(hits.map((h) => h.selector)).size >= 2;
}
