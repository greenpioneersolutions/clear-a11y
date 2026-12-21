import {
  findLinearizationBreak,
  layoutTableReadingOrderRule,
  type LayoutCell,
} from './layout-table-reading-order.js';

const c = (text: string, colspan = 1, rowspan = 1): LayoutCell => ({ text, colspan, rowspan });

describe('at/layout-table-reading-order', () => {
  it('has rule metadata', () => {
    expect(layoutTableReadingOrderRule.id).toBe('at/layout-table-reading-order');
    expect(layoutTableReadingOrderRule.wcag).toEqual(['1.3.2']);
    expect(layoutTableReadingOrderRule.tier).toBe('needs-review');
  });

  it('finds a sentence that goes on in the cell below, with another cell read in between', () => {
    const found = findLinearizationBreak([
      [c('Our new bus timetable starts on 1 March and'), c('Fares from 1 March')],
      [c('runs every ten minutes during the day.'), c('Adults £2, children £1.')],
    ]);
    expect(found).toEqual({
      kind: 'sentence',
      linear: [
        'Our new bus timetable starts on 1 March and',
        'Fares from 1 March',
        'runs every ten minutes during the day.',
        'Adults £2, children £1.',
      ],
      from: 'Our new bus timetable starts on 1 March and',
      between: 'Fares from 1 March',
      to: 'runs every ten minutes during the day.',
    });
  });

  it('finds numbered steps that run down the columns (F49)', () => {
    const found = findLinearizationBreak([
      [c('1. Fill the kettle'), c('4. Pour the water')],
      [c('2. Boil the water'), c('5. Wait three minutes')],
      [c('3. Put the tea in the pot'), c('6. Pour the tea')],
    ]);
    expect(found?.kind).toBe('steps');
    expect(found?.linear.slice(0, 3)).toEqual([
      '1. Fill the kettle',
      '4. Pour the water',
      '2. Boil the water',
    ]);
    expect(found?.columnOrder?.[1]).toBe('2. Boil the water');
  });

  it('places spanned cells on the grid before reading down a column', () => {
    // The first cell spans two rows; the sentence goes on in the third row of its column.
    expect(
      findLinearizationBreak([
        [c('Opening times for the summer are', 1, 2), c('Shop')],
        [c('Café')],
        [c('longer on Fridays and Saturdays.'), c('Garden')],
      ])?.kind,
    ).toBe('sentence');
  });

  it('accepts tables that read well row by row', () => {
    // Each sentence ends in its own cell.
    expect(
      findLinearizationBreak([
        [c('Our new bus timetable starts on 1 March.'), c('Fares from 1 March')],
        [c('Buses run every ten minutes.'), c('Adults £2, children £1.')],
      ]),
    ).toBeNull();
    // The sentence goes on in the very next cell read.
    expect(
      findLinearizationBreak([
        [c('Our new bus timetable starts on 1 March and')],
        [c('runs every ten minutes during the day.')],
        [c('Fares are unchanged.')],
      ]),
    ).toBeNull();
    // Steps in order across the rows.
    expect(
      findLinearizationBreak([
        [c('1. Fill the kettle'), c('2. Boil the water')],
        [c('3. Pour the water'), c('4. Wait')],
      ]),
    ).toBeNull();
    // Labels and values: no sentences, no numbers.
    expect(
      findLinearizationBreak([
        [c('Name'), c('Jane Doe')],
        [c('email'), c('jane@example.com')],
      ]),
    ).toBeNull();
    expect(findLinearizationBreak([])).toBeNull();
  });

  it("returns each cell's box in row-by-row order, for the numbers drawn on the crop (#199)", () => {
    const at = (text: string, x: number, y: number): LayoutCell => ({
      ...c(text),
      rect: { x, y, width: 100, height: 40 },
    });
    const found = findLinearizationBreak([
      [at('1. Fill the kettle', 0, 0), at('3. Pour the water', 100, 0)],
      [at('2. Boil the water', 0, 40), at('4. Wait three minutes', 100, 40)],
      [at('', 0, 80), at('5. Pour the tea', 100, 80)],
    ]);
    expect(found?.kind).toBe('steps');
    // The empty cell isn't read, so it has no box either.
    expect(found?.boxes?.map((b) => [b.x, b.y])).toEqual([
      [0, 0],
      [100, 0],
      [0, 40],
      [100, 40],
      [100, 80],
    ]);
    // Without a box for every cell, there are none.
    const partly = findLinearizationBreak([
      [at('1. Fill the kettle', 0, 0), c('3. Pour the water')],
      [at('2. Boil the water', 0, 40), c('4. Wait three minutes')],
    ]);
    expect(partly?.kind).toBe('steps');
    expect(partly?.boxes).toBeUndefined();
  });
});
