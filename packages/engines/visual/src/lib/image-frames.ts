/**
 * Reads how an image file animates from its bytes: frame count, how long one play lasts and how
 * many times it plays. Pure, no dependencies: GIF, APNG and WebP keep this in small fixed-layout
 * headers, so the image data itself is skipped, never decoded. Animated AVIF is recognized by
 * its brand only (its timing sits deep in the ISO-BMFF track boxes).
 *
 * Timing follows what Chromium shows: frame delays of 10 ms or less play as 100 ms, a GIF loop
 * count of N plays N + 1 times (no NETSCAPE2.0 block: once), APNG `num_plays` and WebP loop
 * counts are total plays, and 0 means forever.
 */

export type ImageFormat = 'gif' | 'png' | 'webp' | 'avif' | 'other';

export interface ImageAnimation {
  format: ImageFormat;
  /** Frames found; null when the format's frame count isn't read (animated AVIF). */
  frames: number | null;
  /** Length of one play in ms, after browser clamping; null when unknown. */
  cycleMs: number | null;
  /** Times the animation plays: `Infinity` for forever; null when unknown. */
  plays: number | null;
  /** The bytes ended before the file did (download cap or a broken file): counts are lower bounds. */
  truncated: boolean;
}

/** Browsers play frame delays of 10 ms or less as 100 ms. */
export function clampDelay(ms: number): number {
  return ms <= 10 ? 100 : ms;
}

const STATIC = (format: ImageFormat): ImageAnimation => ({
  format,
  frames: 1,
  cycleMs: 0,
  plays: 1,
  truncated: false,
});

const ascii = (b: Uint8Array, at: number, len: number): string =>
  String.fromCharCode(...b.subarray(at, at + len));

/** Pure: reads the animation of a GIF, APNG, WebP or AVIF file. Anything else is `other`, one frame. */
export function readImageAnimation(bytes: Uint8Array): ImageAnimation {
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return readGif(bytes);
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    ascii(bytes, 1, 3) === 'PNG' &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a
  )
    return readPng(bytes);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP')
    return readWebp(bytes);
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') return readAvif(bytes);
  return STATIC('other');
}

function readGif(b: Uint8Array): ImageAnimation {
  const u16 = (at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
  let p = 13;
  const screenFlags = b[10] ?? 0;
  if (screenFlags & 0x80) p += 3 * 2 ** ((screenFlags & 7) + 1);
  let frames = 0;
  let cycleMs = 0;
  let delay = 0;
  let loop: number | null = null;
  let truncated = true;
  /** Skips data sub-blocks; returns the position after the terminator, or -1 past the end. */
  const skipSubBlocks = (at: number): number => {
    let q = at;
    while (q < b.length) {
      const size = b[q] ?? 0;
      if (size === 0) return q + 1;
      q += size + 1;
    }
    return -1;
  };
  while (p < b.length) {
    const block = b[p];
    if (block === 0x3b) {
      truncated = false;
      break;
    }
    if (block === 0x21) {
      const label = b[p + 1];
      if (label === 0xf9 && p + 7 < b.length) {
        // Graphic control extension: delay in hundredths of a second.
        delay = u16(p + 4) * 10;
      } else if (label === 0xff && p + 14 < b.length) {
        const app = ascii(b, p + 3, 11);
        if ((app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0') && b[p + 15] === 0x01)
          loop = u16(p + 16);
      }
      const next = skipSubBlocks(p + 2);
      if (next < 0) break;
      p = next;
      continue;
    }
    if (block === 0x2c) {
      if (p + 10 > b.length) break;
      const flags = b[p + 9] ?? 0;
      let q = p + 10;
      if (flags & 0x80) q += 3 * 2 ** ((flags & 7) + 1);
      const next = skipSubBlocks(q + 1); // after the LZW minimum code size byte
      if (next < 0) break;
      frames++;
      cycleMs += clampDelay(delay);
      delay = 0;
      p = next;
      continue;
    }
    // Unknown block: the file is broken from here on.
    break;
  }
  if (frames <= 1 && !truncated) return STATIC('gif');
  return {
    format: 'gif',
    frames: Math.max(frames, 1),
    cycleMs: frames > 1 ? cycleMs : 0,
    plays: loop === null ? 1 : loop === 0 ? Infinity : loop + 1,
    truncated,
  };
}

function readPng(b: Uint8Array): ImageAnimation {
  const u32 = (at: number) =>
    (((b[at] ?? 0) << 24) |
      ((b[at + 1] ?? 0) << 16) |
      ((b[at + 2] ?? 0) << 8) |
      (b[at + 3] ?? 0)) >>>
    0;
  const u16 = (at: number) => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
  let p = 8;
  let declaredFrames: number | null = null;
  let plays: number | null = null;
  let frames = 0;
  let cycleMs = 0;
  let truncated = true;
  while (p + 8 <= b.length) {
    const length = u32(p);
    const type = ascii(b, p + 4, 4);
    const data = p + 8;
    if (type === 'IEND') {
      truncated = false;
      break;
    }
    if (data + length > b.length) break;
    if (type === 'acTL' && length >= 8) {
      declaredFrames = u32(data);
      const n = u32(data + 4);
      plays = n === 0 ? Infinity : n;
    } else if (type === 'fcTL' && length >= 26) {
      const num = u16(data + 20);
      const den = u16(data + 22) || 100;
      frames++;
      cycleMs += clampDelay((num / den) * 1000);
    }
    p = data + length + 4; // data, then the CRC
  }
  if (declaredFrames === null || declaredFrames <= 1) return STATIC('png');
  return {
    format: 'png',
    frames: truncated ? Math.max(frames, 2) : declaredFrames,
    cycleMs: Math.round(cycleMs),
    plays,
    truncated: truncated || frames < declaredFrames,
  };
}

function readWebp(b: Uint8Array): ImageAnimation {
  const u32le = (at: number) =>
    ((b[at] ?? 0) |
      ((b[at + 1] ?? 0) << 8) |
      ((b[at + 2] ?? 0) << 16) |
      ((b[at + 3] ?? 0) << 24)) >>>
    0;
  const u24le = (at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16);
  let p = 12;
  let animatedFlag = false;
  let plays: number | null = null;
  let frames = 0;
  let cycleMs = 0;
  let truncated = false;
  const end = Math.min(b.length, 8 + u32le(4));
  if (b.length < 8 + u32le(4)) truncated = true;
  while (p + 8 <= end) {
    const type = ascii(b, p, 4);
    const size = u32le(p + 4);
    const data = p + 8;
    if (data + size > b.length) {
      truncated = true;
      // Still count a frame whose header is complete.
      if (type === 'ANMF' && data + 16 <= b.length) {
        frames++;
        cycleMs += clampDelay(u24le(data + 12));
      }
      break;
    }
    if (type === 'VP8X' && size >= 1) animatedFlag = ((b[data] ?? 0) & 0x02) !== 0;
    else if (type === 'ANIM' && size >= 6) {
      const loop = (b[data + 4] ?? 0) | ((b[data + 5] ?? 0) << 8);
      plays = loop === 0 ? Infinity : loop;
    } else if (type === 'ANMF' && size >= 16) {
      frames++;
      cycleMs += clampDelay(u24le(data + 12));
    }
    p = data + size + (size % 2);
  }
  if (!animatedFlag || (frames <= 1 && !truncated)) return STATIC('webp');
  return { format: 'webp', frames: Math.max(frames, 1), cycleMs, plays, truncated };
}

function readAvif(b: Uint8Array): ImageAnimation {
  const size = (((b[0] ?? 0) << 24) | ((b[1] ?? 0) << 16) | ((b[2] ?? 0) << 8) | (b[3] ?? 0)) >>> 0;
  const end = Math.min(b.length, size);
  const brands = [ascii(b, 8, 4)];
  for (let p = 16; p + 4 <= end; p += 4) brands.push(ascii(b, p, 4));
  if (!brands.some((x) => x === 'avif' || x === 'avis')) return STATIC('other');
  // An image sequence: animated, but frame count and timing aren't read.
  if (brands.includes('avis'))
    return { format: 'avif', frames: null, cycleMs: null, plays: null, truncated: false };
  return STATIC('avif');
}

/** Total play time in ms: `Infinity` when it loops forever, null when unknown. */
export function totalPlayMs(a: ImageAnimation): number | null {
  if (a.plays === Infinity) return Infinity;
  if (a.cycleMs === null || a.plays === null) return null;
  return a.cycleMs * a.plays;
}
