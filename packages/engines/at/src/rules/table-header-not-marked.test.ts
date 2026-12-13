import {
  detectUnmarkedHeaderRow,
  tableHeaderNotMarkedRule,
  type CellLook,
  type UnmarkedHeaderRowInput,
} from './table-header-not-marked.js';

const WHITE = 'rgba(0, 0, 0, 0)';
const GREY = 'rgb(240, 240, 240)';
const cell = (text: string, weight = 400, background = WHITE): CellLook => ({
  text,
  weight,
  background,
});
const row = (texts: string[], weight = 400, background = WHITE) =>
  texts.map((t) => cell(t, weight, background));
const input = (o: Partial<UnmarkedHeaderRowInput> = {}): UnmarkedHeaderRowInput => ({
  hasHeaders: false,
  firstRowInThead: false,
  first: row(['Option', 'Delivery time', 'Price'], 700),
  body: [...row(['Standard', '3 to 5 days', '£3.95']), ...row(['Express', 'Next day', '£6.95'])],
  bodyRows: 2,
  ...o,
});

describe('at/table-header-not-marked', () => {
  it('has rule metadata', () => {
    expect(tableHeaderNotMarkedRule.id).toBe('at/table-header-not-marked');
    expect(tableHeaderNotMarkedRule.wcag).toEqual(['1.3.1']);
    expect(tableHeaderNotMarkedRule.tier).toBe('likely');
  });

  it('finds a bold first row of data cells', () => {
    expect(detectUnmarkedHeaderRow(input())).toBe('bold');
  });

  it('finds a first row in <thead> made of data cells, styled or not', () => {
    expect(
      detectUnmarkedHeaderRow(input({ firstRowInThead: true, first: row(['Name', 'Age']) })),
    ).toBe('thead');
  });

  it('finds a first row with a background no other row has', () => {
    expect(detectUnmarkedHeaderRow(input({ first: row(['Option', 'Price'], 400, GREY) }))).toBe(
      'background',
    );
  });

  it('leaves striped rows alone', () => {
    const body = [...row(['Standard', '£3.95']), ...row(['Express', '£6.95'], 400, GREY)];
    expect(
      detectUnmarkedHeaderRow(input({ first: row(['Option', 'Price'], 400, GREY), body })),
    ).toBe(null);
  });

  it('leaves a two-row table alone when only the background differs', () => {
    expect(
      detectUnmarkedHeaderRow(
        input({
          first: row(['Option', 'Price'], 400, GREY),
          body: row(['Standard', '£3.95']),
          bodyRows: 1,
        }),
      ),
    ).toBeNull();
  });

  it('accepts a blank top-left corner cell', () => {
    expect(detectUnmarkedHeaderRow(input({ first: row(['', 'Morning', 'Afternoon'], 700) }))).toBe(
      'bold',
    );
  });

  it('leaves tables with header cells alone', () => {
    expect(detectUnmarkedHeaderRow(input({ hasHeaders: true }))).toBeNull();
  });

  it('leaves a first row that looks like the rest alone', () => {
    expect(detectUnmarkedHeaderRow(input({ first: row(['Option', 'Price']) }))).toBeNull();
    const boldBody = [...row(['Standard', '£3.95'], 700), ...row(['Express', '£6.95'], 700)];
    expect(detectUnmarkedHeaderRow(input({ body: boldBody }))).toBeNull();
  });

  it('needs two columns, rows below, and short header text', () => {
    expect(detectUnmarkedHeaderRow(input({ first: row(['Option'], 700) }))).toBeNull();
    expect(detectUnmarkedHeaderRow(input({ body: [] }))).toBeNull();
    expect(
      detectUnmarkedHeaderRow(input({ first: row(['Option', 'x'.repeat(61)], 700) })),
    ).toBeNull();
    expect(detectUnmarkedHeaderRow(input({ first: row(['Option', '', ''], 700) }))).toBeNull();
  });
});
