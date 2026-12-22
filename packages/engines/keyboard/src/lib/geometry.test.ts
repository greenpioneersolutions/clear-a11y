import {
  columnRevisitStart,
  isBackwardJump,
  isColumnWrap,
  isReturnFromNested,
  readingOrder,
  rowOf,
  sameRow,
  type NestLevel,
  type StopGeometry,
} from './geometry.js';

const r = (x: number, y: number, width = 100, height = 40) => ({ x, y, width, height });
const stop = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
  rect: r(x, y),
  ...extra,
});

describe('sameRow / rowOf / readingOrder', () => {
  it('groups boxes whose centers are within half the smaller height', () => {
    expect(sameRow(r(0, 100), r(200, 110))).toBe(true);
    expect(sameRow(r(0, 100), r(200, 130))).toBe(false);
    expect(rowOf([r(0, 100), r(200, 105), r(0, 200)])).toEqual([0, 0, 1]);
  });

  it('orders rows top to bottom, then by reading direction', () => {
    const rects = [r(200, 100), r(0, 200), r(0, 102)];
    expect(readingOrder(rects)).toEqual([2, 0, 1]);
    expect(readingOrder(rects, true)).toEqual([0, 2, 1]);
  });
});

describe('isBackwardJump', () => {
  it('flags moving left on the same row (LTR)', () => {
    expect(isBackwardJump(stop(300, 100), stop(0, 100))).toBe(true);
    expect(isBackwardJump(stop(0, 100), stop(300, 100))).toBe(false);
  });

  it('ignores small horizontal wobble', () => {
    expect(isBackwardJump(stop(10, 100), stop(5, 100))).toBe(false);
  });

  it('flags moving up a row', () => {
    expect(isBackwardJump(stop(0, 200, { rect: r(0, 200, 640) }), stop(336, 100))).toBe(true);
    expect(isBackwardJump(stop(0, 100), stop(0, 200))).toBe(false);
  });

  it('allows the wrap to the top of the next column', () => {
    expect(isBackwardJump(stop(0, 300), stop(336, 100))).toBe(false);
  });

  it('mirrors the same-row check and the column wrap for RTL (#196)', () => {
    // Right to left: moving left is forward, moving right is backward.
    expect(isBackwardJump(stop(300, 100), stop(0, 100), { rtl: true })).toBe(false);
    expect(isBackwardJump(stop(0, 100), stop(300, 100), { rtl: true })).toBe(true);
    expect(isBackwardJump(stop(336, 300), stop(0, 100), { rtl: true })).toBe(false);
    expect(isBackwardJump(stop(0, 300), stop(336, 100), { rtl: true })).toBe(true);
  });

  it('compares right edges on an RTL row and ignores small wobble', () => {
    // Same right edge, different widths: not a move against the reading direction.
    const wide = { rect: r(100, 100, 200) };
    const narrow = { rect: r(250, 100, 50) };
    expect(isBackwardJump(wide, narrow, { rtl: true })).toBe(false);
    expect(isBackwardJump(stop(100, 100), stop(105, 100), { rtl: true })).toBe(false);
  });

  it('reads each stop in its own direction', () => {
    expect(isBackwardJump(stop(0, 100, { rtl: true }), stop(300, 100, { rtl: true }))).toBe(true);
    expect(isBackwardJump(stop(300, 100, { rtl: true }), stop(0, 100, { rtl: true }))).toBe(false);
    // A stop's own direction wins over the option.
    expect(
      isBackwardJump(stop(300, 100, { rtl: false }), stop(0, 100, { rtl: false }), { rtl: true }),
    ).toBe(true);
  });

  it('leaves same-row order between stops of different directions alone', () => {
    expect(isBackwardJump(stop(0, 100, { rtl: true }), stop(300, 100, { rtl: false }))).toBe(false);
    expect(isBackwardJump(stop(300, 100, { rtl: false }), stop(0, 100, { rtl: true }))).toBe(false);
  });

  it('ignores jumps between regions, fixed bars and invisible stops', () => {
    expect(isBackwardJump(stop(0, 300, { region: 'main' }), stop(0, 10, { region: 'nav' }))).toBe(
      false,
    );
    expect(isBackwardJump(stop(0, 300), stop(0, 10, { fixed: true }))).toBe(false);
    expect(isBackwardJump(stop(0, 300), stop(0, 10, { visible: false }))).toBe(false);
    expect(isBackwardJump(stop(0, 300), { rect: r(0, 10, 0, 0) })).toBe(false);
  });
});

describe('isReturnFromNested', () => {
  // A header menu: Overview, Home (current, holds a sub-panel drawn below the row), News.
  const menu = 'ul.menu';
  const level = (item: string, pos: number, branch: number, list = menu): NestLevel => ({
    item,
    list,
    pos,
    branch,
  });
  const at = (x: number, y: number, nest: NestLevel[]): StopGeometry => ({
    rect: r(x, y),
    nest,
  });
  const overview = at(0, 10, [level('li.overview', 0, 0)]);
  const panelA = at(0, 60, [level('li.current', 1, 1), level('li.a', 0, 0, 'ul.panel')]);
  const panelB = at(200, 60, [level('li.current', 1, 1), level('li.b', 1, 0, 'ul.panel')]);
  const news = at(220, 10, [level('li.news', 2, 0)]);

  it('treats Tab leaving a sub-panel for the next menu item as structure (W3C BAD header)', () => {
    const stops = [overview, panelA, panelB, news];
    expect(isBackwardJump(panelB, news)).toBe(true);
    expect(isReturnFromNested(stops, 3)).toBe(true);
  });

  it('uses the open item own link as the reference when it has one', () => {
    const products = at(100, 10, [level('li.current', 1, 0)]);
    const stops = [overview, products, panelA, panelB, news];
    expect(isReturnFromNested(stops, 4)).toBe(true);
  });

  it('still reports a next item that CSS draws before the open item', () => {
    // CSS `order` puts News left of Products on the menu row.
    const products = at(220, 10, [level('li.current', 1, 0)]);
    const newsLeft = at(100, 10, [level('li.news', 2, 0)]);
    const stops = [overview, products, panelA, panelB, newsLeft];
    expect(isReturnFromNested(stops, 4)).toBe(false);
  });

  it('still reports a jump back to an earlier sibling', () => {
    const stops = [overview, panelA, panelB, overview];
    expect(isReturnFromNested(stops, 3)).toBe(false);
  });

  it('needs the previous stop to be inside nested content, not the item itself', () => {
    const item = at(0, 60, [level('li.current', 1, -1)]);
    expect(isReturnFromNested([overview, item, news], 2)).toBe(false);
  });

  it('needs both stops in the same list', () => {
    const other = at(220, 10, [level('li.x', 5, 0, 'ul.other')]);
    expect(isReturnFromNested([overview, panelA, panelB, other], 3)).toBe(false);
    expect(isReturnFromNested([panelB, { rect: r(220, 10) }], 1)).toBe(false);
  });

  it('needs somewhere to compare with', () => {
    expect(isReturnFromNested([panelA, panelB, news], 2)).toBe(false);
  });
});

describe('isColumnWrap / columnRevisitStart (#196)', () => {
  // The W3C "Before and After" survey's newsletter table, as Chromium draws it at 1280 px:
  // Mr./Mrs. radios and eMail stacked in the left cell, Name and Retype eMail in the right one.
  const title = { rect: r(502, 775, 13, 13) };
  const email = { rect: r(448, 809, 153, 21) };
  const name = { rect: r(610, 771, 223, 21) };
  const retype = { rect: r(666, 809, 153, 21) };
  const city = { rect: r(446, 668, 341, 19) };

  it('sees the move from eMail up to Name as a column wrap, not a backward jump', () => {
    expect(isColumnWrap(email, name)).toBe(true);
    expect(isBackwardJump(email, name)).toBe(false);
    expect(isColumnWrap(title, email)).toBe(false); // moved down
    expect(isColumnWrap(name, retype)).toBe(false);
  });

  it('finds the stop that started the row the wrap goes back to', () => {
    expect(columnRevisitStart([city, title, email, name, retype], 3)).toBe(1);
  });

  it('finds no revisit when focus came to the column from above the row', () => {
    // A two-column form whose right column starts below the left column's first field.
    const stops = [stop(8, 100), stop(8, 180), stop(336, 140)];
    expect(columnRevisitStart(stops, 2)).toBeNull();
  });

  it('finds no revisit for a plain jump up that is not a column wrap', () => {
    expect(columnRevisitStart([stop(8, 100), stop(8, 180), stop(40, 100)], 2)).toBeNull();
  });

  it('needs the earlier stop on the row to lie before the wrap in the reading direction', () => {
    expect(columnRevisitStart([stop(500, 100), stop(8, 180), stop(300, 100)], 2)).toBeNull();
  });

  it('stops looking at another layout region', () => {
    const stops = [
      { ...title, region: 'nav' },
      { ...email, region: 'main' },
      { ...name, region: 'main' },
    ];
    expect(columnRevisitStart(stops, 2)).toBeNull();
  });

  it('mirrors the check on right-to-left rows', () => {
    const rtl = (x: number, y: number, width = 100) => ({ rect: r(x, y, width, 21), rtl: true });
    // Right column first: title (row 1, right), email (row 2, right), then name (row 1, left).
    const stops = [rtl(700, 771, 60), rtl(650, 809, 150), rtl(300, 771, 200)];
    expect(isColumnWrap(stops[1] as StopGeometry, stops[2] as StopGeometry)).toBe(true);
    expect(columnRevisitStart(stops, 2)).toBe(0);
  });
});
