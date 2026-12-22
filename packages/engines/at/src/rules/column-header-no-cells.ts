import type { RuleMeta } from '@clear-a11y/core';
import { assignedDataCells, type GridCell, type PlacedCell } from '../lib/table-grid.js';

export const columnHeaderNoCellsRule: RuleMeta = {
  id: 'at/column-header-no-cells',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Column header with no cells under it',
  description:
    'In a table or grid built with ARIA roles, a column header has no cell under it in any row: the rows have fewer cells than the header row. Screen readers pair each cell with the header in the same column, so the cells that should sit under this header are announced with no header, or with the wrong one.',
  fix: 'Give every row a cell for every column, even an empty one (role="cell" or role="gridcell"). For a cell that spans columns, set aria-colspan. Remove a column header that has no column.',
};

/**
 * Pure analysis for at/column-header-no-cells (ACT rule d0f69e, for tables built with ARIA
 * roles). Returns the column headers with no cell (data or row header) in their column below them. A table with
 * no data cells at all (still loading, or empty) is left alone; so are HTML `<table>` elements,
 * which axe-core's `th-has-data-cells` already checks.
 */
export function findColumnHeadersWithoutCells<C extends GridCell>(
  placed: PlacedCell<C>[],
): PlacedCell<C>[] {
  if (!placed.some((p) => p.cell.kind === 'data')) return [];
  return placed.filter(
    (p) =>
      p.cell.kind === 'header' &&
      p.cell.axis === 'col' &&
      assignedDataCells(placed, p, true).length === 0,
  );
}
