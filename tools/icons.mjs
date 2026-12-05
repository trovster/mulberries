#!/usr/bin/env node
// Generates the raster icons from public/favicon.svg (the one hand-edited source) with rsvg-convert.
//   npm run icons
// Writes favicon-16/32.png, favicon.ico (PNG-in-ICO: 16, 32, 48), apple-touch-icon.png (180, opaque paper),
// icon-192/512.png and icon-maskable-512.png (art at 62% on a full-bleed paper square, inside the safe zone).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = (f) => path.join(root, 'public', f);
const svg = fs.readFileSync(pub('favicon.svg'), 'utf8');
const art = svg.match(/<g id="art"[\s\S]*<\/g>/)?.[0];
if (!art) throw Error('public/favicon.svg needs a <g id="art"> group.');
const PAPER = '#f6f3e9';

const raster = (source, size) => execFileSync('rsvg-convert', ['-w', size, '-h', size], { input: source, maxBuffer: 1 << 26 });
// A full-bleed paper square with the art scaled about the centre.
const square = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect width="48" height="48" fill="${PAPER}"/><g transform="translate(24 24) scale(${scale}) translate(-24 -24)">${art}</g></svg>`;
const write = (name, data) => (fs.writeFileSync(pub(name), data), console.log('wrote public/' + name));

for (const s of [16, 32]) write(`favicon-${s}.png`, raster(svg, s));
write('apple-touch-icon.png', raster(square(0.9), 180));
write('icon-192.png', raster(svg, 192));
write('icon-512.png', raster(svg, 512));
write('icon-maskable-512.png', raster(square(0.62), 512));

// ICO with PNG-compressed images (supported by every current browser and Windows).
const sizes = [16, 32, 48];
const pngs = sizes.map((s) => raster(svg, s));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2); // type: icon
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  head[e] = s; // width, height (0 would mean 256)
  head[e + 1] = s;
  head.writeUInt16LE(1, e + 4); // colour planes
  head.writeUInt16LE(32, e + 6); // bits per pixel
  head.writeUInt32LE(pngs[i].length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
write('favicon.ico', Buffer.concat([head, ...pngs]));
