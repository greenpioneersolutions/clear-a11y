import { contrastRatio, relativeLuminance } from './color-contrast.js';
import { parseColor } from './color-family.js';

const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance(BLACK)).toBe(0);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 10);
  });

  it('weights green most and blue least', () => {
    expect(relativeLuminance({ r: 255, g: 0, b: 0 })).toBeCloseTo(0.2126, 10);
    expect(relativeLuminance({ r: 0, g: 255, b: 0 })).toBeCloseTo(0.7152, 10);
    expect(relativeLuminance({ r: 0, g: 0, b: 255 })).toBeCloseTo(0.0722, 10);
  });

  it('is linear at and below the WCAG 2.x threshold (0.03928)', () => {
    expect(relativeLuminance({ r: 10, g: 10, b: 10 })).toBeCloseTo(10 / 255 / 12.92, 12);
  });

  it('ignores alpha', () => {
    const transparentGrey = { r: 118, g: 118, b: 118, a: 0 };
    expect(relativeLuminance(transparentGrey)).toBe(relativeLuminance({ r: 118, g: 118, b: 118 }));
  });
});

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 10);
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
  });

  it('gives the same ratio in either order', () => {
    const a = { r: 26, g: 79, b: 139 };
    const b = { r: 26, g: 26, b: 26 };
    expect(contrastRatio(a, b)).toBe(contrastRatio(b, a));
  });

  it('matches known WCAG ratios', () => {
    expect(contrastRatio({ r: 118, g: 118, b: 118 }, WHITE)).toBeCloseTo(4.54, 2); // #767676
    expect(contrastRatio(parseColor('rgb(29, 112, 184)')!, WHITE)).toBeCloseTo(5.17, 2); // GOV.UK link blue
  });
});
