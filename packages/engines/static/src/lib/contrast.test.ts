import { contrastRatio, relativeLuminance } from './contrast.js';

describe('contrastRatio', () => {
  it('follows WCAG 2.x', () => {
    const white = { r: 255, g: 255, b: 255 };
    const black = { r: 0, g: 0, b: 0 };
    expect(relativeLuminance(white)).toBe(1);
    expect(relativeLuminance(black)).toBe(0);
    expect(contrastRatio(white, black)).toBe(21);
    expect(contrastRatio(black, white)).toBe(21);
    // #767676 on white is the classic 4.54:1.
    expect(contrastRatio({ r: 118, g: 118, b: 118 }, white)).toBeCloseTo(4.54, 2);
  });
});
