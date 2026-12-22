import { assignedDataCells, headerTextFor, placeCells, type GridCell } from './table-grid.js';

const th = (text: string, o: Partial<GridCell> = {}): GridCell => ({
  kind: 'header',
  axis: 'col',
  text,
  control: false,
  colspan: 1,
  rowspan: 1,
  ...o,
});
const td = (text: string, o: Partial<GridCell> = {}): GridCell => th(text, { kind: 'data', ...o });

describe('table grid', () => {
  it('places cells in rows and columns', () => {
    const placed = placeCells([
      [th('Item'), th('Cost')],
      [td('Lunch'), td('£6.99')],
    ]);
    expect(placed.map((p) => [p.cell.text, p.row, p.col])).toEqual([
      ['Item', 0, 0],
      ['Cost', 0, 1],
      ['Lunch', 1, 0],
      ['£6.99', 1, 1],
    ]);
  });

  it('pushes cells right past a rowspan from the row above, and honors colspan', () => {
    const placed = placeCells([
      [th('Day', { rowspan: 2 }), th('Times', { colspan: 2 })],
      [th('Open'), th('Close')],
    ]);
    expect(placed.map((p) => [p.cell.text, p.row, p.col])).toEqual([
      ['Day', 0, 0],
      ['Times', 0, 1],
      ['Open', 1, 1],
      ['Close', 1, 2],
    ]);
  });

  it('uses aria-colindex when the page sets it', () => {
    const placed = placeCells([[td('A', { colIndex: 3 }), td('B')]]);
    expect(placed.map((p) => p.col)).toEqual([2, 3]);
  });

  it('finds the data cells under a column header and after a row header', () => {
    const placed = placeCells([
      [th(''), th('Age'), th('Birthday')],
      [th('Jackie', { axis: 'row' }), td('5'), td('April 5')],
      [th('Beth', { axis: 'row' }), td('8'), td('January 14')],
    ]);
    const corner = placed[0]!;
    const age = placed[1]!;
    const jackie = placed[3]!;
    expect(assignedDataCells(placed, corner)).toEqual([]);
    expect(assignedDataCells(placed, age).map((p) => p.cell.text)).toEqual(['5', '8']);
    expect(assignedDataCells(placed, jackie).map((p) => p.cell.text)).toEqual(['5', 'April 5']);
  });

  it('counts a spanning data cell under every column it covers', () => {
    const placed = placeCells([[th('Projects'), th('Exams')], [td('15%', { colspan: 2 })]]);
    expect(assignedDataCells(placed, placed[1]!).map((p) => p.cell.text)).toEqual(['15%']);
  });

  it('finds the header cells that label a cell', () => {
    const rows = [
      [th('Report'), th('Download')],
      [th('Annual report', { axis: 'row' }), td('PDF')],
      [th('Roadmap', { axis: 'row' }), td('PDF')],
    ];
    expect(headerTextFor(rows, 1, 1)).toBe('Download Annual report');
    expect(headerTextFor(rows, 2, 1)).toBe('Download Roadmap');
    // A spanning column header labels every column under it.
    expect(
      headerTextFor([[th('Ulysses', { colspan: 3 })], [td('HTML'), td('EPUB'), td('Text')]], 1, 2),
    ).toBe('Ulysses');
    // A row "header" in a <td> labels nothing.
    expect(headerTextFor([[td('Ulysses'), td('Download')]], 0, 1)).toBe('');
    expect(headerTextFor(rows, 5, 0)).toBe('');
  });
});
