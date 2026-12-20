import { placeCells, type GridCell } from '../lib/table-grid.js';
import {
  columnHeaderNoCellsRule,
  findColumnHeadersWithoutCells,
} from './column-header-no-cells.js';

const header = (text: string, o: Partial<GridCell> = {}): GridCell => ({
  kind: 'header',
  axis: 'col',
  text,
  control: false,
  colspan: 1,
  rowspan: 1,
  ...o,
});
const cell = (text: string, o: Partial<GridCell> = {}): GridCell =>
  header(text, { kind: 'data', ...o });
const missing = (rows: GridCell[][]) =>
  findColumnHeadersWithoutCells(placeCells(rows)).map((p) => p.cell.text);

describe('at/column-header-no-cells', () => {
  it('has rule metadata', () => {
    expect(columnHeaderNoCellsRule.id).toBe('at/column-header-no-cells');
    expect(columnHeaderNoCellsRule.wcag).toEqual(['1.3.1']);
    expect(columnHeaderNoCellsRule.tier).toBe('likely');
  });

  it('finds a column header when the rows have fewer cells than the header row', () => {
    expect(missing([[header('Room'), header('Occupant')], [cell('1A')], [cell('2A')]])).toEqual([
      'Occupant',
    ]);
  });

  it('accepts full rows, spanning cells and empty cells', () => {
    expect(
      missing([
        [header('Month'), header('Top temperature')],
        [cell('July'), cell('40 C')],
        [cell('August'), cell('')],
      ]),
    ).toEqual([]);
    expect(
      missing([[header('Projects'), header('Exams')], [cell('No results', { colspan: 2 })]]),
    ).toEqual([]);
  });

  it('places cells by aria-colindex', () => {
    expect(
      missing([
        [header('A', { colIndex: 1 }), header('B', { colIndex: 2 }), header('C', { colIndex: 3 })],
        [cell('a', { colIndex: 1 }), cell('c', { colIndex: 3 })],
      ]),
    ).toEqual(['B']);
  });

  it('counts row headers as cells under a column header', () => {
    expect(
      missing([
        [header('Room'), header('Occupant')],
        [header('1A', { axis: 'row' }), cell('Ada')],
        [header('2A', { axis: 'row' }), cell('Grace')],
      ]),
    ).toEqual([]);
  });

  it('leaves a table with no data cells alone', () => {
    expect(missing([[header('Room'), header('Occupant')]])).toEqual([]);
  });
});
