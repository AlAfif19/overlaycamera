// Generates the PWA icons as PNG with no dependencies (node:zlib only).
// Usage: npm run icons

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../icons/', import.meta.url));
const SUPERSAMPLE = 4;

// --- PNG encoding -------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Artwork (unit square, y down) -------------------------------------------
// Dark tile, yellow viewfinder corners, a solid figure with a faded "reference"
// copy offset behind it: the overlay idea in one glance.

const BG_TOP = [38, 38, 44];
const BG_BOTTOM = [12, 12, 14];
const ACCENT = [250, 204, 21];
const WHITE = [255, 255, 255];

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function inBracket(x, y) {
  const fx = x < 0.5 ? x : 1 - x;
  const fy = y < 0.5 ? y : 1 - y;
  const a = 0.2;
  const len = 0.16;
  const th = 0.042;
  return (
    inRoundedRect(fx, fy, a, a, a + len, a + th, th / 2) || inRoundedRect(fx, fy, a, a, a + th, a + len, th / 2)
  );
}

function inFigure(x, y) {
  const head = (x - 0.5) ** 2 + (y - 0.43) ** 2 <= 0.095 ** 2;
  const body = ((x - 0.5) / 0.19) ** 2 + ((y - 0.79) / 0.17) ** 2 <= 1 && y <= 0.74;
  return head || body;
}

/** Premultiplied RGBA of one sample point. */
function shade(u, v, { rounded, contentScale }) {
  if (rounded && !inRoundedRect(u, v, 0, 0, 1, 1, 0.22)) return [0, 0, 0, 0];
  const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
  let color = mix(BG_TOP, BG_BOTTOM, v);

  const x = (u - 0.5) / contentScale + 0.5;
  const y = (v - 0.5) / contentScale + 0.5;
  const over = (c, alpha) => {
    color = mix(color, c, alpha);
  };
  if (inFigure(x + 0.06, y + 0.035)) over(WHITE, 0.35); // ghost reference
  if (inFigure(x, y)) over(WHITE, 1);
  if (inBracket(x, y)) over(ACCENT, 1);
  return [...color, 255];
}

function render(size, options) {
  const out = Buffer.alloc(size * size * 4);
  const n = SUPERSAMPLE;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const [r, g, b, a] = shade((px + (sx + 0.5) / n) / size, (py + (sy + 0.5) / n) / size, options);
          const w = a / 255;
          acc[0] += r * w;
          acc[1] += g * w;
          acc[2] += b * w;
          acc[3] += a;
        }
      }
      const alpha = acc[3] / (n * n);
      const i = (py * size + px) * 4;
      const k = alpha > 0 ? 255 / alpha / (n * n) : 0;
      out[i] = Math.round(acc[0] * k);
      out[i + 1] = Math.round(acc[1] * k);
      out[i + 2] = Math.round(acc[2] * k);
      out[i + 3] = Math.round(alpha);
    }
  }
  return encodePng(size, out);
}

const ICONS = [
  { file: 'icon-192.png', size: 192, rounded: true, contentScale: 1 },
  { file: 'icon-512.png', size: 512, rounded: true, contentScale: 1 },
  // Maskable: full bleed, artwork inside the 80% safe zone.
  { file: 'maskable-512.png', size: 512, rounded: false, contentScale: 0.78 },
  // iOS applies its own rounded mask and ignores transparency.
  { file: 'apple-touch-icon.png', size: 180, rounded: false, contentScale: 0.9 },
];

mkdirSync(OUT, { recursive: true });
for (const { file, size, ...options } of ICONS) {
  writeFileSync(join(OUT, file), render(size, options));
  console.log(`icons/${file} (${size}×${size})`);
}
