/**
 * A table as the page builds it, read once for the table rules (1.3.1). Pure data: the engine
 * fills it in the browser, and the rule files decide from it without a browser.
 */
export interface GridCell {
  /** `header` for `<th>`, `columnheader` and `rowheader`; `data` for `<td>`, `cell` and `gridcell`. */
  kind: 'header' | 'data';
  /**
   * Which way a header points: `col` labels the cells below it, `row` the cells after it. From
   * `scope`, the ARIA role, or (no scope) a header row in `<thead>` or made only of headers.
   */
  axis: 'col' | 'row';
  /** The cell's text as assistive technology gets it, whitespace collapsed. */
  text: string;
  /** The cell holds a form control or button, which names it even with no text. */
  control: boolean;
  colspan: number;
  rowspan: number;
  /** `aria-colindex` (1-based) when the page sets it. */
  colIndex?: number;
}

export interface PlacedCell<C extends GridCell = GridCell> {
  cell: C;
  row: number;
  col: number;
}

/**
 * Puts each cell in its grid slot, the way the HTML table model does: a cell taller than its row
 * (rowspan) pushes later cells in the rows below it to the right. `aria-colindex` wins when set.
 */
export function placeCells<C extends GridCell>(rows: C[][]): PlacedCell<C>[] {
  const taken = new Set<string>();
  const out: PlacedCell<C>[] = [];
  rows.forEach((cells, r) => {
    let col = 0;
    for (const cell of cells) {
      if (cell.colIndex !== undefined && cell.colIndex >= 1) col = cell.colIndex - 1;
      while (taken.has(`${r}:${col}`)) col++;
      // Spans past the table's edge (rowspan="0" or 65534) stop at the edge.
      const colspan = Math.min(Math.max(1, cell.colspan), 1000);
      const rowspan = Math.min(Math.max(1, cell.rowspan), rows.length - r);
      for (let dr = 0; dr < rowspan; dr++)
        for (let dc = 0; dc < colspan; dc++) taken.add(`${r + dr}:${col + dc}`);
      out.push({ cell, row: r, col });
      col += colspan;
    }
  });
  return out;
}

/**
 * The data cells a header labels: below a column header, after a row header, in its span. With
 * `includeHeaders`, header cells there count too (a column header above a column of row headers
 * labels them, as in ACT rule d0f69e).
 */
export function assignedDataCells<C extends GridCell>(
  placed: PlacedCell<C>[],
  header: PlacedCell<C>,
  includeHeaders = false,
): PlacedCell<C>[] {
  const { row, col, cell } = header;
  const colEnd = col + Math.max(1, cell.colspan);
  const rowEnd = row + Math.max(1, cell.rowspan);
  return placed.filter((p) => {
    if (p === header || (p.cell.kind !== 'data' && !includeHeaders)) return false;
    const pColEnd = p.col + Math.max(1, p.cell.colspan);
    const pRowEnd = p.row + Math.max(1, p.cell.rowspan);
    return cell.axis === 'col'
      ? p.row >= rowEnd && p.col < colEnd && pColEnd > col
      : p.col >= colEnd && p.row < rowEnd && pRowEnd > row;
  });
}

/**
 * The text of the header cells that label one cell, the way the HTML table model associates them
 * without a `headers` attribute: column headers above it and row headers before it, in its span.
 * `rows` and `index` say which cell: the row it is in and its position among that row's cells.
 * Used as a link's context for 2.4.4 (a header cell associated with the link's cell).
 */
export function headerTextFor<C extends GridCell>(rows: C[][], row: number, index: number): string {
  const target = rows[row]?.[index];
  if (!target) return '';
  const placed = placeCells(rows);
  const cell = placed.find((p) => p.cell === target);
  if (!cell) return '';
  return placed
    .filter(
      (p) =>
        p.cell.kind === 'header' &&
        p.cell.text &&
        assignedDataCells(placed, p, true).includes(cell),
    )
    .map((p) => p.cell.text)
    .join(' ');
}
