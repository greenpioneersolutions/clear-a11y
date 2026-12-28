import {
  distanceToBox,
  failsSpacing,
  hoverPointCandidates,
  intersection,
  isUndersized,
  newOverlaps,
  overlappingPairs,
  overlaps,
  textBoxesOverlap,
  type TextBox,
} from './geometry.js';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('geometry', () => {
  it('measures intersections and overlap with a minimum', () => {
    expect(intersection(box(0, 0, 10, 10), box(5, 5, 10, 10))).toEqual({ width: 5, height: 5 });
    expect(intersection(box(0, 0, 10, 10), box(20, 0, 10, 10))).toEqual({ width: 0, height: 0 });
    expect(overlaps(box(0, 0, 10, 10), box(5, 5, 10, 10))).toBe(true);
    expect(overlaps(box(0, 0, 10, 10), box(9, 0, 10, 10))).toBe(false); // 1px touch
  });

  it('measures distance from a point to a box', () => {
    expect(distanceToBox({ x: 5, y: 5 }, box(0, 0, 10, 10))).toBe(0);
    expect(distanceToBox({ x: 13, y: 14 }, box(0, 0, 10, 10))).toBe(5);
  });

  it('detects undersized targets with sub-pixel tolerance', () => {
    expect(isUndersized(box(0, 0, 16, 16))).toBe(true);
    expect(isUndersized(box(0, 0, 24, 23.995))).toBe(false);
    expect(isUndersized(box(0, 0, 40, 20))).toBe(true);
  });

  describe('spacing exception (24px circles)', () => {
    const a = box(0, 0, 16, 16);
    it('fails for two 16px targets 4px apart', () => {
      expect(failsSpacing(a, [{ box: box(20, 0, 16, 16), undersized: true }])).toBe(true);
    });
    it('passes when circles only touch (16px targets 8px apart)', () => {
      expect(failsSpacing(a, [{ box: box(24, 0, 16, 16), undersized: true }])).toBe(false);
    });
    it('passes for two 16px targets 30px apart', () => {
      expect(failsSpacing(a, [{ box: box(46, 0, 16, 16), undersized: true }])).toBe(false);
    });
    it('fails when the circle reaches a large target', () => {
      // Center at 8, radius 12 -> reaches x=20; a big button starts at x=18.
      expect(failsSpacing(a, [{ box: box(18, 0, 44, 44), undersized: false }])).toBe(true);
    });
    it('ignores the circle of a target that is not undersized', () => {
      expect(failsSpacing(a, [{ box: box(21, 0, 30, 30), undersized: false }])).toBe(false);
    });
  });

  describe('text overlap', () => {
    it('counts side-by-side text that runs into other text along the line', () => {
      // A word that no longer fits its box runs 10px into the next word on the same line.
      expect(textBoxesOverlap(box(0, 0, 80, 38), box(70, 0, 100, 38))).toBe(true);
    });

    it('counts stacked lines whose boxes overlap past the empty band above the letters', () => {
      // A heading's 46px line box spills 18px into the paragraph's 38px line box.
      expect(textBoxesOverlap(box(0, 0, 200, 46), box(0, 28, 200, 38))).toBe(true);
    });

    it('ignores stacked lines whose boxes only share the band above the letters (#198)', () => {
      // Table rows at `font: 24px/24px` with 1px cell padding: each 28px content area reaches
      // 2-3px into the next row's, above its tallest letters.
      expect(textBoxesOverlap(box(0, 0, 120, 28), box(0, 26, 120, 28))).toBe(false);
      expect(textBoxesOverlap(box(0, 0, 120, 28), box(0, 25, 120, 28))).toBe(false);
      expect(overlaps(box(0, 0, 120, 28), box(0, 25, 120, 28))).toBe(true);
    });

    it('needs more than 2px in both directions, however short the boxes', () => {
      expect(textBoxesOverlap(box(0, 0, 10, 4), box(0, 2, 10, 4))).toBe(false);
      expect(textBoxesOverlap(box(0, 0, 10, 40), box(8, 0, 10, 40))).toBe(false);
    });

    const tb = (
      id: number,
      rects: ReturnType<typeof box>[],
      extra: Partial<TextBox> = {},
    ): TextBox => ({
      id,
      selector: `#e${id}`,
      kind: 'text',
      rects,
      ancestors: [],
      ...extra,
    });

    it('finds overlapping text from different elements', () => {
      const pairs = overlappingPairs([tb(1, [box(0, 0, 100, 20)]), tb(2, [box(50, 10, 100, 20)])]);
      expect([...pairs]).toEqual(['1|2']);
    });

    it('skips ancestors, the same element and control/control pairs', () => {
      expect(
        overlappingPairs([
          tb(1, [box(0, 0, 100, 20)]),
          tb(2, [box(0, 0, 50, 20)], { ancestors: [1] }),
        ]).size,
      ).toBe(0);
      expect(overlappingPairs([tb(1, [box(0, 0, 100, 20), box(0, 10, 100, 20)])]).size).toBe(0);
      expect(
        overlappingPairs([
          tb(1, [box(0, 0, 100, 20)], { kind: 'control' }),
          tb(2, [box(0, 0, 100, 20)], { kind: 'control' }),
        ]).size,
      ).toBe(0);
    });

    it('reports only overlaps that are new and between known elements', () => {
      const before = [
        tb(1, [box(0, 0, 100, 20)]),
        tb(2, [box(0, 30, 100, 20)]),
        tb(3, [box(0, 0, 10, 10)]),
      ];
      const after = [
        tb(1, [box(0, 0, 100, 40)]),
        tb(2, [box(0, 30, 100, 20)]),
        tb(3, [box(0, 0, 10, 10)]), // overlapped 1 before too
        tb(9, [box(0, 0, 100, 100)]), // new element: no baseline
      ];
      const found = newOverlaps(before, after).map(({ a, b }) => [a.id, b.id]);
      expect(found).toEqual([[1, 2]]);
    });
  });

  describe('hoverPointCandidates', () => {
    const viewport = { width: 1280, height: 720 };

    it('tries the first line box of a link that wraps, right after the middle of its box', () => {
      // A link that starts at the end of one line and ends at the start of the next: its
      // bounding box spans both lines, and its middle is on the text around the link.
      const bounding = box(0, 100, 270, 64);
      const firstLine = box(220, 100, 40, 22);
      const points = hoverPointCandidates(bounding, firstLine, viewport);
      expect(points[0]).toEqual({ x: 135, y: 132 });
      expect(points[1]).toEqual({ x: 240, y: 111 });
      expect(points).toHaveLength(6);
    });

    it('tries each point once for a link on one line', () => {
      const one = box(10, 10, 100, 20);
      const points = hoverPointCandidates(one, one, viewport);
      expect(points).toEqual([
        { x: 60, y: 20 },
        { x: 35, y: 20 },
        { x: 85, y: 20 },
        { x: 60, y: 15 },
        { x: 60, y: 25 },
      ]);
    });

    it('ignores a first line box with no size', () => {
      const points = hoverPointCandidates(box(0, 0, 100, 40), box(100, 0, 0, 20), viewport);
      expect(points).toHaveLength(5);
      expect(points).not.toContainEqual({ x: 100, y: 10 });
    });

    it('drops points outside the viewport', () => {
      const points = hoverPointCandidates(box(-100, 700, 200, 40), undefined, viewport);
      expect(points).toEqual([{ x: 0, y: 710 }]);
    });
  });
});
