import { itemBoxesOf, MAX_CLIP_SIDE, MAX_ITEM_BOXES, orderClip } from './order-shots.js';

const r = (x: number, y: number, width = 100, height = 20) => ({ x, y, width, height });
const page = { width: 1280, height: 3000 };

describe('itemBoxesOf', () => {
  it('keeps one whole-pixel box per item, in reading order', () => {
    expect(itemBoxesOf([r(10.4, 20.6, 99.5, 19.2), r(0, 0)])).toEqual([
      { x: 10, y: 21, width: 100, height: 19 },
      { x: 0, y: 0, width: 100, height: 20 },
    ]);
  });

  it('gives nothing when an item has no usable box, so the list lines up with the reading order', () => {
    expect(itemBoxesOf([r(0, 0), undefined])).toBeUndefined();
    expect(itemBoxesOf([r(0, 0), r(0, 30, 0, 20)])).toBeUndefined();
    expect(itemBoxesOf([r(0, 0), r(Number.NaN, 30)])).toBeUndefined();
    expect(itemBoxesOf([])).toBeUndefined();
  });

  it('keeps at most the first MAX_ITEM_BOXES, as the evidence lists do', () => {
    const many = Array.from({ length: 50 }, (_, i) => r(0, i * 30));
    expect(itemBoxesOf(many)).toHaveLength(MAX_ITEM_BOXES);
  });
});

describe('orderClip', () => {
  it('crops every box with some page around it', () => {
    expect(orderClip([r(100, 100, 200, 60), r(100, 200, 200, 60)], page)).toEqual({
      x: 84,
      y: 84,
      width: 232,
      height: 192,
    });
  });

  it('stays on the page', () => {
    const clip = orderClip([r(0, 0, 50, 50), r(560, 760, 40, 40)], { width: 600, height: 800 });
    expect(clip).toEqual({ x: 0, y: 0, width: 600, height: 800 });
  });

  it('makes a thin strip taller, around its middle, so the numbers fit when it is shown small', () => {
    // The pieces of a link's name: 400 px wide, 20 px high.
    const clip = orderClip([r(200, 500, 200, 20), r(400, 500, 200, 20)], page)!;
    expect(clip.width).toBe(432);
    expect(clip.height).toBe(108);
    expect(clip.y + clip.height / 2).toBeCloseTo(510, 0);
  });

  it('makes a tall column wider, and never past the page edge', () => {
    const clip = orderClip([r(0, 0, 20, 400)], page)!;
    expect(clip.x).toBe(0);
    expect(clip.width).toBe(Math.ceil(clip.height / 4));
  });

  it('gives no crop for no boxes, or one too big to embed', () => {
    expect(orderClip([], page)).toBeUndefined();
    expect(orderClip([r(0, 0), r(0, MAX_CLIP_SIDE + 100)], page)).toBeUndefined();
    expect(orderClip([r(0, 0)], { width: 0, height: 0 })).toBeUndefined();
  });
});
