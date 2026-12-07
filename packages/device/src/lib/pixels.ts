import { crc32, deflateSync, inflateSync } from 'node:zlib';
import type { Rect } from '@clear-a11y/core';

export type Rgb = [number, number, number];

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8Array;
}

export interface TextContrast {
  ratio: number;
  foreground: Rgb;
  background: Rgb;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Samples per pixel for each PNG color type we support. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Decodes an 8-bit PNG (gray, gray+alpha, RGB, RGBA, palette; non-interlaced). */
export function decodePng(bytes: Uint8Array): RgbaImage {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 8 || !SIGNATURE.every((b, i) => buf[i] === b)) {
    throw new Error('Unsupported PNG: missing PNG signature');
  }
  let width = 0;
  let height = 0;
  let colorType = -1;
  let palette: Uint8Array | undefined;
  let paletteAlpha: Uint8Array | undefined;
  const idat: Buffer[] = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      if (body.length < 13) throw new Error('Unsupported PNG: truncated header');
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      colorType = body[9];
      const interlace = body[12];
      if (depth !== 8 || CHANNELS[colorType] === undefined || interlace !== 0) {
        throw new Error(
          `Unsupported PNG: bit depth ${depth}, color type ${colorType}, interlace ${interlace}`,
        );
      }
    } else if (type === 'PLTE') {
      palette = new Uint8Array(body);
    } else if (type === 'tRNS') {
      paletteAlpha = new Uint8Array(body);
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (colorType < 0 || !width || !height) throw new Error('Unsupported PNG: no image header');
  if (colorType === 3 && !palette) throw new Error('Unsupported PNG: palette image without PLTE');
  const channels = CHANNELS[colorType];
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) throw new Error('Unsupported PNG: truncated image data');
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let x = 0; x < stride; x++) {
      const v = raw[rowStart + 1 + x];
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let r: number;
      switch (filter) {
        case 0:
          r = v;
          break;
        case 1:
          r = v + a;
          break;
        case 2:
          r = v + b;
          break;
        case 3:
          r = v + ((a + b) >> 1);
          break;
        case 4:
          r = v + paeth(a, b, c);
          break;
        default:
          throw new Error(`Unsupported PNG: bad filter type ${filter}`);
      }
      cur[x] = r & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * channels;
      switch (colorType) {
        case 0:
          out[o] = out[o + 1] = out[o + 2] = cur[s];
          out[o + 3] = 255;
          break;
        case 2:
          out[o] = cur[s];
          out[o + 1] = cur[s + 1];
          out[o + 2] = cur[s + 2];
          out[o + 3] = 255;
          break;
        case 3: {
          const i = cur[s];
          const p = palette as Uint8Array;
          out[o] = p[i * 3] ?? 0;
          out[o + 1] = p[i * 3 + 1] ?? 0;
          out[o + 2] = p[i * 3 + 2] ?? 0;
          out[o + 3] = paletteAlpha?.[i] ?? 255;
          break;
        }
        case 4:
          out[o] = out[o + 1] = out[o + 2] = cur[s];
          out[o + 3] = cur[s + 1];
          break;
        default:
          out[o] = cur[s];
          out[o + 1] = cur[s + 1];
          out[o + 2] = cur[s + 2];
          out[o + 3] = cur[s + 3];
      }
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

const chunk = (type: string, body: Uint8Array): Buffer => {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  out.set(body, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
};

/** Encodes RGBA pixels as an 8-bit RGBA PNG (filter 0 on every row). */
export function encodePng(image: RgbaImage): Uint8Array {
  const { width, height, data } = image;
  if (data.length !== width * height * 4) {
    throw new Error('encodePng: data length does not match width * height * 4');
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const png = Buffer.concat([
    Buffer.from(SIGNATURE),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
  return new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
}

/** Crops to `rect` (pixels), clamped to the image. An empty or outside rect gives a 0x0 image. */
export function cropImage(image: RgbaImage, rect: Rect): RgbaImage {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  if (!(x1 > x0) || !(y1 > y0)) return { width: 0, height: 0, data: new Uint8Array(0) };
  const width = x1 - x0;
  const height = y1 - y0;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = ((y0 + y) * image.width + x0) * 4;
    data.set(image.data.subarray(start, start + width * 4), y * width * 4);
  }
  return { width, height, data };
}

const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2.x relative luminance of an sRGB color. */
export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** WCAG 2.x contrast ratio, 1..21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

interface Bucket {
  count: number;
  r: number;
  g: number;
  b: number;
}

const bucketMean = (b: Bucket): Rgb => [
  Math.round(b.r / b.count),
  Math.round(b.g / b.count),
  Math.round(b.b / b.count),
];

/**
 * Text contrast inside `rect` (pixels): colors are quantized to 4 bits per channel; the
 * background is the most common bucket and the foreground is, among buckets covering at least
 * 2% of the area, the one with the largest contrast against it. Undefined when the region is
 * empty, a single color, or has no second color covering 2%.
 */
export function textContrast(image: RgbaImage, rect: Rect): TextContrast | undefined {
  const region = cropImage(image, rect);
  const total = region.width * region.height;
  if (total === 0) return undefined;
  const buckets = new Map<number, Bucket>();
  for (let i = 0; i < total; i++) {
    const r = region.data[i * 4];
    const g = region.data[i * 4 + 1];
    const b = region.data[i * 4 + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count++;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }
  if (buckets.size < 2) return undefined;
  let top: Bucket | undefined;
  for (const bucket of buckets.values()) {
    if (!top || bucket.count > top.count) top = bucket;
  }
  const background = bucketMean(top as Bucket);
  let best: TextContrast | undefined;
  for (const bucket of buckets.values()) {
    if (bucket === top || bucket.count < total * 0.02) continue;
    const foreground = bucketMean(bucket);
    const ratio = contrastRatio(foreground, background);
    if (!best || ratio > best.ratio) best = { ratio, foreground, background };
  }
  return best;
}

/**
 * Fraction (0..1) of pixels whose largest channel difference exceeds `tolerance` (default 8).
 * Images of different sizes are 1; two empty images are 0.
 */
export function imageDifference(a: RgbaImage, b: RgbaImage, tolerance = 8): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  const total = a.width * a.height;
  if (total === 0) return 0;
  let changed = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const delta = Math.max(
      Math.abs(a.data[o] - b.data[o]),
      Math.abs(a.data[o + 1] - b.data[o + 1]),
      Math.abs(a.data[o + 2] - b.data[o + 2]),
      Math.abs(a.data[o + 3] - b.data[o + 3]),
    );
    if (delta > tolerance) changed++;
  }
  return changed / total;
}
