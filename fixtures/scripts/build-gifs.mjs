#!/usr/bin/env node
// Builds the small animated GIFs the visual/animated-image-without-pause fixtures use, from
// scratch, with no dependencies, so every byte is ours and the files are reproducible:
//
//   node fixtures/scripts/build-gifs.mjs          # write the GIFs
//   node fixtures/scripts/build-gifs.mjs --check  # exit 1 if a checked-in GIF is out of date
//
// - loop-forever.gif: a square moving between four positions, 400 ms a frame, looping forever.
// - plays-once.gif: the same four frames, 500 ms each, no loop block, so it plays once (2 s).
// - still.gif: one frame (what the Pause button swaps in).
//
// The image data uses a clear code after every two pixels, so every LZW code stays 3 bits wide.
// Bigger than real compression, but valid and simple.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', '_assets', 'animated');
const W = 96;
const H = 96;
// Palette: background, square, border, spare.
const PALETTE = [
  [0xf3, 0xf2, 0xf1],
  [0x1d, 0x70, 0xb8],
  [0x50, 0x5a, 0x5f],
  [0xff, 0xff, 0xff],
];

const u16 = (n) => [n & 0xff, (n >> 8) & 0xff];

/** Pixels of one frame: a 32 px square at one of four positions, inside a 2 px border. */
function frame(position) {
  const [sx, sy] = [
    [12, 12],
    [52, 12],
    [52, 52],
    [12, 52],
  ][position];
  const px = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const border = x < 2 || y < 2 || x >= W - 2 || y >= H - 2;
      const square = x >= sx && x < sx + 32 && y >= sy && y < sy + 32;
      px[y * W + x] = border ? 2 : square ? 1 : 0;
    }
  return px;
}

/** LZW stream with minimum code size 2: clear, two literals, clear, ... end. */
function lzw(px) {
  const CLEAR = 4;
  const END = 5;
  const bytes = [];
  let acc = 0;
  let bits = 0;
  const put = (code) => {
    acc |= code << bits;
    bits += 3;
    while (bits >= 8) {
      bytes.push(acc & 0xff);
      acc >>= 8;
      bits -= 8;
    }
  };
  for (let i = 0; i < px.length; i += 2) {
    put(CLEAR);
    put(px[i]);
    if (i + 1 < px.length) put(px[i + 1]);
  }
  put(END);
  if (bits > 0) bytes.push(acc & 0xff);
  const out = [2];
  for (let i = 0; i < bytes.length; i += 255) {
    const chunk = bytes.slice(i, i + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0);
  return out;
}

function gif({ frames, delayMs, loop }) {
  const out = [...Buffer.from('GIF89a'), ...u16(W), ...u16(H), 0xf1, 0, 0];
  for (const c of PALETTE) out.push(...c);
  if (loop !== undefined) {
    out.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, ...u16(loop), 0);
  }
  for (const position of frames) {
    out.push(0x21, 0xf9, 4, 0x04, ...u16(Math.round(delayMs / 10)), 0, 0);
    out.push(0x2c, 0, 0, 0, 0, ...u16(W), ...u16(H), 0);
    out.push(...lzw(frame(position)));
  }
  out.push(0x3b);
  return Buffer.from(out);
}

const files = {
  'loop-forever.gif': gif({ frames: [0, 1, 2, 3], delayMs: 400, loop: 0 }),
  'plays-once.gif': gif({ frames: [0, 1, 2, 3], delayMs: 500 }),
  'still.gif': gif({ frames: [0], delayMs: 0 }),
};

const check = process.argv.includes('--check');
mkdirSync(OUT, { recursive: true });
let stale = 0;
for (const [name, bytes] of Object.entries(files)) {
  const path = join(OUT, name);
  if (check) {
    let current;
    try {
      current = readFileSync(path);
    } catch {
      current = undefined;
    }
    if (!current || !current.equals(bytes)) {
      console.error(`${name} is out of date: run node fixtures/scripts/build-gifs.mjs`);
      stale++;
    }
  } else {
    writeFileSync(path, bytes);
    console.log(`wrote ${name} (${bytes.length} bytes)`);
  }
}
process.exit(stale ? 1 : 0);
