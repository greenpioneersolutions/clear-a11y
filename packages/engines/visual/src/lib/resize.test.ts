import type { TextNotResizable } from '../rules/text-not-resizable.js';
import type { FontMeasure } from './text-size.js';
import { shrinksWithRatio, textOnlyMethod, zoomLayouts } from './resize.js';

const font = (id: number, fontSize: number, control?: true): FontMeasure => ({
  id,
  selector: `#e${id}`,
  fontSize,
  ...(control ? { control } : {}),
});

describe('zoomLayouts', () => {
  it('checks half the desktop viewport and 200% of a 1024 × 640 window', () => {
    expect(zoomLayouts({ width: 1280, height: 800 })).toEqual([
      { width: 640, height: 400, window: { width: 1280, height: 800 }, scale: 2 },
      { width: 512, height: 320, window: { width: 1024, height: 640 }, scale: 2.5 },
    ]);
  });

  it('checks one layout when the viewport is already 1024 px wide', () => {
    expect(zoomLayouts({ width: 1024, height: 768 })).toEqual([
      { width: 512, height: 384, window: { width: 1024, height: 768 }, scale: 2 },
    ]);
  });

  it('checks none from a viewport narrower than 1024 px', () => {
    expect(zoomLayouts({ width: 390, height: 844 })).toEqual([]);
  });

  it('scales the second layout from a wide viewport', () => {
    expect(zoomLayouts({ width: 1920, height: 1080 })[1]?.scale).toBe(3.75);
  });
});

describe('textOnlyMethod', () => {
  const base = [font(1, 16), font(2, 24), font(3, 13.33, true)];

  it("uses the browser's text size setting when the page's text follows it", () => {
    expect(textOnlyMethod(base, [font(1, 32), font(2, 48), font(3, 13.33, true)])).toBe(
      'text-size-setting',
    );
  });

  it('forces the font sizes when the page text is all in px', () => {
    expect(textOnlyMethod(base, [font(1, 16), font(2, 24), font(3, 13.33, true)])).toBe(
      'font-sizes-forced',
    );
  });

  it('forces the font sizes when only some of the text follows the setting', () => {
    // ACT 59br37 Passed Example 2: a 16px box and a link at the default size.
    expect(textOnlyMethod([font(1, 16), font(2, 16)], [font(1, 16), font(2, 32)])).toBe(
      'font-sizes-forced',
    );
  });

  it('forces the font sizes when the setting could not be changed (no CDP)', () => {
    expect(textOnlyMethod(base, undefined)).toBe('font-sizes-forced');
  });
});

describe('shrinksWithRatio', () => {
  /** Text at 14px with these font sizes in the 640 px and 512 px zoom layouts. */
  const result = (...zoomSizes: number[]): TextNotResizable => ({
    base: font(1, 14),
    growth: [
      ...zoomSizes.map((fontSize, i) => ({
        method: 'zoom' as const,
        layout: i === 0 ? '640x400' : '512x320',
        fontSize,
        growth: ((i === 0 ? 2 : 2.5) * fontSize) / 14,
      })),
      { method: 'text-size' as const, layout: '1280x800', fontSize: 14, growth: 1 },
    ],
    best: 1.25,
    tier: 'needs-review',
  });

  it('names the pixel ratio when the text halves in both zoom layouts', () => {
    expect(shrinksWithRatio(result(7, 7), true)).toBe(true);
  });

  it('leaves it out for text in viewport units, which shrinks again in the narrower layout', () => {
    expect(shrinksWithRatio(result(7, 5.6), true)).toBe(false);
  });

  it('leaves it out when the page did not see the zoomed ratio', () => {
    expect(shrinksWithRatio(result(7, 7), false)).toBe(false);
  });

  it('leaves it out with one zoom layout, or when the text kept its size', () => {
    expect(shrinksWithRatio(result(7), true)).toBe(false);
    expect(shrinksWithRatio(result(14, 14), true)).toBe(false);
  });
});
