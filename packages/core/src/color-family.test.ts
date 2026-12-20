import { colorFamily, hueName, parseColor, rgbaColorFamily } from './color-family.js';

describe('colorFamily', () => {
  it.each([
    ['rgb(179, 38, 30)', 'red'],
    ['rgb(212, 53, 28)', 'red'],
    ['rgb(253, 236, 234)', 'red'], // pale pink error background
    ['rgb(230, 97, 0)', 'amber'],
    ['rgb(245, 158, 11)', 'amber'],
    ['oklch(0.577 0.245 27.325)', 'red'], // Tailwind v4 red-600
    ['color(srgb 0.8 0.1 0.1)', 'red'],
    ['rgb(26, 127, 55)', 'green'], // dark green
    ['rgb(38, 162, 105)', 'green'],
    ['rgb(0, 112, 60)', 'green'], // GOV.UK green
    ['rgb(220, 252, 231)', 'green'], // pale green success background (green-100)
    ['oklch(0.627 0.194 149.214)', 'green'], // Tailwind v4 green-600
    ['rgb(240, 253, 244)', undefined], // green-50: too pale
    ['rgb(140, 160, 140)', undefined], // sage grey
    ['rgb(13, 148, 136)', undefined], // teal
    ['rgb(26, 95, 180)', undefined], // blue
    ['rgb(94, 92, 100)', undefined], // grey
    ['rgb(255, 221, 0)', undefined], // GOV.UK focus yellow
    ['rgba(179, 38, 30, 0.1)', undefined], // nearly transparent
    ['transparent', undefined],
    ['color(display-p3 0.8 0.1 0.1)', undefined], // not read: unknown colour space
  ])('%s is in the colour family %s', (color, family) => {
    expect(colorFamily(color)).toBe(family);
  });
});

describe('parseColor', () => {
  it('reads percentages and alpha', () => {
    expect(parseColor('rgb(100% 0% 0% / 40%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.4 });
  });

  it('reads comma and space syntax', () => {
    expect(parseColor('rgba(0, 128, 0, 0.5)')).toEqual({ r: 0, g: 128, b: 0, a: 0.5 });
    expect(parseColor('rgb(0 128 0)')).toEqual({ r: 0, g: 128, b: 0, a: 1 });
  });

  it('returns undefined for keywords and unknown colour spaces', () => {
    expect(parseColor('transparent')).toBeUndefined();
    expect(parseColor('color(display-p3 1 0 0)')).toBeUndefined();
  });

  it('returns undefined for a long unclosed rgb()', () => {
    expect(parseColor(`rgb(${'1'.repeat(5000)}${' ,'.repeat(5000)}`)).toBeUndefined();
  });
});

describe('rgbaColorFamily', () => {
  it('sorts parsed channels the same way colorFamily sorts the string', () => {
    for (const color of [
      'rgb(179, 38, 30)',
      'rgb(230, 97, 0)',
      'rgb(26, 127, 55)',
      'rgb(13, 148, 136)',
    ]) {
      expect(rgbaColorFamily(parseColor(color)!)).toBe(colorFamily(color));
    }
  });

  it('treats a red and green tie as no family', () => {
    expect(rgbaColorFamily({ r: 200, g: 200, b: 0, a: 1 })).toBeUndefined();
  });

  it('ignores nearly transparent colours', () => {
    expect(rgbaColorFamily({ r: 0, g: 128, b: 0, a: 0.29 })).toBeUndefined();
    expect(rgbaColorFamily({ r: 0, g: 128, b: 0, a: 0.3 })).toBe('green');
  });
});

describe('hueName', () => {
  it('names the usual colours', () => {
    expect(hueName('rgb(161, 21, 11)')).toBe('red'); // GDS #a1150b
    expect(hueName('rgb(10, 103, 3)')).toBe('green'); // GDS #0a6703
    expect(hueName('rgb(217, 119, 6)')).toBe('orange');
    expect(hueName('rgb(255, 221, 0)')).toBe('yellow');
    expect(hueName('rgb(29, 78, 216)')).toBe('blue');
    expect(hueName('rgb(124, 58, 237)')).toBe('purple');
    expect(hueName('rgb(219, 39, 119)')).toBe('pink');
    expect(hueName('rgb(92, 51, 23)')).toBe('brown');
  });

  it('has no name for greys, black, white and transparent', () => {
    expect(hueName('rgb(26, 26, 26)')).toBeUndefined();
    expect(hueName('rgb(118, 118, 118)')).toBeUndefined();
    expect(hueName('rgb(255, 255, 255)')).toBeUndefined();
    expect(hueName('rgba(255, 0, 0, 0)')).toBeUndefined();
    expect(hueName('rgb(110, 105, 100)')).toBeUndefined();
  });

  it('reads the colour spaces parseColor reads', () => {
    expect(hueName('oklch(0.577 0.245 27.325)')).toBe('red'); // Tailwind v4 red-600
    expect(hueName('color(srgb 0.1 0.2 0.8)')).toBe('blue');
    expect(hueName('transparent')).toBeUndefined();
    expect(hueName('color(display-p3 0.8 0.1 0.1)')).toBeUndefined();
  });

  it('uses the band edges', () => {
    expect(hueName('rgb(255, 63, 0)')).toBe('red'); // 14.8°
    expect(hueName('rgb(255, 64, 0)')).toBe('orange'); // 15.1°
    expect(hueName('rgb(255, 170, 0)')).toBe('orange'); // 40°
    expect(hueName('rgb(255, 171, 0)')).toBe('yellow'); // 40.2°
    expect(hueName('rgb(0, 255, 212)')).toBe('green'); // 169.9°
    expect(hueName('rgb(0, 255, 213)')).toBe('blue'); // 170.1°
  });

  it('ignores nearly transparent colours and dull ones', () => {
    expect(hueName('rgba(219, 39, 119, 0.29)')).toBeUndefined();
    expect(hueName('rgba(219, 39, 119, 0.3)')).toBe('pink');
    expect(hueName('rgb(100, 123, 100)')).toBeUndefined(); // channels 23 apart
  });

  it('returns undefined quickly for a long unclosed rgb()', () => {
    const start = Date.now();
    expect(hueName(`rgb(${'1'.repeat(5000)}${' ,'.repeat(5000)}`)).toBeUndefined();
    expect(hueName(`oklch(${'1 '.repeat(20_000)}`)).toBeUndefined();
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
