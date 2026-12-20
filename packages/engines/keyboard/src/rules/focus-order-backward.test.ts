import {
  describeOrderCause,
  detectFocusOrderBackward,
  focusOrderBackwardRule,
  pickOrderCause,
  type OrderCauseHit,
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
