import { showsWhole } from './graphic-contrast.js';
import { isSvgIconImage, looksLikeLogo, measureGraphic, partPixels } from './graphics.js';
import type { RgbaImage } from './pixels.js';

type Rgb = [number, number, number];

/** A `w` x `h` image of `page`, painted by `paint(x, y)` where it returns a color. */
const image = (
  w: number,
  h: number,
  page: (x: number, y: number) => Rgb,
  paint: (x: number, y: number) => Rgb | undefined = () => undefined,
): RgbaImage => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([...(paint(x, y) ?? page(x, y)), 255], (y * w + x) * 4);
  return { width: w, height: h, data };
};

const white = (): Rgb => [255, 255, 255];
/** A 24px icon: a filled 12px square in the middle, in `color`. */
const icon = (color: Rgb) => (x: number, y: number) =>
  x >= 6 && x < 18 && y >= 6 && y < 18 ? color : undefined;

describe('measureGraphic (#194 item 4)', () => {
  it('rates a faint #ccc icon on white by the pixels behind it', () => {
    const m = measureGraphic(image(24, 24, white, icon([204, 204, 204])), image(24, 24, white));
    expect(m?.samples).toBe(144);
    expect(m?.strongest).toBeCloseTo(1.61, 1);
    expect(m?.strongPixels).toBe(0);
    expect(m?.median).toBeCloseTo(1.61, 1);
    expect(m?.colors[0]).toMatchObject({ hex: '#d0d0d0', share: 1 });
    expect(m?.main).toMatchObject({ r: 204, g: 204, b: 204 });
  });

  it('rates a dark icon on white above 3:1', () => {
    const m = measureGraphic(image(24, 24, white, icon([29, 92, 140])), image(24, 24, white));
    expect(m?.strongest).toBeGreaterThan(3);
    expect(m?.strongPixels).toBe(144);
  });

  it('compares each pixel with the real pixel behind it, not one page color', () => {
    // A light icon over a dark band on the left half: strong there, faint over the white half.
    const page = (x: number): Rgb => (x < 12 ? [30, 30, 30] : [255, 255, 255]);
    const m = measureGraphic(image(24, 24, page, icon([210, 210, 210])), image(24, 24, page));
    expect(m?.strongest).toBeGreaterThan(3);
    expect(m?.median).toBeLessThan(3);
  });

  it('does not let a few stray strong pixels pass a faint graphic', () => {
    const faint = icon([220, 220, 220]);
    const paint = (x: number, y: number): Rgb | undefined =>
      x === 6 && y >= 6 && y < 9 ? [0, 0, 0] : faint(x, y);
    const m = measureGraphic(image(24, 24, white, paint), image(24, 24, white));
    expect(m?.strongPixels).toBe(3);
    expect(m?.strongest).toBeLessThan(3);
  });

  it('counts a small strong part, such as a pin on a pale map', () => {
    // A 100 x 60 pale map (#eef2f5) with a 4 x 4 red pin (#b3261e): 16 of 6,000 pixels.
    const paint = (x: number, y: number): Rgb =>
      x >= 50 && x < 54 && y >= 30 && y < 34 ? [179, 38, 30] : [238, 242, 245];
    const m = measureGraphic(image(100, 60, white, paint), image(100, 60, white));
    expect(m?.strongPixels).toBe(16);
    expect(m?.strongest).toBeGreaterThan(3);
  });

  it('rates a part by its strongest 5%, so a few crossings over a dark axis do not pass it (#562)', () => {
    // A pale 200 x 3 line (#a6c8e8) with 12 pixels where it crosses a dark axis (#333 behind).
    const page = (x: number): Rgb => (x >= 100 && x < 104 ? [51, 51, 51] : [255, 255, 255]);
    const line = (_x: number, y: number): Rgb | undefined =>
      y >= 10 && y < 13 ? [166, 200, 232] : undefined;
    const m = measureGraphic(image(200, 24, page, line), image(200, 24, page));
    expect(m?.samples).toBe(600);
    // 12 strong pixels reach the 10 that `strongest` needs, but not 5% of 600.
    expect(m?.strongest).toBeGreaterThan(3);
    expect(m?.partRatio).toBeCloseTo(1.74, 1);
  });

  it('rates a box with a dark outline and a pale fill by its outline (#562)', () => {
    // A 40 x 40 box: a 2px #333 outline (304 of 1,600 pixels) around a #eeeeee fill.
    const box = (x: number, y: number): Rgb | undefined => {
      if (x < 10 || x >= 50 || y < 10 || y >= 50) return undefined;
      return x < 12 || x >= 48 || y < 12 || y >= 48 ? [51, 51, 51] : [238, 238, 238];
    };
    const m = measureGraphic(image(60, 60, white, box), image(60, 60, white));
    expect(m?.partRatio).toBeGreaterThan(3);
    expect(m?.median).toBeLessThan(3);
  });

  it('counts a graphic drawn in the page color as empty', () => {
    const m = measureGraphic(image(24, 24, white, icon([255, 255, 255])), image(24, 24, white));
    expect(m?.samples).toBe(0);
  });

  it('gives nothing for shots of different sizes', () => {
    expect(measureGraphic(image(24, 24, white), image(20, 24, white))).toBeUndefined();
  });

  it('samples a large graphic evenly and keeps a bounded background sample', () => {
    const m = measureGraphic(
      image(400, 200, white, () => [190, 190, 190]),
      image(400, 200, white),
    );
    expect(m?.samples).toBe(80_000);
    expect(m?.behind.length).toBeLessThanOrEqual(400);
    expect(m?.strongest).toBeLessThan(3);
  });
});

describe('partPixels', () => {
  it('is 10 pixels, or one in a thousand of a large graphic', () => {
    expect(partPixels(144)).toBe(10);
    expect(partPixels(10_000)).toBe(10);
    expect(partPixels(20_000)).toBe(20);
  });
});

describe('looksLikeLogo', () => {
  it('finds logo and brand hints in the name, file name, id or classes', () => {
    expect(looksLikeLogo(['Trail Shop', '/_assets/trail-shop-logo.svg'])).toBe(true);
    expect(looksLikeLogo(['Northwind', null, 'brand-mark'])).toBe(true);
    expect(looksLikeLogo(['Acme wordmark'])).toBe(true);
    expect(looksLikeLogo(['Sales by quarter', '', 'chart'])).toBe(false);
  });

  it('reads only a bounded part of a long hint', () => {
    expect(looksLikeLogo([`${'a'.repeat(100_000)}logo`])).toBe(false);
  });
});

describe('isSvgIconImage', () => {
  it('takes small SVG files and SVG data URLs', () => {
    expect(isSvgIconImage('https://shop.test/icons/warning.svg', 24, 24)).toBe(true);
    expect(isSvgIconImage('/icons/warning.SVG?v=2#x', 16, 16)).toBe(true);
    expect(isSvgIconImage('data:image/svg+xml,%3Csvg%3E', 48, 48)).toBe(true);
  });

  it('leaves out raster images and large SVG illustrations', () => {
    expect(isSvgIconImage('/photos/team.png', 24, 24)).toBe(false);
    expect(isSvgIconImage('data:image/png;base64,AAAA', 24, 24)).toBe(false);
    expect(isSvgIconImage('/art/lamp.svg', 200, 200)).toBe(false);
    expect(isSvgIconImage('/art/banner.svg', 64, 65)).toBe(false);
  });
});

describe('showsWhole', () => {
  const box = { x: 10, y: 10, width: 40, height: 20 };
  it('is true when the capture covers the whole graphic', () => {
    expect(showsWhole({ x: 10, y: 10, width: 40, height: 20 }, box)).toBe(true);
    expect(showsWhole({ x: 10.5, y: 9, width: 40, height: 21 }, box)).toBe(true);
  });

  it('is false when part of the graphic is off screen or cut off', () => {
    expect(showsWhole({ x: 10, y: 10, width: 40, height: 12 }, box)).toBe(false);
    expect(showsWhole({ x: 20, y: 10, width: 30, height: 20 }, box)).toBe(false);
  });
});
