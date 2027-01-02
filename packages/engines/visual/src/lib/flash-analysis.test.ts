import {
  analyzeFlashes,
  AREA_LIMIT_PX,
  areaSum,
  FLASH,
  pixelLuminance,
  pixelRed,
  rollingCounts,
  summedArea,
  toCells,
  transitionFrames,
  type CellFrame,
  type CellRecording,
} from './flash-analysis.js';
import type { RgbaImage } from './pixels.js';

/** Relative luminance of #595959 and #808080, the seeded fixture's two greys. */
const DARK = pixelLuminance(0x59, 0x59, 0x59);
const LIGHT = pixelLuminance(0x80, 0x80, 0x80);

/** A square wave: `period` frames long, half low and half high, for `frames` frames. */
const square = (frames: number, period: number, low: number, high: number): number[] =>
  Array.from({ length: frames }, (_, k) => (k % period < period / 2 ? low : high));

interface Block {
  /** Cells: x, y, width, height. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Value of the block's cells in frame k. */
  lum: (k: number) => number;
  red?: (k: number) => number;
}

/** A recording `cols` x `rows` cells of 8 CSS px, a static background with blocks painted on. */
function recording(
  cols: number,
  rows: number,
  frames: number,
  blocks: Block[],
  bg = 1,
): CellRecording {
  const out: CellFrame[] = [];
  for (let k = 0; k < frames; k++) {
    const lum = new Float32Array(cols * rows).fill(bg);
    const red = new Float32Array(cols * rows);
    for (const b of blocks)
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          lum[y * cols + x] = b.lum(k);
          red[y * cols + x] = b.red?.(k) ?? 0;
        }
    out.push({ lum, red });
  }
  return { cols, rows, cellPx: 8, frames: out };
}

/** 4 flashes a second at 30 fps: 8 transitions, one every 3.75 frames. */
const fourHz = (k: number) => (Math.floor((k * 8) / 30) % 2 ? LIGHT : DARK);

describe('pixel values', () => {
  it('gives the WCAG relative luminance', () => {
    expect(pixelLuminance(0, 0, 0)).toBe(0);
    expect(pixelLuminance(255, 255, 255)).toBeCloseTo(1, 5);
    expect(DARK).toBeCloseTo(0.0999, 3);
    expect(LIGHT).toBeCloseTo(0.2159, 3);
    expect(LIGHT - DARK).toBeGreaterThan(FLASH.luminanceThreshold);
  });

  it("gives IRIS's red value only for saturated red", () => {
    expect(pixelRed(255, 0, 0)).toBeCloseTo(320, 5);
    expect(pixelRed(0, 0, 0)).toBe(0);
    expect(pixelRed(255, 255, 255)).toBe(0);
    // Orange: red is less than 80% of the sum in linear light.
    expect(pixelRed(255, 160, 0)).toBe(0);
    expect(pixelRed(200, 20, 20)).toBeGreaterThan(FLASH.redThreshold);
  });

  it('averages pixels into cells, over white where transparent, dropping partial cells', () => {
    const img: RgbaImage = { width: 20, height: 9, data: new Uint8Array(20 * 9 * 4) };
    // Left 8 x 8 opaque black; everything else transparent.
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) img.data[(y * 20 + x) * 4 + 3] = 255;
    const cells = toCells(img, 8);
    expect([cells.cols, cells.rows]).toEqual([2, 1]);
    expect(cells.lum[0]).toBe(0);
    expect(cells.lum[1]).toBeCloseTo(1, 5);
  });
});

describe('transitionFrames (after IRIS CheckTransition)', () => {
  const opts = { threshold: 0.1, darkLimit: 0.8, fps: 30 };

  it('counts each change of direction that reaches the threshold once', () => {
    // 2 frames dark, 2 light: a transition every 2 frames.
    expect(transitionFrames(square(12, 4, 0.1, 0.3), opts)).toEqual([2, 4, 6, 8, 10]);
  });

  it('adds up small steps in one direction, holds included, until they reach the threshold', () => {
    const v = [0, 0.04, 0.04, 0.08, 0.12, 0.16, 0.2];
    expect(transitionFrames(v, opts)).toEqual([4]);
  });

  it('ignores changes below the threshold', () => {
    expect(transitionFrames(square(30, 4, 0.2, 0.25), opts)).toEqual([]);
  });

  it('ignores a change whose darker end is at or above 0.8 (both states too bright)', () => {
    expect(transitionFrames(square(30, 4, 0.82, 1), opts)).toEqual([]);
    // Red has no dark limit.
    expect(transitionFrames(square(12, 4, 280, 320), { threshold: 20, fps: 30 })).toHaveLength(5);
  });

  it('uses the darker end of the whole change, not of the last two frames', () => {
    // 0.75 -> 0.9 in small steps: the last step is 0.85 -> 0.9, but the change started at 0.75.
    expect(transitionFrames([0.75, 0.8, 0.85, 0.9], opts)).toEqual([3]);
  });

  it('lets changes older than one second drop out, so a slow fade is no flash', () => {
    const fade = Array.from({ length: 90 }, (_, k) => k * 0.002);
    expect(transitionFrames(fade, opts)).toEqual([]);
  });
});

describe('rollingCounts', () => {
  it('counts transitions in the one second ending at each frame', () => {
    const counts = rollingCounts([1, 2, 31, 32, 33], 40, 30);
    expect(counts[1]).toBe(1);
    expect(counts[30]).toBe(2);
    expect(counts[31]).toBe(2);
    expect(counts[33]).toBe(3);
  });
});

describe('summedArea', () => {
  it('sums any rectangle', () => {
    const grid = [1, 2, 3, 4, 5, 6];
    const sat = summedArea(grid, 3, 2);
    expect(areaSum(sat, 3, 0, 0, 3, 2)).toBe(21);
    expect(areaSum(sat, 3, 1, 0, 2, 2)).toBe(16);
    expect(areaSum(sat, 3, 2, 1, 1, 1)).toBe(6);
  });
});

describe('analyzeFlashes', () => {
  it('has the WCAG area limit: a quarter of 341 x 256 CSS px', () => {
    expect(AREA_LIMIT_PX).toBe(21_824);
  });

  it('finds a 176 px square flashing four times a second: over the limit, controlled, coherent', () => {
    // 22 x 22 cells = 176 x 176 CSS px, on a 60 x 40 cell page.
    const rec = recording(60, 40, 91, [{ x: 5, y: 6, w: 22, h: 22, lum: fourHz }]);
    const [m] = analyzeFlashes(rec);
    expect(m).toMatchObject({ kind: 'general', level: 'over', controlled: true });
    expect(m?.transitions).toBe(8);
    expect(m?.coherence).toBe(1);
    expect(m?.areaPx).toBeGreaterThanOrEqual(AREA_LIMIT_PX);
    // Where it flashes: the square itself.
    expect(m?.box).toEqual({ x: 40, y: 48, width: 176, height: 176 });
  });

  it('finds nothing for the same flash on a square too small for the limit', () => {
    // 15 x 15 cells = 120 x 120 CSS px (14,400 px²).
    const rec = recording(60, 40, 91, [{ x: 5, y: 6, w: 15, h: 15, lum: fourHz }]);
    expect(analyzeFlashes(rec)).toEqual([]);
  });

  it('reports a square of about 80% of the limit as near', () => {
    // 17 x 17 cells = 136 x 136 CSS px (18,496 px²).
    const rec = recording(60, 40, 91, [{ x: 5, y: 6, w: 17, h: 17, lum: fourHz }]);
    expect(analyzeFlashes(rec)).toEqual([expect.objectContaining({ level: 'near' })]);
  });

  it('finds a flash in a thin wide strip that fills a 336 x 72 px rectangle', () => {
    const rec = recording(60, 40, 91, [{ x: 2, y: 3, w: 44, h: 10, lum: fourHz }]);
    expect(analyzeFlashes(rec)).toEqual([expect.objectContaining({ level: 'over' })]);
  });

  it('finds nothing at three flashes a second or fewer', () => {
    // Exactly 3 flashes a second: 6 transitions, the most allowed.
    const threeHz = (k: number) => (Math.floor((k * 6) / 30) % 2 ? LIGHT : DARK);
    expect(
      analyzeFlashes(recording(60, 40, 91, [{ x: 5, y: 6, w: 22, h: 22, lum: threeHz }])),
    ).toEqual([]);
    const oneHz = (k: number) => (Math.floor((k * 2) / 30) % 2 ? LIGHT : DARK);
    expect(
      analyzeFlashes(recording(60, 40, 91, [{ x: 5, y: 6, w: 22, h: 22, lum: oneHz }])),
    ).toEqual([]);
  });

  it('finds nothing for a large area changing by less than 10%', () => {
    const soft = (k: number) => (Math.floor((k * 10) / 30) % 2 ? 0.235 : 0.181);
    expect(
      analyzeFlashes(recording(60, 40, 91, [{ x: 0, y: 0, w: 60, h: 25, lum: soft }])),
    ).toEqual([]);
  });

  it('finds nothing for a flash that lasts under one second with six transitions', () => {
    const burst = (k: number) => (k < 24 ? fourHz(k) : DARK);
    expect(
      analyzeFlashes(recording(60, 40, 91, [{ x: 5, y: 6, w: 22, h: 22, lum: burst }])),
    ).toEqual([]);
  });

  it('finds a red flash against black that is dark enough to be no general flash', () => {
    // Saturated red on black: luminance changes by about 0.05, the red value by 160.
    const lum = (k: number) => (fourHz(k) === LIGHT ? 0.05 : 0);
    const red = (k: number) => (fourHz(k) === LIGHT ? 160 : 0);
    const rec = recording(60, 40, 91, [{ x: 5, y: 6, w: 22, h: 22, lum, red }], 0);
    expect(analyzeFlashes(rec)).toEqual([
      expect.objectContaining({ kind: 'red', level: 'over', controlled: true }),
    ]);
  });

  it('marks a flash in cells that changed while page time was stopped as not controlled', () => {
    const rec = recording(60, 40, 91, [{ x: 5, y: 6, w: 22, h: 22, lum: fourHz }]);
    const uncontrolled = new Uint8Array(60 * 40);
    for (let y = 6; y < 28; y++) for (let x = 5; x < 27; x++) uncontrolled[y * 60 + x] = 1;
    expect(analyzeFlashes(rec, { uncontrolled })).toEqual([
      expect.objectContaining({ level: 'over', controlled: false }),
    ]);
  });

  it('gives a fast-moving stripe pattern a low coherence', () => {
    // Vertical stripes 4 cells wide, moving one cell a frame, over a 60 x 30 cell area.
    const frames: CellFrame[] = [];
    for (let k = 0; k < 91; k++) {
      const lum = new Float32Array(60 * 30);
      for (let y = 0; y < 30; y++)
        for (let x = 0; x < 60; x++) lum[y * 60 + x] = Math.floor((x + k) / 4) % 2 ? 1 : 0;
      frames.push({ lum, red: new Float32Array(60 * 30) });
    }
    const found = analyzeFlashes({ cols: 60, rows: 30, cellPx: 8, frames });
    for (const m of found) expect(m.coherence).toBeLessThan(FLASH.minCoherence);
  });

  it('needs at least a few frames and a non-empty grid', () => {
    expect(analyzeFlashes({ cols: 0, rows: 0, cellPx: 8, frames: [] })).toEqual([]);
    expect(
      analyzeFlashes(recording(60, 40, 5, [{ x: 0, y: 0, w: 60, h: 40, lum: fourHz }])),
    ).toEqual([]);
  });
});
