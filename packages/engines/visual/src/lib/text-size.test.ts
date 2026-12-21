import {
  effectiveGrowth,
  median,
  pageTextGrowth,
  scaledLineHeight,
  type FontMeasure,
} from './text-size.js';

const f = (id: number, fontSize: number, control?: true): FontMeasure => ({
  id,
  selector: `#e${id}`,
  fontSize,
  ...(control ? { control } : {}),
});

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

  it('takes the median growth of the page text, leaving form controls out', () => {
    const before = [f(1, 16), f(2, 20), f(3, 12), f(4, 13.33, true)];
    const after = [f(1, 32), f(2, 40), f(3, 12), f(4, 13.33, true)];
    expect(pageTextGrowth(before, after)).toBe(2);
  });

  it('gives no growth when nothing was measured both times', () => {
    expect(pageTextGrowth([f(1, 16)], [f(2, 32)])).toBeUndefined();
    expect(pageTextGrowth([f(1, 16, true)], [f(1, 32, true)])).toBeUndefined();
  });

  it('sees a page whose text is all in px as not growing', () => {
    expect(pageTextGrowth([f(1, 16), f(2, 24)], [f(1, 16), f(2, 24)])).toBe(1);
  });

  describe('scaledLineHeight (forced font sizes, #198)', () => {
    it('scales a line height in px with the font', () => {
      // `font: 12px/12px`: 24px letters get 24px lines, as zoom or Firefox's text zoom gives them.
      expect(scaledLineHeight('12px', 2)).toBe(24);
      expect(scaledLineHeight('22.5px', 2)).toBe(45);
    });

    it('leaves a line height that follows the font alone', () => {
      expect(scaledLineHeight('normal', 2)).toBeUndefined();
      expect(scaledLineHeight('1.5', 2)).toBeUndefined();
    });

    it('ignores values that are not a positive length', () => {
      expect(scaledLineHeight('0px', 2)).toBeUndefined();
      expect(scaledLineHeight('px', 2)).toBeUndefined();
      expect(scaledLineHeight('calc(1px)px', 2)).toBeUndefined();
      expect(scaledLineHeight(`${'9'.repeat(5000)}px`, 2)).toBeUndefined();
    });
  });
});
