import { crc32, deflateSync, inflateSync } from 'node:zlib';

/**
 * A small PNG decoder for the masked screenshot check (ADR 0035, Amendment 5). Kept in-house, as
 * engine-keyboard's, engine-states' and engine-visual's are, so the package needs no image
 * dependency; engines can't share code with this package's internals, and this one is stricter:
 * every chunk's length and checksum are checked, the image size is bounded before anything is
 * allocated, and the inflated data must be exactly the size the header promises. Any problem
 * throws, and the caller refuses the screenshot.
 */

/** An RGBA image: 4 bytes per pixel, row-major. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Most pixels decoded: a 1920 × 1080 viewport at device pixel ratio 3 is about 18.7 million. */
export const PNG_MAX_PIXELS = 20_000_000;

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** Bytes per pixel for 8-bit color types: grayscale, RGB, gray + alpha, RGBA (palette unsupported). */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * Decodes an 8-bit, non-interlaced PNG (grayscale, RGB, gray + alpha or RGBA: what Chromium's
 * screenshots use) into RGBA. Throws on anything else, on a truncated or corrupt file, and on an
 * image of more than `maxPixels` pixels. Pure.
 */
export function decodePng(buf: Uint8Array, maxPixels = PNG_MAX_PIXELS): RgbaImage {
  if (buf.length < 8 || !SIGNATURE.every((b, i) => buf[i] === b)) throw new Error('not a PNG');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  let ended = false;
  const idat: Uint8Array[] = [];
  while (offset < buf.length) {
    if (offset + 12 > buf.length) throw new Error('truncated PNG chunk');
    const length = view.getUint32(offset);
    if (length > buf.length - offset - 12) throw new Error('truncated PNG chunk');
    const typeBytes = buf.subarray(offset + 4, offset + 8);
    const type = String.fromCharCode(...typeBytes);
    const body = buf.subarray(offset + 8, offset + 8 + length);
    const crc = view.getUint32(offset + 8 + length);
    if (crc32(buf.subarray(offset + 4, offset + 8 + length)) >>> 0 !== crc) {
      throw new Error(`bad PNG checksum in ${type}`);
    }
    if (offset === 8 && type !== 'IHDR') throw new Error('PNG does not start with IHDR');
    if (type === 'IHDR') {
      if (offset !== 8 || length !== 13) throw new Error('bad PNG header');
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      const depth = body[8];
      const colorType = body[9] ?? -1;
      const compression = body[10];
      const filter = body[11];
      const interlace = body[12];
      if (width < 1 || height < 1) throw new Error('empty PNG');
      if (width * height > maxPixels) {
        throw new Error(`PNG of ${width} × ${height} is over ${maxPixels} pixels`);
      }
      if (
        depth !== 8 ||
        compression !== 0 ||
        filter !== 0 ||
        interlace !== 0 ||
        CHANNELS[colorType] === undefined
      ) {
        throw new Error(
          `unsupported PNG (depth ${depth}, color ${colorType}, interlace ${interlace})`,
        );
      }
      channels = CHANNELS[colorType] as number;
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      ended = true;
      break;
    }
    offset += 12 + length;
  }
  if (channels === 0) throw new Error('PNG has no header');
  if (!ended) throw new Error('PNG has no end');
  if (idat.length === 0) throw new Error('PNG has no image data');
  const stride = width * channels;
  const expected = (stride + 1) * height;
  // A file that inflates to more than the header promises throws here, before it fills memory.
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected });
  if (raw.length !== expected) throw new Error('PNG image data has the wrong size');
  // Unfiltered straight into RGBA, one row at a time: only the previous row is kept, so the peak
  // is the inflated data plus the RGBA image.
  const data = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const value = raw[src + x] as number;
      const left = x >= channels ? (row[x - channels] as number) : 0;
      const up = y > 0 ? (prev[x] as number) : 0;
      const upLeft = y > 0 && x >= channels ? (prev[x - channels] as number) : 0;
      let out: number;
      switch (filterType) {
        case 0:
          out = value;
          break;
        case 1:
          out = value + left;
          break;
        case 2:
          out = value + up;
          break;
        case 3:
          out = value + ((left + up) >> 1);
          break;
        case 4:
          out = value + paeth(left, up, upLeft);
          break;
        default:
          throw new Error(`bad PNG filter ${filterType}`);
      }
      row[x] = out & 0xff;
    }
    const base = y * width * 4;
    for (let i = 0, j = 0; i < width; i++, j += channels) {
      const o = base + i * 4;
      if (channels === 1 || channels === 2) {
        const g = row[j] as number;
        data[o] = g;
        data[o + 1] = g;
        data[o + 2] = g;
        data[o + 3] = channels === 2 ? (row[j + 1] as number) : 255;
      } else {
        data[o] = row[j] as number;
        data[o + 1] = row[j + 1] as number;
        data[o + 2] = row[j + 2] as number;
        data[o + 3] = channels === 4 ? (row[j + 3] as number) : 255;
      }
    }
    [prev, row] = [row, prev];
  }
  return { width, height, data };
}

function chunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
  return Buffer.concat([head, body, tail]);
}

/**
 * Encodes RGBA as an 8-bit RGBA PNG without row filters: a masked image with areas painted over
 * (`checkMaskedDifference`), tests and fixtures. Pure.
 */
export function encodePng(img: RgbaImage): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = img.width * 4;
  const raw = Buffer.alloc((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    raw.set(img.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from(SIGNATURE),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}
