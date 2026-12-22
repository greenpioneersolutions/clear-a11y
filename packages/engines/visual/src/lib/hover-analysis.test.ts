import {
  coverConfirmed,
  gapBetween,
  inkShare,
  pathSamples,
  pickTriggers,
  pointerPath,
  segmentSteps,
  triggerGroups,
  type Point,
} from './hover-analysis.js';
import type { Box } from './geometry.js';
import type { RgbaImage } from './pixels.js';

const t = (signature: string, id: number) => ({ signature, id });

describe('triggerGroups', () => {
  it('groups copies of one component, in the order each first appears', () => {
    const groups = triggerGroups([t('icon', 1), t('menu', 2), t('icon', 3), t('legacy', 4)]);
    expect(groups.map((g) => g.map((x) => x.id))).toEqual([[1, 3], [2], [4]]);
  });

  it('returns nothing for no triggers', () => {
    expect(triggerGroups([])).toEqual([]);
  });
});

describe('pickTriggers', () => {
  it('tests one of each component first: 20 copies of an icon do not hide the different one', () => {
    const icons = Array.from({ length: 20 }, (_, i) => t('icon', i + 1));
    const pick = pickTriggers([...icons, t('legacy', 21)], 6);
    expect(pick.picked.map((x) => x.id)).toEqual([1, 21, 2, 3, 4, 5]);
    expect(pick).toMatchObject({ found: 21, groups: 2, groupsLeft: 0 });
  });

  it('counts the components the cap left untested', () => {
    const kinds = Array.from({ length: 8 }, (_, i) => t(`kind-${i}`, i + 1));
    const pick = pickTriggers(kinds, 6);
    expect(pick.picked).toHaveLength(6);
    expect(pick.groupsLeft).toBe(2);
  });

  it('picks nothing with a cap of 0', () => {
    expect(pickTriggers([t('icon', 1)], 0)).toMatchObject({ picked: [], groupsLeft: 1 });
  });
});

describe('gapBetween', () => {
  const a: Box = { x: 0, y: 0, width: 100, height: 40 };

  it('is 0 for boxes that touch or overlap', () => {
    expect(gapBetween(a, { x: 0, y: 40, width: 200, height: 60 })).toBe(0);
    expect(gapBetween(a, { x: 50, y: 20, width: 200, height: 60 })).toBe(0);
    expect(gapBetween(a, { x: 100, y: 0, width: 50, height: 40 })).toBe(0);
  });

  it('is the vertical gap for a tooltip 8px below', () => {
    expect(gapBetween(a, { x: 0, y: 48, width: 300, height: 60 })).toBe(8);
  });

  it('is the corner distance for diagonal boxes', () => {
    expect(gapBetween(a, { x: 103, y: 44, width: 10, height: 10 })).toBe(5);
  });
});

/** Every point of `points`, and every point between them, lies in `a` or `b`. */
function staysInside(points: Point[], a: Box, b: Box): boolean {
  const inBox = (p: Point, r: Box) =>
    p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
  return pathSamples(points, 1, 10_000).every((p) => inBox(p, a) || inBox(p, b));
}

describe('pointerPath', () => {
  const trigger: Box = { x: 20, y: 20, width: 120, height: 32 };
  const start = { x: 80, y: 36 };

  it('crosses the shared edge of a tooltip right below the trigger, staying inside both boxes', () => {
    const content: Box = { x: 20, y: 52, width: 300, height: 60 };
    const path = pointerPath(trigger, content, start);
    expect(path.inside).toBe(true);
    expect(path.gap).toBe(0);
    expect(path.points[0]).toEqual(start);
    expect(path.points.at(-1)).toEqual({ x: 170, y: 82 });
    expect(staysInside(path.points, trigger, content)).toBe(true);
  });

  it('moves sideways onto content beside the trigger', () => {
    const content: Box = { x: 140, y: 0, width: 200, height: 80 };
    const path = pointerPath(trigger, content, start);
    expect(path.inside).toBe(true);
    expect(staysInside(path.points, trigger, content)).toBe(true);
  });

  it('starts at the trigger point when the shared stretch is off to the side', () => {
    const content: Box = { x: 120, y: 52, width: 300, height: 60 };
    const path = pointerPath(trigger, content, start);
    expect(path.inside).toBe(true);
    expect(staysInside(path.points, trigger, content)).toBe(true);
  });

  it('works for content that overlaps the trigger', () => {
    const content: Box = { x: 60, y: 40, width: 200, height: 60 };
    const path = pointerPath(trigger, content, start);
    expect(path.inside).toBe(true);
    expect(staysInside(path.points, trigger, content)).toBe(true);
  });

  it('is not inside with a gap: it heads for the nearest edge, then the center', () => {
    const content: Box = { x: 20, y: 60, width: 300, height: 60 };
    const path = pointerPath(trigger, content, start);
    expect(path).toMatchObject({ inside: false, gap: 8 });
    expect(path.points).toEqual([start, { x: 80, y: 61 }, { x: 170, y: 90 }]);
  });

  it('treats a sliver under half a pixel from fractional layout as touching', () => {
    const path = pointerPath(trigger, { x: 20, y: 52.3, width: 300, height: 60 }, start);
    expect(path).toMatchObject({ inside: true, gap: 0.3 });
  });

  it('is not inside when the boxes only meet at a corner or share under 4px', () => {
    expect(pointerPath(trigger, { x: 140, y: 52, width: 100, height: 40 }, start).inside).toBe(
      false,
    );
    expect(pointerPath(trigger, { x: 138, y: 52, width: 100, height: 40 }, start).inside).toBe(
      false,
    );
  });
});

describe('pathSamples', () => {
  it('samples every few px along each segment, both ends included', () => {
    const pts = pathSamples([
      { x: 0, y: 0 },
      { x: 0, y: 8 },
      { x: 8, y: 8 },
    ]);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts.at(-1)).toEqual({ x: 8, y: 8 });
    expect(pts).toHaveLength(5);
  });

  it('caps the number of samples, keeping both ends', () => {
    const pts = pathSamples(
      [
        { x: 0, y: 0 },
        { x: 10_000, y: 0 },
      ],
      1,
      50,
    );
    expect(pts).toHaveLength(50);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts.at(-1)).toEqual({ x: 10_000, y: 0 });
  });

  it('returns nothing for an empty path', () => {
    expect(pathSamples([])).toEqual([]);
  });
});

describe('segmentSteps', () => {
  it('takes about one step every 6px, between 1 and 20', () => {
    expect(segmentSteps({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(1);
    expect(segmentSteps({ x: 0, y: 0 }, { x: 60, y: 0 })).toBe(10);
    expect(segmentSteps({ x: 0, y: 0 }, { x: 600, y: 0 })).toBe(20);
  });
});

/** A white image with `ink` dark pixels in its first rows. */
function image(width: number, height: number, ink = 0): RgbaImage {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < ink; i++) {
    data[i * 4] = 26;
    data[i * 4 + 1] = 26;
    data[i * 4 + 2] = 26;
  }
  return { width, height, data };
}

describe('inkShare and coverConfirmed', () => {
  it('finds text drawn under the content', () => {
    const under = image(100, 40, 400);
    expect(inkShare(under)).toEqual({ ink: 400, share: 0.1 });
    expect(coverConfirmed(under)).toBe(true);
  });

  it('finds nothing on an empty background, or a few stray edge pixels', () => {
    expect(coverConfirmed(image(100, 40))).toBe(false);
    expect(coverConfirmed(image(100, 40, 5))).toBe(false);
  });

  it('leaves the trigger out', () => {
    // The dark pixels are all in the first 4 rows, which the trigger covers.
    expect(coverConfirmed(image(100, 40, 400), { x: 0, y: 0, width: 100, height: 4 })).toBe(false);
  });

  it('treats light text on a dark background the same way', () => {
    const under = image(100, 40);
    for (let i = 0; i < under.width * under.height; i++) {
      const dark = i >= 400;
      if (dark) {
        under.data[i * 4] = 20;
        under.data[i * 4 + 1] = 20;
        under.data[i * 4 + 2] = 20;
      }
    }
    expect(coverConfirmed(under)).toBe(true);
  });

  it('handles an empty capture', () => {
    expect(inkShare({ width: 0, height: 0, data: new Uint8Array(0) })).toEqual({
      ink: 0,
      share: 0,
    });
  });
});
