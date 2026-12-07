import { crawlReachedLimit, forEachWithinBudget } from './runtime-budget.js';

describe('forEachWithinBudget', () => {
  it('runs every item when time is left', async () => {
    const seen: number[] = [];
    const out = await forEachWithinBudget(
      [1, 2, 3],
      100,
      async (n) => void seen.push(n),
      () => 50,
    );
    expect(seen).toEqual([1, 2, 3]);
    expect(out).toEqual({ done: 3, exhausted: false });
  });

  it('stops before the next item once the deadline has passed, and says so', async () => {
    let clock = 0;
    const seen: string[] = [];
    const out = await forEachWithinBudget(
      ['a', 'b', 'c', 'd'],
      100,
      async (s) => {
        seen.push(s);
        clock += 60;
      },
      () => clock,
    );
    // a at 0, b at 60, then 120 > 100: c and d are left.
    expect(seen).toEqual(['a', 'b']);
    expect(out).toEqual({ done: 2, exhausted: true });
  });

  it('is not exhausted when the deadline passes during the last item', async () => {
    let clock = 0;
    const out = await forEachWithinBudget(
      ['a'],
      10,
      async () => {
        clock = 1000;
      },
      () => clock,
    );
    expect(out).toEqual({ done: 1, exhausted: false });
  });

  it('runs nothing past the deadline', async () => {
    const out = await forEachWithinBudget(
      [1],
      0,
      async () => undefined,
      () => 1,
    );
    expect(out).toEqual({ done: 0, exhausted: true });
  });
});

describe('crawlReachedLimit', () => {
  it('is true when the crawl found as many pages as its limit', () => {
    expect(crawlReachedLimit(20, 20)).toBe(true);
    expect(crawlReachedLimit(19, 20)).toBe(false);
    expect(crawlReachedLimit(0, 1)).toBe(false);
  });
});
