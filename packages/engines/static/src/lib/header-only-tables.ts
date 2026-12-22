import type { Finding } from '@clear-a11y/core';

const TH_HAS_DATA_CELLS = 'static/th-has-data-cells';

/** What one table holds, read in the page. */
export interface TableCellsRead {
  /** Header cells: `<th>` without a data-cell role, or any cell with role columnheader/rowheader. */
  headers: number;
  /** Data cells: `<td>` without a header role, or any cell with role cell/gridcell. */
  data: number;
}

/**
 * Selectors of axe's `th-has-data-cells` questions (axe always asks, it never reports a
 * violation). Targets in shadow roots or frames are left alone.
 */
export function headerOnlyTableSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter((f) => f.ruleId === TH_HAS_DATA_CELLS && !f.target.selector.includes('>>>'))
        .map((f) => f.target.selector),
    ),
  ];
}

/**
 * Pure: the table has header cells and no data cell at all (only a header row, or headers whose
 * body is empty). There is no data whose relationship to a header could be lost (1.3.1), so the
 * question "does each header have data cells it describes?" has nothing to ask about (ACT a25f45,
 * Passed Example 6).
 */
export function isHeaderOnlyTable(read: TableCellsRead | null | undefined): boolean {
  return !!read && read.headers > 0 && read.data === 0;
}

/**
 * Drops axe's `th-has-data-cells` question on tables with header cells only. A table with any data
 * cell keeps the question (a header may still describe none of them), and so does a table the
 * page couldn't be read for.
 */
export function settleHeaderOnlyTables(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, TableCellsRead | null>,
): Finding[] {
  return findings.filter(
    (f) => f.ruleId !== TH_HAS_DATA_CELLS || !isHeaderOnlyTable(reads.get(f.target.selector)),
  );
}

/**
 * Runs in the page: counts the header and data cells of each table a selector names (its own
 * rows, not those of nested tables; ARIA tables by their cell roles). Null for anything else.
 * Self-contained (serialized into the page); needs the page helpers.
 */
export function collectTableCells(selectors: readonly string[]): Array<TableCellsRead | null> {
  const h = window.__clearA11y;
  const HEADER_ROLES = new Set(['columnheader', 'rowheader']);
  const DATA_ROLES = new Set(['cell', 'gridcell']);
  return selectors.map((sel): TableCellsRead | null => {
    const table = h ? h.query(sel) : null;
    if (!table) return null;
    const cells =
      table instanceof HTMLTableElement
        ? Array.from(table.rows).flatMap((row) => Array.from(row.cells))
        : Array.from(
            table.querySelectorAll(
              '[role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]',
            ),
          ).filter(
            (c) => c.closest('table, [role="table"], [role="grid"], [role="treegrid"]') === table,
          );
    let headers = 0;
    let data = 0;
    for (const cell of cells) {
      const role = (cell.getAttribute('role') ?? '').trim().toLowerCase();
      if (HEADER_ROLES.has(role)) headers++;
      else if (DATA_ROLES.has(role)) data++;
      else if (cell.localName === 'th') headers++;
      else data++;
    }
    return { headers, data };
  });
}
