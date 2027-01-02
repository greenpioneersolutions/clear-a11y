import {
  FRAME_TIMES_MS,
  FRAME_WINDOW_MS,
  frameEvidence,
  framesDiffer,
  MOVING_MAX_MS,
  type MovingMeasure,
  movingTimeUntil,
} from './moving-frames.js';
import type { RgbaImage } from './pixels.js';

const solid = (width: number, height: number, v: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([v, v, v, 255], i * 4);
  return { width, height, data };
};

describe('moving background frames (#188 lead 3)', () => {
  it('takes 5 to 8 frames over a bounded window, in order, starting at 0', () => {
    expect(FRAME_TIMES_MS.length).toBeGreaterThanOrEqual(5);
    expect(FRAME_TIMES_MS.length).toBeLessThanOrEqual(8);
    expect(FRAME_TIMES_MS[0]).toBe(0);
    expect([...FRAME_TIMES_MS].sort((a, b) => a - b)).toEqual([...FRAME_TIMES_MS]);
    expect(FRAME_WINDOW_MS).toBe(FRAME_TIMES_MS[FRAME_TIMES_MS.length - 1]);
    expect(FRAME_WINDOW_MS).toBeLessThanOrEqual(10_000);
  });

  it('spaces the frames unevenly, so a regular animation cannot hide in the gaps', () => {
    const steps = FRAME_TIMES_MS.slice(1).map((t, i) => t - (FRAME_TIMES_MS[i] ?? 0));
    expect(new Set(steps).size).toBeGreaterThan(1);
  });

  describe('framesDiffer', () => {
    it('is false for the same pixels and for anti-aliasing noise', () => {
      const a = solid(20, 10, 200);
      expect(framesDiffer(a, solid(20, 10, 200))).toBe(false);
      expect(framesDiffer(a, solid(20, 10, 206))).toBe(false);
      const one = solid(20, 10, 200);
      one.data.set([0, 0, 0, 255], 0);
      expect(framesDiffer(a, one)).toBe(false);
    });

    it('is true when the background changes or the size does', () => {
      const a = solid(20, 10, 200);
      expect(framesDiffer(a, solid(20, 10, 120))).toBe(true);
      expect(framesDiffer(a, solid(21, 10, 200))).toBe(true);
      const part = solid(20, 10, 200);
      for (let i = 0; i < 20; i++) part.data.set([40, 40, 40, 255], i * 4);
      expect(framesDiffer(a, part)).toBe(true);
    });

    it('treats two empty images as the same', () => {
      expect(framesDiffer(solid(0, 0, 0), solid(0, 0, 0))).toBe(false);
    });
  });

  it('gives the frames a quarter of the time left, at most its ceiling', () => {
    expect(movingTimeUntil(1_000, 20_000)).toBe(6_000);
    expect(movingTimeUntil(0, 200_000)).toBe(MOVING_MAX_MS);
    expect(movingTimeUntil(500, -10)).toBe(500);
  });

  it('lists every frame in the evidence, with the worst frame and the mode', () => {
    const g = (median: number) => ({
      samples: 300,
      median,
      p10: median - 0.1,
      worst: median - 0.2,
    });
    const m: MovingMeasure = {
      frames: [
        { atMs: 0, glyphs: g(9.123), complete: true, backgrounds: [] },
        { atMs: 900, glyphs: g(1.234), complete: true, backgrounds: [] },
        { atMs: 2100, glyphs: undefined, complete: false, backgrounds: [] },
      ],
      controlled: false,
      verdict: { tier: 'likely', failing: 1, measured: 2, worst: 1 },
    };
    expect(frameEvidence(m)).toEqual({
      frames: {
        count: 3,
        windowMs: FRAME_WINDOW_MS,
        mode: 'sampled',
        failing: 1,
        measured: 2,
        worstAtMs: 900,
        ratios: [
          { atMs: 0, median: 9.12, p10: 9.02 },
          { atMs: 900, median: 1.23, p10: 1.13 },
          { atMs: 2100, median: null, p10: null },
        ],
      },
    });
  });
});
