import { clampDelay, readImageAnimation, totalPlayMs } from './image-frames.js';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(
    parts.flatMap((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p)),
  );
const le16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
const le32 = (n: number) => [...le24(n), (n >>> 24) & 0xff];
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

/** A GIF with `delays.length` 1x1 frames (2-color global table). */
function gif(delays: number[], loop?: number, trailer = true): Uint8Array {
  const head = bytes('GIF89a', le16(1), le16(1), [0x80, 0, 0], [0, 0, 0, 255, 255, 255]);
  const app =
    loop === undefined ? [] : [0x21, 0xff, 11, ...bytes('NETSCAPE2.0'), 3, 1, ...le16(loop), 0];
  const frames = delays.flatMap((cs) => [
    ...[0x21, 0xf9, 4, 0, ...le16(cs), 0, 0],
    ...[0x2c, ...le16(0), ...le16(0), ...le16(1), ...le16(1), 0],
    ...[2, 2, 0x4c, 0x01, 0],
  ]);
  return bytes(Array.from(head), app, frames, trailer ? [0x3b] : []);
}

function pngChunk(type: string, data: number[]): number[] {
  return [...be32(data.length), ...Array.from(bytes(type)), ...data, 0, 0, 0, 0];
}

/** An APNG with frames of the given delay fractions. */
function apng(delays: [number, number][], plays: number): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = pngChunk('IHDR', [...be32(1), ...be32(1), 8, 6, 0, 0, 0]);
  const actl = pngChunk('acTL', [...be32(delays.length), ...be32(plays)]);
  const fctls = delays.flatMap(([num, den], i) =>
    pngChunk('fcTL', [
      ...be32(i),
      ...be32(1),
      ...be32(1),
      ...be32(0),
      ...be32(0),
      ...be16(num),
      ...be16(den),
      0,
      0,
    ]),
  );
  return bytes(sig, ihdr, actl, fctls, pngChunk('IEND', []));
}

function webpChunk(type: string, data: number[]): number[] {
  const pad = data.length % 2 ? [0] : [];
  return [...Array.from(bytes(type)), ...le32(data.length), ...data, ...pad];
}

/** An animated WebP with frames of the given durations (ms). */
function webp(durations: number[], loop: number, animated = true): Uint8Array {
  const vp8x = webpChunk('VP8X', [animated ? 0x02 : 0, 0, 0, 0, ...le24(0), ...le24(0)]);
  const anim = webpChunk('ANIM', [0, 0, 0, 0, ...le16(loop)]);
  const frames = durations.flatMap((d) =>
    webpChunk('ANMF', [...le24(0), ...le24(0), ...le24(0), ...le24(0), ...le24(d), 0]),
  );
  const body = [...Array.from(bytes('WEBP')), ...vp8x, ...anim, ...frames];
  return bytes('RIFF', le32(body.length), body);
}

describe('readImageAnimation', () => {
  it('clamps tiny delays the way browsers do', () => {
    expect(clampDelay(0)).toBe(100);
    expect(clampDelay(10)).toBe(100);
    expect(clampDelay(20)).toBe(20);
  });

  describe('GIF', () => {
    it('reads frames, delays and an endless loop', () => {
      const a = readImageAnimation(gif([50, 50, 50], 0));
      expect(a).toMatchObject({ format: 'gif', frames: 3, cycleMs: 1500, plays: Infinity });
      expect(totalPlayMs(a)).toBe(Infinity);
    });

    it('plays once without a NETSCAPE2.0 block, and N + 1 times with loop count N', () => {
      expect(readImageAnimation(gif([100, 100]))).toMatchObject({ plays: 1, cycleMs: 2000 });
      expect(totalPlayMs(readImageAnimation(gif([100, 100], 2)))).toBe(6000);
    });

    it('plays zero delays as 100 ms', () => {
      expect(readImageAnimation(gif([0, 0, 0, 0], 0)).cycleMs).toBe(400);
    });

    it('treats a single frame as still, even with a loop block', () => {
      expect(readImageAnimation(gif([0], 0))).toMatchObject({ frames: 1, plays: 1 });
    });

    it('marks a cut-off file as truncated, with the frames seen so far', () => {
      const full = gif([100, 100, 100], 0, false);
      const a = readImageAnimation(full.subarray(0, full.length - 3));
      expect(a.truncated).toBe(true);
      expect(a.frames).toBe(2);
      expect(a.plays).toBe(Infinity);
    });
  });

  describe('APNG', () => {
    it('reads acTL and fcTL', () => {
      const a = readImageAnimation(
        apng(
          [
            [1, 2],
            [1, 2],
          ],
          0,
        ),
      );
      expect(a).toMatchObject({ format: 'png', frames: 2, cycleMs: 1000, plays: Infinity });
      expect(totalPlayMs(readImageAnimation(apng([[3, 1]], 1)))).toBe(0); // one frame: still
      expect(
        totalPlayMs(
          readImageAnimation(
            apng(
              [
                [3, 1],
                [3, 0],
              ],
              2,
            ),
          ),
        ),
      ).toBe(2 * (3000 + 30)); // den 0 means hundredths
    });

    it('treats a PNG without acTL as still', () => {
      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      expect(readImageAnimation(bytes(sig, pngChunk('IEND', [])))).toMatchObject({
        format: 'png',
        frames: 1,
      });
    });
  });

  describe('WebP', () => {
    it('reads ANIM and ANMF', () => {
      const a = readImageAnimation(webp([1000, 2000, 3000], 0));
      expect(a).toMatchObject({ format: 'webp', frames: 3, cycleMs: 6000, plays: Infinity });
      expect(totalPlayMs(readImageAnimation(webp([1000, 1000], 2)))).toBe(4000);
    });

    it('treats a WebP without the animation flag as still', () => {
      expect(readImageAnimation(webp([1000, 1000], 0, false)).frames).toBe(1);
    });
  });

  it('recognizes an AVIF image sequence without timing', () => {
    const ftyp = (brands: string[]) => {
      const body = [...Array.from(bytes('ftyp')), ...Array.from(bytes(brands.join('')))];
      return bytes(be32(body.length + 4 + 4), body, [0, 0, 0, 0]);
    };
    const seq = readImageAnimation(ftyp(['avis', '\0\0\0\0', 'avif', 'mif1']));
    expect(seq).toMatchObject({ format: 'avif', frames: null, cycleMs: null });
    expect(totalPlayMs(seq)).toBeNull();
    expect(readImageAnimation(ftyp(['avif', '\0\0\0\0', 'mif1'])).frames).toBe(1);
  });

  it('treats JPEG and unknown bytes as still', () => {
    expect(readImageAnimation(bytes([0xff, 0xd8, 0xff, 0xe0]))).toMatchObject({
      format: 'other',
      frames: 1,
    });
  });
});
