import {
  capturedArea,
  checkMaskedDifference,
  checkMaskedImage,
  checkMaskPixels,
  compareMaskReads,
  enclosingClip,
  imageScale,
  areaRects,
  growPixelMap,
  MASK_PIXEL_BUDGET,
  maskedPixelMap,
  parseMaskColor,
  readBoxes,
  toImageRect,
  type MaskBox,
} from './mask-pixels.js';
import { decodePng, encodePng, type RgbaImage } from './png.js';

const BLACK: [number, number, number] = [0, 0, 0];

/** A `w` × `h` image, white, with `paint` boxes (image pixels, end exclusive) filled `rgb`. */
function image(
  w: number,
  h: number,
  paint: { x0: number; y0: number; x1: number; y1: number; rgb?: number[] }[] = [],
): RgbaImage {
  const data = new Uint8Array(w * h * 4).fill(255);
  for (const p of paint) {
    for (let y = p.y0; y < p.y1; y++) {
      for (let x = p.x0; x < p.x1; x++) data.set([...(p.rgb ?? BLACK), 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

const box = (left: number, top: number, right: number, bottom: number): MaskBox => ({
  left,
  top,
  right,
  bottom,
});

describe('parseMaskColor', () => {
  it('reads #rgb and #rrggbb', () => {
    expect(parseMaskColor('#000000')).toEqual([0, 0, 0]);
    expect(parseMaskColor('#1a5FB4')).toEqual([0x1a, 0x5f, 0xb4]);
    expect(parseMaskColor('#f0a')).toEqual([255, 0, 170]);
  });

  it('refuses any other form, so a colour it can not read is never checked as passed', () => {
    for (const c of ['black', 'rgb(0,0,0)', '#00000080', '#0000', '', '#'.padEnd(10_000, 'f')]) {
      expect(parseMaskColor(c)).toBeUndefined();
    }
  });
});

describe('capturedArea and imageScale', () => {
  const view = { width: 800, height: 600 };

  it('is the whole viewport without a clip, and the clip cut to the viewport with one', () => {
    expect(capturedArea(undefined, view)).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect(capturedArea({ x: 700, y: -20, width: 200, height: 100 }, view)).toEqual({
      x: 700,
      y: 0,
      width: 100,
      height: 80,
    });
    expect(capturedArea({ x: 900, y: 0, width: 50, height: 50 }, view)).toBeUndefined();
    // A fractional clip is grown to whole CSS pixels, never past the viewport.
    expect(capturedArea({ x: 10.4, y: 5.6, width: 20.2, height: 10 }, view)).toEqual({
      x: 10,
      y: 5,
      width: 21,
      height: 11,
    });
    expect(capturedArea({ x: 790.5, y: 0, width: 20, height: 10 }, view)).toEqual({
      x: 790,
      y: 0,
      width: 10,
      height: 10,
    });
  });

  it('grows a clip to the enclosing whole-pixel rect', () => {
    expect(enclosingClip({ x: 10.4, y: 5.6, width: 20.2, height: 10 })).toEqual({
      x: 10,
      y: 5,
      width: 21,
      height: 11,
    });
    expect(enclosingClip({ x: 3, y: 4, width: 5, height: 6 })).toEqual({
      x: 3,
      y: 4,
      width: 5,
      height: 6,
    });
  });

  it('reads the device pixel ratio from the image, or refuses a size that does not fit', () => {
    const area = { x: 10, y: 10, width: 100, height: 50 };
    expect(imageScale({ width: 100, height: 50 }, area)).toBe(1);
    expect(imageScale({ width: 200, height: 100 }, area)).toBe(2);
    expect(imageScale({ width: 150, height: 75 }, area)).toBe(1.5);
    expect(imageScale({ width: 200, height: 50 }, area)).toBeUndefined();
    expect(imageScale({ width: 0, height: 0 }, area)).toBeUndefined();
    // Chromium captures whole CSS pixels of the area (rounded down).
    expect(imageScale({ width: 100, height: 50 }, { ...area, width: 100.6 })).toBe(1);
  });
});

describe('checkMaskPixels', () => {
  it('passes a fully painted box', () => {
    const img = image(40, 40, [{ x0: 5, y0: 5, x1: 35, y1: 25 }]);
    const r = checkMaskPixels(img, [box(5, 5, 35, 25)], BLACK);
    expect(r.ok).toBe(true);
  });

  it('allows one pixel of anti-aliasing or rounding on each edge', () => {
    // Painted one pixel short on every side: the outer ring of the box is not checked.
    const img = image(40, 40, [{ x0: 6, y0: 6, x1: 34, y1: 24 }]);
    expect(checkMaskPixels(img, [box(5, 5, 35, 25)], BLACK).ok).toBe(true);
    // Two pixels short is a gap.
    const short = image(40, 40, [{ x0: 7, y0: 7, x1: 33, y1: 23 }]);
    expect(checkMaskPixels(short, [box(5, 5, 35, 25)], BLACK).ok).toBe(false);
  });

  it('fails a box with one unpainted stripe, wherever the stripe is', () => {
    for (const stripe of [6, 13, 20, 33]) {
      // A 1 px column left unpainted, as text showing through a gap would.
      const img = image(40, 40, [
        { x0: 5, y0: 5, x1: stripe, y1: 25 },
        { x0: stripe + 1, y0: 5, x1: 35, y1: 25 },
      ]);
      const r = checkMaskPixels(img, [box(5, 5, 35, 25)], BLACK);
      expect(r.ok, `stripe at ${stripe}`).toBe(false);
    }
    // A 1 px row too.
    const row = image(40, 40, [
      { x0: 5, y0: 5, x1: 35, y1: 15 },
      { x0: 5, y0: 16, x1: 35, y1: 25 },
    ]);
    expect(checkMaskPixels(row, [box(5, 5, 35, 25)], BLACK).ok).toBe(false);
  });

  it('fails a box the overlay left unpainted (a hidden overlay) at its first pixel', () => {
    const r = checkMaskPixels(image(40, 40), [box(5, 5, 35, 25)], BLACK);
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/image pixel \(6, 6\)/) });
  });

  it('places boxes at device pixel ratio 2, with the clip offset', () => {
    // A field at 20,30 to 60,40 CSS px, in a clip from 10,20: image pixels 20,20 to 100,40.
    const area = { x: 10, y: 20, width: 100, height: 50 };
    const placed = toImageRect(box(20, 30, 60, 40), area, 2);
    expect(placed).toEqual(box(20, 20, 100, 40));
    const img = image(200, 100, [{ x0: 20, y0: 20, x1: 100, y1: 40 }]);
    expect(checkMaskPixels(img, [placed], BLACK).ok).toBe(true);
    // Placed at ratio 1 instead, the same box would read wrong pixels and fail.
    expect(checkMaskPixels(img, [toImageRect(box(20, 30, 60, 40), area, 1)], BLACK).ok).toBe(false);
  });

  it('checks only the part of a box inside the image', () => {
    // The box runs off the left and top of the image; only its visible part is painted.
    const img = image(30, 30, [{ x0: 0, y0: 0, x1: 12, y1: 12 }]);
    expect(checkMaskPixels(img, [box(-50, -50, 12, 12)], BLACK).ok).toBe(true);
    // Wholly outside: nothing to check.
    expect(checkMaskPixels(image(30, 30), [box(40, 40, 80, 80)], BLACK)).toEqual({
      ok: true,
      checked: 0,
    });
    // A sliver under 1 pixel inside the image holds no pixel of its own.
    expect(checkMaskPixels(image(30, 30), [box(29.5, 0, 60, 30)], BLACK).ok).toBe(true);
    // An unpainted visible part fails.
    expect(checkMaskPixels(image(30, 30), [box(-50, -50, 12, 12)], BLACK).ok).toBe(false);
  });

  it('checks the centre pixel of a tiny box', () => {
    // 4 × 4 pixels: 2 × 2 left after shrinking, so the centre pixel decides.
    const centre = image(20, 20, [{ x0: 7, y0: 7, x1: 8, y1: 8 }]);
    expect(checkMaskPixels(centre, [box(5, 5, 9, 9)], BLACK).ok).toBe(true);
    expect(checkMaskPixels(image(20, 20), [box(5, 5, 9, 9)], BLACK).ok).toBe(false);
    // A 1 × 1 box.
    const dot = image(20, 20, [{ x0: 3, y0: 4, x1: 4, y1: 5 }]);
    expect(checkMaskPixels(dot, [box(3, 4, 4, 5)], BLACK).ok).toBe(true);
    // A thin line of text 2 pixels tall, 30 wide.
    const line = image(40, 20, [{ x0: 2, y0: 10, x1: 32, y1: 12 }]);
    expect(checkMaskPixels(line, [box(2, 10, 32, 12)], BLACK).ok).toBe(true);
  });

  it('uses the exact mask colour, within a tolerance of 2 per channel, and opaque', () => {
    const navy: [number, number, number] = [0x1a, 0x5f, 0xb4];
    const near = image(20, 20, [{ x0: 0, y0: 0, x1: 20, y1: 20, rgb: [0x1b, 0x5d, 0xb4] }]);
    expect(checkMaskPixels(near, [box(0, 0, 20, 20)], navy).ok).toBe(true);
    const off = image(20, 20, [{ x0: 0, y0: 0, x1: 20, y1: 20, rgb: [0x1a, 0x5f, 0xb8] }]);
    expect(checkMaskPixels(off, [box(0, 0, 20, 20)], navy).ok).toBe(false);
    // Black within the tolerance is still black; dark grey is not.
    const grey = image(20, 20, [{ x0: 0, y0: 0, x1: 20, y1: 20, rgb: [40, 40, 40] }]);
    expect(checkMaskPixels(grey, [box(0, 0, 20, 20)], BLACK).ok).toBe(false);
    // A transparent pixel of the right colour is not painted.
    const clear = image(20, 20, [{ x0: 0, y0: 0, x1: 20, y1: 20 }]);
    for (let i = 3; i < clear.data.length; i += 4) clear.data[i] = 0;
    expect(checkMaskPixels(clear, [box(0, 0, 20, 20)], BLACK).ok).toBe(false);
  });

  it('checks every pixel of a large box, so a single gap anywhere inside fails', () => {
    const img = image(400, 400, [{ x0: 0, y0: 0, x1: 400, y1: 400 }]);
    const r = checkMaskPixels(img, [box(0, 0, 400, 400)], BLACK);
    // 398 × 398 after shrinking 1 pixel per side.
    expect(r).toEqual({ ok: true, checked: 398 * 398 });
    // One unpainted pixel off any regular grid.
    img.data.set([255, 255, 255, 255], (15 * 400 + 14) * 4);
    expect(checkMaskPixels(img, [box(0, 0, 400, 400)], BLACK)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/\(14, 15\)/),
    });
  });

  it('fails a striped mask that leaves gaps between every 4th pixel', () => {
    // A mask-image that keeps 1 column in 4 opaque: 75% of the box shows the page.
    const img = image(100, 40);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 100; x += 4) img.data.set([0, 0, 0, 255], (y * 100 + x) * 4);
    }
    for (const offset of [0, 1, 2, 3]) {
      const r = checkMaskPixels(img, [box(offset, 0, 60 + offset, 40)], BLACK);
      expect(r.ok, `offset ${offset}`).toBe(false);
    }
  });

  it('checks overlapping boxes as their union, each pixel once', () => {
    const img = image(100, 100, [{ x0: 0, y0: 0, x1: 100, y1: 100 }]);
    // Two 50 × 50 boxes overlapping by half: 48 × 48 each after shrinking, 48 × 73 together.
    const r = checkMaskPixels(img, [box(0, 0, 50, 50), box(25, 0, 75, 50)], BLACK);
    expect(r).toEqual({ ok: true, checked: 48 * 73 });
  });

  it('refuses a broken box, an image of the wrong size and work past the budget', () => {
    expect(checkMaskPixels(image(10, 10), [box(Number.NaN, 0, 5, 5)], BLACK).ok).toBe(false);
    const broken = { width: 10, height: 10, data: new Uint8Array(12) };
    expect(checkMaskPixels(broken, [], BLACK).ok).toBe(false);
    const img = image(100, 100, [{ x0: 0, y0: 0, x1: 100, y1: 100 }]);
    expect(checkMaskPixels(img, [box(0, 0, 100, 100)], BLACK, { budget: 50 })).toEqual({
      ok: false,
      reason: 'too many masked pixels to check',
    });
  });

  it('handles a long adversarial list of boxes within its budget', () => {
    const img = image(200, 200, [{ x0: 0, y0: 0, x1: 200, y1: 200 }]);
    // 100,000 copies of one box: checked once.
    const same = Array.from({ length: 100_000 }, () => box(0, 0, 200, 200));
    const once = checkMaskPixels(img, same, BLACK);
    const single = checkMaskPixels(img, [box(0, 0, 200, 200)], BLACK);
    expect(once).toEqual(single);
    // 100,000 different large boxes: checked as their union, so the work stays within the image.
    const many = Array.from({ length: 100_000 }, (_, i) => box(i / 1000, 0, 200, 200));
    const union = checkMaskPixels(img, many, BLACK);
    expect(union.ok).toBe(true);
    if (union.ok) expect(union.checked).toBeLessThanOrEqual(200 * 200);
    // 100,000 tiny boxes, all painted: passes, one pixel each.
    const tiny = Array.from({ length: 100_000 }, (_, i) =>
      box(i % 199, Math.floor(i / 199) % 199, (i % 199) + 1, (Math.floor(i / 199) % 199) + 1),
    );
    expect(checkMaskPixels(img, tiny, BLACK).ok).toBe(true);
    expect(MASK_PIXEL_BUDGET).toBeGreaterThan(1_000_000);
  });
});

describe('checkMaskedImage', () => {
  const whole = { x: 0, y: 0, width: 50, height: 40 };
  const png = (img: RgbaImage) => encodePng(img);

  it('decodes the PNG, places the boxes in the area and checks them', () => {
    // A 2× capture of the area 10,10 → 30,30; the field at 15,15 → 25,25 CSS px.
    const img = image(40, 40, [{ x0: 10, y0: 10, x1: 30, y1: 30 }]);
    const area = { x: 10, y: 10, width: 20, height: 20 };
    expect(checkMaskedImage(png(img), area, [box(15, 15, 25, 25)], '#000000').ok).toBe(true);
    expect(checkMaskedImage(png(image(40, 40)), area, [box(15, 15, 25, 25)], '#000').ok).toBe(
      false,
    );
  });

  it('checks the whole viewport', () => {
    const img = image(50, 40, [{ x0: 0, y0: 0, x1: 10, y1: 10 }]);
    expect(checkMaskedImage(png(img), whole, [box(0, 0, 10, 10)], '#000000').ok).toBe(true);
  });

  it('refuses, never throws, when the image can not be decoded or does not fit', () => {
    const boxes = [box(0, 0, 10, 10)];
    expect(checkMaskedImage(new Uint8Array([1, 2, 3]), whole, boxes, '#000000')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/can't be decoded/),
    });
    const truncated = png(image(50, 40)).subarray(0, 60);
    expect(checkMaskedImage(truncated, whole, boxes, '#000000').ok).toBe(false);
    expect(checkMaskedImage(png(image(30, 30)), whole, boxes, '#000000')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/size/),
    });
    expect(checkMaskedImage(png(image(50, 40)), whole, [], 'black')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/colour/),
    });
  });
});

describe('compareMaskReads and readBoxes', () => {
  type R = [number, number, number, number];
  const field: R = [10, 10, 60, 30];

  it('accepts reads that agree within half a pixel', () => {
    expect(
      compareMaskReads([
        [field],
        [[10.4, 10, 60, 30.3]],
        [[10.2, 10.1, 60, 30]],
        [[10.5, 10, 60, 30]],
      ]),
    ).toBeUndefined();
    // An element with no box in every read (display: none) is fine.
    expect(compareMaskReads([[[0, 0, 0, 0]], [[0, 0, 0, 0]], [[0, 0, 0, 0]]])).toBeUndefined();
  });

  it('refuses a box that moved between any two reads, around any of the captures', () => {
    // A transition that ran, or CSS that reacted to the mask layer at once.
    expect(compareMaskReads([[field], [[10, 310, 60, 330]], [[10, 310, 60, 330]]])).toMatch(
      /moved/,
    );
    expect(compareMaskReads([[field], [field], [[10, 11, 60, 31]]])).toMatch(/moved/);
    // Layout that changed while the masked content was hidden, or before the plain capture.
    expect(compareMaskReads([[field], [field], [field], [[11, 10, 61, 30]]])).toMatch(/moved/);
    expect(compareMaskReads([[field], [field], [field], [field], [[10, 10, 60, 31]]])).toMatch(
      /moved/,
    );
  });

  it('refuses a box that went missing, shrank to nothing or appeared', () => {
    expect(compareMaskReads([[field], [[10, 10, 10, 30]], [[10, 10, 10, 30]]])).toMatch(/missing/);
    expect(compareMaskReads([[[0, 0, 0, 0]], [field], [field]])).toMatch(/appeared/);
    expect(compareMaskReads([[field], [field], [field], [[0, 0, 0, 0]]])).toMatch(/missing/);
    expect(compareMaskReads([[field], [null], [null]])).toMatch(/left the page/);
    expect(compareMaskReads([[field], [field, field], [field, field]])).toMatch(/changed/);
    expect(compareMaskReads([[field], [[Number.NaN, 10, 60, 30]], [field]])).toBeDefined();
    expect(compareMaskReads([[field]])).toMatch(/not read/);
  });

  it('lists the boxes with an area from every read', () => {
    expect(readBoxes([field, [0, 0, 0, 0], null], [[1, 2, 3, 4]])).toEqual([
      box(10, 10, 60, 30),
      box(1, 2, 3, 4),
    ]);
  });
});

describe('maskedPixelMap', () => {
  it('leaves out each box grown to whole pixels plus the margin, cut to the image', () => {
    const map = maskedPixelMap(10, 10, [box(3.5, 3.5, 5.2, 5.2)], 1) as Uint8Array;
    const at = (x: number, y: number) => map[y * 10 + x];
    // Whole pixels [3, 6) grown by 1: [2, 7).
    expect(at(2, 2)).toBe(1);
    expect(at(6, 6)).toBe(1);
    expect(at(1, 4)).toBe(0);
    expect(at(7, 4)).toBe(0);
    expect(map.reduce((n, v) => n + v, 0)).toBe(25);
    const edge = maskedPixelMap(10, 10, [box(-5, -5, 2, 2)], 0) as Uint8Array;
    expect(edge.reduce((n, v) => n + v, 0)).toBe(4);
  });

  it('counts overlapping boxes once and refuses a box with no position', () => {
    const map = maskedPixelMap(10, 10, [box(0, 0, 5, 5), box(2, 2, 7, 7)], 0) as Uint8Array;
    expect(map.reduce((n, v) => n + v, 0)).toBe(25 + 25 - 9);
    expect(maskedPixelMap(10, 10, [box(Number.NaN, 0, 5, 5)])).toBeUndefined();
  });

  it('handles many overlapping boxes in one pass over the image', () => {
    const many = Array.from({ length: 100_000 }, () => box(0, 0, 400, 400));
    const map = maskedPixelMap(400, 400, many, 0) as Uint8Array;
    expect(map.every((v) => v === 1)).toBe(true);
  });
});

describe('growPixelMap and areaRects', () => {
  it('grows set pixels by r on every side, cut to the image', () => {
    const map = new Uint8Array(100);
    map[5 * 10 + 5] = 1;
    const grown = growPixelMap(map, 10, 10, 2);
    expect(grown.reduce((n, v) => n + v, 0)).toBe(25);
    expect(grown[3 * 10 + 3]).toBe(1);
    expect(grown[2 * 10 + 5]).toBe(0);
    const corner = new Uint8Array(100);
    corner[0] = 1;
    expect(growPixelMap(corner, 10, 10, 2).reduce((n, v) => n + v, 0)).toBe(9);
  });

  it('gives the bounding rect of each connected area', () => {
    const map = new Uint8Array(100);
    // An L shape and a lone pixel.
    for (const p of [11, 12, 13, 23, 33]) map[p] = 1;
    map[88] = 1;
    expect(areaRects(map, 10, 10)).toEqual([box(1, 1, 4, 4), box(8, 8, 9, 9)]);
    // Pixels on the edges of rows don't join across them.
    const edges = new Uint8Array(100);
    edges[9] = 1;
    edges[10] = 1;
    expect(areaRects(edges, 10, 10)).toHaveLength(2);
  });
});

describe('checkMaskedDifference', () => {
  const area = { x: 0, y: 0, width: 20, height: 20 };
  const field = [box(5, 5, 15, 15)];
  const png = (paint: Parameters<typeof image>[2] = []) => encodePng(image(20, 20, paint));
  const red = [255, 0, 0];
  // The field box painted black: inside it the captures always agree.
  const masked = { x0: 5, y0: 5, x1: 15, y1: 15 };
  const pixel = (buf: Buffer, x: number, y: number, w = 20) => {
    const img = decodePng(buf);
    return [...img.data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  };

  it('keeps captures that agree outside the boxes, whatever changed inside them', () => {
    const shown = png([masked]);
    const hidden = png([masked, { x0: 4, y0: 4, x1: 6, y1: 6, rgb: red }]);
    const result = checkMaskedDifference(shown, hidden, [], area, field, [], '#000');
    expect(result).toMatchObject({ ok: true, filled: 0 });
    expect(result.ok && result.png.equals(shown)).toBe(true);
  });

  it('asks for plain captures when the captures differ outside the boxes', () => {
    const shown = png([masked, { x0: 0, y0: 18, x1: 3, y1: 19, rgb: red }]);
    expect(checkMaskedDifference(shown, png([masked]), [], area, field, [], '#000')).toMatchObject({
      ok: false,
      retry: true,
    });
  });

  it('refuses a copy of the masked content that the plain captures agree on', () => {
    // A drop shadow or reflection of the value, 3 pixels below the field.
    const copy = { x0: 6, y0: 18, x1: 14, y1: 19, rgb: red };
    const shown = png([masked, copy]);
    const result = checkMaskedDifference(
      shown,
      png([masked]),
      [shown, shown],
      area,
      field,
      [],
      '#000',
    );
    expect(result.ok ? '' : result.reason).toMatch(
      /could not verify the area outside the masked boxes.*\(6, 18\)/,
    );
  });

  it('refuses one changed pixel, with no tolerance', () => {
    const shown = png([masked, { x0: 0, y0: 0, x1: 1, y1: 1, rgb: [254, 255, 255] }]);
    expect(
      checkMaskedDifference(shown, png([masked]), [shown, shown], area, field, [], '#000').ok,
    ).toBe(false);
  });

  it('paints over changing content grown by 2 pixels, covering a copy under it', () => {
    // A faint animated image at (0..4, 0..2) with a copy of the value under it: the copy differs
    // when hidden, but the plain captures differ there too, so the whole area is painted over.
    const noise = (rgb: number[]) => ({ x0: 0, y0: 0, x1: 4, y1: 2, rgb });
    const shown = png([masked, noise([250, 10, 10])]);
    const hidden = png([masked, noise([240, 240, 240])]);
    const plains = [png([masked, noise([251, 10, 10])]), png([masked, noise([250, 11, 10])])];
    const result = checkMaskedDifference(shown, hidden, plains, area, field, [], '#000');
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    // The changing area, grown by 2 and taken to its bounding rect: (0..5, 0..3).
    expect(pixel(result.png, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(result.png, 5, 3)).toEqual([0, 0, 0, 255]);
    expect(pixel(result.png, 6, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(result.png, 0, 4)).toEqual([255, 255, 255, 255]);
    expect(result.filled).toBe(6 * 4);
  });

  it('still refuses a copy next to changing content, outside the painted area', () => {
    const noise = (rgb: number[]) => ({ x0: 0, y0: 0, x1: 4, y1: 2, rgb });
    const copy = { x0: 10, y0: 18, x1: 12, y1: 19, rgb: red };
    const shown = png([masked, noise([250, 10, 10]), copy]);
    const hidden = png([masked, noise([240, 240, 240])]);
    const plains = [
      png([masked, noise([251, 10, 10]), copy]),
      png([masked, noise([1, 2, 3]), copy]),
    ];
    const result = checkMaskedDifference(shown, hidden, plains, area, field, [], '#000');
    expect(result.ok ? '' : result.reason).toMatch(/\(10, 18\)/);
  });

  it('paints over the fills (paint of masked elements outside their boxes) without comparing them', () => {
    // A shadow under the field that goes when the field is hidden whole.
    const shadow = { x0: 5, y0: 15, x1: 15, y1: 16, rgb: [200, 200, 200] };
    const result = checkMaskedDifference(
      png([masked, shadow]),
      png([masked]),
      [],
      area,
      field,
      [box(5, 15, 15, 16)],
      '#000',
    );
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(pixel(result.png, 10, 15)).toEqual([0, 0, 0, 255]);
  });

  it('refuses when more than a quarter of the image would be painted over', () => {
    const noise = (rgb: number[]) => ({ x0: 0, y0: 0, x1: 20, y1: 5, rgb });
    const shown = png([masked, noise(red)]);
    const plains = [png([masked, noise([0, 255, 0])]), png([masked, noise([0, 0, 255])])];
    const result = checkMaskedDifference(shown, png([masked]), plains, area, field, [], '#000');
    expect(result.ok ? '' : result.reason).toMatch(/changes by itself/);
    const fills = checkMaskedDifference(shown, shown, [], area, field, [box(0, 0, 20, 6)], '#000');
    expect(fills.ok ? '' : fills.reason).toMatch(/painted over/);
  });

  it('refuses captures it can not decode or whose sizes disagree', () => {
    const shown = png([masked]);
    const bad = checkMaskedDifference(shown, Buffer.from([1, 2]), [], area, field, [], '#000');
    expect(bad.ok ? '' : bad.reason).toMatch(/can't be decoded/);
    const other = encodePng(image(10, 10));
    const sizes = checkMaskedDifference(shown, other, [], area, field, [], '#000');
    expect(sizes.ok ? '' : sizes.reason).toMatch(/different sizes/);
    const nan = checkMaskedDifference(
      shown,
      shown,
      [],
      area,
      [box(Number.NaN, 0, 1, 1)],
      [],
      '#000',
    );
    expect(nan.ok).toBe(false);
    expect(checkMaskedDifference(shown, shown, [], area, field, [], 'black').ok).toBe(false);
  });
});
