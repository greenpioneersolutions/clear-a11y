import type { Rect, RuleMeta } from '@clear-a11y/core';
import { inSequence, ordinalOf, sequenceBroken } from '../lib/sequence.js';
import { placeCells, type GridCell } from '../lib/table-grid.js';

export const layoutTableReadingOrderRule: RuleMeta = {
  id: 'at/layout-table-reading-order',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: "Layout table that doesn't make sense read row by row",
  description:
    'A table used for layout (no headers, or role="presentation") places content so it reads down its columns, but screen readers read a table row by row (F49). A sentence that continues in the cell below is cut off by the cell beside it, or numbered steps that run down the columns are read 1, 4, 2, 5.',
  fix: 'Lay the content out with CSS (grid, flexbox or columns) with the DOM in reading order. If the table must stay, arrange its cells so that reading them row by row gives the right order.',
};

/** One cell of a layout table, as read from the page. */
export interface LayoutCell {
  text: string;
  colspan: number;
  rowspan: number;
  /** Where the cell is on screen (document coordinates), when it was read from a page. */
  rect?: Rect;
}

export interface LinearizationBreak {
  /**
   * `sentence`: a sentence goes on in the cell below, and another cell is read in between.
   * `steps`: numbered cells are in order down the columns and out of order across the rows.
   */
  kind: 'sentence' | 'steps';
  /** The cells with text, in the order a screen reader reads them (row by row). */
  linear: string[];
  /** The same cells' boxes, item for item with `linear`, when every cell has one. */
  boxes?: Rect[];
  /** For `sentence`: the cell the sentence starts in, the one read next, and where it goes on. */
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

/**
 * Pure analysis for at/layout-table-reading-order (F49). `rows` are the cells of a table that
 * looks like layout, row by row. Places the cells on the table grid (rowspan and colspan), reads
 * the ones with text row by row as a screen reader does, and returns the first sign that this
 * reading breaks the content, or null:
 *
 * - a cell of three or more words that stops mid-sentence, whose text goes on (starting in
 *   lowercase) in the next cell with text below it, while the next cell read is another one;
 * - three or more numbered cells ("1.", "Step 2") in sequence down the columns and out of
 *   sequence across the rows.
 *
 * It is a rough signal, so the finding is a question.
 */
export function findLinearizationBreak(
  rows: ReadonlyArray<readonly LayoutCell[]>,
): LinearizationBreak | null {
  const grid: Array<Array<GridCell & { rect?: Rect }>> = rows.map((r) =>
    r.map((c) => ({
      kind: 'data' as const,
      axis: 'row' as const,
      text: c.text.replace(/\s+/g, ' ').trim(),
      control: false,
      colspan: c.colspan,
      rowspan: c.rowspan,
      ...(c.rect ? { rect: c.rect } : {}),
    })),
  );
  const placed = placeCells(grid).filter((p) => p.cell.text);
  if (placed.length < 3) return null;
  const linear = placed.map((p) => p.cell.text);
  const rects = placed.map((p) => p.cell.rect);
  const boxes = rects.every((r): r is Rect => r !== undefined) ? { boxes: rects } : {};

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
