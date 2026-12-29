import {
  coloursCovering,
  MAX_SCORE_PIXELS,
  otsuThreshold,
  textLikelihood,
  toGray,
  type PixelImage,
} from './pixel-text.js';
import { PIXEL_TEXT_MIN } from '../rules/image-of-text.js';

// Small synthetic images: printed words from a 5 × 7 pixel font, a smooth gradient, seeded
// noise and a bar chart. No files, no browser.

const FONT: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
};

type Rgb = readonly [number, number, number];

function blank(
  width: number,
  height: number,
  bg: Rgb,
  alpha = 255,
): PixelImage & { data: Uint8Array } {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data.set([bg[0], bg[1], bg[2], alpha], i * 4);
  }
  return { width, height, data };
}

/**
 * Lines of words in the 5 × 7 font, each font pixel drawn `scale` pixels wide. Each row is
 * nudged up to one pixel left or right, as the curves and anti-aliasing of real type make rows
 * differ: rows of a plain block font repeat exactly, like bars, which the score reads as a chart.
 */
function wordsImage(
  lines: readonly string[],
  o: { scale?: number; fg?: Rgb; bg?: Rgb; width?: number; height?: number; bgAlpha?: number } = {},
): PixelImage {
  const scale = o.scale ?? 3;
  const fg = o.fg ?? [20, 20, 20];
  const bg = o.bg ?? [255, 255, 255];
  const advance = 7 * scale;
  const lineHeight = 11 * scale;
  const margin = 4 * scale;
  const longest = Math.max(...lines.map((l) => l.length));
  const width = o.width ?? longest * advance + 2 * margin;
  const height = o.height ?? lines.length * lineHeight + 2 * margin;
  const img = blank(width, height, bg, o.bgAlpha ?? 255);
  lines.forEach((line, li) => {
    const top = margin + li * lineHeight;
    [...line].forEach((ch, ci) => {
      const glyph = FONT[ch];
      if (!glyph) return;
      for (let gy = 0; gy < 7; gy++) {
        for (let sy = 0; sy < scale; sy++) {
          const y = top + gy * scale + sy;
          const lean = Math.round(Math.sin(y * 1.3));
          for (let gx = 0; gx < 5; gx++) {
            if (glyph[gy]?.[gx] !== '#') continue;
            for (let sx = 0; sx < scale; sx++) {
              const x = margin + ci * advance + gx * scale + sx + lean;
              if (x >= 0 && x < width && y >= 0 && y < height) {
                img.data.set([fg[0], fg[1], fg[2], 255], (y * width + x) * 4);
              }
            }
          }
        }
      }
    });
  });
  return img;
}

/** A smooth two-way gradient, like an evening sky. */
function gradientImage(width: number, height: number): PixelImage {
  const img = blank(width, height, [0, 0, 0]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const r = Math.round(40 + (200 * x) / width);
      const g = Math.round(60 + (120 * y) / height);
      const b = Math.round(160 - (100 * x) / width);
      img.data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return img;
}

/** Seeded colour noise over a gradient: the texture of a photo. */
function photoImage(width: number, height: number, seed = 7): PixelImage {
  const img = gradientImage(width, height);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) {
      const v = (img.data[i * 4 + c] as number) + Math.round((rnd() - 0.5) * 90);
      (img.data as Uint8Array)[i * 4 + c] = Math.max(0, Math.min(255, v));
    }
  }
  return img;
}

/** Solid bars of different heights on white: a bar chart without labels. */
function barsImage(width: number, height: number): PixelImage {
  const img = blank(width, height, [255, 255, 255]);
  const bars = 6;
  const step = Math.floor(width / bars);
  for (let b = 0; b < bars; b++) {
    const top = Math.floor(height * (0.8 - 0.12 * b));
    for (let y = Math.max(0, top); y < height - 4; y++) {
      for (let x = b * step + 4; x < (b + 1) * step - 4; x++) {
        img.data.set([26, 95, 180, 255], (y * width + x) * 4);
      }
    }
  }
  return img;
}

describe('textLikelihood', () => {
  it('scores a line of printed words high', () => {
    const r = textLikelihood(wordsImage(['SALE ON TODAY']));
    expect(r.score).toBeGreaterThanOrEqual(PIXEL_TEXT_MIN);
    expect(r.features.lines).toBe(1);
    expect(r.features.colours).toBeLessThanOrEqual(3);
  });

  it('scores two lines, light words on a dark banner, and words on a transparent background', () => {
    const two = textLikelihood(wordsImage(['SALE ON TODAY', 'DEALS ON TENTS']));
    expect(two.score).toBeGreaterThanOrEqual(PIXEL_TEXT_MIN);
    expect(two.features.lines).toBe(2);
    expect(
      textLikelihood(wordsImage(['SALE ON TODAY'], { fg: [255, 255, 255], bg: [31, 77, 43] }))
        .score,
    ).toBeGreaterThanOrEqual(PIXEL_TEXT_MIN);
    expect(
      textLikelihood(wordsImage(['SALE ON TODAY'], { bgAlpha: 0 })).score,
    ).toBeGreaterThanOrEqual(PIXEL_TEXT_MIN);
  });

  it('scores small words (a 14 px line) high', () => {
    expect(
      textLikelihood(wordsImage(['SALE ON TODAY'], { scale: 2 })).score,
    ).toBeGreaterThanOrEqual(PIXEL_TEXT_MIN);
  });

  it('scores a smooth gradient zero: no strokes at all', () => {
    const r = textLikelihood(gradientImage(300, 100));
    expect(r.score).toBe(0);
    expect(r.features.lines).toBe(0);
  });

  it('scores photo-like noise near zero: hundreds of colours and no flat areas', () => {
    const r = textLikelihood(photoImage(300, 100));
    expect(r.score).toBeLessThan(0.1);
    expect(r.features.colours).toBeGreaterThan(160);
    expect(r.features.flat).toBeLessThan(0.25);
  });

  it('scores a bar chart near zero: its rows repeat, which letters do not', () => {
    const r = textLikelihood(barsImage(300, 120));
    expect(r.score).toBeLessThan(0.1);
    expect(r.features.repeat).toBeGreaterThan(0.9);
  });

  it('averages a large image down before measuring it, and still reads its words', () => {
    const big = wordsImage(['SALE ON TODAY'], { scale: 12 });
    expect(big.width * big.height).toBeGreaterThan(MAX_SCORE_PIXELS);
    const g = toGray(big);
    expect(g.width * g.height).toBeLessThanOrEqual(MAX_SCORE_PIXELS);
    expect(textLikelihood(big).score).toBeGreaterThanOrEqual(PIXEL_TEXT_MIN);
  });

  it('finishes a 2000 × 1500 photo without measuring every pixel', () => {
    const huge = photoImage(2000, 1500);
    expect(toGray(huge).lum.length).toBeLessThanOrEqual(MAX_SCORE_PIXELS);
    expect(textLikelihood(huge).score).toBeLessThan(0.1);
  });

  it('returns zero for images too small to hold a word, blank images and short data', () => {
    expect(textLikelihood(wordsImage(['SALE'], { width: 6, height: 6 })).score).toBe(0);
    expect(textLikelihood(gradientImage(1, 1)).score).toBe(0);
    expect(
      textLikelihood({ width: 40, height: 20, data: new Uint8Array(40 * 20 * 4).fill(255) }).score,
    ).toBe(0);
    expect(textLikelihood({ width: 40, height: 20, data: new Uint8Array(10) }).score).toBe(0);
  });
});

describe('pixel helpers', () => {
  it('blends transparent pixels over white', () => {
    const g = toGray({ width: 1, height: 1, data: [0, 0, 0, 0] });
    expect(g.lum[0]).toBe(255);
  });

  it('counts the colour bins that cover 90% of the pixels', () => {
    expect(coloursCovering(new Uint16Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 2]))).toBe(1);
    expect(coloursCovering(new Uint16Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBe(9);
  });

  it("splits two tones with Otsu's threshold", () => {
    const t = otsuThreshold(new Uint8Array([10, 12, 11, 200, 210, 205]));
    expect(t).toBeGreaterThanOrEqual(12);
    expect(t).toBeLessThan(200);
  });
});
