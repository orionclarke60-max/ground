'use strict';
/**
 * generate-icons.js — pure Node.js icon generator (no native deps)
 * Draws a two-peaked mountain silhouette on a dark background.
 */

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

const SIZES  = [72, 96, 128, 144, 152, 192, 384, 512];
const OUTDIR = path.join(__dirname, 'public', 'icons');
if (!fs.existsSync(OUTDIR)) fs.mkdirSync(OUTDIR, { recursive: true });

// ── Minimal CRC32 + PNG encoder ───────────────────────────────────────────────
let _crcTable;
function crc32(buf) {
  if (!_crcTable) {
    _crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      _crcTable[n] = c;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = _crcTable[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t   = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function buildPng(size, rgba) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    rows.push(Buffer.from([0])); // filter byte: None
    rows.push(rgba.slice(y * size * 4, (y + 1) * size * 4));
  }
  const compressed = zlib.deflateSync(Buffer.concat(rows), { level: 6 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// ── Mountain drawing ───────────────────────────────────────────────────────────
function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);

  // Palette
  const BG   = [6,   6,   6  ]; // #060606 near-black
  const MT   = [130, 122, 114 ]; // #827a72 warm grey mountain
  const SNOW = [216, 208, 196 ]; // #d8d0c4 warm white snow cap

  // Fill background
  for (let i = 0; i < size * size; i++) {
    rgba[i*4]=BG[0]; rgba[i*4+1]=BG[1]; rgba[i*4+2]=BG[2]; rgba[i*4+3]=255;
  }

  // Mountain geometry (as fraction of size)
  const margin   = 0.08  * size;
  const baseY    = 0.84  * size;
  const peak1x   = 0.38  * size;
  const peak1y   = 0.17  * size;
  const saddleX  = 0.56  * size;
  const saddleY  = 0.46  * size;
  const peak2x   = 0.70  * size;
  const peak2y   = 0.34  * size;
  const leftFX   = margin;
  const rightFX  = size - margin;

  function lerp(x0, y0, x1, y1, x) { return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }

  // Returns the y-coordinate of the mountain silhouette outline at column x
  function outlineY(x) {
    if (x < leftFX || x > rightFX) return baseY + 2;
    if (x <= peak1x)  return lerp(leftFX,  baseY,   peak1x,  peak1y,  x);
    if (x <= saddleX) return lerp(peak1x,  peak1y,  saddleX, saddleY, x);
    if (x <= peak2x)  return lerp(saddleX, saddleY, peak2x,  peak2y,  x);
    return               lerp(peak2x,  peak2y,  rightFX, baseY,   x);
  }

  // Snow cap covers the upper 28% of each column's mountain height
  function snowLineY(x) {
    const my = outlineY(x);
    return my + (baseY - my) * 0.28;
  }

  // Draw with 2-pixel anti-aliased edges
  const AA = 1.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const my = outlineY(x);
      const sy = snowLineY(x);
      if (y < my - AA || y > baseY) continue; // completely outside

      const alpha = Math.min(1, (y - (my - AA)) / AA); // fade in at top edge
      const idx   = (y * size + x) * 4;
      const col   = (y <= sy) ? SNOW : MT;

      // Blend with background
      rgba[idx]   = Math.round(BG[0] + (col[0] - BG[0]) * alpha);
      rgba[idx+1] = Math.round(BG[1] + (col[1] - BG[1]) * alpha);
      rgba[idx+2] = Math.round(BG[2] + (col[2] - BG[2]) * alpha);
      rgba[idx+3] = 255;
    }
  }

  return rgba;
}

// ── Generate all sizes ────────────────────────────────────────────────────────
SIZES.forEach(size => {
  const png = buildPng(size, drawIcon(size));
  fs.writeFileSync(path.join(OUTDIR, `icon-${size}.png`), png);
  console.log(`  ✓ icon-${size}.png`);
});

// Favicon (32×32, saved as PNG — browsers accept this)
fs.writeFileSync(path.join(OUTDIR, 'favicon.ico'), buildPng(32, drawIcon(32)));
console.log('  ✓ favicon.ico');
