// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Area-weighted averaging of a fine global raster onto the page's 0.25-degree relief grid, and the
// 16-bit encoding the page reads (js/shape.js reliefGrid). Pure functions, so tests can run them
// without the GeoTIFF reader.

export const OUT_W = 1441, OUT_H = 721, STEP = 0.25, OFFSET = 11000;

/** Overlap length of [a0, a1] and [b0, b1]. */
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * For each source column, the output columns (of `cols` distinct meridians from 180W, STEP apart) whose
 * window, STEP wide and centred on the meridian, it overlaps, with the overlap in degrees. Wraps at 180.
 */
export function columnWeights(srcW, lon0, dLon, cols = OUT_W - 1) {
  const out = new Array(srcW);
  for (let c = 0; c < srcW; c++) {
    const a = lon0 + c * dLon, b = a + dLon, list = [];
    const i0 = Math.floor((Math.min(a, b) + 180 - STEP / 2) / STEP) - 1, i1 = Math.ceil((Math.max(a, b) + 180 + STEP / 2) / STEP) + 1;
    for (let i = i0; i <= i1; i++) {
      const m = -180 + i * STEP, k = ((i % cols) + cols) % cols;
      const w = overlap(Math.min(a, b), Math.max(a, b), m - STEP / 2, m + STEP / 2);
      if (w > 1e-12) { const e = list.find((x) => x[0] === k); e ? (e[1] += w) : list.push([k, w]); }
    }
    out[c] = list;
  }
  return out;
}

/** For each source row, the output rows (90N first, STEP apart) whose window it overlaps, clipped at the poles. */
export function rowWeights(srcH, lat0, dLat, rows = OUT_H) {
  const out = new Array(srcH);
  for (let r = 0; r < srcH; r++) {
    const a = lat0 + r * dLat, b = a + dLat, lo = Math.min(a, b), hi = Math.max(a, b), list = [];
    const j0 = Math.max(0, Math.floor((90 - hi - STEP / 2) / STEP) - 1), j1 = Math.min(rows - 1, Math.ceil((90 - lo + STEP / 2) / STEP) + 1);
    for (let j = j0; j <= j1; j++) {
      const m = 90 - j * STEP, w = overlap(lo, hi, Math.max(-90, m - STEP / 2), Math.min(90, m + STEP / 2));
      if (w > 1e-12) list.push([j, w]);
    }
    out[r] = list;
  }
  return out;
}

/**
 * An accumulator for the output grid. `add(r, values)` takes one source row (r counted from the raster's
 * first row) and `finish()` returns { heights: Float32Array(OUT_W * OUT_H), min, max } with the last column
 * repeating the first. Values that are not finite, or equal to `nodata`, are left out of the averages.
 * Each output value is the average of the source cells under its window, weighted by the area they share.
 */
export function averager({ srcW, srcH, lon0, lat0, dLon, dLat, nodata = null }) {
  const cols = OUT_W - 1, cw = columnWeights(srcW, lon0, dLon, cols), rw = rowWeights(srcH, lat0, dLat);
  const sum = new Float64Array(cols * OUT_H), wt = new Float64Array(cols * OUT_H), D2R = Math.PI / 180;
  // Column weights flattened (start offsets, output columns, weights) so the inner loop stays on typed arrays.
  const cOff = new Int32Array(srcW + 1); cw.forEach((l, c) => { cOff[c + 1] = cOff[c] + l.length; });
  const cIdx = new Int32Array(cOff[srcW]), cWt = new Float64Array(cOff[srcW]);
  cw.forEach((l, c) => l.forEach(([i, w], n) => { cIdx[cOff[c] + n] = i; cWt[cOff[c] + n] = w; }));
  let min = Infinity, max = -Infinity;
  return {
    add(r, values) {
      const rows = rw[r]; if (!rows.length) return;
      const area = Math.cos((lat0 + (r + 0.5) * dLat) * D2R); // cells shrink towards the poles
      for (const [j, wj] of rows) {
        const base = j * cols, f = wj * area;
        for (let c = 0; c < srcW; c++) {
          const v = values[c]; if (!Number.isFinite(v) || v === nodata) continue;
          for (let n = cOff[c], e = cOff[c + 1]; n < e; n++) { const k = base + cIdx[n], w = cWt[n] * f; sum[k] += v * w; wt[k] += w; }
        }
      }
      for (let c = 0; c < srcW; c++) { const v = values[c]; if (Number.isFinite(v) && v !== nodata) { if (v < min) min = v; if (v > max) max = v; } }
    },
    finish() {
      const heights = new Float32Array(OUT_W * OUT_H);
      for (let j = 0; j < OUT_H; j++) {
        for (let i = 0; i < cols; i++) { const k = j * cols + i; if (!(wt[k] > 0)) throw new Error(`no data under row ${j}, column ${i}`); heights[j * OUT_W + i] = sum[k] / wt[k]; }
        heights[j * OUT_W + cols] = heights[j * OUT_W];
      }
      return { heights, min, max };
    },
  };
}

/** Heights in metres to RGB bytes: (red * 256 + green) - OFFSET = metres, blue 0. */
export function encodeHeights(heights) {
  const rgb = new Uint8Array(heights.length * 3);
  for (let i = 0; i < heights.length; i++) {
    const v = Math.max(0, Math.min(65535, Math.round(heights[i]) + OFFSET));
    rgb[i * 3] = v >> 8; rgb[i * 3 + 1] = v & 255;
  }
  return rgb;
}
