// Generates public/icons/{16,32,48,128}.png: a #1d4ed8 rounded square with a white check. Run once; PNGs are committed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const out = join(dirname(fileURLToPath(import.meta.url)), '../public/icons');
mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function render(size) {
  const radius = size * 0.22;
  const half = size / 2;
  const stroke = Math.max(1.2, size * 0.09);
  const p1 = [size * 0.27, size * 0.52];
  const p2 = [size * 0.43, size * 0.68];
  const p3 = [size * 0.74, size * 0.34];
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      // Signed distance to a rounded square, for anti-aliased edges.
      const qx = Math.abs(px - half) - (half - radius);
      const qy = Math.abs(py - half) - (half - radius);
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
      const alpha = Math.max(0, Math.min(1, 0.5 - sd));
      const d = Math.min(
        distToSegment(px, py, ...p1, ...p2),
        distToSegment(px, py, ...p2, ...p3),
      );
      const check = Math.max(0, Math.min(1, stroke / 2 + 0.5 - d));
      const mix = (bg, fg) => Math.round(bg + (fg - bg) * check);
      const i = 1 + x * 4;
      row[i] = mix(0x1d, 255);
      row[i + 1] = mix(0x4e, 255);
      row[i + 2] = mix(0xd8, 255);
      row[i + 3] = Math.round(alpha * 255);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(out, `${size}.png`), render(size));
}
console.log(`Wrote icons to ${out}`);
