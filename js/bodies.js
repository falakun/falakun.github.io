// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Standing on any body: local horizon frames from the IAU rotation elements (via Astronomy
// Engine), Sun elevation, local solar time, sunrise and sunset, and light reflected by moons.

/** Bodies a visitor can stand on. Gas giants are taken at their cloud tops. */
export const OBSERVER_BODIES = ['Earth', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

const D2R = Math.PI / 180;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const m = Math.hypot(...a); return [a[0] / m, a[1] / m, a[2] / m]; };

/** Position of a body relative to the Sun, J2000 equatorial, AU. */
export function helio(A, body, t) {
  if (body === 'Moon') { const e = A.HelioVector('Earth', t), m = A.GeoMoon(t); return [e.x + m.x, e.y + m.y, e.z + m.z]; }
  if (body === 'Sun') return [0, 0, 0];
  const v = A.HelioVector(body, t); return [v.x, v.y, v.z];
}

/**
 * Local frame at planetocentric latitude and east longitude (degrees) on a body:
 * unit vectors up, east and north in J2000 equatorial coordinates.
 */
export function localFrame(A, body, t, lat, lon) {
  const ax = A.RotationAxis(body, t), p = [ax.north.x, ax.north.y, ax.north.z];
  const n = norm(cross([0, 0, 1], p)), q = cross(p, n), W = ax.spin * D2R;
  const M = [n[0] * Math.cos(W) + q[0] * Math.sin(W), n[1] * Math.cos(W) + q[1] * Math.sin(W), n[2] * Math.cos(W) + q[2] * Math.sin(W)];
  const E90 = cross(p, M), cl = Math.cos(lat * D2R), sl = Math.sin(lat * D2R), co = Math.cos(lon * D2R), so = Math.sin(lon * D2R);
  const up = [cl * (co * M[0] + so * E90[0]) + sl * p[0], cl * (co * M[1] + so * E90[1]) + sl * p[1], cl * (co * M[2] + so * E90[2]) + sl * p[2]];
  const east = norm([-so * M[0] + co * E90[0], -so * M[1] + co * E90[1], -so * M[2] + co * E90[2]]);
  return { up, east, north: cross(up, east), pole: p };
}

/** Matrix (Astronomy Engine layout) from J2000 equatorial to the horizon frame: x north, y west, z up. */
export function horizonRotation(f) {
  return { rot: [[f.north[0], -f.east[0], f.up[0]], [f.north[1], -f.east[1], f.up[1]], [f.north[2], -f.east[2], f.up[2]]] };
}

/** Azimuth (from north through east) and altitude, degrees, of a J2000 direction in a local frame. */
export function azAlt(f, d) {
  const u = norm(d), z = dot(u, f.up), x = dot(u, f.north), e = dot(u, f.east);
  return { az: ((Math.atan2(e, x) / D2R) + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, z))) / D2R };
}

/** Direction from a body to another body (J2000 equatorial). */
export function directionTo(A, from, to, t) {
  const a = helio(A, from, t), b = helio(A, to, t); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

export function sunAzAlt(A, body, t, lat, lon) { return azAlt(localFrame(A, body, t, lat, lon), directionTo(A, body, 'Sun', t)); }

const ORBIT_DAYS = { Mercury: 87.969, Venus: 224.701, Earth: 365.256, Moon: 365.256, Mars: 686.98, Jupiter: 4332.589, Saturn: 10759.22, Uranus: 30685.4, Neptune: 60189 };
/** Mean solar day of a body in Earth days, from its spin rate and its mean motion around the Sun (NASA fact sheet periods). */
export function solarDay(A, body, t) {
  const w = A.RotationAxis(body, t.AddDays(1)).spin - A.RotationAxis(body, t).spin; // degrees per day, negative for retrograde spin
  return 360 / Math.abs(w - 360 / ORBIT_DAYS[body]);
}

/** Local solar time in hours of a 24-hour local day (12 = Sun on the meridian). */
export function localSolarTime(A, body, t, lat, lon) {
  const f = localFrame(A, body, t, lat, lon), p = f.pole, s = norm(directionTo(A, body, 'Sun', t));
  const m = norm([f.up[0] - p[0] * dot(f.up, p), f.up[1] - p[1] * dot(f.up, p), f.up[2] - p[2] * dot(f.up, p)]), e = cross(p, m);
  const ha = Math.atan2(-dot(s, e), dot(s, m)) / D2R; // hour angle, west positive
  return (((12 + ha / 15) % 24) + 24) % 24;
}

/**
 * Sunrise and sunset times on any body around time t (Sun centre crossing the horizon, no refraction).
 * Returns { rise, set, noon } as Astronomy Engine times, or null entries in polar day or night.
 */
export function sunEvents(A, body, t, lat, lon) {
  const day = solarDay(A, body, t), n = body === 'Mercury' ? 1200 : 480, step = day / n, alt = (tt) => sunAzAlt(A, body, tt, lat, lon).alt;
  const start = t.AddDays(-day / 2), out = { rise: null, set: null, noon: null, dayLength: day };
  let prev = alt(start), best = -99;
  for (let i = 1; i <= n; i++) {
    const tt = start.AddDays(i * step), a = alt(tt);
    if (a > best) { best = a; out.noon = tt; }
    if ((prev < 0) !== (a < 0)) {
      let lo = i - 1, hi = i; // bisect within the step
      for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if ((alt(start.AddDays(mid * step)) < 0) === (prev < 0)) lo = mid; else hi = mid; }
      const ev = start.AddDays(hi * step);
      if (prev < 0 && !out.rise) out.rise = ev; else if (prev >= 0 && !out.set) out.set = ev;
    }
    prev = a;
  }
  return out;
}

/** Lambert sphere phase function for a phase angle in radians. */
export const lambert = (a) => (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI;

/** Solar illuminance at 1 AU in lux (approximately 1361 W/m² at about 93 lm/W). */
export const SUN_LUX_1AU = 127000;

/** Moons and parents whose positions Astronomy Engine provides, with mean radius (km) and geometric albedo (NASA fact sheets). */
export const REFLECTORS = {
  Earth: [{ name: 'Moon', R: 1737.4, p: 0.12 }],
  Moon: [{ name: 'Earth', R: 6371.0, p: 0.434 }],
  Jupiter: [{ name: 'Io', R: 1821.6, p: 0.63, key: 'io' }, { name: 'Europa', R: 1560.8, p: 0.67, key: 'europa' }, { name: 'Ganymede', R: 2631.2, p: 0.43, key: 'ganymede' }, { name: 'Callisto', R: 2410.3, p: 0.17, key: 'callisto' }],
};
export const NOT_MODELLED = { Mars: 'Phobos and Deimos', Saturn: 'Saturn’s moons and rings', Uranus: 'Uranus’s moons', Neptune: 'Triton and the other moons' };

/**
 * Illuminance (lux, on a surface facing the source) from sunlight reflected by each moon or parent of a body,
 * as seen from the body's centre: E = E_sun(at reflector) · p · (R / d)² · Φ(α).
 */
export function reflectedLight(A, body, t) {
  const list = REFLECTORS[body]; if (!list) return [];
  const hb = helio(A, body, t), out = [];
  let jm = null;
  for (const r of list) {
    let pos;
    if (r.key) { jm ||= A.JupiterMoons(t); const s = jm[r.key]; pos = [hb[0] + s.x, hb[1] + s.y, hb[2] + s.z]; }
    else pos = helio(A, r.name, t);
    const toObs = [hb[0] - pos[0], hb[1] - pos[1], hb[2] - pos[2]], d = Math.hypot(...toObs) * 149597870.7, rs = Math.hypot(...pos);
    const alpha = Math.acos(Math.max(-1, Math.min(1, dot(norm([-pos[0], -pos[1], -pos[2]]), norm(toObs)))));
    out.push({ name: r.name, lux: (SUN_LUX_1AU / (rs * rs)) * r.p * (r.R / d) ** 2 * lambert(alpha), phase: alpha / D2R, km: d });
  }
  return out;
}
