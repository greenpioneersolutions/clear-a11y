import { blend, contrastRatio, parseCssColor, type Rgba } from './color.js';
import { linearSrgbToOklab, suggestTextColor, toHex } from './suggest-color.js';
import { oklabToLinearSrgb, srgbToLinear } from './color-spaces.js';

const rgb = (r: number, g: number, b: number): Rgba => ({ r, g, b, a: 1 });
const WHITE = rgb(255, 255, 255);
/** The value, failing the test when it is missing. */
const must = <T>(v: T | undefined): T => {
  expect(v).toBeDefined();
  return v as T;
};
const BLACK = rgb(0, 0, 0);

describe('toHex', () => {
  it('writes two lowercase digits per channel, rounded and clamped', () => {
    expect(toHex(rgb(0, 128.4, 255))).toBe('#0080ff');
    expect(toHex(rgb(-3, 300, 15.6))).toBe('#00ff10');
  });
});

describe('linearSrgbToOklab', () => {
  it('round-trips through oklabToLinearSrgb', () => {
    const lin = [srgbToLinear(0.2), srgbToLinear(0.5), srgbToLinear(0.8)] as const;
    const back = oklabToLinearSrgb(linearSrgbToOklab(lin));
    back.forEach((v, i) => expect(v).toBeCloseTo(lin[i] as number, 4));
  });

  it('gives lightness 1 for white and 0 for black', () => {
    expect(linearSrgbToOklab([1, 1, 1])[0]).toBeCloseTo(1, 4);
    expect(linearSrgbToOklab([0, 0, 0])[0]).toBeCloseTo(0, 6);
  });
});

describe('suggestTextColor (#188)', () => {
  it('darkens light gray text on white just enough for 4.5:1', () => {
    const s = suggestTextColor({
      color: rgb(170, 170, 170),
      opacity: 1,
      backgrounds: [WHITE],
      threshold: 4.5,
    });
    expect(s?.direction).toBe('darker');
    expect(contrastRatio(must(s).color, WHITE)).toBeGreaterThanOrEqual(4.5);
    // The nearest: one step lighter would not reach the bar.
    expect(contrastRatio(must(s).color, WHITE)).toBeLessThan(4.8);
    expect(s?.ratio).toBeGreaterThanOrEqual(4.5);
    expect(s?.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('lightens text on a dark background', () => {
    const s = suggestTextColor({
      color: rgb(80, 80, 80),
      opacity: 1,
      backgrounds: [rgb(20, 20, 20)],
      threshold: 4.5,
    });
    expect(s?.direction).toBe('lighter');
    expect(contrastRatio(must(s).color, rgb(20, 20, 20))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the hue of a brand color', () => {
    const brand = parseCssColor('#7fa7e0') as Rgba;
    const s = suggestTextColor({ color: brand, opacity: 1, backgrounds: [WHITE], threshold: 4.5 });
    expect(s).toBeDefined();
    const [, a0, b0] = linearSrgbToOklab([
      srgbToLinear(brand.r / 255),
      srgbToLinear(brand.g / 255),
      srgbToLinear(brand.b / 255),
    ]);
    const [, a1, b1] = linearSrgbToOklab([
      srgbToLinear(must(s).color.r / 255),
      srgbToLinear(must(s).color.g / 255),
      srgbToLinear(must(s).color.b / 255),
    ]);
    const hue = (a: number, b: number) => (Math.atan2(b, a) * 180) / Math.PI;
    expect(Math.abs(hue(a1, b1) - hue(a0, b0))).toBeLessThan(6);
  });

  it('accounts for the opacity a new color does not change', () => {
    const s = suggestTextColor({
      color: rgb(150, 150, 150),
      opacity: 0.8,
      backgrounds: [WHITE],
      threshold: 4.5,
    });
    expect(s).toBeDefined();
    expect(contrastRatio(blend(must(s).color, WHITE, 0.8), WHITE)).toBeGreaterThanOrEqual(4.5);
  });

  it('meets the bar behind 90% of an uneven background', () => {
    const backgrounds = [
      ...Array.from({ length: 95 }, () => rgb(240, 240, 240)),
      ...Array.from({ length: 5 }, () => BLACK),
    ];
    const s = suggestTextColor({
      color: rgb(200, 200, 200),
      opacity: 1,
      backgrounds,
      threshold: 4.5,
    });
    expect(s?.direction).toBe('darker');
    expect(contrastRatio(must(s).color, rgb(240, 240, 240))).toBeGreaterThanOrEqual(4.5);
  });

  it('gives the color itself back when only its transparency fails', () => {
    const s = suggestTextColor({
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      backgrounds: [WHITE],
      threshold: 4.5,
    });
    expect(s).toMatchObject({ hex: '#000000', direction: 'same' });
  });

  it('suggests nothing when no color of the hue works over the whole background', () => {
    // Half white, half black behind the letters: no gray reaches 7:1 against both halves (the
    // best one reaches about 4.6:1 against each).
    const backgrounds = [...Array(50).fill(WHITE), ...Array(50).fill(BLACK)] as Rgba[];
    expect(
      suggestTextColor({ color: rgb(128, 128, 128), opacity: 1, backgrounds, threshold: 7 }),
    ).toBeUndefined();
  });

  it('suggests nothing when the element is too faded for any color', () => {
    expect(
      suggestTextColor({ color: rgb(0, 0, 0), opacity: 0.2, backgrounds: [WHITE], threshold: 4.5 }),
    ).toBeUndefined();
    expect(
      suggestTextColor({ color: BLACK, opacity: 1, backgrounds: [], threshold: 4.5 }),
    ).toBeUndefined();
  });
});
