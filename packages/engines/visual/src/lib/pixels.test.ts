import { contrastRatio } from './color.js';
import {
  diffMask,
  fillContrast,
  glyphBackgrounds,
  glyphContrast,
  glyphsOnFill,
  lineSamples,
  medianColor,
  percentile,
  sampleEvenly,
  type RgbaImage,
} from './pixels.js';

/** Synthetic image filled by a per-pixel function. */
const image = (
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number],
): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fill(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  return { width, height, data };
};

describe('pixels', () => {
  it('computes nearest-rank percentiles', () => {
    const v = [5, 1, 4, 2, 3];
    expect(percentile(v, 50)).toBe(3);
    expect(percentile(v, 0)).toBe(1);
    expect(percentile(v, 100)).toBe(5);
    expect(
      percentile(
        Array.from({ length: 100 }, (_, i) => i + 1),
        10,
      ),
    ).toBe(10);
    expect(percentile([], 50)).toBeNaN();
  });

  it('takes the per-channel median color', () => {
    const c = medianColor([
      { r: 0, g: 10, b: 0, a: 1 },
      { r: 100, g: 10, b: 0, a: 1 },
      { r: 200, g: 250, b: 0, a: 1 },
    ]);
    expect(c).toEqual({ r: 100, g: 10, b: 0, a: 1 });
    expect(medianColor([])).toBeUndefined();
  });

  it('samples evenly and deterministically', () => {
    expect(sampleEvenly([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(sampleEvenly([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5)).toEqual([0, 2, 4, 6, 8]);
  });

  it('finds glyph pixels as the difference between shown and hidden text', () => {
    const bg = image(10, 10, () => [200, 200, 200]);
    const withText = image(10, 10, (x, y) =>
      x >= 3 && x < 6 && y >= 3 && y < 6 ? [255, 255, 255] : [200, 200, 200],
    );
    const mask = diffMask(withText, bg);
    expect(mask.length).toBe(9);
    expect(mask).toContain(3 * 10 + 3);
  });

  it('measures contrast against the real background under each glyph pixel', () => {
    // Left half dark navy, right half pale: white text across both.
    const bg = image(20, 10, (x) => (x < 10 ? [28, 61, 90] : [246, 245, 244]));
    const mask = Array.from({ length: 200 }, (_, i) => i);
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const r = glyphContrast(mask, bg, white);
    if (!r) throw new Error('no measurement');
    const dark = contrastRatio(white, { r: 28, g: 61, b: 90 });
    const pale = contrastRatio(white, { r: 246, g: 245, b: 244 });
    expect(r.worst).toBeCloseTo(pale, 5);
    expect(r.p10).toBeCloseTo(pale, 5);
    expect([dark, pale].some((v) => Math.abs(v - r.median) < 1e-6)).toBe(true);
    expect(glyphContrast([], bg, white)).toBeUndefined();
  });

  it('accounts for opacity of the text', () => {
    const bg = image(4, 4, () => [255, 255, 255]);
    const mask = [0, 1, 2, 3];
    const black = { r: 0, g: 0, b: 0, a: 1 };
    expect(glyphContrast(mask, bg, black)?.median).toBeCloseTo(21, 5);
    expect(glyphContrast(mask, bg, black, 0.3)?.median).toBeLessThan(3);
  });

  it('samples pixels along a line and clamps to the image', () => {
    const img = image(5, 5, (x) => [x * 10, 0, 0]);
    expect(lineSamples(img, { x: 0, y: 2 }, { x: 4, y: 2 }).map((p) => p.r)).toEqual([
      0, 10, 20, 30, 40,
    ]);
    expect(lineSamples(img, { x: -2, y: 0 }, { x: 1, y: 0 })).toHaveLength(2);
  });
});

describe('gradient text (#188)', () => {
  // A 10x1 strip: glyph pixels at x 2..7 on a white page; the gradient runs from black to white.
  const page = image(10, 1, () => [255, 255, 255]);
  const marked = image(10, 1, (x) => (x >= 2 && x <= 7 ? [255, 0, 255] : [255, 255, 255]));
  const gradient = image(10, 1, (x) => {
    const v = Math.round((x / 9) * 255);
    return [v, v, v];
  });

  it('measures each glyph pixel by the gradient filling it, even where it matches the page', () => {
    const mask = diffMask(marked, page);
    expect(mask).toEqual([2, 3, 4, 5, 6, 7]);
    const m = fillContrast(mask, gradient, page);
    expect(m?.samples).toBe(6);
    // The light end (x 7, about #c6c6c6) is the worst.
    expect(m?.worst).toBeCloseTo(
      contrastRatio({ r: 198, g: 198, b: 198 }, { r: 255, g: 255, b: 255 }),
      1,
    );
    expect(m?.median ?? 0).toBeGreaterThan(m?.worst ?? Infinity);
  });

  it('gives nothing for an empty mask or images of different sizes', () => {
    expect(fillContrast([], gradient, page)).toBeUndefined();
    expect(
      fillContrast(
        [1],
        image(3, 1, () => [0, 0, 0]),
        page,
      ),
    ).toBeUndefined();
  });

  it('samples the background under the glyphs', () => {
    const bg = glyphBackgrounds([2, 3], gradient);
    expect(bg.map((c) => c.r)).toEqual([57, 85]);
    expect(
      glyphBackgrounds(
        Array.from({ length: 1000 }, (_, i) => i % 10),
        page,
        16,
      ),
    ).toHaveLength(16);
  });
});

describe('generated text on its own box (#188)', () => {
  // A 10x1 strip: a blue badge at x 2..7 over a pale photo. With the digit hidden, the badge's
  // anti-aliased edges (x 1 and 8) rendered a few levels apart, so they are in the diff too.
  const blue = { r: 11, g: 87, b: 208, a: 1 };
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const behind = (x: number): [number, number, number] =>
    x >= 2 && x <= 7 ? [11, 87, 208] : x === 1 || x === 8 ? [200, 205, 215] : [235, 230, 220];
  const hidden = image(10, 1, behind);
  const shown = image(10, 1, (x) =>
    x >= 4 && x <= 5 ? [255, 255, 255] : x === 1 || x === 8 ? [206, 210, 220] : behind(x),
  );

  it('keeps only the glyph pixels on the box color', () => {
    const diff = diffMask(shown, hidden);
    expect(diff).toEqual([1, 4, 5, 8]);
    expect(glyphsOnFill(diff, hidden, blue)).toEqual([4, 5]);
    // Without the filter the edges pull the worst ratio down to the photo's.
    expect(glyphContrast(diff, hidden, white)?.worst ?? Infinity).toBeLessThan(2);
    expect(glyphContrast(glyphsOnFill(diff, hidden, blue), hidden, white)?.worst).toBeCloseTo(
      contrastRatio(white, blue),
      2,
    );
  });

  it('allows a few levels of rendering difference from the CSS color', () => {
    expect(
      glyphsOnFill(
        [0],
        image(1, 1, () => [20, 80, 200]),
        blue,
      ),
    ).toEqual([0]);
    expect(
      glyphsOnFill(
        [0],
        image(1, 1, () => [40, 87, 208]),
        blue,
      ),
    ).toEqual([]);
  });
});
