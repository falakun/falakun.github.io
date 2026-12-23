// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// A small PNG writer for 8-bit RGB images (Node's zlib, no other dependency).
import { deflateSync } from 'node:zlib';

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length), t = Buffer.from(type, 'ascii');
  out.writeUInt32BE(data.length, 0); t.copy(out, 4); Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([t, Buffer.from(data)])), 8 + data.length);
  return out;
}

/**
 * PNG bytes for an RGB image (`rgb` holds width * height * 3 bytes, row 0 first). Each row uses the
 * Up filter, which suits smooth fields such as heights, and the whole is deflated at level 9.
 */
export function encodePng(rgb, width, height) {
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1), s = y * stride; raw[o] = y ? 2 : 0;
    for (let x = 0; x < stride; x++) raw[o + 1 + x] = y ? (rgb[s + x] - rgb[s - stride + x]) & 255 : rgb[s + x];
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolour
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
