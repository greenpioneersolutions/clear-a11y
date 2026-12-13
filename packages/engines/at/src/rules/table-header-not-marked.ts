import type { RuleMeta } from '@clear-a11y/core';

export const tableHeaderNotMarkedRule: RuleMeta = {
  id: 'at/table-header-not-marked',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Table header row made of data cells',
  description:
    'A data table has no header cells: its first row is in <thead> or styled to stand out (bold, or a different background), but it is made of <td>, not <th>. Screen readers read each value without the column it belongs to, so a table of prices becomes a list of numbers.',
  fix: 'Make the header cells <th scope="col"> (and <th scope="row"> for a first column that labels each row). Keep the styling on the <th>. Add a <caption> that names the table.',
};

/** One cell of a table row, as the page shows it. */
export interface CellLook {
  /** The cell's text, whitespace collapsed. */
  text: string;
  /** CSS font-weight of its text (lightest, if mixed). */
  weight: number;
  /** Computed background color of the cell, or of its row when the cell is transparent. */
  background: string;
}

export interface UnmarkedHeaderRowInput {
  /** The table has a `<th>`, a `<td scope>`, or a cell with role columnheader or rowheader. */
  hasHeaders: boolean;
  /** The first row is inside `<thead>`. */
  firstRowInThead: boolean;
  /** Cells of the first row. */
  first: CellLook[];
  /** Cells of the other rows. */
  body: CellLook[];
  /** Number of rows under the first. */
  bodyRows: number;
}

/** Header cells name a column: longer than this, it reads as data. */
const MAX_HEADER_CHARS = 60;
const BOLD = 600;
const TRANSPARENT = new Set(['transparent', 'rgba(0, 0, 0, 0)', '']);

/**
 * Pure analysis for at/table-header-not-marked. Returns why the first row is a header row made of
 * data cells (`thead`: it is in `<thead>`; `bold` or `background`: it is styled apart from the
 * rows below), or null. A table with any header cell, with fewer than two columns or no rows under
 * the first, or whose first row has long or missing text, is left alone.
 */
export function detectUnmarkedHeaderRow(
  input: UnmarkedHeaderRowInput,
): 'thead' | 'bold' | 'background' | null {
  if (input.hasHeaders || input.first.length < 2 || input.body.length === 0) return null;
  const filled = input.first.filter((c) => c.text);
  // A blank top-left corner cell is common; more blanks than that is not a header row.
  if (filled.length < input.first.length - 1 || filled.length < 2) return null;
  if (filled.some((c) => c.text.length > MAX_HEADER_CHARS)) return null;
  if (input.firstRowInThead) return 'thead';
  const bodyFilled = input.body.filter((c) => c.text);
  if (bodyFilled.length === 0) return null;
  const share = (cells: CellLook[], test: (c: CellLook) => boolean) =>
    cells.filter(test).length / cells.length;
  if (filled.every((c) => c.weight >= BOLD) && share(bodyFilled, (c) => c.weight >= BOLD) < 0.5)
    return 'bold';
  const bg = filled[0]!.background;
  if (
    // With one row below, a striped table's first row also has a color no other row has.
    input.bodyRows >= 2 &&
    !TRANSPARENT.has(bg) &&
    filled.every((c) => c.background === bg) &&
    // Striped rows share the first row's color: only a color no other row has marks a header.
    share(bodyFilled, (c) => c.background === bg) === 0
  )
    return 'background';
  return null;
}
