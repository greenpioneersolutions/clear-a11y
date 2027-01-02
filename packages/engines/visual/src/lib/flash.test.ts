import { analyzeFlashes, type CellFrame } from './flash-analysis.js';
import { changedCells, gifRecording, scaledCells } from './flash.js';
import type { DecodedGif } from './gif-decode.js';
import type { RgbaImage } from './pixels.js';

/** A `width` x `height` image of one opaque colour. */
const solid = (width: number, height: number, v: number): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([v, v, v, 255], i);
  return { width, height, data };
};

describe('scaledCells', () => {
  it('reduces an image shown larger than its file to cells of the shown size', () => {
    // A 10 x 10 file shown at 40 x 24 CSS px: 5 x 3 cells of 8 px.
    const img = solid(10, 10, 255);
    // Left half black.
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 5; x++) img.data.set([0, 0, 0, 255], (y * 10 + x) * 4);
    const cells = scaledCells(img, 40, 24, 8);
    expect([cells.cols, cells.rows]).toEqual([5, 3]);
    expect(cells.lum[0]).toBe(0);
    expect(cells.lum[4]).toBeCloseTo(1, 5);
  });
});

describe('gifRecording', () => {
  it('plays a GIF on its own timeline at 30 frames a second, at its shown size', () => {
    // Black and white frames of 100 ms, forever: 10 transitions a second.
    const gif: DecodedGif = {
      width: 4,
      height: 4,
      frames: [
        { image: solid(4, 4, 0), delayMs: 100 },
        { image: solid(4, 4, 255), delayMs: 100 },
      ],
      plays: Infinity,
      truncated: false,
    };
    const rec = gifRecording(gif, 200, 200, 91);
    expect(rec.frames).toHaveLength(91);
    expect([rec.cols, rec.rows, rec.cellPx]).toEqual([25, 25, 8]);
    expect(rec.frames[0]?.lum[0]).toBe(0);
    expect(rec.frames[3]?.lum[0]).toBeCloseTo(1, 5);
    const [m] = analyzeFlashes(rec);
    expect(m).toMatchObject({ kind: 'general', level: 'over', controlled: true });
    expect(m?.transitions).toBe(10);
  });

  it('finds nothing for the same GIF shown too small', () => {
    const gif: DecodedGif = {
      width: 4,
      height: 4,
      frames: [
        { image: solid(4, 4, 0), delayMs: 100 },
        { image: solid(4, 4, 255), delayMs: 100 },
      ],
      plays: Infinity,
      truncated: false,
    };
    expect(analyzeFlashes(gifRecording(gif, 100, 100, 91))).toEqual([]);
  });
});

describe('changedCells', () => {
  const frame = (values: number[]): CellFrame => ({
    lum: Float32Array.from(values),
    red: new Float32Array(values.length),
  });

  it('marks cells that differ between still captures, and their neighbours', () => {
    const stills = [frame([0, 0, 0, 0, 0, 0, 0, 0, 0]), frame([0, 0, 0, 0, 0.5, 0, 0, 0, 0])];
    expect(Array.from(changedCells(stills, 0))).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    expect(Array.from(changedCells(stills, 1, 3, 3))).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('ignores differences too small to see', () => {
    expect(Array.from(changedCells([frame([0.2, 0.2]), frame([0.201, 0.2])], 0))).toEqual([0, 0]);
  });
});
