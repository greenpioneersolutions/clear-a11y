import {
  classifyColumnRevisit,
  describeOrderCause,
  detectColumnRevisits,
  detectFocusOrderBackward,
  focusOrderBackwardRule,
  isFieldColumnRevisit,
  isFloatedLinkSwap,
  isFormFieldRole,
  pickOrderCause,
  type OrderCauseHit,
  type SwapStop,
} from './focus-order-backward.js';

const box = (x: number, y: number, width = 300, height = 40, region = 'main') => ({
  rect: { x, y, width, height },
  region,
});

describe('keyboard/focus-order-backward', () => {
  it('has rule metadata', () => {
    expect(focusOrderBackwardRule.id).toBe('keyboard/focus-order-backward');
    expect(focusOrderBackwardRule.wcag).toEqual(['2.4.3']);
    expect(focusOrderBackwardRule.tier).toBe('likely');
  });

  it('detects the barrier: first name -> country (row 2) -> last name (back up to row 1)', () => {
    const stops = [
      box(8, 100), // first name, row 1 column 1
      box(8, 180, 640), // country, row 2 spanning both columns
      box(336, 100), // last name, row 1 column 2
      box(8, 260, 120), // submit, row 3
    ];
    expect(detectFocusOrderBackward(stops)).toEqual([2]);
  });

  it('does not flag the correct pattern', () => {
    const stops = [box(8, 100), box(336, 100), box(8, 180, 640), box(8, 260, 120)];
    expect(detectFocusOrderBackward(stops)).toEqual([]);
  });

  it('does not flag a two-column layout that wraps to the top of the next column', () => {
    const stops = [box(8, 100), box(8, 180), box(8, 260), box(336, 100), box(336, 180)];
    expect(detectFocusOrderBackward(stops)).toEqual([]);
  });

  it('does not flag Tab returning from a nested sub-panel to the next menu item', () => {
    const level = (item: string, pos: number, branch: number, list = 'ul.menu') => ({
      item,
      list,
      pos,
      branch,
    });
    const stops = [
      { ...box(8, 10, 100), nest: [level('li.overview', 0, 0)] },
      { ...box(8, 60, 120), nest: [level('li.current', 1, 1), level('li.a', 0, 0, 'ul.sub')] },
      { ...box(200, 60, 120), nest: [level('li.current', 1, 1), level('li.b', 1, 0, 'ul.sub')] },
      { ...box(220, 10, 100), nest: [level('li.news', 2, 0)] },
    ];
    expect(detectFocusOrderBackward(stops)).toEqual([]);
  });
});

describe('keyboard/focus-order-backward on right-to-left pages (#196)', () => {
  const rtl = (x: number, y: number, width = 120) => ({ ...box(x, y, width), rtl: true });

  it('reports a same-row move to the right on an RTL row', () => {
    // Back drawn on the left, Continue on the right; Tab goes Back then Continue.
    expect(detectFocusOrderBackward([rtl(100, 100), rtl(400, 100)])).toEqual([1]);
  });

  it('does not report the RTL reading order, right to left', () => {
    expect(detectFocusOrderBackward([rtl(400, 100), rtl(100, 100), rtl(400, 180)])).toEqual([]);
  });
});

describe('pickOrderCause / describeOrderCause (#196)', () => {
  const hit = (
    cause: OrderCauseHit['cause'],
    property: string,
    selector = '.row',
  ): OrderCauseHit => ({
    cause,
    selector,
    property,
  });

  it('picks the strongest explanation', () => {
    expect(
      pickOrderCause([
        hit('absolute-position', 'position: absolute'),
        hit('flex-reverse', 'flex-direction: row-reverse'),
        hit('float', 'float: right'),
      ])?.cause,
    ).toBe('flex-reverse');
    expect(
      pickOrderCause([hit('css-order', 'order: 2'), hit('positive-tabindex', 'tabindex="3"', '#a')])
        ?.cause,
    ).toBe('positive-tabindex');
    expect(pickOrderCause([hit('grid-placement', 'grid-area: 1 / 2 / auto / auto')])?.cause).toBe(
      'grid-placement',
    );
  });

  it('is null when nothing explains the jump', () => {
    expect(pickOrderCause([])).toBeNull();
  });

  it('names the element and the property', () => {
    expect(describeOrderCause(hit('flex-reverse', 'flex-direction: row-reverse', '.actions'))).toBe(
      '`.actions` has `flex-direction: row-reverse`, so its items are drawn in the opposite order to the HTML.',
    );
    expect(describeOrderCause(hit('positive-tabindex', 'tabindex="2"', '#password'))).toMatch(
      /`#password` has `tabindex="2"`/,
    );
  });
});

describe('column revisits: down a column, then back up to a row already started (#196, F85)', () => {
  // Title radios and Email in the left column, Name and Confirm email in the right one, as on the
  // W3C "Before and After" survey: Tab goes Title, Email, then back up to Name beside Title.
  const newsletter = [
    box(8, 100, 120), // title radio, row 1 left
    box(8, 180, 200), // email, row 2 left
    box(260, 100, 200), // name, row 1 right
    box(260, 180, 200), // confirm email, row 2 right
  ];

  it('finds the jump back up to the row and the stop that started it', () => {
    expect(detectColumnRevisits(newsletter)).toEqual([{ index: 2, rowStop: 0 }]);
    // It is not a backward jump: the jump lands entirely to the right.
    expect(detectFocusOrderBackward(newsletter)).toEqual([]);
  });

  it('finds the same shape in a two-column form; the page structure decides', () => {
    const twoColumn = [box(8, 100), box(8, 180), box(8, 260), box(336, 100), box(336, 180)];
    expect(detectColumnRevisits(twoColumn)).toEqual([{ index: 3, rowStop: 0 }]);
  });

  it('finds nothing in row order', () => {
    const rows = [box(8, 100, 120), box(260, 100, 200), box(8, 180, 200), box(260, 180, 200)];
    expect(detectColumnRevisits(rows)).toEqual([]);
  });

  it('asks about columns with nothing to set them apart, like two layout-table cells', () => {
    expect(classifyColumnRevisit({ sameColumn: true, grouped: false })).toBe('needs-review');
  });

  it('does not ask about grouped or titled columns (fieldsets, cards with headings)', () => {
    expect(classifyColumnRevisit({ sameColumn: true, grouped: true })).toBeNull();
  });

  it('does not ask when the row was started in another column', () => {
    expect(classifyColumnRevisit({ sameColumn: false, grouped: false })).toBeNull();
  });

  it('asks only about form fields: Title radio, Email, then back up to Name', () => {
    expect(isFieldColumnRevisit(['radio', 'textbox', 'textbox'])).toBe(true);
    expect(isFieldColumnRevisit(['combobox', 'checkbox', 'spinbutton'])).toBe(true);
  });

  it('does not ask about a column of links beside the headlines (W3C BAD before/home)', () => {
    // Tickets and Survey in the site links, then back up to the headline beside Tickets.
    expect(isFieldColumnRevisit(['link', 'link', 'link'])).toBe(false);
    expect(isFieldColumnRevisit(['textbox', 'textbox', 'link'])).toBe(false);
    expect(isFieldColumnRevisit(['textbox', 'button', 'textbox'])).toBe(false);
    expect(isFieldColumnRevisit([])).toBe(false);
  });

  it('knows the form field roles', () => {
    for (const role of ['textbox', 'searchbox', 'combobox', 'listbox', 'radio', 'checkbox']) {
      expect(isFormFieldRole(role)).toBe(true);
    }
    for (const role of ['link', 'button', 'tab', 'a', 'summary', '']) {
      expect(isFormFieldRole(role)).toBe(false);
    }
  });
});

describe('isFloatedLinkSwap: two independent links swapped by float (#196, GDS)', () => {
  // GDS "Content identified by location": "Taylor Swift" has float: right and comes first in the
  // HTML, "Ed Sheeran" has float: left, so Tab moves left along the row.
  const link = (name: string, x: number, role = 'link', y = 100): SwapStop => ({
    rect: { x, y, width: 90, height: 20 },
    region: 'main',
    role,
    name,
  });
  const taylor = link('Taylor Swift', 600);
  const ed = link('Ed Sheeran', 8);
  const float = (selector: string, value: string, onStop = true): OrderCauseHit => ({
    cause: 'float',
    selector,
    property: `float: ${value}`,
    ...(onStop ? { onStop } : {}),
  });
  const floats = [
    float('main > a:nth-of-type(1)', 'right'),
    float('main > a:nth-of-type(2)', 'left'),
  ];

  it('is a swap when both links carry their own float and nothing else explains the move', () => {
    expect(isFloatedLinkSwap(taylor, ed, floats)).toBe(true);
  });

  it('is not a swap when only one of the two links is floated (GDS focus order in wrong order)', () => {
    // GDS: "First" floats left, "Second" floats right, "Third" stays in normal flow, so Tab goes
    // from the far right back to the left edge: a real backward jump.
    expect(isFloatedLinkSwap(taylor, ed, [float('main > a:nth-of-type(1)', 'right')])).toBe(false);
    // Two hits on the same link still leave the other one unfloated.
    expect(
      isFloatedLinkSwap(taylor, ed, [
        float('main > a:nth-of-type(1)', 'right'),
        float('main > a:nth-of-type(1)', 'inline-end'),
      ]),
    ).toBe(false);
  });

  it('is not a swap when no cause was found', () => {
    expect(isFloatedLinkSwap(taylor, ed, [])).toBe(false);
  });

  it('is not a swap when a stronger cause or a floated container is involved', () => {
    const order: OrderCauseHit = { cause: 'css-order', selector: '#a', property: 'order: 2' };
    expect(isFloatedLinkSwap(taylor, ed, [...floats, order])).toBe(false);
    const column = float('.sidebar', 'right', false);
    expect(isFloatedLinkSwap(taylor, ed, [column])).toBe(false);
  });

  it('is not a swap when either stop is not a link', () => {
    expect(isFloatedLinkSwap(link('Taylor Swift', 600, 'button'), ed, floats)).toBe(false);
    expect(isFloatedLinkSwap(taylor, link('Email', 8, 'textbox'), floats)).toBe(false);
  });

  it('is not a swap when the move goes up a row', () => {
    expect(isFloatedLinkSwap(link('Taylor Swift', 600, 'link', 300), ed, floats)).toBe(false);
  });

  it('is not a swap of links named as steps in a sequence', () => {
    expect(isFloatedLinkSwap(link('Next page', 600), link('Previous page', 8), floats)).toBe(false);
    expect(isFloatedLinkSwap(link('Older posts', 600), link('Newer posts', 8), floats)).toBe(false);
    expect(isFloatedLinkSwap(link('Continue', 600), link('Back', 8), floats)).toBe(false);
  });

  it('reads a long adversarial name in linear time', () => {
    const long = `${'a '.repeat(50_000)}!`;
    const started = Date.now();
    expect(isFloatedLinkSwap(link(long, 600), link(long, 8), floats)).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
