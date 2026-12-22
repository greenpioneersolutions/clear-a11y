import type { Rect, RuleMeta } from '@clear-a11y/core';
import { quote } from '../lib/findings.js';
import { inSequence, ordinalOf, sequenceBroken } from '../lib/sequence.js';
import { placeCells, type GridCell, type PlacedCell } from '../lib/table-grid.js';

export const layoutTableReadingOrderRule: RuleMeta = {
  id: 'at/layout-table-reading-order',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: "Layout table that doesn't make sense read row by row",
  description:
    'A table used for layout (no headers, or role="presentation") places content so it reads down its columns, but screen readers read a table row by row (F49). A sentence that continues in the cell below is cut off by the cell beside it, a sentence ending in a colon is cut off from what it introduces, a field is read before the text under it that names it, or numbered steps that run down the columns are read 1, 4, 2, 5.',
  fix: 'Lay the content out with CSS (grid, flexbox or columns) with the DOM in reading order. If the table must stay, arrange its cells so that reading them row by row gives the right order.',
};

/** One cell of a layout table, as read from the page. */
export interface LayoutCell {
  text: string;
  colspan: number;
  rowspan: number;
  /** Where the cell is on screen (document coordinates), when it was read from a page. */
  rect?: Rect;
  /**
   * Text fields in the cell (text inputs, selects, text areas) with no accessible name: their
   * only name is text a sighted user sees near them, so where that text is read matters.
   */
  fields?: number;
  /** The text was cut to the length read from the page, so how it ends is unknown. */
  truncated?: boolean;
}

export interface LinearizationBreak {
  /**
   * `sentence`: a sentence goes on in the cell below, and another cell is read in between.
   * `lead-in`: a sentence ending in a colon leads into the row below, and the cell beside it is
   * read in between.
   * `field`: a field with no name is read before the text under it, and the cell beside it is
   * read in between.
   * `steps`: numbered cells are in order down the columns and out of order across the rows.
   */
  kind: 'sentence' | 'lead-in' | 'field' | 'steps';
  /**
   * The cells with text, in the order a screen reader reads them (row by row). For `field`, the
   * cells with a field count too, each field shown as `[text field]`.
   */
  linear: string[];
  /** The same cells' boxes, item for item with `linear`, when every cell has one. */
  boxes?: Rect[];
  /**
   * For `sentence`, `lead-in` and `field`: the cell the content starts in, the one read next, and
   * the cell below it where the content goes on (for `field`, the text that names the field).
   */
  from?: string;
  between?: string;
  to?: string;
  /** For `steps`: the numbered cells read down the columns. */
  columnOrder?: string[];
}

/** A sentence that stops mid-way: it ends in a letter, a digit, a comma or a hyphen. */
function endsMidSentence(text: string): boolean {
  const last = text.trimEnd().slice(-1);
  return /[\p{L}\p{N},\-–]/u.test(last);
}

/** Text that goes on from a sentence before it: it starts with a lowercase letter. */
function continues(text: string): boolean {
  const first = Array.from(text.trimStart())[0] ?? '';
  return first !== first.toUpperCase() && first === first.toLowerCase();
}

const words = (text: string) => text.split(' ').filter(Boolean).length;

/** How a field is shown in the linear reading. */
export const FIELD_MARK = '[text field]';
/** A sentence that leads into what follows it is at least this long; shorter is a form label. */
const LEAD_IN_WORDS = 6;
/** The text that names a field is short, like a label. */
const LABEL_WORDS = 4;

type Cell = GridCell & { rect?: Rect; fields: number; truncated: boolean };
type Placed = PlacedCell<Cell>;

/** True when `p` covers column `col` (its colspan included). */
const covers = (p: Placed, col: number) =>
  p.col <= col && col < p.col + Math.max(1, p.cell.colspan);

/** The first of `items` below `a` that covers its column: what a sighted reader sees under it. */
function cellBelow(items: readonly Placed[], a: Placed): Placed | undefined {
  return items
    .filter((p) => p.row > a.row && covers(p, a.col))
    .sort((x, y) => x.row - y.row || x.col - y.col)[0];
}

/** The nearest of `items` above `a` that covers its column. */
function cellAbove(items: readonly Placed[], a: Placed): Placed | undefined {
  return items
    .filter((p) => p.row < a.row && covers(p, a.col))
    .sort((x, y) => y.row - x.row || x.col - y.col)[0];
}

/** A cell's text and its unnamed fields, as one item of the linear reading. */
const itemText = (c: Cell) =>
  [c.text, ...Array.from({ length: c.fields }, () => FIELD_MARK)].filter(Boolean).join(' ');

/** The boxes of `items`, when every one has a box. */
function boxesOf(items: readonly Placed[]): { boxes?: Rect[] } {
  const rects = items.map((p) => p.cell.rect);
  return rects.every((r): r is Rect => r !== undefined) ? { boxes: rects } : {};
}

/** Text that reads like a label: short, with no fields, not a sentence or a lead-in itself. */
function labelLike(p: Placed | undefined): boolean {
  if (!p || p.cell.fields > 0 || !p.cell.text) return false;
  return words(p.cell.text) <= LABEL_WORDS && !/[.!?:]$/.test(p.cell.text);
}

/**
 * Pure analysis for at/layout-table-reading-order (F49). `rows` are the cells of a table that
 * looks like layout, row by row. Places the cells on the table grid (rowspan and colspan), reads
 * the ones with text row by row as a screen reader does, and returns the first sign that this
 * reading breaks the content, or null:
 *
 * - `sentence`: a cell of three or more words that stops mid-sentence, whose text goes on
 *   (starting in lowercase) in the next cell with text below it, while the next cell read is
 *   another one;
 * - `lead-in`: a cell of six or more words that ends in a colon ("call the box office:"), whose
 *   next cell read is beside it in the same row, while the row below it spans under both cells
 *   (W3C BAD's tickets page: the sentence leading into the phone number, then the concert dates);
 * - `field`: a cell with a field that has no name, whose next item read is beside it in the same
 *   row, while the short text under it (in the row below) is what names it for sighted users
 *   (W3C BAD's survey page: two e-mail fields, then "eMail Address" and "Retype eMail"). A cell
 *   whose text ends in a colon labels its own field, and a short text above the field is its
 *   label, so neither is reported;
 * - `steps`: three or more numbered cells ("1.", "Step 2") in sequence down the columns and out of
 *   sequence across the rows.
 *
 * It is a rough signal, so the finding is a question.
 */
export function findLinearizationBreak(
  rows: ReadonlyArray<readonly LayoutCell[]>,
): LinearizationBreak | null {
  const grid: Cell[][] = rows.map((r) =>
    r.map((c) => ({
      kind: 'data' as const,
      axis: 'row' as const,
      text: c.text.replace(/\s+/g, ' ').trim(),
      control: false,
      colspan: c.colspan,
      rowspan: c.rowspan,
      fields: Math.max(0, c.fields ?? 0),
      truncated: c.truncated ?? false,
      ...(c.rect ? { rect: c.rect } : {}),
    })),
  );
  const all = placeCells(grid);
  const placed = all.filter((p) => p.cell.text);
  if (placed.length < 3 && all.filter((p) => p.cell.text || p.cell.fields).length < 3) return null;
  const linear = placed.map((p) => p.cell.text);
  const boxes = boxesOf(placed);

  for (let i = 0; i < placed.length - 1; i++) {
    const a = placed[i]!;
    if (words(a.cell.text) < 3 || !endsMidSentence(a.cell.text)) continue;
    const below = placed
      .filter((p) => p.col === a.col && p.row > a.row)
      .sort((x, y) => x.row - y.row)[0];
    const next = placed[i + 1]!;
    if (!below || below === next || !continues(below.cell.text)) continue;
    return {
      kind: 'sentence',
      linear,
      ...boxes,
      from: a.cell.text,
      between: next.cell.text,
      to: below.cell.text,
    };
  }

  for (let i = 0; i < placed.length - 1; i++) {
    const a = placed[i]!;
    if (a.cell.truncated || !a.cell.text.endsWith(':') || words(a.cell.text) < LEAD_IN_WORDS)
      continue;
    const next = placed[i + 1]!;
    const below = cellBelow(placed, a);
    // The next cell read is beside it, and the row below spans under both: what the colon
    // introduces is below, and the cell beside it is read in between.
    if (!below || below === next || next.row !== a.row || next.col <= a.col) continue;
    if (!covers(below, next.col)) continue;
    return {
      kind: 'lead-in',
      linear,
      ...boxes,
      from: a.cell.text,
      between: next.cell.text,
      to: below.cell.text,
    };
  }

  const read = all.filter((p) => p.cell.text || p.cell.fields > 0);
  for (let i = 0; i < read.length - 1; i++) {
    const a = read[i]!;
    if (a.cell.fields === 0 || a.cell.text.endsWith(':')) continue;
    const next = read[i + 1]!;
    const below = cellBelow(read, a);
    if (!below || below === next || next.row !== a.row || next.col <= a.col) continue;
    // The short text under the field is its visible name; a short text above it would be.
    if (!labelLike(below) || labelLike(cellAbove(read, a))) continue;
    return {
      kind: 'field',
      linear: read.map((p) => itemText(p.cell)),
      ...boxesOf(read),
      from: itemText(a.cell),
      between: itemText(next.cell),
      to: below.cell.text,
    };
  }

  const numbered = placed.filter((p) => Number.isFinite(ordinalOf(p.cell.text) ?? NaN));
  if (numbered.length >= 3) {
    const rowOrder = numbered.map((p) => p.cell.text);
    const columnOrder = [...numbered]
      .sort((x, y) => x.col - y.col || x.row - y.row)
      .map((p) => p.cell.text);
    if (sequenceBroken(rowOrder) && inSequence(columnOrder))
      return { kind: 'steps', linear, ...boxes, columnOrder };
  }
  return null;
}

/** The finding's message for a layout table whose row-by-row reading breaks its content. */
export function linearizationMessage(found: LinearizationBreak): string {
  const from = quote(found.from ?? '', 50);
  const between = quote(found.between ?? '', 40);
  const to = quote(found.to ?? '', 40);
  switch (found.kind) {
    case 'sentence':
      return `Read row by row, as a screen reader reads a table, the text ${from} is followed by ${between} before it goes on in the cell below (${to}). The layout only makes sense read down the columns.`;
    case 'lead-in':
      return `The text ${from} leads into the row below it (${to}), but a screen reader reads a table row by row, so it reads ${between} from the cell beside it in between.`;
    case 'field':
      return `The text ${to} under a field is all that says what the field is for, but a screen reader reads a table row by row: the field, then ${between} from the cell beside it, and only then ${to}.`;
    case 'steps':
      return `This table's numbered cells run down its columns (${(found.columnOrder ?? [])
        .slice(0, 4)
        .map((s) => quote(s, 30))
        .join(', ')}), but a screen reader reads a table row by row: ${found.linear
        .slice(0, 4)
        .map((s) => quote(s, 40))
        .join(', ')}. The layout only makes sense read down the columns.`;
  }
}
