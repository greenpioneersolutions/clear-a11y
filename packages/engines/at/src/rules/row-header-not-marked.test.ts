import {
  detectUnmarkedRowHeaders,
  rowHeaderNotMarkedRule,
  type RowCellLook,
  type UnmarkedRowHeaderInput,
} from './row-header-not-marked.js';

const WHITE = 'rgba(0, 0, 0, 0)';
const GREY = 'rgb(240, 240, 240)';
const cell = (text: string, o: Partial<RowCellLook> = {}): RowCellLook => ({
  text,
  weight: 400,
  background: WHITE,
  header: false,
  ...o,
});
const headerRow = (...texts: string[]) => texts.map((t) => cell(t, { header: true }));
const row = (first: RowCellLook, ...rest: string[]) => [first, ...rest.map((t) => cell(t))];
const bold = (t: string) => cell(t, { weight: 700 });
const input = (o: Partial<UnmarkedRowHeaderInput> = {}): UnmarkedRowHeaderInput => ({
  hasHeaders: true,
  rows: [
    headerRow('Ticket', 'Peak', 'Off-peak'),
    row(bold('Adult'), '£5.20', '£4.10'),
    row(bold('Child'), '£2.60', '£2.05'),
    row(bold('Family'), '£14.00', '£11.00'),
  ],
  ...o,
});

describe('at/row-header-not-marked', () => {
  it('has rule metadata', () => {
    expect(rowHeaderNotMarkedRule.id).toBe('at/row-header-not-marked');
    expect(rowHeaderNotMarkedRule.wcag).toEqual(['1.3.1']);
    expect(rowHeaderNotMarkedRule.tier).toBe('likely');
  });

  it('finds a bold first column of data cells under column headers', () => {
    expect(detectUnmarkedRowHeaders(input())).toBe('bold');
  });

  it('finds a first column with a background no other cell has', () => {
    const shaded = (t: string) => cell(t, { background: GREY });
    expect(
      detectUnmarkedRowHeaders(
        input({
          rows: [
            headerRow('Ticket', 'Peak', 'Off-peak'),
            row(shaded('Adult'), '£5.20', '£4.10'),
            row(shaded('Child'), '£2.60', '£2.05'),
          ],
        }),
      ),
    ).toBe('background');
  });

  it('skips the first row of a table with no header cells, and rows that look all alike', () => {
    expect(
      detectUnmarkedRowHeaders({
        hasHeaders: false,
        rows: [
          [bold('Ticket'), bold('Peak'), bold('Off-peak')],
          row(bold('Adult'), '£5.20', '£4.10'),
          row(bold('Child'), '£2.60', '£2.05'),
          [bold('Total'), bold('£7.80'), bold('£6.15')],
        ],
      }),
    ).toBe('bold');
  });

  it('leaves real row headers alone', () => {
    const rowHeader = (t: string) => cell(t, { header: true, weight: 700 });
    expect(
      detectUnmarkedRowHeaders(
        input({
          rows: [
            headerRow('Ticket', 'Peak', 'Off-peak'),
            row(rowHeader('Adult'), '£5.20', '£4.10'),
            row(rowHeader('Child'), '£2.60', '£2.05'),
          ],
        }),
      ),
    ).toBeNull();
  });

  it('leaves a first column that looks like the rest alone', () => {
    expect(
      detectUnmarkedRowHeaders(
        input({
          rows: [
            headerRow('Ticket', 'Peak', 'Off-peak'),
            row(cell('Adult'), '£5.20', '£4.10'),
            row(cell('Child'), '£2.60', '£2.05'),
          ],
        }),
      ),
    ).toBeNull();
  });

  it('leaves striped rows alone', () => {
    const grey = (texts: string[]) => texts.map((t) => cell(t, { background: GREY }));
    expect(
      detectUnmarkedRowHeaders(
        input({
          rows: [
            headerRow('Ticket', 'Peak', 'Off-peak'),
            row(cell('Adult'), '£5.20', '£4.10'),
            grey(['Child', '£2.60', '£2.05']),
            row(cell('Senior'), '£4.00', '£3.20'),
            grey(['Family', '£14.00', '£11.00']),
          ],
        }),
      ),
    ).toBeNull();
  });

  it('leaves two-column label and value tables alone', () => {
    expect(
      detectUnmarkedRowHeaders({
        hasHeaders: false,
        rows: [
          [bold('Monday to Friday'), cell('6:30 to 22:00')],
          [bold('Saturday and Sunday'), cell('8:00 to 18:00')],
          [bold('Bank holidays'), cell('8:00 to 16:00')],
        ],
      }),
    ).toBeNull();
  });

  it('needs two rows and short text in every first cell', () => {
    expect(
      detectUnmarkedRowHeaders(
        input({ rows: [headerRow('Ticket', 'Peak', 'Off-peak'), row(bold('Adult'), '£5', '£4')] }),
      ),
    ).toBeNull();
    expect(
      detectUnmarkedRowHeaders(
        input({
          rows: [
            headerRow('Ticket', 'Peak', 'Off-peak'),
            row(bold('Adult'), '£5.20', '£4.10'),
            row(bold('x'.repeat(61)), '£2.60', '£2.05'),
          ],
        }),
      ),
    ).toBeNull();
    expect(
      detectUnmarkedRowHeaders(
        input({
          rows: [
            headerRow('Ticket', 'Peak', 'Off-peak'),
            row(bold('Adult'), '£5.20', '£4.10'),
            row(cell(''), '£2.60', '£2.05'),
          ],
        }),
      ),
    ).toBeNull();
  });
});
