// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Simulation clock and small vector helpers.

/** Rates in simulated seconds per real second. */
export const RATES = [-86400, -3600, -60, 1, 60, 3600, 86400];
export const RATE_LABEL = { '-86400': '−1 day/s', '-3600': '−1 h/s', '-60': '−1 min/s', 1: 'Real time', 60: '1 min/s', 3600: '1 h/s', 86400: '1 day/s' };

export class Clock {
  constructor(now = () => Date.now()) { this.now = now; this.set(now()); this.rate = 1; this.paused = false; }
  /** Simulated time in milliseconds. */
  get t() { return this.paused ? this.simAt : this.simAt + (this.now() - this.realAt) * this.rate; }
  set(simMs) { this.simAt = simMs; this.realAt = this.now(); }
  setRate(r) { this.set(this.t); this.rate = r; }
  pause(p) { this.set(this.t); this.paused = p; }
  /** True when the clock shows the present moment at real speed. */
  get live() { return !this.paused && this.rate === 1 && Math.abs(this.t - this.now()) < 2000; }
  toNow() { this.set(this.now()); this.rate = 1; this.paused = false; }
  /** Moves to the same moment of the year in another year (UTC). */
  toYear(y) {
    const d = new Date(this.t);
    d.setUTCFullYear(Math.round(y));
    this.set(d.getTime());
  }
}

/** Decimal year of a time in milliseconds. */
export function yearOf(ms) {
  const d = new Date(ms); const y = d.getUTCFullYear();
  const a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1);
  return y + (ms - a) / (b - a);
}

/** Applies an Astronomy Engine rotation matrix: out_j = sum_i r[i][j] v_i. */
export function rot(r, x, y, z, out) {
  out[0] = r[0][0] * x + r[1][0] * y + r[2][0] * z;
  out[1] = r[0][1] * x + r[1][1] * y + r[2][1] * z;
  out[2] = r[0][2] * x + r[1][2] * y + r[2][2] * z;
  return out;
}

/** Linear interpolation in a sorted [[x, y], ...] series; null outside its range. */
export function sample(series, x) {
  if (!series.length || x < series[0][0] || x > series[series.length - 1][0]) return null;
  let lo = 0, hi = series.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (series[m][0] <= x) lo = m; else hi = m; }
  const [x0, y0] = series[lo], [x1, y1] = series[hi];
  return x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

/** Caretaking colour for a value against a scale {green, red}: 'green', 'band' or 'red'. */
export function careBand(v, scale) {
  if (v == null || !scale) return null;
  return v < scale.green ? 'green' : v <= scale.red ? 'band' : 'red';
}

/** Rotation from the Earth-fixed frame to ecliptic J2000 (Astronomy Engine module `A`, time `t`). */
export function fixedToEcliptic(A, t) {
  const g = (A.SiderealTime(t) * 15 * Math.PI) / 180, c = Math.cos(g), s = Math.sin(g);
  return A.CombineRotation(A.CombineRotation({ rot: [[c, s, 0], [-s, c, 0], [0, 0, 1]] }, A.Rotation_EQD_EQJ(t)), A.Rotation_EQJ_ECL());
}
