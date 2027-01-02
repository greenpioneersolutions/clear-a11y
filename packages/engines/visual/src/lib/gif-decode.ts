/**
 * Minimal animated GIF decoder for the flash check (SC 2.3.1). Pure, no dependencies.
 *
 * GIF animations play inside the browser's image decoder, on the browser's own clock, so the
 * flash check can't step them frame by frame on the page. It decodes the file instead and plays
 * it on its own timeline. Frames are composited the way browsers do: a frame draws over the last
 * one, disposal 2 clears its rectangle to transparent, disposal 3 puts back what was there.
 * Timing follows Chromium: delays of 10 ms or less play as 100 ms; a NETSCAPE2.0 loop count of N
 * plays N + 1 times, 0 forever, and no loop block once.
 */
import { clampDelay } from './image-frames.js';
import type { RgbaImage } from './pixels.js';

export interface GifFrame {
  /** The whole logical screen after this frame is drawn (RGBA, 0 alpha where nothing is drawn). */
  image: RgbaImage;
  /** How long the frame shows, in ms, after browser clamping. */
  delayMs: number;
}

export interface DecodedGif {
  width: number;
  height: number;
  frames: GifFrame[];
  /** Times the animation plays: `Infinity` for forever. */
  plays: number;
  /** Decoding stopped early (a broken file, or a limit reached): later frames are missing. */
  truncated: boolean;
}

export interface GifLimits {
  /** Largest logical screen (width x height) decoded. */
  maxPixels: number;
  /** Most frames decoded. */
  maxFrames: number;
  /** Stop once the decoded frames play this long (ms): the check records a few seconds only. */
  maxMs: number;
}

const DEFAULT_LIMITS: GifLimits = { maxPixels: 2_000_000, maxFrames: 400, maxMs: 10_000 };

/** LZW-decodes GIF image data into `count` palette indexes (missing ones stay 0). */
export function lzwDecode(minCodeSize: number, data: Uint8Array, count: number): Uint8Array {
  const out = new Uint8Array(count);
  if (minCodeSize < 1 || minCodeSize > 11) return out;
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = minCodeSize + 1;
  let next = eoi + 1;
  let old = -1;
  let first = 0;
  let o = 0;
  let acc = 0;
  let bits = 0;
  let pos = 0;
  while (o < count) {
    while (bits < size && pos < data.length) {
      acc |= (data[pos++] ?? 0) << bits;
      bits += 8;
    }
    if (bits < size) break;
    const code = acc & ((1 << size) - 1);
    acc >>>= size;
    bits -= size;
    if (code === clear) {
      size = minCodeSize + 1;
      next = eoi + 1;
      old = -1;
      continue;
    }
    if (code === eoi) break;
    if (old === -1) {
      if (code >= clear) break;
      out[o++] = code;
      old = code;
      first = code;
      continue;
    }
    if (code > next) break;
    let sp = 0;
    let c = code;
    if (code === next) {
      stack[sp++] = first;
      c = old;
    }
    while (c >= clear && sp < 4096) {
      stack[sp++] = suffix[c] ?? 0;
      c = prefix[c] ?? 0;
    }
    first = suffix[c] ?? 0;
    stack[sp++] = first;
    while (sp > 0 && o < count) out[o++] = stack[--sp] ?? 0;
    if (next < 4096) {
      prefix[next] = old;
      suffix[next] = first;
      next++;
      if (next === 1 << size && size < 12) size++;
    }
    old = code;
  }
  return out;
}

/** Row order of an interlaced image: every 8th row from 0, every 8th from 4, every 4th from 2, every 2nd from 1. */
export function interlacedRows(height: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ] as const)
    for (let y = start; y < height; y += step) rows.push(y);
  return rows;
}

/** Pure: decodes an animated (or still) GIF, or null when the bytes aren't a GIF or are too big. */
export function decodeGif(bytes: Uint8Array, limits: Partial<GifLimits> = {}): DecodedGif | null {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const b = bytes;
  const u16 = (at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
  if (b.length < 13 || String.fromCharCode(...b.subarray(0, 6)).slice(0, 4) !== 'GIF8') return null;
  const width = u16(6);
  const height = u16(8);
  if (!width || !height || width * height > lim.maxPixels) return null;
  const readTable = (at: number, entries: number): Uint8Array => b.subarray(at, at + entries * 3);
  let p = 13;
  let global: Uint8Array | null = null;
  if ((b[10] ?? 0) & 0x80) {
    const n = 1 << (((b[10] ?? 0) & 7) + 1);
    global = readTable(p, n);
    p += n * 3;
  }
  const canvas = new Uint8Array(width * height * 4);
  const frames: GifFrame[] = [];
  let plays = 1;
  let truncated = false;
  let total = 0;
  // Graphic control of the next image.
  let delay = 0;
  let disposal = 0;
  let transparent = -1;
  // What the last frame asked to happen before the next one is drawn.
  let pending: { disposal: number; x: number; y: number; w: number; h: number } | null = null;
  let saved: Uint8Array | null = null;
  const skipSubBlocks = (at: number): number => {
    let q = at;
    while (q < b.length) {
      const len = b[q] ?? 0;
      q += 1 + len;
      if (len === 0) return q;
    }
    return -1;
  };
  for (;;) {
    if (p >= b.length) {
      truncated = true;
      break;
    }
    const block = b[p];
    if (block === 0x3b) break;
    if (block === 0x21) {
      const label = b[p + 1];
      if (label === 0xf9 && (b[p + 2] ?? 0) >= 4) {
        const packed = b[p + 3] ?? 0;
        disposal = (packed >> 2) & 7;
        delay = u16(p + 4) * 10;
        transparent = packed & 1 ? (b[p + 6] ?? 0) : -1;
      } else if (
        label === 0xff &&
        b[p + 2] === 11 &&
        String.fromCharCode(...b.subarray(p + 3, p + 14)) === 'NETSCAPE2.0' &&
        b[p + 15] === 1
      ) {
        const loops = u16(p + 16);
        plays = loops === 0 ? Infinity : loops + 1;
      }
      const q = skipSubBlocks(p + 2);
      if (q < 0) {
        truncated = true;
        break;
      }
      p = q;
      continue;
    }
    if (block !== 0x2c) {
      truncated = true;
      break;
    }
    const fx = u16(p + 1);
    const fy = u16(p + 3);
    const fw = u16(p + 5);
    const fh = u16(p + 7);
    const packed = b[p + 9] ?? 0;
    p += 10;
    let palette = global;
    if (packed & 0x80) {
      const n = 1 << ((packed & 7) + 1);
      palette = readTable(p, n);
      p += n * 3;
    }
    const minCode = b[p] ?? 0;
    p += 1;
    // Image data: length-prefixed sub-blocks.
    const chunks: Uint8Array[] = [];
    let size = 0;
    let ended = false;
    while (p < b.length) {
      const len = b[p] ?? 0;
      p += 1;
      if (len === 0) {
        ended = true;
        break;
      }
      chunks.push(b.subarray(p, p + len));
      size += len;
      p += len;
    }
    const data = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) {
      data.set(c, off);
      off += c.length;
    }
    // Before drawing: what the previous frame's disposal asked for.
    if (pending?.disposal === 2) {
      for (let y = pending.y; y < Math.min(height, pending.y + pending.h); y++)
        canvas.fill(
          0,
          (y * width + pending.x) * 4,
          (y * width + Math.min(width, pending.x + pending.w)) * 4,
        );
    } else if (pending?.disposal === 3 && saved) {
      canvas.set(saved);
    }
    saved = disposal === 3 ? canvas.slice() : null;
    if (fw && fh && palette) {
      const indexes = lzwDecode(minCode, data, fw * fh);
      const rows = packed & 0x40 ? interlacedRows(fh) : null;
      for (let r = 0; r < fh; r++) {
        const y = fy + (rows ? (rows[r] ?? r) : r);
        if (y >= height) continue;
        for (let x = 0; x < fw; x++) {
          const px = fx + x;
          if (px >= width) continue;
          const idx = indexes[r * fw + x] ?? 0;
          if (idx === transparent || idx * 3 + 2 >= palette.length) continue;
          const i = (y * width + px) * 4;
          canvas[i] = palette[idx * 3] ?? 0;
          canvas[i + 1] = palette[idx * 3 + 1] ?? 0;
          canvas[i + 2] = palette[idx * 3 + 2] ?? 0;
          canvas[i + 3] = 255;
        }
      }
    }
    const delayMs = clampDelay(delay);
    frames.push({ image: { width, height, data: canvas.slice() }, delayMs });
    total += delayMs;
    pending = { disposal, x: fx, y: fy, w: fw, h: fh };
    delay = 0;
    disposal = 0;
    transparent = -1;
    if (!ended) {
      truncated = true;
      break;
    }
    if (frames.length >= lim.maxFrames || total >= lim.maxMs) {
      truncated = b[p] !== 0x3b;
      break;
    }
  }
  if (!frames.length) return null;
  return { width, height, frames, plays, truncated };
}

/**
 * Pure: the frame shown `ms` after the animation starts, or the last frame once every play is
 * over. A truncated file repeats the frames it has.
 */
export function gifFrameAt(gif: Pick<DecodedGif, 'frames' | 'plays'>, ms: number): number {
  const cycle = gif.frames.reduce((s, f) => s + f.delayMs, 0);
  if (gif.frames.length <= 1 || cycle <= 0) return 0;
  if (gif.plays !== Infinity && ms >= cycle * gif.plays) return gif.frames.length - 1;
  let t = ms % cycle;
  for (let i = 0; i < gif.frames.length; i++) {
    t -= gif.frames[i]?.delayMs ?? 0;
    if (t < 0) return i;
  }
  return gif.frames.length - 1;
}
