// Generates the PWA / iPhone icons as PNGs with no dependencies (zlib + a tiny rasterizer).
// Run: npm run icons   → public/icons/{icon-192,icon-512,apple-touch-icon}.png + favicon.svg
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      // 4x supersampling for smooth edges
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 2; sy++)
        for (let sx = 0; sx < 2; sx++) {
          const [pr, pg, pb, pa] = pixel((x + (sx + 0.5) / 2) / size, (y + (sy + 0.5) / 2) / size);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = a ? Math.round(r / a) : 0;
      raw[i + 1] = a ? Math.round(g / a) : 0;
      raw[i + 2] = a ? Math.round(b / a) : 0;
      raw[i + 3] = Math.round((a / 4) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const VIOLET = [124, 108, 255];
const CYAN = [34, 184, 207];
const WHITE = [255, 255, 255];

// Rounded-rect test in unit space.
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

// Three rising bars on a violet→cyan gradient. `full` = edge-to-edge (maskable / iOS).
function icon(full) {
  const pad = full ? 0 : 0.04;
  const radius = full ? 0 : 0.22;
  const bars = [
    [0.27, 0.56],
    [0.44, 0.42],
    [0.61, 0.28]
  ];
  return (x, y) => {
    if (!full && !inRound(x, y, pad, pad, 1 - pad, 1 - pad, radius)) return [0, 0, 0, 0];
    const bg = mix(VIOLET, CYAN, (x + y) / 2);
    for (const [bx, top] of bars) {
      if (inRound(x, y, bx, top, bx + 0.12, 0.74, 0.035)) return [...WHITE, 1];
    }
    // baseline
    if (inRound(x, y, 0.22, 0.77, 0.78, 0.8, 0.012)) return [...WHITE, 0.85];
    return [...bg, 1];
  };
}

writeFileSync(join(out, 'icon-192.png'), png(192, icon(false)));
writeFileSync(join(out, 'icon-512.png'), png(512, icon(true)));
writeFileSync(join(out, 'apple-touch-icon.png'), png(180, icon(true)));
writeFileSync(
  join(out, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c6cff"/><stop offset="1" stop-color="#22b8cf"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/><g fill="#fff"><rect x="17" y="36" width="8" height="12" rx="2"/><rect x="28" y="27" width="8" height="21" rx="2"/><rect x="39" y="18" width="8" height="30" rx="2"/></g></svg>\n`
);
console.log('Icons written to', out);
