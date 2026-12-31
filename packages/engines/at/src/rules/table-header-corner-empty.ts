import type { RuleMeta } from '@clear-a11y/core';
import { assignedDataCells, type GridCell, type PlacedCell } from '../lib/table-grid.js';

export const tableHeaderCornerEmptyRule: RuleMeta = {
  id: 'at/table-header-corner-empty',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'needs-review',
  title: 'Empty header cell in the top-left corner of a table',
  description:
    'The top-left cell of a table with both column and row headers is a header cell (<th>, columnheader or rowheader) with no text. It labels no data cell, but some screen readers announce it as a blank header for the row headers below it, and the table reads as having a header with no name.',
  fix: 'If the corner cell names nothing, make it a <td>. If it does name something (the row headers below it, such as "Name" or "Day"), give it that text, visually hidden if the design shows none.',
};

/** A table cell as the corner check needs it: the grid facts, and whether it is hidden from assistive technology. */
export interface CornerCell extends GridCell {
  /** `aria-hidden="true"` on the cell or inside the table above it. */
  axHidden?: boolean;
}

/**
 * Pure analysis for at/table-header-corner-empty. Returns the empty header in the table's first
 * row and first column when the table has both column headers and row headers with text, and that
 * header labels no data cell (one that does is at/table-header-empty's, a `likely`). A `<td>` in
 * the corner, a header with text or a control, and a corner hidden with `aria-hidden` are left
 * alone. Whether an empty corner fails is debatable (W3C's repaired Before and After survey table
 * has one; the GDS audit counts it as a failure), so the rule asks.
 */
export function findEmptyCornerHeader<C extends CornerCell>(
  placed: PlacedCell<C>[],
): PlacedCell<C> | undefined {
  const corner = placed.find((p) => p.row === 0 && p.col === 0);
  if (!corner) return undefined;
  const { cell } = corner;
  if (cell.kind !== 'header' || cell.text || cell.control || cell.axHidden) return undefined;
  if (assignedDataCells(placed, corner).length > 0) return undefined;
  const named = placed.filter((p) => p !== corner && p.cell.kind === 'header' && p.cell.text);
  const hasColumnHeaders = named.some((p) => p.cell.axis === 'col');
  const hasRowHeaders = named.some((p) => p.cell.axis === 'row');
  return hasColumnHeaders && hasRowHeaders ? corner : undefined;
}
