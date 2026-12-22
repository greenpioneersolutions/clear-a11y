import type { RuleMeta } from '@clear-a11y/core';
import { assignedDataCells, type GridCell, type PlacedCell } from '../lib/table-grid.js';

export const tableHeaderEmptyRule: RuleMeta = {
  id: 'at/table-header-empty',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Table header cell with no text',
  description:
    'A header cell (<th>, columnheader or rowheader) has no text, yet data cells sit under it or beside it. Screen readers have no header to announce for those cells, so their column or row has no name.',
  fix: 'Put the column or row name in the header cell. If it must look empty, add visually hidden text. If the cell names nothing, make it a <td>.',
};

/**
 * Pure analysis for at/table-header-empty. Returns the empty header cells that label data cells:
 * no text, no control inside, and at least one data cell below (a column header) or after (a row
 * header) it. An empty top-left cell above a column of row headers labels nothing, so it is left
 * alone: W3C's repaired Before and After Demonstration survey table uses one.
 */
export function findEmptyHeaders<C extends GridCell>(placed: PlacedCell<C>[]): PlacedCell<C>[] {
  return placed.filter(
    (p) =>
      p.cell.kind === 'header' &&
      !p.cell.text &&
      !p.cell.control &&
      assignedDataCells(placed, p).length > 0,
  );
}
