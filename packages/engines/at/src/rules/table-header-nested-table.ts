import type { RuleMeta } from '@clear-a11y/core';

export const tableHeaderNestedTableRule: RuleMeta = {
  id: 'at/table-header-nested-table',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Table inside a table header cell',
  description:
    "A header cell (<th>, columnheader or rowheader) holds a whole table. A header's text is read before every cell it labels, so screen readers either read the inner table again and again or cut the header short, and the inner table's rows and columns lose their place in the outer one.",
  fix: 'Keep header cells to a short name. Move the inner table out: put its rows in the outer table (with their own row headers), or give it its own place after the outer table with a caption.',
};

export interface NestedTableInHeaderInput {
  /** The cell is a header cell. */
  header: boolean;
  /** Visible tables (`<table>`, or role table, grid or treegrid) inside the cell. */
  nestedTables: number;
}

/** Pure analysis for at/table-header-nested-table: a header cell holding a visible table. */
export function detectNestedTableInHeader(input: NestedTableInHeaderInput): boolean {
  return input.header && input.nestedTables > 0;
}
