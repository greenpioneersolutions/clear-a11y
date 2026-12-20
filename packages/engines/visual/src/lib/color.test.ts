import {
  blend,
  contrastRatio,
  isLargeText,
  parseCssColor,
  relativeLuminance,
  textContrastThreshold,
} from './color.js';

const hex = (h: string) => ({
  r: parseInt(h.slice(1, 3), 16),
  g: parseInt(h.slice(3, 5), 16),
  b: parseInt(h.slice(5, 7), 16),
  a: 1,
});

describe('color', () => {
  it('computes relative luminance at the extremes', () => {
    expect(relativeLuminance(hex('#000000'))).toBe(0);
    expect(relativeLuminance(hex('#ffffff'))).toBeCloseTo(1, 10);
  });

  it('matches known WCAG contrast values', () => {
    expect(contrastRatio(hex('#000000'), hex('#ffffff'))).toBeCloseTo(21, 5);
    expect(contrastRatio(hex('#777777'), hex('#ffffff'))).toBeCloseTo(4.48, 2);
    expect(contrastRatio(hex('#767676'), hex('#ffffff'))).toBeCloseTo(4.54, 2);
    expect(contrastRatio(hex('#ffffff'), hex('#777777'))).toBeCloseTo(4.48, 2);
    expect(contrastRatio(hex('#dddddd'), hex('#ffffff'))).toBeCloseTo(1.36, 2);
  });

  it('blends a translucent color over a background', () => {
    const half = blend({ r: 0, g: 0, b: 0, a: 0.5 }, hex('#ffffff'));
    expect(half.r).toBeCloseTo(127.5);
    expect(blend({ r: 0, g: 0, b: 0, a: 1 }, hex('#ffffff'), 0).r).toBe(255);
  });

  it('parses computed colors', () => {
    expect(parseCssColor('rgb(255, 0, 10)')).toEqual({ r: 255, g: 0, b: 10, a: 1 });
    expect(parseCssColor('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseCssColor('rgb(1 2 3 / 50%)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseCssColor('transparent')?.a).toBe(0);
    expect(parseCssColor('rgba(0, 0, 0, 0)')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  describe('modern color syntax (#188)', () => {
    /** Within one 0..255 step of each channel, and the same alpha. */
    const expectRgb = (value: string, rgb: [number, number, number], alpha = 1) => {
      const c = parseCssColor(value);
      expect(c, value).toBeDefined();
      expect(Math.abs((c?.r ?? NaN) - rgb[0]), `${value} red`).toBeLessThanOrEqual(1);
      expect(Math.abs((c?.g ?? NaN) - rgb[1]), `${value} green`).toBeLessThanOrEqual(1);
      expect(Math.abs((c?.b ?? NaN) - rgb[2]), `${value} blue`).toBeLessThanOrEqual(1);
      expect(c?.a, `${value} alpha`).toBeCloseTo(alpha, 5);
    };

    // Expected channels are what Chromium paints for each color on an sRGB canvas (1x1 fillRect,
    // getImageData), so the parser agrees with the pixels the probe measures.
    it.each<[string, [number, number, number]]>([
      ['oklch(0.627966 0.257704 29.2346)', [255, 0, 0]],
      ['oklch(0.7 0.1 200)', [64, 177, 183]],
      // Tailwind v4's default gray-500 (#6a7282).
      ['oklch(0.551 0.027 264.364)', [106, 114, 130]],
      ['oklch(0.97 0.01 90)', [248, 245, 238]],
      ['oklch(1 0 0)', [255, 255, 255]],
      ['oklch(0 0 0)', [0, 0, 0]],
      ['oklab(0.627955 0.224863 0.125846)', [255, 0, 0]],
      ['lab(50 20 -30)', [133, 108, 170]],
      ['lab(54.29 80.82 69.91)', [255, 0, 0]],
      ['lab(100 0 0)', [255, 255, 255]],
      ['lch(50 30 270)', [93, 120, 170]],
      ['lch(54.29 106.84 40.85)', [255, 0, 0]],
      ['hwb(120 10% 20%)', [26, 204, 26]],
      ['hsl(120 50% 50%)', [64, 191, 64]],
      ['hsl(120, 50%, 50%)', [64, 191, 64]],
      ['color(srgb 0.3 0 0.7)', [77, 0, 179]],
      ['color(srgb-linear 0.2 0.2 0.2)', [124, 124, 124]],
      ['color(display-p3 0.4 0.5 0.6)', [95, 128, 156]],
      ['color(a98-rgb 0.5 0.2 0.1)', [147, 48, 16]],
      ['color(prophoto-rgb 0.5 0.2 0.1)', [194, 7, 21]],
      ['color(rec2020 0.5 0.2 0.1)', [169, 49, 33]],
      ['color(xyz-d50 0.2 0.3 0.4)', [0, 168, 189]],
      ['color(xyz-d65 0.2 0.3 0.4)', [0, 167, 164]],
      ['color(xyz 0.2 0.3 0.4)', [0, 167, 164]],
      ['color(a98-rgb 1 1 1)', [255, 255, 255]],
      ['color(prophoto-rgb 1 1 1)', [255, 255, 255]],
      ['color(rec2020 1 1 1)', [255, 255, 255]],
      ['color(xyz-d65 0.95046 1 1.08906)', [255, 255, 255]],
      ['color(xyz-d50 0.9643 1 0.8251)', [255, 255, 255]],
      ['#fff', [255, 255, 255]],
      ['#1a2b3c', [26, 43, 60]],
    ])('converts %s to sRGB', (value, rgb) => {
      expectRgb(value, rgb);
    });

    it('clips colors outside the sRGB gamut per channel, as Chromium paints them', () => {
      expectRgb('color(display-p3 1 0 0)', [255, 0, 0]);
      expectRgb('oklch(0.7 0.3 140)', [0, 197, 0]);
      expectRgb('color(srgb 1.2 -0.1 0.5)', [255, 0, 128]);
    });

    it('reads the forms Chromium reports for color-mix() and relative colors', () => {
      // color-mix(in srgb, red 30%, blue), color-mix(in srgb, red, transparent),
      // color-mix(in oklch, red, blue) and oklch(from red l c h), as getComputedStyle returns them.
      expectRgb('color(srgb 0.3 0 0.7)', [77, 0, 179]);
      expectRgb('color(srgb 1 0 0 / 0.5)', [255, 0, 0], 0.5);
      expect(parseCssColor('oklch(0.539974 0.285457 326.643)')).toBeDefined();
      expectRgb('oklch(0.627966 0.257704 29.2346)', [255, 0, 0]);
    });

    it('reads alpha after a slash, as a number or a percentage', () => {
      expectRgb('oklch(0.7 0.1 200 / 0.5)', [64, 177, 183], 0.5);
      expectRgb('oklch(70% 0.1 200 / 50%)', [64, 177, 183], 0.5);
      expectRgb('lab(50 20 -30 / 0.25)', [133, 108, 170], 0.25);
      expectRgb('color(display-p3 0.4 0.5 0.6 / 0)', [95, 128, 156], 0);
      expectRgb('#00000080', [0, 0, 0], 128 / 255);
      expect(parseCssColor('oklch(0.5 0 0 / 1.5)')?.a).toBe(1);
    });

    it('reads percentages with the reference range of each space', () => {
      const same = (a: string, b: string) => expect(parseCssColor(a), a).toEqual(parseCssColor(b));
      same('oklch(70% 25% 200)', 'oklch(0.7 0.1 200)');
      same('oklab(100% 0% 0%)', 'oklab(1 0 0)');
      same('oklab(0.6 50% -50%)', 'oklab(0.6 0.2 -0.2)');
      same('lab(50% 16% -24%)', 'lab(50 20 -30)');
      same('lch(50% 20% 270)', 'lch(50 30 270)');
      same('color(display-p3 40% 50% 60%)', 'color(display-p3 0.4 0.5 0.6)');
      same('rgb(100% 0% 50%)', 'rgb(255 0 127.5)');
    });

    it('reads hue units', () => {
      const deg = parseCssColor('oklch(0.6 0.1 180)');
      expect(parseCssColor('oklch(0.6 0.1 180deg)')).toEqual(deg);
      expect(parseCssColor('oklch(0.6 0.1 0.5turn)')).toEqual(deg);
      const grad = parseCssColor('oklch(0.6 0.1 200grad)');
      const rad = parseCssColor(`oklch(0.6 0.1 ${Math.PI}rad)`);
      for (const c of [grad, rad]) {
        expect(c?.r).toBeCloseTo(deg?.r ?? NaN, 6);
        expect(c?.g).toBeCloseTo(deg?.g ?? NaN, 6);
        expect(c?.b).toBeCloseTo(deg?.b ?? NaN, 6);
      }
    });

    it('reads `none` as zero and numbers in exponent notation', () => {
      expect(parseCssColor('oklch(0.5 none 20)')).toEqual(parseCssColor('oklch(0.5 0 20)'));
      expect(parseCssColor('lab(none none none)')).toEqual(parseCssColor('lab(0 0 0)'));
      expect(parseCssColor('rgb(none 20 30)')).toEqual({ r: 0, g: 20, b: 30, a: 1 });
      const gray = parseCssColor('oklab(0.5 1e-7 -2E-8)');
      expect(gray?.r).toBeCloseTo(gray?.g ?? NaN, 3);
      expect(gray?.g).toBeCloseTo(gray?.b ?? NaN, 3);
    });

    it('is case-insensitive and tolerates extra spaces', () => {
      expect(parseCssColor('  OKLCH( 0.7  0.1  200 )  ')).toEqual(
        parseCssColor('oklch(0.7 0.1 200)'),
      );
      expect(parseCssColor('Color(Display-P3 1 0 0)')).toEqual(
        parseCssColor('color(display-p3 1 0 0)'),
      );
    });

    it('measures the contrast of a modern color like its sRGB equivalent', () => {
      const red = parseCssColor('oklch(0.627966 0.257704 29.2346)');
      expect(red && contrastRatio(red, hex('#ffffff'))).toBeCloseTo(4, 1);
      const gray = parseCssColor('oklch(0.551 0.027 264.364)');
      expect(gray && contrastRatio(gray, hex('#ffffff'))).toBeCloseTo(
        contrastRatio(hex('#6a7282'), hex('#ffffff')),
        1,
      );
    });

    it.each([
      'color(foo 1 1 1)',
      'color(srgb 1 1)',
      'color(srgb 1 1 1 1)',
      'color(1 1 1)',
      'oklch(0.5 0.1 20%)',
      'oklch(0.5 0.1deg 20)',
      'lab(50 20)',
      'rgb(1 2 3 / 0.5 / 1)',
      'rgb(1 2 3 / x)',
      'calc(1px)',
      'var(--brand)',
      'currentcolor',
      'canvastext',
      'red',
      'device-cmyk(0 0 0 1)',
      '#12',
      '#ggg',
      '',
    ])('returns undefined for %j, so the caller skips it', (value) => {
      expect(parseCssColor(value)).toBeUndefined();
    });

    it('parses hostile input in linear time (page CSS is untrusted)', () => {
      const hostile = [
        'a(' + '\t'.repeat(50_000),
        'a(' + ' '.repeat(50_000) + 'x',
        'rgb(' + '1'.repeat(50_000) + 'x 0 0)',
        'rgb(' + ' 1'.repeat(50_000) + ')',
        'a'.repeat(50_000) + '(',
      ];
      const start = performance.now();
      for (const h of hostile) expect(parseCssColor(h)).toBeUndefined();
      expect(performance.now() - start).toBeLessThan(1_000);
    });

    it('still trims whitespace inside the parentheses', () => {
      expect(parseCssColor('rgb(  1 2 3  )')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
      expect(parseCssColor('rgb(\n1, 2, 3\n)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
      expect(parseCssColor('rgb (1 2 3)')).toBeUndefined();
      expect(parseCssColor('(1 2 3)')).toBeUndefined();
    });
  });

  it('applies the large-text boundary', () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(23.9, 400)).toBe(false);
    expect(isLargeText(18.66, 700)).toBe(true);
    expect(isLargeText(18.66, 600)).toBe(false);
    expect(isLargeText(18.5, 700)).toBe(false);
    expect(textContrastThreshold(16, 400)).toBe(4.5);
    expect(textContrastThreshold(32, 400)).toBe(3);
  });
});
