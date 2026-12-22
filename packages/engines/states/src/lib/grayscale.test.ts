import { relativeLuminance } from '@clear-a11y/core';
import {
  besideGrayscale,
  grayCss,
  grayOf,
  grayscaleImage,
  grayscaleTest,
  GRAYSCALE_THRESHOLD,
} from './grayscale.js';
import { decodePng, encodePng, type RgbaImage } from './png.js';

describe('grayOf', () => {
  it('keeps black, white and greys as they are', () => {
    expect(grayOf({ r: 0, g: 0, b: 0 })).toEqual({ r: 0, g: 0, b: 0 });
    expect(grayOf({ r: 255, g: 255, b: 255 })).toEqual({ r: 255, g: 255, b: 255 });
    expect(grayOf({ r: 118, g: 118, b: 118 })).toEqual({ r: 118, g: 118, b: 118 });
  });

  it('keeps the relative luminance of a colour', () => {
    const red = { r: 213, g: 43, b: 30 };
    const gray = grayOf(red);
    expect(gray.r).toBe(gray.g);
    expect(gray.g).toBe(gray.b);
    expect(Math.abs(relativeLuminance(gray) - relativeLuminance(red))).toBeLessThan(0.005);
  });

  it('turns a CSS colour into a CSS grey', () => {
    expect(grayCss('rgb(255, 255, 255)')).toBe('rgb(255, 255, 255)');
    expect(grayCss('not a colour')).toBeUndefined();
    // Black at 60% over white is a grey.
    expect(grayCss('rgba(0, 0, 0, 0.6)')).toBe('rgb(102, 102, 102)');
  });
});

describe('grayscaleTest', () => {
  it('finds colours that look alike in grayscale', () => {
    // A red and a green of about the same lightness: easy to tell apart in colour, not in grey.
    const t = grayscaleTest(['rgb(213, 43, 30)', 'rgb(0, 128, 0)']);
    expect(t?.survives).toBe(false);
    expect(t?.collapsed).toHaveLength(1);
    expect(t?.minRatio).toBeLessThan(GRAYSCALE_THRESHOLD);
    expect(t?.grays.map((g) => g.gray)[0]).toMatch(/^rgb\((\d+), \1, \1\)$/);
  });

  it('lets colours 3:1 or more apart in lightness pass (Understanding 1.4.1)', () => {
    const t = grayscaleTest(['rgb(0, 51, 102)', 'rgb(153, 204, 255)']);
    expect(t?.survives).toBe(true);
    expect(t?.collapsed).toEqual([]);
    expect(t?.minRatio).toBeGreaterThanOrEqual(3);
  });

  it('tests every pair, so one close pair among three colours fails', () => {
    const t = grayscaleTest(['rgb(0, 0, 0)', 'rgb(213, 43, 30)', 'rgb(0, 128, 0)']);
    expect(t?.survives).toBe(false);
    expect(t?.collapsed.map((p) => [p.a, p.b])).toEqual([['rgb(213, 43, 30)', 'rgb(0, 128, 0)']]);
  });

  it('needs two distinct colours it can read', () => {
    expect(grayscaleTest(['rgb(1, 2, 3)'])).toBeUndefined();
    expect(grayscaleTest(['rgb(1, 2, 3)', 'rgb(1, 2, 3)', 'nonsense'])).toBeUndefined();
  });
});

const image = (width: number, height: number, pixel: (x: number, y: number) => number[]) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  return { width, height, data } satisfies RgbaImage;
};

describe('grayscaleImage and besideGrayscale', () => {
  it('turns each pixel grey and keeps its alpha', () => {
    const img = image(2, 1, (x) => (x === 0 ? [213, 43, 30, 255] : [0, 128, 0, 100]));
    const gray = grayscaleImage(img);
    expect(gray.data[0]).toBe(gray.data[1]);
    expect(gray.data[1]).toBe(gray.data[2]);
    expect(gray.data[3]).toBe(255);
    expect(gray.data[7]).toBe(100);
    expect(gray.data[0]).toBe(grayOf({ r: 213, g: 43, b: 30 }).r);
  });

  it('puts the grayscale copy to the right of the colour crop', () => {
    const img = image(3, 2, () => [0, 0, 255, 255]);
    const both = besideGrayscale(img, 2);
    expect(both.width).toBe(8);
    expect(both.height).toBe(2);
    const at = (x: number, y: number) => [
      ...both.data.subarray((y * 8 + x) * 4, (y * 8 + x) * 4 + 4),
    ];
    expect(at(0, 1)).toEqual([0, 0, 255, 255]);
    expect(at(3, 0)).toEqual([255, 255, 255, 255]); // the gap
    const blue = grayOf({ r: 0, g: 0, b: 255 }).r;
    expect(at(5, 1)).toEqual([blue, blue, blue, 255]);
  });
});

describe('png', () => {
  it('round-trips an RGBA image', () => {
    const img = image(5, 3, (x, y) => [x * 40, y * 80, 200, 255 - x]);
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(5);
    expect(back.height).toBe(3);
    expect([...back.data]).toEqual([...img.data]);
  });

  it('rejects bytes that are not a PNG', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toThrow('not a PNG');
  });
});
