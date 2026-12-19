// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// The Earth's true shape: the WGS84 ellipsoid, the geoid and relief, as grids sampled per pixel.

export const WGS84 = { a: 6378137, f: 1 / 298.257223563 };
export const RELIEF_OFFSET = 11000;
/** Shape modes: true scale, or one feature exaggerated so it can be seen. */
export const SHAPES = {
  true: { label: 'True scale', geoid: 1, relief: 1 },
  geoid: { label: 'Geoid × 10,000', geoid: 10000, relief: 0 },
  relief: { label: 'Mountains × 50', geoid: 0, relief: 50 },
};

/** Geocentric radius of the WGS84 ellipsoid at a geodetic latitude, in units of the equatorial radius. */
export function ellipsoidRadius(latDeg) {
  const p = (latDeg * Math.PI) / 180, b = 1 - WGS84.f, c = Math.cos(p), s = Math.sin(p);
  const a2 = c * c, b2 = b * b * s * s, num = a2 + b2 * b * b, den = a2 + b2;
  return Math.sqrt(num / den);
}

/**
 * A global grid. Row 0 is at 90N; columns start at lon0 and step east. `wrap` is true when the last column
 * repeats the first (as ETOPO does at 180E), so the grid has `w - 1` distinct columns.
 */
export function makeGrid(values, w, h, lon0, wrap) {
  const cols = wrap ? w - 1 : w;
  return { values, w, h, lon0, cols, dLon: 360 / cols, dLat: 180 / (h - 1) };
}

/** Bilinear value at a latitude and longitude in degrees. */
export function sampleGrid(g, lat, lon) {
  const x = ((((lon - g.lon0) % 360) + 360) % 360) / g.dLon, y = Math.max(0, Math.min(g.h - 1, (90 - lat) / g.dLat));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, x1 = (x0 + 1) % g.cols, y1 = Math.min(g.h - 1, y0 + 1);
  const v = g.values, w = g.w, X0 = x0 % g.cols;
  return (v[y0 * w + X0] * (1 - fx) + v[y0 * w + x1] * fx) * (1 - fy) + (v[y1 * w + X0] * (1 - fx) + v[y1 * w + x1] * fx) * fy;
}

/** Geoid PNG (grey, metres + 128, 1 degree, column 0 at 0E) to a grid. */
export function geoidGrid(rgba, w, h) {
  const v = new Float32Array(w * h); for (let i = 0; i < v.length; i++) v[i] = rgba[i * 4] - 128;
  return makeGrid(v, w, h, 0, false);
}

/** Relief PNG (red high byte, green low byte, metres + 11000, column 0 at 180W, last column repeats the first). */
export function reliefGrid(rgba, w, h) {
  const v = new Float32Array(w * h); for (let i = 0; i < v.length; i++) v[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] - RELIEF_OFFSET;
  return makeGrid(v, w, h, -180, true);
}

/** Surface radius in units of the equatorial radius: ellipsoid, plus geoid and land height scaled by the mode. */
export function surfaceRadius(lat, lon, mode, geoid, relief) {
  let r = ellipsoidRadius(lat);
  if (geoid && mode.geoid) r += (sampleGrid(geoid, lat, lon) * mode.geoid) / WGS84.a;
  if (relief && mode.relief) r += (Math.max(0, sampleGrid(relief, lat, lon)) * mode.relief) / WGS84.a;
  return r;
}

const lerp = (a, b, t) => a + (b - a) * t;
function ramp(stops, x, out) {
  if (x <= stops[0][0]) { const s = stops[0]; out[0] = s[1]; out[1] = s[2]; out[2] = s[3]; return out; }
  for (let i = 1; i < stops.length; i++) {
    const s = stops[i]; if (x > s[0] && i < stops.length - 1) continue;
    const p = stops[i - 1], t = Math.max(0, Math.min(1, (x - p[0]) / (s[0] - p[0])));
    out[0] = lerp(p[1], s[1], t); out[1] = lerp(p[2], s[2], t); out[2] = lerp(p[3], s[3], t); return out;
  }
  return out;
}
// Elevation colours: sea floor from deep to shallow, land from lowland to snow.
const HYPSO = [[-8000, 8, 20, 52], [-4000, 16, 40, 88], [-200, 34, 78, 130], [0, 52, 104, 150], [1, 58, 92, 74], [400, 86, 112, 76], [1200, 128, 118, 82], [2500, 150, 128, 104], [4000, 196, 190, 184], [6000, 240, 242, 246]];
export const hypsoColour = (h, out) => ramp(HYPSO, h, out);
// Geoid: below the ellipsoid in blue, above in red.
const GEOID = [[-100, 52, 112, 224], [-40, 120, 170, 230], [0, 236, 236, 236], [40, 240, 150, 110], [80, 214, 60, 60]];
export const geoidColour = (n, out) => ramp(GEOID, n, out);

/** Local slope of the relief at a point as east and north gradients (metres per metre). */
export function slope(relief, lat, lon, radius = WGS84.a) {
  const d = relief.dLat, m = (d * Math.PI / 180) * radius, ce = Math.max(0.05, Math.cos(lat * Math.PI / 180));
  const e = (sampleGrid(relief, lat, lon + d) - sampleGrid(relief, lat, lon - d)) / (2 * m * ce);
  const n = (sampleGrid(relief, lat + d, lon) - sampleGrid(relief, lat - d, lon)) / (2 * m);
  return [e, n];
}

/** Night lights PNG (grey, cell-centred, column 0 at 180W, row 0 at 90N) to a grid of 0..1. */
export function lightsGrid(rgba, w, h) {
  const v = new Float32Array(w * h); for (let i = 0; i < v.length; i++) v[i] = rgba[i * 4] / 255;
  return { values: v, w, h };
}
/** Bilinear value of a cell-centred global grid at a latitude and longitude in degrees. */
export function sampleCells(g, lat, lon) {
  const x = ((((lon + 180) % 360) + 360) % 360) / 360 * g.w - 0.5, y = Math.max(0, Math.min(g.h - 1, (90 - lat) / 180 * g.h - 0.5));
  const x0 = Math.floor(x), fx = x - x0, y0 = Math.floor(y), fy = y - y0, y1 = Math.min(g.h - 1, y0 + 1);
  const X0 = ((x0 % g.w) + g.w) % g.w, X1 = (X0 + 1) % g.w, v = g.values, w = g.w;
  return (v[y0 * w + X0] * (1 - fx) + v[y0 * w + X1] * fx) * (1 - fy) + (v[y1 * w + X0] * (1 - fx) + v[y1 * w + X1] * fx) * fy;
}
