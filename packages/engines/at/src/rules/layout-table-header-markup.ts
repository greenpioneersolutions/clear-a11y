import type { RuleMeta } from '@clear-a11y/core';
import { assignedDataCells, placeCells, type GridCell } from '../lib/table-grid.js';

export const layoutTableHeaderMarkupRule: RuleMeta = {
  id: 'at/layout-table-header-markup',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'needs-review',
  title: 'Layout table with data table markup',
  description:
    'A table used only to lay out the page carries data table markup: header cells (<th>), a <caption> or a summary attribute. Screen readers then treat it as a data table: they announce rows and columns, and read the "header" with every cell, for content that has no rows or columns to speak of.',
  fix: 'Lay the page out with CSS (grid or flexbox) instead of a table. If the table must stay, give it role="presentation" and remove the <th>, <caption> and summary: use a heading for a title, and <td> for every cell.',
};

/** What the page read gives for a layout check; the header facts come from the cells. */
export interface LayoutTableFacts {
  /** The table has `role="presentation"` or `role="none"`. */
  presentation: boolean;
  /** The table has a `<caption>` with text. */
  caption: boolean;
  /** The table has a non-empty `summary` attribute. */
  summary: boolean;
  /** Form fields inside the table. */
  formControls: boolean;
  /** Images 10 px or smaller in one dimension with no alt text: spacers. */
  spacerImages: boolean;
  /** Another table inside this one. */
  nestedTable: boolean;
  /** Headings, lists or several paragraphs inside the cells. */
  blockContent: boolean;
}

export interface LayoutTableInput extends LayoutTableFacts {
  /** Header cells in this table, not counting nested tables. */
  headerCells: number;
  /** Cells in this table, not counting nested tables. */
  cellCount: number;
  /**
   * A header cell shares its row with another cell holding content (a row of column headers, or
   * a row header beside its data), and labels a data cell holding text or a control.
   */
  headersLabelData: boolean;
  /** Every header cell is the only cell with content in its row: a title, not a header. */
  headersAreTitles: boolean;
}

export type LayoutTableReason = 'presentation' | 'single-cell' | 'layout-signals';

/**
 * Pure analysis for at/layout-table-header-markup (F46). Returns why a table that carries data
 * table markup (`<th>`, `<caption>`, `summary`) looks like a layout table, or null:
 *
 * - `presentation`: the page says so with role presentation or none;
 * - `single-cell`: one cell is never a data table;
 * - `layout-signals`: no header cell labels data, and at least two layout signals agree (headers
 *   used as titles, form fields, spacer images, a nested table, block content in cells).
 *
 * A table whose header cells label data cells is a data table and is left alone. The decision is
 * a heuristic, so findings are `needs-review`.
 */
export function detectLayoutTableHeaderMarkup(input: LayoutTableInput): LayoutTableReason | null {
  if (input.headerCells === 0 && !input.caption && !input.summary) return null;
  if (input.presentation) return 'presentation';
  if (input.headersLabelData) return null;
  if (input.cellCount === 1) return 'single-cell';
  const signals = [
    input.headerCells > 0 && input.headersAreTitles,
    input.formControls,
    input.spacerImages,
    input.nestedTable,
    input.blockContent,
  ].filter(Boolean).length;
  return signals >= 2 ? 'layout-signals' : null;
}

/** The header facts of a layout check, from the table's rows of cells. */
export function headerFacts(
  rows: GridCell[][],
): Pick<LayoutTableInput, 'headerCells' | 'cellCount' | 'headersLabelData' | 'headersAreTitles'> {
  const placed = placeCells(rows);
  const filled = (c: GridCell) => !!c.text || c.control;
  const headerRows = rows.filter((r) => r.some((c) => c.kind === 'header'));
  return {
    headerCells: placed.filter((p) => p.cell.kind === 'header').length,
    cellCount: placed.length,
    // A header alone in its row is a title, even when the cells below fall under it.
    headersLabelData: placed.some(
      (p) =>
        p.cell.kind === 'header' &&
        rows[p.row]!.filter(filled).length >= 2 &&
        assignedDataCells(placed, p).some((d) => filled(d.cell)),
    ),
    headersAreTitles:
      headerRows.length > 0 &&
      headerRows.every(
        (r) => r.filter((c) => c.kind === 'header').length === 1 && r.filter(filled).length <= 1,
      ),
  };
}

/** The data table markup a layout table carries, for the message. */
export function layoutTableMarkup(input: LayoutTableInput): string[] {
  return [
    ...(input.headerCells > 0 ? ['<th>'] : []),
    ...(input.caption ? ['<caption>'] : []),
    ...(input.summary ? ['summary'] : []),
  ];
}
