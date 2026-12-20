import { placeCells, type GridCell } from '../lib/table-grid.js';
import { findEmptyHeaders, tableHeaderEmptyRule } from './table-header-empty.js';

const th = (text: string, o: Partial<GridCell> = {}): GridCell => ({
  kind: 'header',
  axis: 'col',
  text,
  control: false,
  colspan: 1,
  rowspan: 1,
  ...o,
});
const td = (text: string): GridCell => th(text, { kind: 'data' });
const rowHeader = (text: string) => th(text, { axis: 'row' });
const empties = (rows: GridCell[][]) =>
  findEmptyHeaders(placeCells(rows)).map((p) => [p.row, p.col]);

describe('at/table-header-empty', () => {
  it('has rule metadata', () => {
    expect(tableHeaderEmptyRule.id).toBe('at/table-header-empty');
    expect(tableHeaderEmptyRule.wcag).toEqual(['1.3.1']);
    expect(tableHeaderEmptyRule.tier).toBe('likely');
  });

  it('finds an empty column header above data cells', () => {
    expect(
      empties([
        [th('Order'), th('Date'), th('')],
        [td('1042'), td('3 May'), td('Cancel')],
        [td('1043'), td('9 May'), td('Cancel')],
      ]),
    ).toEqual([[0, 2]]);
  });

  it('finds an empty row header beside data cells', () => {
    expect(
      empties([
        [th(''), th('Peak'), th('Off-peak')],
        [rowHeader(''), td('£5.20'), td('£4.10')],
        [rowHeader('Child'), td('£2.60'), td('£2.05')],
      ]),
    ).toEqual([[1, 0]]);
  });

  it('leaves an empty top-left cell above row headers alone', () => {
    expect(
      empties([
        [th(''), th('Age'), th('Birthday')],
        [rowHeader('Jackie'), td('5'), td('April 5')],
        [rowHeader('Beth'), td('8'), td('January 14')],
      ]),
    ).toEqual([]);
  });

  it('leaves headers with text or a control alone, and headers with no data cells', () => {
    expect(
      empties([
        [th('', { control: true }), th('Name')],
        [td(''), td('Ada')],
      ]),
    ).toEqual([]);
    expect(empties([[th(''), th('Name')]])).toEqual([]);
  });
});
