import { contrastRatio, diffStats, focusChange, isOnlyShift, maxContrastChange } from './pixels.js';
import type { RgbaImage } from './png.js';

/** A width x height image filled with one color, with optional per-pixel overrides. */
function image(
  width: number,
  height: number,
  fill: [number, number, number],
  overrides: Record<number, [number, number, number]> = {},
): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = overrides[i] ?? fill;
    data.set([r, g, b, 255], i * 4);
  }
  return { width, height, data };
}

const WHITE: [number, number, number] = [255, 255, 255];
const BLUE: [number, number, number] = [0x1a, 0x5f, 0xb4];
const LIGHT_GRAY: [number, number, number] = [0xdd, 0xdd, 0xdd];

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio([0, 0, 0], WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
    expect(contrastRatio([0x76, 0x76, 0x76], WHITE)).toBeCloseTo(4.54, 2);
  });
});

describe('diffStats', () => {
  it('reports identical crops as unchanged', () => {
    expect(diffStats(image(4, 4, WHITE), image(4, 4, WHITE))).toMatchObject({
      changed: 0,
      bbox: null,
    });
  });

  it('counts changed pixels and their bounding box, ignoring tiny noise', () => {
    const a = image(4, 4, WHITE);
    const b = image(4, 4, WHITE, { 5: BLUE, 6: BLUE, 10: [250, 250, 250] });
    expect(diffStats(a, b)).toMatchObject({
      total: 16,
      changed: 2,
      bbox: { x: 1, y: 1, width: 2, height: 1 },
    });
  });

  it('rejects images of different sizes', () => {
    expect(() => diffStats(image(2, 2, WHITE), image(3, 2, WHITE))).toThrow(/sizes differ/);
  });
});

describe('focusChange', () => {
  it('rates a blue outline on white as strong', () => {
    const ring = Object.fromEntries(
      [0, 1, 2, 3, 4, 7, 8, 11, 12, 13, 14, 15].map((i) => [i, BLUE]),
    );
    const fc = focusChange(image(4, 4, WHITE), image(4, 4, WHITE, ring));
    expect(fc.changed).toBe(12);
    expect(fc.strong).toBe(12);
    expect(fc.maxContrast).toBeGreaterThan(6);
  });

  it('rates a light-gray outline on white as weak (below 3:1)', () => {
    const fc = focusChange(
      image(4, 4, WHITE),
      image(4, 4, WHITE, { 0: LIGHT_GRAY, 1: LIGHT_GRAY }),
    );
    expect(fc.changed).toBe(2);
    expect(fc.strong).toBe(0);
    expect(
      maxContrastChange(image(4, 4, WHITE), image(4, 4, WHITE, { 0: LIGHT_GRAY })),
    ).toBeLessThan(3);
  });
});

type Color = [number, number, number];
const BLACK: Color = [0, 0, 0];

/** A canvas with rectangles painted in order: [x, y, width, height, color]. */
function paint(width: number, height: number, rects: [number, number, number, number, Color][]) {
  const img = image(width, height, WHITE);
  for (const [x0, y0, w, h, [r, g, b]] of rects) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) img.data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return img;
}

/** A 40x20 button: a black frame `border` px thick from (4,4), with a "glyph" block inside. */
function button(
  border: number,
  glyphX: number,
  extra: [number, number, number, number, Color][] = [],
) {
  const frame: [number, number, number, number, Color][] = [
    [4, 4, 32, border, BLACK],
    [4, 16 - border, 32, border, BLACK],
    [4, 4, border, 12, BLACK],
    [36 - border, 4, border, 12, BLACK],
  ];
  return paint(40, 20, [...frame, [glyphX, 8, 6, 4, BLACK], [glyphX + 8, 8, 2, 4, BLUE], ...extra]);
}

describe('isOnlyShift', () => {
  it('is true when the box looks the same and the text inside only moved by a pixel', () => {
    // GDS "Focus not visible": a 2 px border becomes a 1 px border plus a 1 px outline, so the
    // frame is unchanged and the label moves 1 px to the left.
    expect(isOnlyShift(button(2, 12), button(2, 11))).toBe(true);
  });

  it('is false when nothing changed (no indicator, not a shift)', () => {
    expect(isOnlyShift(button(2, 12), button(2, 12))).toBe(false);
  });

  it('is false when a ring in a new color appears', () => {
    const ring: [number, number, number, number, Color][] = [
      [1, 1, 38, 2, BLUE],
      [1, 17, 38, 2, BLUE],
      [1, 1, 2, 18, BLUE],
      [37, 1, 2, 18, BLUE],
    ];
    expect(isOnlyShift(button(2, 12), button(2, 11, ring))).toBe(false);
  });

  it('is false when a ring the same color as the border is drawn right next to it', () => {
    // Every new pixel has a black pixel within 2 px, but the ring is new ink.
    const ring: [number, number, number, number, Color][] = [
      [2, 2, 36, 2, BLACK],
      [2, 16, 36, 2, BLACK],
      [2, 2, 2, 16, BLACK],
      [36, 2, 2, 16, BLACK],
    ];
    expect(isOnlyShift(button(2, 12), button(2, 12, ring))).toBe(false);
  });

  it('is false when the background changes color', () => {
    expect(isOnlyShift(button(2, 12), button(2, 12, [[6, 6, 28, 8, LIGHT_GRAY]]))).toBe(false);
  });

  it('rejects images of different sizes', () => {
    expect(() => isOnlyShift(image(2, 2, WHITE), image(3, 2, WHITE))).toThrow(/sizes differ/);
  });
});
