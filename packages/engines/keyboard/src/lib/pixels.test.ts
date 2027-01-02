import {
  contrastRatio,
  diffStats,
  focusChange,
  isOnlyShift,
  maxContrastChange,
  ringContrast,
} from './pixels.js';
import type { RgbaImage } from './png.js';
import { detectFocusIndicatorContrast } from '../rules/focus-indicator-contrast.js';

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

describe('ringContrast', () => {
  type Color = [number, number, number];
  const W = 20;
  // The element's box in the crop: 8 x 8 at (6, 6), so the crop has 6 px of page around it.
  const BOX = { x: 6, y: 6, width: 8, height: 8 };
  const DARK: Color = [0x1a, 0x1a, 0x1a];
  const GRAY: Color = [0xcc, 0xcc, 0xcc];

  /** Pixels of a 1 px square ring `d` px outside the box (negative: inside it). */
  function ringAt(d: number, color: Color): Record<number, Color> {
    const out: Record<number, Color> = {};
    const x0 = BOX.x - d - 1;
    const y0 = BOX.y - d - 1;
    const x1 = BOX.x + BOX.width + d;
    const y1 = BOX.y + BOX.height + d;
    for (let x = x0; x <= x1; x++) {
      out[y0 * W + x] = color;
      out[y1 * W + x] = color;
    }
    for (let y = y0; y <= y1; y++) {
      out[y * W + x0] = color;
      out[y * W + x1] = color;
    }
    return out;
  }

  /** The box filled with `fill` on a `page` background. */
  function control(page: Color, fill: Color, extra: Record<number, Color> = {}) {
    const px: Record<number, Color> = {};
    for (let y = BOX.y; y < BOX.y + BOX.height; y++)
      for (let x = BOX.x; x < BOX.x + BOX.width; x++) px[y * W + x] = fill;
    return image(W, W, page, { ...px, ...extra });
  }

  it('measures a light-gray ring on a white page and a white control as too faint', () => {
    const r = ringContrast(control(WHITE, WHITE), control(WHITE, WHITE, ringAt(1, GRAY)), BOX);
    expect(r.changed).toBe(44);
    expect(r.contrasting).toBe(0);
    expect(r.ring).toEqual(GRAY);
    expect(r.outside).toEqual(WHITE);
    expect(r.inside).toEqual(WHITE);
    expect(r.outsideRatio).toBe(1.6);
    expect(r.insideRatio).toBe(1.6);
  });

  it('counts a dark-blue ring on white as contrasting', () => {
    const r = ringContrast(control(WHITE, WHITE), control(WHITE, WHITE, ringAt(1, BLUE)), BOX);
    expect(r.contrasting).toBe(r.changed);
    expect(r.outsideRatio).toBeGreaterThanOrEqual(3);
  });

  it('accepts a ring that contrasts with only one side (a white ring inside a blue button)', () => {
    const r = ringContrast(control(WHITE, BLUE), control(WHITE, BLUE, ringAt(-2, WHITE)), BOX);
    expect(r.changed).toBeGreaterThan(0);
    expect(r.contrasting).toBe(r.changed);
    expect(r.outsideRatio).toBe(1);
    expect(r.insideRatio).toBeGreaterThanOrEqual(3);
  });

  it('measures the ring, not the change: a dark border turned light gray is faint', () => {
    // The change from #1a1a1a to #cccccc is large (focusChange rates it strong), but the focused
    // ring has 1.6:1 against both sides.
    const before = control(WHITE, WHITE, ringAt(0, DARK));
    const after = control(WHITE, WHITE, ringAt(0, GRAY));
    expect(focusChange(before, after).strong).toBeGreaterThan(0);
    expect(ringContrast(before, after, BOX).contrasting).toBe(0);
  });

  it("counts the browser-style ring painted over a dot's dark border as contrasting with the page", () => {
    // Chrome paints #005fcc over a 2 px #1a1a1a border: a 2.98:1 change from the unfocused color,
    // but 5.9:1 against the white page, so the ring is easy to see.
    const RING: Color = [0x00, 0x5f, 0xcc];
    const before = control(WHITE, WHITE, ringAt(0, DARK));
    const after = control(WHITE, WHITE, ringAt(0, RING));
    expect(focusChange(before, after).strong).toBe(0);
    const r = ringContrast(before, after, BOX);
    expect(r.contrasting).toBe(r.changed);
  });

  it('ignores text strokes as a fill: a fill must cover a fifth of its side', () => {
    // The whole box changes to a faint tint except a 2-pixel "letter": no inside fill is read.
    const before = control(WHITE, WHITE, { [8 * W + 8]: DARK, [8 * W + 9]: DARK });
    const tint: Color = [0xf0, 0xf0, 0xf0];
    const after = control(WHITE, tint, { [8 * W + 8]: DARK, [8 * W + 9]: DARK });
    const r = ringContrast(before, after, BOX);
    expect(r.inside).toBeNull();
    expect(r.outside).toEqual(WHITE);
    expect(r.contrasting).toBe(0);
  });

  it('reads no fills when nothing is left unchanged', () => {
    const r = ringContrast(image(4, 4, WHITE), image(4, 4, BLUE), {
      x: 1,
      y: 1,
      width: 2,
      height: 2,
    });
    expect(r).toMatchObject({ changed: 16, inside: null, outside: null, contrasting: 0 });
  });

  it('clamps a box that reaches past the crop', () => {
    const r = ringContrast(image(4, 4, WHITE), image(4, 4, WHITE), {
      x: -10,
      y: -10,
      width: 100,
      height: 100,
    });
    expect(r).toMatchObject({ changed: 0, ring: null, inside: WHITE, outside: null });
  });

  it('rejects images of different sizes', () => {
    expect(() => ringContrast(image(2, 2, WHITE), image(3, 2, WHITE), BOX)).toThrow(/sizes differ/);
  });

  /** Whether keyboard/focus-indicator-contrast would report this ring on the 8 x 8 box. */
  const reported = (ring: ReturnType<typeof ringContrast>) =>
    detectFocusIndicatorContrast({
      ring,
      shortSide: BOX.width,
      outlineAuto: false,
      inFrame: false,
      onlyShift: false,
    });

  it('lets the best-contrast tone of a two-tone ring count (Understanding 1.4.11 and 2.4.7)', () => {
    // A 1 px dark ring (box-shadow) right outside the box, with a 2 px light-gray outline around
    // it. The gray is most of the ring and has 1.6:1, but the dark part has over 3:1 against the
    // page, and any part of the indicator with enough contrast is enough.
    const rings = { ...ringAt(1, DARK), ...ringAt(2, GRAY), ...ringAt(3, GRAY) };
    const r = ringContrast(control(WHITE, WHITE), control(WHITE, WHITE, rings), BOX);
    expect(r.ring).toEqual(GRAY);
    expect(r.contrasting).toBe(44);
    expect(r.changed).toBe(44 + 52 + 60);
    expect(reported(r)).toBe(false);
  });

  it('reports a two-tone ring when neither tone reaches 3:1', () => {
    const PALE: Color = [0xe4, 0xe4, 0xe4];
    const rings = { ...ringAt(1, GRAY), ...ringAt(2, PALE), ...ringAt(3, PALE) };
    const r = ringContrast(control(WHITE, WHITE), control(WHITE, WHITE, rings), BOX);
    expect(r.contrasting).toBe(0);
    expect(reported(r)).toBe(true);
  });

  it('names the dominant ring color, not the anti-aliased corner pixels', () => {
    // A 2 px ring whose eight corner pixels are blended with the page, as rounded corners are.
    const BLEND: Color = [0x8c, 0xaf, 0xd9];
    const rings = { ...ringAt(1, BLUE), ...ringAt(2, BLUE) };
    for (const d of [1, 2]) {
      const x0 = BOX.x - d - 1;
      const y0 = BOX.y - d - 1;
      const x1 = BOX.x + BOX.width + d;
      const y1 = BOX.y + BOX.height + d;
      for (const [x, y] of [
        [x0, y0],
        [x1, y0],
        [x0, y1],
        [x1, y1],
      ] as const) {
        rings[y * W + x] = BLEND;
      }
    }
    const r = ringContrast(control(WHITE, WHITE), control(WHITE, WHITE, rings), BOX);
    expect(r.ring).toEqual(BLUE);
    expect(r.outsideRatio).toBeGreaterThanOrEqual(3);
    // The blended corners have under 3:1, but the rest of the ring is plenty.
    expect(r.contrasting).toBe(r.changed - 8);
    expect(reported(r)).toBe(false);
  });

  it('keeps a faint anti-aliased ring reported, with the dominant color in the numbers', () => {
    const SOFT: Color = [0xe8, 0xe8, 0xe8];
    const rings = { ...ringAt(1, GRAY), ...ringAt(2, GRAY) };
    const corner = (BOX.y - 3) * W + (BOX.x - 3);
    rings[corner] = SOFT;
    const r = ringContrast(control(WHITE, WHITE), control(WHITE, WHITE, rings), BOX);
    expect(r.ring).toEqual(GRAY);
    expect(r.outsideRatio).toBe(1.6);
    expect(reported(r)).toBe(true);
  });

  /** A box at the crop's left edge: its ring's left side is off the screen. */
  const EDGE_BOX = { x: 0, y: 6, width: 8, height: 8 };
  function edgeRing(color: Color): Record<number, Color> {
    const out: Record<number, Color> = {};
    // A 1 px ring 1 px outside the box: its top and bottom rows run from the crop's edge (x 0 to
    // 9), and its right column fills the rows between them (y 5 to 14).
    const right = EDGE_BOX.width + 1;
    for (let x = 0; x <= right; x++) {
      out[(EDGE_BOX.y - 2) * W + x] = color;
      out[(EDGE_BOX.y + EDGE_BOX.height + 1) * W + x] = color;
    }
    for (let y = EDGE_BOX.y - 1; y <= EDGE_BOX.y + EDGE_BOX.height; y++) {
      out[y * W + right] = color;
    }
    return out;
  }
  function edgeControl(extra: Record<number, Color> = {}) {
    const px: Record<number, Color> = {};
    for (let y = EDGE_BOX.y; y < EDGE_BOX.y + EDGE_BOX.height; y++)
      for (let x = 0; x < EDGE_BOX.width; x++) px[y * W + x] = WHITE;
    return image(W, W, WHITE, { ...px, ...extra });
  }

  it('measures the visible sides of a ring that is partly off the screen', () => {
    const faint = ringContrast(edgeControl(), edgeControl(edgeRing(GRAY)), EDGE_BOX);
    expect(faint.changed).toBe(10 + 10 + 10);
    expect(faint.contrasting).toBe(0);
    expect(reported(faint)).toBe(true);
    const dark = ringContrast(edgeControl(), edgeControl(edgeRing(BLUE)), EDGE_BOX);
    expect(dark.contrasting).toBe(dark.changed);
    expect(reported(dark)).toBe(false);
  });

  it('leaves a ring with too few pixels on the screen to the focus-visible question', () => {
    // Only three pixels of the ring are in the crop: too few to call it an indicator, so
    // keyboard/focus-not-visible decides (and asks, when the change is weak).
    const px = { [5 * W]: GRAY, [5 * W + 1]: GRAY, [5 * W + 2]: GRAY };
    const r = ringContrast(edgeControl(), edgeControl(px), EDGE_BOX);
    expect(r.changed).toBe(3);
    expect(reported(r)).toBe(false);
  });
});
