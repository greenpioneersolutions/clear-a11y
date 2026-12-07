import { crc32, deflateSync } from 'node:zlib';
import {
  contrastRatio,
  cropImage,
  decodePng,
  encodePng,
  imageDifference,
  relativeLuminance,
  textContrast,
} from './pixels.js';
import type { Rgb, RgbaImage } from './pixels.js';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const chunk = (type: string, body: Uint8Array): Buffer => {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  out.set(body, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
};

const ihdr = (
  width: number,
  height: number,
  depth: number,
  colorType: number,
  interlace = 0,
): Buffer => {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(width, 0);
  b.writeUInt32BE(height, 4);
  b[8] = depth;
  b[9] = colorType;
  b[12] = interlace;
  return b;
};

/** Builds a PNG from already-filtered scanline bytes (each row: filter byte + data). */
const makePng = (header: Buffer, rows: number[][], extra: Buffer[] = []): Uint8Array =>
  new Uint8Array(
    Buffer.concat([
      SIG,
      chunk('IHDR', header),
      ...extra,
      chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
      chunk('IEND', new Uint8Array(0)),
    ]),
  );

const solid = (width: number, height: number, rgb: Rgb): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  }
  return { width, height, data };
};

const setPixel = (img: RgbaImage, x: number, y: number, rgb: Rgb): void => {
  img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4);
};

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Forward-filters one scanline so decoding must undo it. */
const filterRow = (type: number, row: number[], prev: number[], bpp: number): number[] => [
  type,
  ...row.map((v, x) => {
    const a = x >= bpp ? row[x - bpp] : 0;
    const b = prev[x];
    const c = x >= bpp ? prev[x - bpp] : 0;
    const predict = [0, a, b, (a + b) >> 1, paeth(a, b, c)][type];
    return (v - predict) & 0xff;
  }),
];

describe('encodePng and decodePng', () => {
  it('round-trips RGBA pixels including alpha', () => {
    const data = new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 10, 20, 30, 40, 1, 2, 3, 4, 250, 251, 252, 253,
    ]);
    const decoded = decodePng(encodePng({ width: 3, height: 2, data }));
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(2);
    expect(Array.from(decoded.data)).toEqual(Array.from(data));
  });

  it('round-trips a larger image', () => {
    const img = solid(40, 30, [200, 100, 50]);
    setPixel(img, 39, 29, [1, 2, 3]);
    const decoded = decodePng(encodePng(img));
    expect(Array.from(decoded.data)).toEqual(Array.from(img.data));
  });

  it('writes a valid signature and CRCs', () => {
    const png = Buffer.from(encodePng(solid(2, 2, [9, 9, 9])));
    expect(png.subarray(0, 8).equals(SIG)).toBe(true);
    const len = png.readUInt32BE(8);
    expect(png.readUInt32BE(16 + len)).toBe(crc32(png.subarray(12, 16 + len)));
  });

  it('rejects pixel data of the wrong length when encoding', () => {
    expect(() => encodePng({ width: 2, height: 2, data: new Uint8Array(4) })).toThrow(/length/);
  });

  it('decodes a palette PNG, with transparency', () => {
    const png = makePng(
      ihdr(3, 1, 8, 3),
      [[0, 0, 1, 2]],
      [
        chunk('PLTE', new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255])),
        chunk('tRNS', new Uint8Array([10, 20])),
      ],
    );
    const img = decodePng(png);
    expect(Array.from(img.data)).toEqual([255, 0, 0, 10, 0, 255, 0, 20, 0, 0, 255, 255]);
  });

  it('rejects a palette PNG without a palette', () => {
    expect(() => decodePng(makePng(ihdr(1, 1, 8, 3), [[0, 0]]))).toThrow(/PLTE/);
  });

  it('decodes grayscale and gray+alpha', () => {
    const gray = decodePng(makePng(ihdr(2, 1, 8, 0), [[0, 10, 200]]));
    expect(Array.from(gray.data)).toEqual([10, 10, 10, 255, 200, 200, 200, 255]);
    const ga = decodePng(makePng(ihdr(2, 1, 8, 4), [[0, 10, 50, 200, 100]]));
    expect(Array.from(ga.data)).toEqual([10, 10, 10, 50, 200, 200, 200, 100]);
  });

  it('decodes RGB as opaque', () => {
    const img = decodePng(makePng(ihdr(1, 1, 8, 2), [[0, 1, 2, 3]]));
    expect(Array.from(img.data)).toEqual([1, 2, 3, 255]);
  });

  it('undoes every scanline filter', () => {
    const pixels = [
      [10, 20, 30, 40, 50, 60],
      [15, 25, 35, 200, 5, 90],
      [255, 0, 128, 7, 8, 9],
      [1, 2, 3, 250, 100, 0],
      [60, 70, 80, 90, 100, 110],
    ];
    const rows = pixels.map((row, y) =>
      filterRow(y, row, y === 0 ? row.map(() => 0) : pixels[y - 1], 3),
    );
    const img = decodePng(makePng(ihdr(2, 5, 8, 2), rows));
    pixels.forEach((row, y) => {
      const expected = [row[0], row[1], row[2], 255, row[3], row[4], row[5], 255];
      expect(Array.from(img.data.subarray(y * 8, y * 8 + 8))).toEqual(expected);
    });
  });

  it('throws on an unknown filter type', () => {
    expect(() => decodePng(makePng(ihdr(1, 1, 8, 2), [[9, 1, 2, 3]]))).toThrow(/Unsupported PNG/);
  });

  it('throws on unsupported bit depth', () => {
    expect(() => decodePng(makePng(ihdr(1, 1, 16, 2), [[0, 0, 0, 0, 0, 0, 0]]))).toThrow(
      /Unsupported PNG: bit depth 16/,
    );
  });

  it('throws on interlaced PNGs and unknown color types', () => {
    expect(() => decodePng(makePng(ihdr(1, 1, 8, 2, 1), [[0, 1, 2, 3]]))).toThrow(/interlace 1/);
    expect(() => decodePng(makePng(ihdr(1, 1, 8, 5), [[0, 1, 2, 3]]))).toThrow(/color type 5/);
  });

  it('throws on non-PNG bytes and truncated pixel data', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toThrow(/Unsupported PNG/);
    expect(() => decodePng(makePng(ihdr(2, 2, 8, 2), [[0, 1, 2, 3, 4, 5, 6]]))).toThrow(
      /truncated/,
    );
  });
});

describe('relativeLuminance and contrastRatio', () => {
  it('measures black and white', () => {
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 10);
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
  });

  it('is 1 for equal colors and symmetric', () => {
    expect(contrastRatio([120, 30, 200], [120, 30, 200])).toBe(1);
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5);
  });

  it('puts #777 on white at about 4.48', () => {
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 2);
  });

  it('puts #AAAAAA on white below 4.5', () => {
    expect(contrastRatio([170, 170, 170], [255, 255, 255])).toBeLessThan(2.5);
  });
});

describe('cropImage', () => {
  const img = solid(4, 3, [0, 0, 0]);
  setPixel(img, 1, 1, [9, 8, 7]);

  it('crops the requested region', () => {
    const c = cropImage(img, { x: 1, y: 1, width: 2, height: 1 });
    expect(c.width).toBe(2);
    expect(c.height).toBe(1);
    expect(Array.from(c.data.subarray(0, 4))).toEqual([9, 8, 7, 255]);
  });

  it('clamps to the image bounds', () => {
    const c = cropImage(img, { x: -5, y: -5, width: 100, height: 100 });
    expect(c.width).toBe(4);
    expect(c.height).toBe(3);
    const edge = cropImage(img, { x: 3, y: 2, width: 10, height: 10 });
    expect(edge.width).toBe(1);
    expect(edge.height).toBe(1);
  });

  it('returns a 0x0 image for empty or outside rects', () => {
    for (const rect of [
      { x: 0, y: 0, width: 0, height: 5 },
      { x: 10, y: 10, width: 3, height: 3 },
      { x: -10, y: 0, width: 5, height: 5 },
    ]) {
      const c = cropImage(img, rect);
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
      expect(c.data.length).toBe(0);
    }
  });
});

describe('textContrast', () => {
  it('finds gray text on a white background', () => {
    const img = solid(20, 10, [255, 255, 255]);
    for (let x = 2; x < 12; x++) {
      for (let y = 3; y < 7; y++) setPixel(img, x, y, [170, 170, 170]);
    }
    const result = textContrast(img, { x: 0, y: 0, width: 20, height: 10 });
    expect(result).toBeDefined();
    expect(result?.background).toEqual([255, 255, 255]);
    expect(result?.foreground).toEqual([170, 170, 170]);
    expect(result?.ratio).toBeCloseTo(contrastRatio([170, 170, 170], [255, 255, 255]), 5);
  });

  it('works on dark backgrounds and picks the farthest foreground', () => {
    const img = solid(20, 10, [0, 0, 0]);
    for (let x = 0; x < 20; x++) setPixel(img, x, 0, [100, 100, 100]);
    for (let x = 0; x < 20; x++) setPixel(img, x, 1, [255, 255, 255]);
    const result = textContrast(img, { x: 0, y: 0, width: 20, height: 10 });
    expect(result?.background).toEqual([0, 0, 0]);
    expect(result?.foreground).toEqual([255, 255, 255]);
  });

  it('only measures inside the rect', () => {
    const img = solid(20, 10, [255, 255, 255]);
    for (let x = 10; x < 20; x++) setPixel(img, x, 5, [0, 0, 0]);
    expect(textContrast(img, { x: 0, y: 0, width: 10, height: 10 })).toBeUndefined();
  });

  it('is undefined for a single color or an empty region', () => {
    const img = solid(10, 10, [255, 255, 255]);
    expect(textContrast(img, { x: 0, y: 0, width: 10, height: 10 })).toBeUndefined();
    expect(textContrast(img, { x: 50, y: 50, width: 5, height: 5 })).toBeUndefined();
  });

  it('ignores colors covering under 2% of the area (noise)', () => {
    const img = solid(100, 100, [255, 255, 255]);
    for (let x = 0; x < 10; x++) setPixel(img, x, 0, [0, 0, 0]); // 10 of 10000 = 0.1%
    expect(textContrast(img, { x: 0, y: 0, width: 100, height: 100 })).toBeUndefined();
  });
});

describe('imageDifference', () => {
  it('is 0 for identical images', () => {
    expect(imageDifference(solid(10, 10, [5, 5, 5]), solid(10, 10, [5, 5, 5]))).toBe(0);
  });

  it('is 0.01 for one changed pixel in 100', () => {
    const b = solid(10, 10, [5, 5, 5]);
    setPixel(b, 3, 4, [200, 5, 5]);
    expect(imageDifference(solid(10, 10, [5, 5, 5]), b)).toBeCloseTo(0.01, 10);
  });

  it('is 1 when sizes differ', () => {
    expect(imageDifference(solid(10, 10, [0, 0, 0]), solid(10, 9, [0, 0, 0]))).toBe(1);
  });

  it('is 0 for two empty images', () => {
    const empty: RgbaImage = { width: 0, height: 0, data: new Uint8Array(0) };
    expect(imageDifference(empty, { ...empty })).toBe(0);
  });

  it('respects the tolerance', () => {
    const a = solid(2, 2, [100, 100, 100]);
    const b = solid(2, 2, [108, 100, 100]);
    expect(imageDifference(a, b)).toBe(0); // delta 8 is not greater than 8
    expect(imageDifference(a, b, 7)).toBe(1);
    expect(imageDifference(a, solid(2, 2, [109, 100, 100]))).toBe(1);
  });
});
