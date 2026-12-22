import type { RuleMeta } from '@clear-a11y/core';
import type { CellLook } from './table-header-not-marked.js';

export const rowHeaderNotMarkedRule: RuleMeta = {
  id: 'at/row-header-not-marked',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Row header column made of data cells',
  description:
    "A data table's first column names each row (it is bold, or has its own background, apart from the cells beside it), but its cells are <td>, not <th>. Screen reader users moving down a column hear each value without the row it belongs to, so a price list becomes numbers with no product.",
  fix: 'Make the first cell of each row <th scope="row">. Keep the styling on the <th>.',
};

/** A cell of a body row, as the page shows it. */
export interface RowCellLook extends CellLook {
  /** A `<th>`, or a cell with role columnheader or rowheader. */
  header: boolean;
}

export interface UnmarkedRowHeaderInput {
  /** The table has a header cell anywhere (`<th>` or a header role). */
  hasHeaders: boolean;
  /** Rows outside `<thead>` and `<tfoot>`, top to bottom, each with its cells in order. */
  rows: RowCellLook[][];
}

/** Row headers name a row: longer than this, it reads as data. */
const MAX_HEADER_CHARS = 60;
const BOLD = 600;
const TRANSPARENT = new Set(['transparent', 'rgba(0, 0, 0, 0)', '']);

const filledOf = (row: RowCellLook[]) => row.filter((c) => c.text);

/**
 * A row whose cells all look alike (all bold, or all on one color) is a header, total or striped
 * row: it says nothing about the first column.
 */
function uniformRow(row: RowCellLook[]): boolean {
  const filled = filledOf(row);
  if (filled.length === 0) return true;
  if (filled.every((c) => c.weight >= BOLD)) return true;
  const bg = filled[0]!.background;
  return !TRANSPARENT.has(bg) && filled.every((c) => c.background === bg);
}

/**
 * Pure analysis for at/row-header-not-marked (F91, for rows). Returns why the first column is a
 * column of row headers made of data cells (`bold`, or `background`: a color no other cell in
 * those rows has), or null.
 *
 * Only rows with three or more cells count: in a two-column table each row reads as a label and
 * its value, and row headers matter most when a row has several values. Header rows, rows that
 * look all alike, and the first row of a table with no header cells (often its unmarked header
 * row) are skipped. At least two rows must remain, each with short text in its first cell.
 */
export function detectUnmarkedRowHeaders(
  input: UnmarkedRowHeaderInput,
): 'bold' | 'background' | null {
  let rows = input.rows.filter((r) => !r.every((c) => c.header));
  if (!input.hasHeaders) rows = rows.slice(1);
  rows = rows.filter((r) => r.length >= 3 && !uniformRow(r));
  if (rows.length < 2) return null;
  const firsts = rows.map((r) => r[0]!);
  if (firsts.some((c) => c.header || !c.text || c.text.length > MAX_HEADER_CHARS)) return null;
  const others = rows.flatMap((r) => filledOf(r.slice(1)));
  if (others.length === 0) return null;
  const share = (test: (c: RowCellLook) => boolean) => others.filter(test).length / others.length;
  if (firsts.every((c) => c.weight >= BOLD) && share((c) => c.weight >= BOLD) < 0.5) return 'bold';
  const bg = firsts[0]!.background;
  if (
    !TRANSPARENT.has(bg) &&
    firsts.every((c) => c.background === bg) &&
    share((c) => c.background === bg) === 0
  )
    return 'background';
  return null;
}
