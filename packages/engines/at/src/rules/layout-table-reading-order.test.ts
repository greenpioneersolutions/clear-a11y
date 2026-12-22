import {
  FIELD_MARK,
  findLinearizationBreak,
  layoutTableReadingOrderRule,
  linearizationMessage,
  type LayoutCell,
} from './layout-table-reading-order.js';

const c = (text: string, colspan = 1, rowspan = 1): LayoutCell => ({ text, colspan, rowspan });
/** A cell with `fields` text fields that have no name, after its text. */
const f = (text: string, fields = 1): LayoutCell => ({ ...c(text), fields });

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

  describe('a sentence ending in a colon, cut off from the row below (W3C BAD tickets)', () => {
    const lead = 'These special deals can only be purchased by calling the ticket hotline:';
    it('finds the lead-in when the cell beside it is read before the row that spans under both', () => {
      const found = findLinearizationBreak([
        [c(lead), c('concert dates Les Garçons 12/2/06 The Obelisks 24/3/06')],
        [c('Buy tickets by phoning the music line, get your tickets now!:', 2)],
      ]);
      expect(found).toMatchObject({
        kind: 'lead-in',
        from: lead,
        between: 'concert dates Les Garçons 12/2/06 The Obelisks 24/3/06',
        to: 'Buy tickets by phoning the music line, get your tickets now!:',
      });
      expect(found?.linear).toHaveLength(3);
      expect(linearizationMessage(found!)).toContain('from the cell beside it in between');
    });

    it('leaves labels and values, short labels and text that was cut short alone', () => {
      // A label column: the row below is the next label, under the label only.
      expect(
        findLinearizationBreak([
          [c('Please tell us the name of your company:'), c('Acme Ltd')],
          [c('Please tell us your role in the company:'), c('Buyer')],
        ]),
      ).toBeNull();
      // Short labels are form labels, not sentences leading into something.
      expect(
        findLinearizationBreak([[c('Call us on:'), c('Opening times')], [c('01632 960 000', 2)]]),
      ).toBeNull();
      // The text was cut where the page read stopped, so the colon is not its end.
      expect(
        findLinearizationBreak([
          [{ ...c(lead), truncated: true }, c('concert dates')],
          [c('Box office 01632 960 123', 2)],
        ]),
      ).toBeNull();
      // What the colon introduces is the next cell read.
      expect(
        findLinearizationBreak([[c(lead)], [c('Box office 01632 960 123')], [c('Concert dates')]]),
      ).toBeNull();
    });
  });

  describe('a field read before the text under it that names it (W3C BAD survey)', () => {
    it('finds a field whose name is in the row below, with the cell beside it read in between', () => {
      const found = findLinearizationBreak([
        [f('Name: Mr. Mrs.'), c(''), f('', 2)],
        [c('eMail Address'), c(''), c('Retype eMail')],
      ]);
      expect(found).toMatchObject({
        kind: 'field',
        from: `Name: Mr. Mrs. ${FIELD_MARK}`,
        between: `${FIELD_MARK} ${FIELD_MARK}`,
        to: 'eMail Address',
        linear: [
          `Name: Mr. Mrs. ${FIELD_MARK}`,
          `${FIELD_MARK} ${FIELD_MARK}`,
          'eMail Address',
          'Retype eMail',
        ],
      });
      expect(linearizationMessage(found!)).toContain('and only then "eMail Address"');
    });

    it('finds two fields side by side with their names in the row below', () => {
      expect(
        findLinearizationBreak([
          [f(''), f('')],
          [c('Adults'), c('Children')],
        ])?.kind,
      ).toBe('field');
    });

    it('keeps boxes item for item with the reading that includes fields', () => {
      const at = (cell: LayoutCell, x: number, y: number): LayoutCell => ({
        ...cell,
        rect: { x, y, width: 100, height: 40 },
      });
      const found = findLinearizationBreak([
        [at(f(''), 0, 0), at(f(''), 100, 0)],
        [at(c('Adults'), 0, 40), at(c('Children'), 100, 40)],
      ]);
      expect(found?.boxes?.map((b) => [b.x, b.y])).toEqual([
        [0, 0],
        [100, 0],
        [0, 40],
        [100, 40],
      ]);
    });

    it('leaves named fields, labels above, labels in the same cell and helper sentences alone', () => {
      // Fields with a name (a <label>, aria-label, title or placeholder) are not counted.
      expect(
        findLinearizationBreak([[c('Adults'), c('Children')], [c('Under fives go free.', 2)]]),
      ).toBeNull();
      // The label is above the field.
      expect(
        findLinearizationBreak([
          [c('Adults'), c('Children')],
          [f(''), f('')],
          [c('Ages'), c('Seats')],
        ]),
      ).toBeNull();
      // The cell labels its own field ("Email:" then the field).
      expect(
        findLinearizationBreak([
          [f('Email:'), f('Phone:')],
          [c('Work'), c('Mobile')],
        ]),
      ).toBeNull();
      // The text below is a sentence, not a label.
      expect(
        findLinearizationBreak([
          [f(''), f('')],
          [c('We never share your details.'), c('Optional.')],
        ]),
      ).toBeNull();
      // One field per row: the text under it is read right after it.
      expect(findLinearizationBreak([[f('')], [c('Adults')], [f('')], [c('Children')]])).toBeNull();
    });
  });

  it('stays fast on long cell text', () => {
    const long = `${'word '.repeat(5000)}:`;
    const start = Date.now();
    findLinearizationBreak([[c(long), c(long)], [c(long, 2)]]);
    expect(Date.now() - start).toBeLessThan(500);
  });
});
