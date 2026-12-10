import { pageOf, paginate } from './paging.js';

const list = Array.from({ length: 45 }, (_, i) => i + 1);

describe('paginate', () => {
  it('slices a page and reports its range', () => {
    expect(paginate(list, 1, 20)).toEqual({
      items: list.slice(0, 20),
      page: 1,
      pageCount: 3,
      start: 1,
      end: 20,
      total: 45,
    });
    expect(paginate(list, 3, 20)).toMatchObject({
      items: [41, 42, 43, 44, 45],
      start: 41,
      end: 45,
    });
  });

  it('clamps the page into range', () => {
    expect(paginate(list, 99, 20).page).toBe(3);
    expect(paginate(list, 0, 20).page).toBe(1);
    expect(paginate(list, Number.NaN, 20).page).toBe(1);
  });

  it('handles an empty list', () => {
    expect(paginate([], 1, 20)).toEqual({
      items: [],
      page: 1,
      pageCount: 1,
      start: 0,
      end: 0,
      total: 0,
    });
  });
});

describe('pageOf', () => {
  it('maps a 0-based index to a 1-based page', () => {
    expect([pageOf(0, 20), pageOf(19, 20), pageOf(20, 20)]).toEqual([1, 1, 2]);
  });
});
