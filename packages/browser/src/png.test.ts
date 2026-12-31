import { crc32, deflateSync } from 'node:zlib';
import { decodePng, encodePng } from './png.js';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type: string, body: Uint8Array, badCrc = false): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  const crc = crc32(Buffer.concat([head.subarray(4), body])) >>> 0;
  tail.writeUInt32BE(badCrc ? crc ^ 1 : crc, 0);
  return Buffer.concat([head, body, tail]);
}

function header(w: number, h: number, colorType: number, depth = 8, interlace = 0): Buffer {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b[8] = depth;
  b[9] = colorType;
  b[12] = interlace;
  return b;
}

/** A PNG from raw filtered rows (each row starts with its filter byte). */
function png(w: number, h: number, colorType: number, raw: Uint8Array): Buffer {
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header(w, h, colorType)),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

describe('decodePng', () => {
  it('round-trips an RGBA image', () => {
    const data = new Uint8Array(3 * 2 * 4).map((_, i) => (i * 37) % 256);
    const img = decodePng(encodePng({ width: 3, height: 2, data }));
    expect(img.width).toBe(3);
    expect(img.height).toBe(2);
    expect([...img.data]).toEqual([...data]);
  });

  it('decodes RGB and grayscale, with every row filter', () => {
    // 2 × 5 RGB, one row per filter type 0 to 4, every byte 10 after unfiltering where possible.
    const rows: number[] = [];
    rows.push(0, 10, 20, 30, 40, 50, 60);
    rows.push(1, 10, 20, 30, 30, 30, 30); // Sub: 10,20,30 then +30 → 40,50,60
    rows.push(2, 0, 0, 0, 0, 0, 0); // Up: same as the row above
    rows.push(3, 5, 10, 15, 20, 25, 30); // Average
    rows.push(4, 0, 0, 0, 0, 0, 0); // Paeth: same as the row above
    const rgb = decodePng(png(2, 5, 2, Uint8Array.from(rows)));
    expect([...rgb.data.subarray(0, 8)]).toEqual([10, 20, 30, 255, 40, 50, 60, 255]);
    expect([...rgb.data.subarray(16, 24)]).toEqual([10, 20, 30, 255, 40, 50, 60, 255]);
    const avgRow = [...rgb.data.subarray(24, 32)];
    // Average: 5 + (0 + 10) / 2 = 10, 10 + (0 + 20) / 2 = 20, …, 20 + (10 + 40) / 2 = 45, …
    expect(avgRow).toEqual([10, 20, 30, 255, 45, 60, 75, 255]);
    expect([...rgb.data.subarray(32, 40)]).toEqual(avgRow);
    const gray = decodePng(png(2, 1, 0, Uint8Array.from([0, 0, 200])));
    expect([...gray.data]).toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
  });

  it('refuses what is not a well-formed PNG', () => {
    const good = encodePng({ width: 2, height: 2, data: new Uint8Array(16) });
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow(/not a PNG/);
    expect(() => decodePng(good.subarray(0, good.length - 20))).toThrow(/truncated|no end/);
    const flipped = Buffer.from(good);
    flipped[40] = (flipped[40] ?? 0) ^ 0xff; // inside the IDAT data
    expect(() => decodePng(flipped)).toThrow(/checksum/);
    const noHeader = Buffer.concat([SIGNATURE, chunk('IEND', new Uint8Array(0))]);
    expect(() => decodePng(noHeader)).toThrow(/IHDR/);
    const noEnd = Buffer.concat([
      SIGNATURE,
      chunk('IHDR', header(1, 1, 0)),
      chunk('IDAT', deflateSync(Uint8Array.from([0, 0]))),
    ]);
    expect(() => decodePng(noEnd)).toThrow(/no end/);
    const badCrc = Buffer.concat([SIGNATURE, chunk('IHDR', header(1, 1, 0), true)]);
    expect(() => decodePng(badCrc)).toThrow(/checksum/);
  });

  it('refuses unsupported formats: palette, 16-bit, interlaced', () => {
    const withHeader = (h: Buffer) =>
      Buffer.concat([
        SIGNATURE,
        chunk('IHDR', h),
        chunk('IDAT', deflateSync(new Uint8Array(4))),
        chunk('IEND', new Uint8Array(0)),
      ]);
    expect(() => decodePng(withHeader(header(1, 1, 3)))).toThrow(/unsupported/);
    expect(() => decodePng(withHeader(header(1, 1, 2, 16)))).toThrow(/unsupported/);
    expect(() => decodePng(withHeader(header(1, 1, 2, 8, 1)))).toThrow(/unsupported/);
  });

  it('refuses an image over the pixel limit before allocating it', () => {
    const huge = Buffer.concat([
      SIGNATURE,
      chunk('IHDR', header(100_000, 100_000, 6)),
      chunk('IEND', new Uint8Array(0)),
    ]);
    expect(() => decodePng(huge)).toThrow(/over/);
    const small = encodePng({ width: 10, height: 10, data: new Uint8Array(400) });
    expect(() => decodePng(small, 99)).toThrow(/over 99 pixels/);
  });

  it('refuses image data that inflates to more or less than the header promises', () => {
    // A 1 × 1 grayscale image needs 2 bytes; this inflates to a megabyte.
    expect(() => decodePng(png(1, 1, 0, new Uint8Array(1_000_000)))).toThrow();
    expect(() => decodePng(png(2, 2, 0, new Uint8Array(3)))).toThrow(/wrong size/);
    // A bad filter byte.
    expect(() => decodePng(png(1, 1, 0, Uint8Array.from([9, 0])))).toThrow(/filter/);
  });
});
