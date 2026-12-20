import { effectiveGrowth, median } from './text-size.js';

describe('text size helpers', () => {
  it('measures on-screen growth with the zoom scale', () => {
    expect(effectiveGrowth(16, 16, 2)).toBe(2);
    expect(effectiveGrowth(25.6, 12.8, 2)).toBe(1);
    expect(effectiveGrowth(16, 32, 1)).toBe(2);
    expect(effectiveGrowth(0, 16, 2)).toBe(0);
  });

  it('takes the median', () => {
    expect(median([])).toBeUndefined();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});
