import { placeCells } from '../lib/table-grid.js';
import { findEmptyHeaders } from './table-header-empty.js';
import {
  findEmptyCornerHeader,
  tableHeaderCornerEmptyRule,
  type CornerCell,
} from './table-header-corner-empty.js';

const th = (text: string, o: Partial<CornerCell> = {}): CornerCell => ({
  kind: 'header',
  axis: 'col',
  text,
  control: false,
  colspan: 1,
  rowspan: 1,
  ...o,
});
const td = (text: string): CornerCell => th(text, { kind: 'data' });
const rowHeader = (text: string) => th(text, { axis: 'row' });
const corner = (rows: CornerCell[][]) => {
  const found = findEmptyCornerHeader(placeCells(rows));
  return found ? [found.row, found.col] : null;
};

/** GDS "Table has an empty table header": caption, scoped headers and an empty `<th>` corner. */
const daughters = (first: CornerCell) => [
  [first, th('Age'), th('Birthday')],
  [rowHeader('Jackie'), td('5'), td('April 5')],
  [rowHeader('Beth'), td('8'), td('January 14')],
];

describe('at/table-header-corner-empty', () => {
  it('has rule metadata', () => {
    expect(tableHeaderCornerEmptyRule.id).toBe('at/table-header-corner-empty');
    expect(tableHeaderCornerEmptyRule.wcag).toEqual(['1.3.1']);
    expect(tableHeaderCornerEmptyRule.tier).toBe('needs-review');
  });

  it('asks about an empty top-left header above row headers', () => {
    expect(corner(daughters(th('')))).toEqual([0, 0]);
    expect(corner(daughters(th('', { axis: 'row' })))).toEqual([0, 0]);
  });

  it('leaves a <td> corner, a corner with text or a control, and a hidden corner alone', () => {
    expect(corner(daughters(td('')))).toBeNull();
    expect(corner(daughters(th('Name')))).toBeNull();
    expect(corner(daughters(th('', { control: true })))).toBeNull();
    expect(corner(daughters(th('', { axHidden: true })))).toBeNull();
  });

  it('needs both column headers and row headers with text', () => {
    expect(
      corner([
        [th(''), th('Age'), th('Birthday')],
        [td('Jackie'), td('5'), td('April 5')],
      ]),
    ).toBeNull();
    expect(
      corner([
        [th(''), td('Age')],
        [rowHeader('Jackie'), td('5')],
      ]),
    ).toBeNull();
    expect(
      corner([
        [th(''), th('')],
        [rowHeader('Jackie'), td('5')],
      ]),
    ).toBeNull();
  });

  it('leaves an empty corner that labels data cells to at/table-header-empty', () => {
    const rows = [
      [th(''), th('Peak'), th('Off-peak')],
      [td('Adult'), td('£5.20'), td('£4.10')],
      [rowHeader('Child'), td('£2.60'), td('£2.05')],
    ];
    expect(corner(rows)).toBeNull();
    expect(findEmptyHeaders(placeCells(rows)).map((p) => [p.row, p.col])).toEqual([[0, 0]]);
  });

  it('places the corner by the grid, so a spanning first cell is still the corner', () => {
    expect(
      corner([
        [th('', { rowspan: 2 }), th('Q1', { colspan: 2 })],
        [th('Jan'), th('Feb')],
        [rowHeader('North'), td('4'), td('6')],
      ]),
    ).toEqual([0, 0]);
  });

  it('handles an empty table', () => {
    expect(corner([])).toBeNull();
  });
});
