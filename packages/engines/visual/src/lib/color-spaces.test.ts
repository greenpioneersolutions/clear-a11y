import {
  hslToSrgb,
  hwbToSrgb,
  labToXyzD50,
  linearToSrgb,
  oklabToLinearSrgb,
  polarToRect,
  predefinedToLinearSrgb,
  PREDEFINED_SPACES,
  srgbToLinear,
  toSrgb255,
  xyzD50ToLinearSrgb,
  xyzD65ToLinearSrgb,
} from './color-spaces.js';

const close = (a: readonly number[], b: readonly number[], digits = 4) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i] ?? NaN, digits));

describe('color spaces', () => {
  it('round-trips the sRGB transfer function, negative values too', () => {
    for (const v of [-0.5, -0.01, 0, 0.002, 0.04, 0.2, 0.5, 1, 1.2])
      expect(linearToSrgb(srgbToLinear(v))).toBeCloseTo(v, 10);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
  });

  it('maps each white point to sRGB white', () => {
    close(xyzD65ToLinearSrgb([0.95047, 1, 1.08883]), [1, 1, 1], 2);
    close(xyzD50ToLinearSrgb([0.9643, 1, 0.8251]), [1, 1, 1], 3);
    close(xyzD50ToLinearSrgb(labToXyzD50([100, 0, 0])), [1, 1, 1], 3);
    close(oklabToLinearSrgb([1, 0, 0]), [1, 1, 1], 4);
    for (const space of PREDEFINED_SPACES) {
      if (space.startsWith('xyz')) continue;
      close(predefinedToLinearSrgb(space, [1, 1, 1]) ?? [], [1, 1, 1], 3);
      close(predefinedToLinearSrgb(space, [0, 0, 0]) ?? [], [0, 0, 0], 6);
    }
  });

  it('uses the linear branch of Lab for very dark colors', () => {
    const [, y] = labToXyzD50([5, 0, 0]);
    expect(y).toBeCloseTo(5 / (24389 / 27), 8);
  });

  it('turns polar coordinates into a and b', () => {
    close(polarToRect([50, 10, 0]), [50, 10, 0]);
    close(polarToRect([50, 10, 90]), [50, 0, 10]);
    close(polarToRect([50, 10, 180]), [50, -10, 0]);
  });

  it('converts HSL and HWB, with gray when whiteness and blackness fill the range', () => {
    close(hslToSrgb([0, 1, 0.5]), [1, 0, 0]);
    close(hslToSrgb([240, 1, 0.25]), [0, 0, 0.5]);
    close(hslToSrgb([-120, 1, 0.5]), [0, 0, 1]);
    close(hwbToSrgb([0, 0, 0]), [1, 0, 0]);
    close(hwbToSrgb([0, 0.6, 0.6]), [0.5, 0.5, 0.5]);
  });

  it('clips to the sRGB range when encoding to 0..255', () => {
    close(toSrgb255([1.3, -0.2, 0.214]), [255, 0, 127.5], 0);
  });

  it('does not know spaces outside CSS Color 4', () => {
    expect(predefinedToLinearSrgb('cmyk', [0, 0, 0])).toBeUndefined();
    expect(PREDEFINED_SPACES.has('display-p3')).toBe(true);
  });
});
