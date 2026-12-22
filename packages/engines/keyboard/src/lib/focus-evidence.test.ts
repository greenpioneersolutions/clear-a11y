import { clampRect, copyRegion, cropImage, diffMask, focusPanels } from './focus-evidence.js';
import type { RgbaImage } from './png.js';

type Rgb = [number, number, number];

/** A width x height image filled with one color, with optional per-pixel overrides. */
function image(width: number, height: number, fill: Rgb, overrides: Record<number, Rgb> = {}) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = overrides[i] ?? fill;
    data.set([r, g, b, 255], i * 4);
  }
  return { width, height, data } satisfies RgbaImage;
}

const at = (img: RgbaImage, x: number, y: number) =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const BLUE: Rgb = [0x1a, 0x5f, 0xb4];

describe('focus evidence images (#192 item 3)', () => {
  it('clamps a rect to the image and rounds it outward', () => {
    expect(clampRect({ x: -2.5, y: 1.2, width: 5, height: 3 }, 4, 4)).toEqual({
      x: 0,
      y: 1,
      width: 3,
      height: 3,
    });
    expect(clampRect({ x: 10, y: 0, width: 2, height: 2 }, 4, 4)).toBeNull();
  });

  it('crops the part of an image inside a rect', () => {
    const img = image(4, 3, WHITE, { 5: BLUE });
    const crop = cropImage(img, { x: 1, y: 1, width: 2, height: 2 });
    expect(crop).toMatchObject({ width: 2, height: 2 });
    expect(at(crop as RgbaImage, 0, 0)).toEqual(BLUE);
    expect(at(crop as RgbaImage, 1, 1)).toEqual(WHITE);
    expect(cropImage(img, { x: 9, y: 9, width: 2, height: 2 })).toBeNull();
  });

  it('copies a region from one image into a copy of another, leaving the original alone', () => {
    const from = image(3, 3, WHITE);
    const to = image(3, 3, BLUE);
    const { image: out, masked } = copyRegion(from, to, { x: 0, y: 0, width: 2, height: 1 });
    expect(masked).toBe(2);
    expect(at(out, 0, 0)).toEqual(WHITE);
    expect(at(out, 1, 0)).toEqual(WHITE);
    expect(at(out, 2, 0)).toEqual(BLUE);
    expect(at(to, 0, 0)).toEqual(BLUE);
  });

  it('copies nothing when the images differ in size or the rect is outside', () => {
    expect(
      copyRegion(image(2, 2, WHITE), image(3, 3, BLUE), { x: 0, y: 0, width: 1, height: 1 }).masked,
    ).toBe(0);
    expect(
      copyRegion(image(3, 3, WHITE), image(3, 3, BLUE), { x: 5, y: 5, width: 1, height: 1 }).masked,
    ).toBe(0);
  });

  it('draws changed pixels red and fades the rest', () => {
    const unfocused = image(2, 1, WHITE);
    const focused = image(2, 1, WHITE, { 1: BLACK });
    const mask = diffMask(unfocused, focused);
    expect(at(mask, 0, 0)).toEqual([255, 255, 255]);
    expect(at(mask, 1, 0)).toEqual([204, 0, 0]);
    // An unchanged black pixel is faded to a light gray, never red.
    expect(at(diffMask(image(1, 1, BLACK), image(1, 1, BLACK)), 0, 0)).toEqual([191, 191, 191]);
  });

  it('ignores encoder noise below the threshold', () => {
    const mask = diffMask(image(1, 1, [100, 100, 100]), image(1, 1, [106, 100, 100]));
    expect(at(mask, 0, 0)).not.toEqual([204, 0, 0]);
  });

  it('puts unfocused, focused and the mask side by side with white gaps', () => {
    const unfocused = image(2, 2, WHITE);
    const focused = image(2, 2, WHITE, { 0: BLUE });
    const strip = focusPanels(unfocused, focused, { gap: 1 }) as RgbaImage;
    expect(strip).toMatchObject({ width: 8, height: 2 });
    expect(at(strip, 0, 0)).toEqual(WHITE); // unfocused
    expect(at(strip, 2, 0)).toEqual(WHITE); // gap
    expect(at(strip, 3, 0)).toEqual(BLUE); // focused
    expect(at(strip, 6, 0)).toEqual([204, 0, 0]); // mask: changed
    expect(at(strip, 7, 1)).toEqual(WHITE); // mask: unchanged white stays white
  });

  it('gives no strip when it would be too big or the crops differ in size', () => {
    expect(focusPanels(image(10, 10, WHITE), image(10, 10, WHITE), { maxPixels: 100 })).toBeNull();
    expect(focusPanels(image(2, 2, WHITE), image(3, 2, WHITE))).toBeNull();
  });
});
