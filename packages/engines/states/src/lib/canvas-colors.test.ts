import { dominantColors } from './canvas-colors.js';
import type { RgbaImage } from './png.js';

type Rgb = [number, number, number];

/** A white image with `paint` applied: each call fills one rectangle. */
function image(
  width: number,
  height: number,
  rects: { x: number; y: number; w: number; h: number; rgb: Rgb }[],
): RgbaImage {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const { x, y, w, h, rgb } of rects) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const o = (yy * width + xx) * 4;
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
      }
    }
  }
  return { width, height, data };
}

describe('dominantColors (canvas charts, #200)', () => {
  it('returns the colours a chart paints, most common first, leaving out greys', () => {
    const img = image(200, 100, [
      { x: 0, y: 90, w: 200, h: 1, rgb: [68, 68, 68] }, // an axis
      { x: 10, y: 10, w: 150, h: 3, rgb: [200, 30, 30] },
      { x: 10, y: 30, w: 120, h: 3, rgb: [0, 120, 0] },
      { x: 10, y: 50, w: 100, h: 3, rgb: [30, 90, 200] },
    ]);
    expect(dominantColors(img).map((c) => c.color)).toEqual([
      'rgb(200, 30, 30)',
      'rgb(0, 120, 0)',
      'rgb(30, 90, 200)',
    ]);
  });

  it('joins anti-aliased shades to the colour they belong to', () => {
    const img = image(200, 100, [
      { x: 10, y: 10, w: 150, h: 2, rgb: [200, 30, 30] },
      { x: 10, y: 12, w: 150, h: 1, rgb: [215, 50, 50] }, // the soft edge
      { x: 10, y: 40, w: 150, h: 2, rgb: [0, 120, 0] },
    ]);
    const colors = dominantColors(img);
    expect(colors.map((c) => c.color)).toEqual(['rgb(200, 30, 30)', 'rgb(0, 120, 0)']);
    expect(colors[0]!.pixels).toBe(450);
  });

  it('leaves out the soft edges of lines: mixes of a colour and the background', () => {
    const img = image(200, 100, [
      { x: 10, y: 10, w: 150, h: 2, rgb: [0, 51, 102] },
      { x: 10, y: 12, w: 150, h: 1, rgb: [128, 153, 179] }, // half navy, half white
      { x: 10, y: 13, w: 150, h: 1, rgb: [191, 204, 217] }, // a quarter navy
      { x: 10, y: 40, w: 150, h: 2, rgb: [0, 140, 200] },
    ]);
    expect(dominantColors(img).map((c) => c.color)).toEqual([
      'rgb(0, 51, 102)',
      'rgb(0, 140, 200)',
    ]);
  });

  it('keeps colours that are not mixes of another colour and the background', () => {
    // On a dark background, a light line is not a mix of the red line and the background.
    const img = image(200, 100, [
      { x: 0, y: 0, w: 200, h: 100, rgb: [20, 20, 20] },
      { x: 10, y: 10, w: 150, h: 3, rgb: [200, 30, 30] },
      { x: 10, y: 40, w: 150, h: 2, rgb: [255, 150, 150] },
    ]);
    expect(dominantColors(img).map((c) => c.color)).toEqual([
      'rgb(200, 30, 30)',
      'rgb(255, 150, 150)',
    ]);
  });

  it('leaves out colours that cover too little of the canvas', () => {
    const img = image(200, 100, [
      { x: 10, y: 10, w: 150, h: 3, rgb: [200, 30, 30] },
      { x: 10, y: 40, w: 3, h: 3, rgb: [0, 120, 0] }, // 9 pixels: a stray dot
    ]);
    expect(dominantColors(img).map((c) => c.color)).toEqual(['rgb(200, 30, 30)']);
  });

  it('returns nothing for an empty or all-grey canvas', () => {
    expect(dominantColors({ width: 0, height: 0, data: new Uint8Array() })).toEqual([]);
    expect(
      dominantColors(image(50, 50, [{ x: 0, y: 0, w: 50, h: 25, rgb: [30, 30, 30] }])),
    ).toEqual([]);
  });

  it('reads a large canvas full of distinct colours quickly and caps the result', () => {
    const width = 1000;
    const height = 1000;
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      data[i * 4] = i & 255;
      data[i * 4 + 1] = (i >> 8) & 255;
      data[i * 4 + 2] = (i >> 16) & 255;
      data[i * 4 + 3] = 255;
    }
    const start = Date.now();
    expect(dominantColors({ width, height, data }, 12).length).toBeLessThanOrEqual(12);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
