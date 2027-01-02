import { decodeGif, gifFrameAt, interlacedRows, lzwDecode } from './gif-decode.js';

/** GIF LZW encoding with a growing code table, so decoding is tested on real compression. */
function lzwEncode(minCodeSize: number, indexes: number[]): number[] {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let size = minCodeSize + 1;
  let next = eoi + 1;
  const table = new Map<string, number>();
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  const put = (code: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(acc & 0xff);
      acc >>>= 8;
      bits -= 8;
    }
  };
  put(clear);
  let prefix = indexes[0] ?? 0;
  for (const k of indexes.slice(1)) {
    const key = `${prefix},${k}`;
    const hit = table.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    put(prefix);
    table.set(key, next);
    // The decoder reads the next code one bit wider once this code no longer fits.
    if (next === 1 << size && size < 12) size++;
    next++;
    prefix = k;
  }
  put(prefix);
  put(eoi);
  if (bits > 0) out.push(acc & 0xff);
  return out;
}

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];

interface TestFrame {
  indexes: number[];
  delayCs?: number;
  disposal?: number;
  transparent?: number;
  rect?: [number, number, number, number];
  interlace?: boolean;
}

/** A GIF89a with a 4-colour global palette: black, white, red, blue. */
function makeGif(width: number, height: number, frames: TestFrame[], loop?: number): Uint8Array {
  const out = [...Buffer.from('GIF89a'), ...u16(width), ...u16(height), 0xf1, 0, 0];
  out.push(0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255);
  if (loop !== undefined)
    out.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, ...u16(loop), 0);
  for (const f of frames) {
    const packed = ((f.disposal ?? 0) << 2) | (f.transparent !== undefined ? 1 : 0);
    out.push(0x21, 0xf9, 4, packed, ...u16(f.delayCs ?? 10), f.transparent ?? 0, 0);
    const [x, y, w, h] = f.rect ?? [0, 0, width, height];
    out.push(0x2c, ...u16(x), ...u16(y), ...u16(w), ...u16(h), f.interlace ? 0x40 : 0);
    const data = lzwEncode(2, f.indexes);
    out.push(2);
    for (let i = 0; i < data.length; i += 255) {
      const chunk = data.slice(i, i + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

const pixel = (data: Uint8Array, width: number, x: number, y: number) =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

describe('lzwDecode', () => {
  it('round-trips long runs and repeats (the code table grows past 3 bits)', () => {
    const input = [
      ...Array<number>(300).fill(1),
      ...Array.from({ length: 200 }, (_, i) => i % 4),
      ...Array<number>(50).fill(2),
    ];
    const bytes = lzwEncode(2, input);
    expect(Array.from(lzwDecode(2, new Uint8Array(bytes), input.length))).toEqual(input);
  });

  it('stops safely on broken data', () => {
    expect(lzwDecode(2, new Uint8Array([0xff, 0xff, 0xff]), 10)).toHaveLength(10);
    expect(lzwDecode(0, new Uint8Array([1, 2]), 4)).toEqual(new Uint8Array(4));
  });
});

describe('interlacedRows', () => {
  it('lists rows in the four GIF interlace passes', () => {
    expect(interlacedRows(10)).toEqual([0, 8, 4, 2, 6, 1, 3, 5, 7, 9]);
  });
});

describe('decodeGif', () => {
  it('decodes frames, colours, delays and the loop count', () => {
    const gif = decodeGif(
      makeGif(
        4,
        2,
        [
          { indexes: Array<number>(8).fill(0), delayCs: 10 },
          { indexes: Array<number>(8).fill(1), delayCs: 25 },
        ],
        0,
      ),
    );
    expect(gif).not.toBeNull();
    expect(gif?.width).toBe(4);
    expect(gif?.frames.map((f) => f.delayMs)).toEqual([100, 250]);
    expect(gif?.plays).toBe(Infinity);
    expect(gif?.truncated).toBe(false);
    expect(pixel(gif!.frames[0]!.image.data, 4, 3, 1)).toEqual([0, 0, 0, 255]);
    expect(pixel(gif!.frames[1]!.image.data, 4, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it('plays delays of 10 ms or less as 100 ms, a loop count of N as N + 1 plays, and no loop block once', () => {
    const frames = [
      { indexes: [0, 0, 0, 0], delayCs: 0 },
      { indexes: [1, 1, 1, 1], delayCs: 1 },
    ];
    expect(decodeGif(makeGif(2, 2, frames, 2))?.frames.map((f) => f.delayMs)).toEqual([100, 100]);
    expect(decodeGif(makeGif(2, 2, frames, 2))?.plays).toBe(3);
    expect(decodeGif(makeGif(2, 2, frames))?.plays).toBe(1);
  });

  it('draws a smaller frame over the last one, leaving transparent pixels alone', () => {
    const gif = decodeGif(
      makeGif(4, 4, [
        { indexes: Array<number>(16).fill(1) },
        // A 2 x 2 red patch at (1, 1) whose top-left pixel is transparent (index 3).
        { indexes: [3, 2, 2, 2], rect: [1, 1, 2, 2], transparent: 3 },
      ]),
    );
    const data = gif!.frames[1]!.image.data;
    expect(pixel(data, 4, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(data, 4, 1, 1)).toEqual([255, 255, 255, 255]);
    expect(pixel(data, 4, 2, 1)).toEqual([255, 0, 0, 255]);
  });

  it('clears a frame with disposal 2 to transparent, and restores one with disposal 3', () => {
    const gif = decodeGif(
      makeGif(2, 2, [
        { indexes: [1, 1, 1, 1], disposal: 2 },
        { indexes: [2], rect: [0, 0, 1, 1], disposal: 3 },
        { indexes: [0], rect: [1, 1, 1, 1] },
      ]),
    );
    const [, second, third] = gif!.frames;
    // After disposal 2 the white frame is gone: only the red pixel is drawn.
    expect(pixel(second!.image.data, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(second!.image.data, 2, 1, 0)).toEqual([0, 0, 0, 0]);
    // Disposal 3 puts back what was there before the red pixel (cleared), then black is drawn.
    expect(pixel(third!.image.data, 2, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(third!.image.data, 2, 1, 1)).toEqual([0, 0, 0, 255]);
  });

  it('puts the rows of an interlaced frame in place', () => {
    // Rows in file order 0, 2, 1, 3 for a height of 4: colours black, red, white, blue by row.
    const gif = decodeGif(makeGif(1, 4, [{ indexes: [0, 2, 1, 3], interlace: true }]));
    const data = gif!.frames[0]!.image.data;
    expect(pixel(data, 1, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(data, 1, 0, 1)).toEqual([255, 255, 255, 255]);
    expect(pixel(data, 1, 0, 2)).toEqual([255, 0, 0, 255]);
    expect(pixel(data, 1, 0, 3)).toEqual([0, 0, 255, 255]);
  });

  it('stops at its limits and on a cut-off file', () => {
    const bytes = makeGif(
      2,
      2,
      Array.from({ length: 10 }, (_, i) => ({
        indexes: Array<number>(4).fill(i % 2),
        delayCs: 50,
      })),
      0,
    );
    expect(decodeGif(bytes, { maxMs: 1_000 })?.frames).toHaveLength(2);
    expect(decodeGif(bytes, { maxFrames: 3 })?.frames).toHaveLength(3);
    expect(decodeGif(bytes, { maxPixels: 3 })).toBeNull();
    const cut = decodeGif(bytes.subarray(0, bytes.length - 20));
    expect(cut?.truncated).toBe(true);
    expect(cut?.frames.length).toBeGreaterThan(0);
  });

  it('is null for bytes that are not a GIF', () => {
    expect(decodeGif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(decodeGif(new Uint8Array(0))).toBeNull();
  });
});

describe('gifFrameAt', () => {
  const frames = (...delays: number[]) =>
    delays.map((delayMs) => ({ image: { width: 1, height: 1, data: new Uint8Array(4) }, delayMs }));

  it('finds the frame shown at a time, looping', () => {
    const gif = { frames: frames(100, 200, 100), plays: Infinity };
    expect(gifFrameAt(gif, 0)).toBe(0);
    expect(gifFrameAt(gif, 99)).toBe(0);
    expect(gifFrameAt(gif, 100)).toBe(1);
    expect(gifFrameAt(gif, 350)).toBe(2);
    expect(gifFrameAt(gif, 400)).toBe(0);
  });

  it('stays on the last frame once every play is over', () => {
    const gif = { frames: frames(100, 100), plays: 2 };
    expect(gifFrameAt(gif, 300)).toBe(1);
    expect(gifFrameAt(gif, 399)).toBe(1);
    expect(gifFrameAt(gif, 400)).toBe(1);
    expect(gifFrameAt(gif, 5_000)).toBe(1);
  });
});
