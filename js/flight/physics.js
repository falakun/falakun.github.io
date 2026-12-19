// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Flight physics: constants, the US Standard Atmosphere 1976, gravity (n-body with the Earth's J2, or
// patched conics), the RK4 integrator, and the Sun and Moon on Astronomy Engine's ephemeris.
// Frame: geocentric J2000 equatorial (EQJ), SI units. No DOM.

export const G0 = 9.80665;
const AU_M = 149597870700, DAY = 86400;

/** WGS84 shape, the IERS J2 and the Earth's rotation rate. */
export const EARTH = { name: 'Earth', mu: 3.986004418e14, R: 6378137, f: 1 / 298.257223563, J2: 1.0826359e-3, omega: 7.292115e-5 };
/** IAU mean radius of the Moon; GM from the JPL lunar gravity solutions. */
export const MOON = { name: 'Moon', mu: 4.9028e12, R: 1737400, a: 384400e3, spin: (2 * Math.PI) / (27.321661 * DAY) };
export const SUN = { name: 'Sun', mu: 1.32712440018e20 };
/** Sphere of influence radius a (m / M)^(2/5). */
export const soiRadius = (a, m, M) => a * (m / M) ** 0.4;
MOON.soi = soiRadius(MOON.a, MOON.mu, EARTH.mu); // about 66,000 km
EARTH.soi = soiRadius(AU_M, EARTH.mu, SUN.mu); // about 925,000 km
export const BODIES = { Earth: EARTH, Moon: MOON, Sun: SUN };

// ---------- small vector helpers ----------
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const sub = (a, b, o = [0, 0, 0]) => { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; };
export const add = (a, b, o = [0, 0, 0]) => { o[0] = a[0] + b[0]; o[1] = a[1] + b[1]; o[2] = a[2] + b[2]; return o; };
export const scale = (a, s, o = [0, 0, 0]) => { o[0] = a[0] * s; o[1] = a[1] * s; o[2] = a[2] * s; return o; };
export const cross = (a, b, o = [0, 0, 0]) => { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; };
export const unit = (a, o = [0, 0, 0]) => { const n = norm(a) || 1; return scale(a, 1 / n, o); };

// ---------- US Standard Atmosphere 1976 ----------
const R_STAR = 8.31432, M0 = 0.0289644, GMR = (G0 * M0) / R_STAR, R_GEOP = 6356766;
// Base geopotential height (m), temperature (K) and lapse rate (K/m) of the seven layers below 86 km.
const LAYERS = [[0, 288.15, -0.0065], [11000, 216.65, 0], [20000, 216.65, 0.001], [32000, 228.65, 0.0028], [47000, 270.65, 0], [51000, 270.65, -0.0028], [71000, 214.65, -0.002]];
const PB = [101325];
for (let i = 1; i < LAYERS.length; i++) {
  const [h0, T0, L] = LAYERS[i - 1], dh = LAYERS[i][0] - h0;
  PB[i] = L === 0 ? PB[i - 1] * Math.exp((-GMR * dh) / T0) : PB[i - 1] * ((T0 + L * dh) / T0) ** (-GMR / L);
}
// Densities of the 1976 tables above 86 km geometric (km, kg/m^3), joined exponentially; zero above 600 km.
export const UPPER = [[86, 6.958e-6], [100, 5.604e-7], [110, 9.708e-8], [120, 2.222e-8], [150, 2.076e-9], [200, 2.541e-10], [250, 6.073e-11], [300, 1.916e-11], [400, 2.803e-12], [500, 5.215e-13], [600, 1.137e-13]];
export const ATMO_TOP = 600e3;
const P86 = 0.3734;

/** Density (kg/m^3), pressure (Pa) and temperature (K) at a geometric altitude in metres. */
export function atmosphere(z) {
  if (!(z < ATMO_TOP)) return { rho: 0, p: 0, T: 0 };
  if (z < 86000) {
    const h = (R_GEOP * Math.max(z, -5000)) / (R_GEOP + Math.max(z, -5000));
    let i = LAYERS.length - 1; while (i > 0 && h < LAYERS[i][0]) i--;
    const [h0, T0, L] = LAYERS[i], dh = h - h0, T = T0 + L * dh;
    const p = L === 0 ? PB[i] * Math.exp((-GMR * dh) / T0) : PB[i] * (T / T0) ** (-GMR / L);
    return { rho: (p * M0) / (R_STAR * T), p, T };
  }
  const km = z / 1000;
  let i = 1; while (i < UPPER.length - 1 && km > UPPER[i][0]) i++;
  const [k0, r0] = UPPER[i - 1], [k1, r1] = UPPER[i];
  const rho = r0 * Math.exp((Math.log(r1 / r0) * (km - k0)) / (k1 - k0));
  return { rho, p: (P86 * rho) / UPPER[0][1], T: 0 };
}

/** Drag force magnitude, 1/2 rho v^2 Cd A. */
export const dragForce = (rho, v, cdA) => 0.5 * rho * v * v * cdA;

// ---------- WGS84 ----------
const E2 = EARTH.f * (2 - EARTH.f);
/** Geodetic latitude (rad) and height above the WGS84 ellipsoid from the distance off the axis and along it. */
export function geodetic(p, z) {
  let lat = Math.atan2(z, p * (1 - E2));
  for (let k = 0; k < 5; k++) {
    const s = Math.sin(lat), N = EARTH.R / Math.sqrt(1 - E2 * s * s), h = p * Math.cos(lat) + z * s - EARTH.R * Math.sqrt(1 - E2 * s * s);
    lat = Math.atan2(z, p * (1 - (E2 * N) / (N + h)));
  }
  const s = Math.sin(lat);
  return { lat, h: p * Math.cos(lat) + z * s - EARTH.R * Math.sqrt(1 - E2 * s * s) };
}
/** Earth-fixed position (m) of a geodetic latitude, longitude (degrees) and height. */
export function geodeticToFixed(latDeg, lonDeg, h = 0) {
  const la = (latDeg * Math.PI) / 180, lo = (lonDeg * Math.PI) / 180, s = Math.sin(la), N = EARTH.R / Math.sqrt(1 - E2 * s * s);
  return [(N + h) * Math.cos(la) * Math.cos(lo), (N + h) * Math.cos(la) * Math.sin(lo), (N * (1 - E2) + h) * s];
}

// ---------- gravity ----------
/** Which body's sphere of influence holds a geocentric position (Moon and Sun positions given). */
export function dominantBody(r, rm) {
  const dx = r[0] - rm[0], dy = r[1] - rm[1], dz = r[2] - rm[2];
  if (dx * dx + dy * dy + dz * dz < MOON.soi * MOON.soi) return 'Moon';
  return r[0] * r[0] + r[1] * r[1] + r[2] * r[2] < EARTH.soi * EARTH.soi ? 'Earth' : 'Sun';
}

/** Point-mass third-body term in a geocentric frame: mu [(rb - r)/|rb - r|^3 - rb/|rb|^3]. */
function third(o, r, rb, mu) {
  const dx = rb[0] - r[0], dy = rb[1] - r[1], dz = rb[2] - r[2], d2 = dx * dx + dy * dy + dz * dz, d3 = d2 * Math.sqrt(d2);
  const b2 = rb[0] * rb[0] + rb[1] * rb[1] + rb[2] * rb[2], b3 = b2 * Math.sqrt(b2);
  o[0] += mu * (dx / d3 - rb[0] / b3); o[1] += mu * (dy / d3 - rb[1] / b3); o[2] += mu * (dz / d3 - rb[2] / b3);
}

/**
 * Gravitational acceleration on the craft in the geocentric EQJ frame. env: { rm, rs, pole } (Moon and Sun
 * positions, the Earth's pole). mode 'nbody': Earth with J2, Moon and Sun. mode 'patched': only the body whose
 * sphere of influence holds the craft, with the frame terms that keep the motion a pure conic about it.
 */
export function gravity(o, r, env, mode = 'nbody', j2 = true) {
  o[0] = o[1] = o[2] = 0;
  const r2 = r[0] * r[0] + r[1] * r[1] + r[2] * r[2], rn = Math.sqrt(r2), r3 = r2 * rn;
  if (mode === 'patched') {
    const dom = dominantBody(r, env.rm);
    if (dom === 'Earth') { const k = -EARTH.mu / r3; o[0] = k * r[0]; o[1] = k * r[1]; o[2] = k * r[2]; return o; }
    const rb = dom === 'Moon' ? env.rm : env.rs, mu = dom === 'Moon' ? MOON.mu : SUN.mu;
    const dx = r[0] - rb[0], dy = r[1] - rb[1], dz = r[2] - rb[2], d2 = dx * dx + dy * dy + dz * dz, d3 = d2 * Math.sqrt(d2);
    const b2 = rb[0] * rb[0] + rb[1] * rb[1] + rb[2] * rb[2], b3 = b2 * Math.sqrt(b2), kb = -(EARTH.mu + mu) / b3;
    // relative two-body motion plus the body's own geocentric acceleration (two-body about the Earth)
    o[0] = (-mu * dx) / d3 + kb * rb[0]; o[1] = (-mu * dy) / d3 + kb * rb[1]; o[2] = (-mu * dz) / d3 + kb * rb[2];
    return o;
  }
  const k = -EARTH.mu / r3; o[0] = k * r[0]; o[1] = k * r[1]; o[2] = k * r[2];
  if (j2 && env.pole) {
    const p = env.pole, z = r[0] * p[0] + r[1] * p[1] + r[2] * p[2], q = (z * z) / r2;
    const c = (1.5 * EARTH.mu * EARTH.J2 * EARTH.R * EARTH.R) / (r3 * r2);
    o[0] += c * ((5 * q - 1) * r[0] - 2 * z * p[0]); o[1] += c * ((5 * q - 1) * r[1] - 2 * z * p[1]); o[2] += c * ((5 * q - 1) * r[2] - 2 * z * p[2]);
  }
  if (env.rm) third(o, r, env.rm, MOON.mu);
  if (env.rs) third(o, r, env.rs, SUN.mu);
  return o;
}

/** Specific orbital energy about a body: v^2/2 - mu/r. */
export const energy = (r, v, mu) => 0.5 * dot(v, v) - mu / norm(r);

/**
 * One classical RK4 step of y = [r, v] with acceleration f(t, r, v, out). Writes into r and v.
 */
const K = Array.from({ length: 8 }, () => [0, 0, 0]), TR = [0, 0, 0], TV = [0, 0, 0];
export function rk4(t, h, r, v, f) {
  const [a1, a2, a3, a4] = [K[0], K[1], K[2], K[3]];
  f(t, r, v, a1);
  for (let i = 0; i < 3; i++) { TR[i] = r[i] + 0.5 * h * v[i]; TV[i] = v[i] + 0.5 * h * a1[i]; }
  const v2 = [TV[0], TV[1], TV[2]]; f(t + 0.5 * h, TR, TV, a2);
  for (let i = 0; i < 3; i++) { TR[i] = r[i] + 0.5 * h * v2[i]; TV[i] = v[i] + 0.5 * h * a2[i]; }
  const v3 = [TV[0], TV[1], TV[2]]; f(t + 0.5 * h, TR, TV, a3);
  for (let i = 0; i < 3; i++) { TR[i] = r[i] + h * v3[i]; TV[i] = v[i] + h * a3[i]; }
  const v4 = [TV[0], TV[1], TV[2]]; f(t + h, TR, TV, a4);
  for (let i = 0; i < 3; i++) {
    r[i] += (h / 6) * (v[i] + 2 * v2[i] + 2 * v3[i] + v4[i]);
    v[i] += (h / 6) * (a1[i] + 2 * a2[i] + 2 * a3[i] + a4[i]);
  }
}

/** Coast step size: a fraction eta of the local free-fall time sqrt(r^3/mu) about the dominant body. */
export function coastStep(r, env, eta = 0.002, hMax = 600) {
  const re = norm(r), dm = env.rm ? Math.hypot(r[0] - env.rm[0], r[1] - env.rm[1], r[2] - env.rm[2]) : Infinity;
  const te = Math.sqrt((re * re * re) / EARTH.mu), tm = Math.sqrt((dm * dm * dm) / MOON.mu);
  return Math.min(hMax, eta * Math.min(te, tm));
}

// ---------- the Sun, the Moon and the Earth's orientation ----------
/** Cubic Hermite interpolation of a position from node states (p0, v0) at 0 and (p1, v1) at H. */
function hermite(p0, v0, p1, v1, H, s, o, ov) {
  const s2 = s * s, s3 = s2 * s, h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const d00 = 6 * s2 - 6 * s, d10 = 3 * s2 - 4 * s + 1, d01 = -6 * s2 + 6 * s, d11 = 3 * s2 - 2 * s;
  for (let i = 0; i < 3; i++) {
    o[i] = h00 * p0[i] + h10 * H * v0[i] + h01 * p1[i] + h11 * H * v1[i];
    if (ov) ov[i] = (d00 * p0[i] + d01 * p1[i]) / H + d10 * v0[i] + d11 * v1[i];
  }
}

/**
 * The Sun, the Moon and the Earth's pole and spin from Astronomy Engine (module A), on time t in seconds after
 * epochMs. Moon nodes every hour, Sun nodes every six hours, interpolated with cubic Hermite polynomials.
 */
export class World {
  constructor(A, epochMs) {
    this.A = A; this.epochMs = epochMs; this.cache = new Map();
    this.rm = [0, 0, 0]; this.vm = [0, 0, 0]; this.rs = [0, 0, 0]; this.vs = [0, 0, 0]; this.pole = [0, 0, 1]; this.tAt = NaN;
    this.env = { rm: this.rm, rs: this.rs, pole: this.pole };
  }
  time(t) { return this.A.MakeTime(new Date(this.epochMs + t * 1000)); }
  node(kind, k) {
    const key = kind + k; let n = this.cache.get(key);
    if (n) return n;
    if (this.cache.size > 600) this.cache.clear();
    const A = this.A;
    if (kind === 'm') {
      const s = A.GeoMoonState(this.time(k * 3600));
      n = { p: [s.x * AU_M, s.y * AU_M, s.z * AU_M], v: [(s.vx * AU_M) / DAY, (s.vy * AU_M) / DAY, (s.vz * AU_M) / DAY] };
    } else if (kind === 's') {
      const s = A.HelioState(A.Body.Earth, this.time(k * 21600));
      n = { p: [-s.x * AU_M, -s.y * AU_M, -s.z * AU_M], v: [(-s.vx * AU_M) / DAY, (-s.vy * AU_M) / DAY, (-s.vz * AU_M) / DAY] };
    } else {
      const tm = this.time(k * 3600), m = A.Rotation_EQD_EQJ(tm).rot;
      n = { m, pole: [m[2][0], m[2][1], m[2][2]], theta: (A.SiderealTime(tm) * 15 * Math.PI) / 180 };
    }
    this.cache.set(key, n); return n;
  }
  /** Updates rm, vm, rs, vs and pole for time t; returns the env object gravity() takes. */
  at(t) {
    if (t === this.tAt) return this.env;
    this.tAt = t;
    let k = Math.floor(t / 3600), a = this.node('m', k), b = this.node('m', k + 1);
    hermite(a.p, a.v, b.p, b.v, 3600, t / 3600 - k, this.rm, this.vm);
    k = Math.floor(t / 21600); a = this.node('s', k); b = this.node('s', k + 1);
    hermite(a.p, a.v, b.p, b.v, 21600, t / 21600 - k, this.rs, this.vs);
    const e = this.node('e', Math.round(t / 3600)); this.pole[0] = e.pole[0]; this.pole[1] = e.pole[1]; this.pole[2] = e.pole[2];
    return this.env;
  }
  /** Greenwich apparent sidereal angle (rad) and the EQD-to-EQJ matrix at time t. */
  spin(t) { const k = Math.round(t / 3600), e = this.node('e', k); return { theta: e.theta + EARTH.omega * (t - k * 3600), m: e.m }; }
  /** Earth-fixed to EQJ. */
  fromFixed(t, f, o = [0, 0, 0]) {
    const { theta, m } = this.spin(t), c = Math.cos(theta), s = Math.sin(theta);
    const x = c * f[0] - s * f[1], y = s * f[0] + c * f[1], z = f[2];
    o[0] = m[0][0] * x + m[1][0] * y + m[2][0] * z; o[1] = m[0][1] * x + m[1][1] * y + m[2][1] * z; o[2] = m[0][2] * x + m[1][2] * y + m[2][2] * z;
    return o;
  }
  /** EQJ to Earth-fixed. */
  toFixed(t, r, o = [0, 0, 0]) {
    const { theta, m } = this.spin(t), c = Math.cos(theta), s = Math.sin(theta);
    const x = m[0][0] * r[0] + m[0][1] * r[1] + m[0][2] * r[2], y = m[1][0] * r[0] + m[1][1] * r[1] + m[1][2] * r[2], z = m[2][0] * r[0] + m[2][1] * r[1] + m[2][2] * r[2];
    o[0] = c * x + s * y; o[1] = -s * x + c * y; o[2] = z;
    return o;
  }
  /** The Moon's spin vector: synchronous rotation about its orbit normal. */
  moonSpin(t, o = [0, 0, 0]) { this.at(t); cross(this.rm, this.vm, o); return scale(unit(o, o), MOON.spin, o); }
}

/** Local state against a body: altitude, local up, the surface (air) velocity and the craft's velocity relative to it. */
export function local(body, r, v, world, t, o = {}) {
  const env = world.at(t);
  if (body === 'Moon') {
    const rel = sub(r, env.rm), w = world.moonSpin(t), vr = sub(sub(v, world.vm), cross(w, rel));
    o.rel = rel; o.up = unit(rel); o.alt = norm(rel) - MOON.R; o.vRel = vr; o.lat = Math.asin(o.up[2]);
  } else {
    const p = env.pole, z = dot(r, p), pp = Math.sqrt(Math.max(0, dot(r, r) - z * z)), g = geodetic(pp, z);
    const air = scale(cross(p, r), EARTH.omega);
    o.rel = r; o.up = unit(r); o.alt = g.h; o.lat = g.lat; o.vRel = sub(v, air);
  }
  o.body = body; o.vVert = dot(o.vRel, o.up);
  const hz = sub(o.vRel, scale(o.up, o.vVert)); o.vHor = norm(hz); o.vSurf = norm(o.vRel);
  return o;
}

/** Touchdown rule for a lander with legs: upright within 10 degrees, vertical speed under 3 m/s, horizontal under 2 m/s. */
export const TOUCHDOWN = { tiltDeg: 10, vVert: 3, vHor: 2 };
export function contact({ tiltDeg, vVert, vHor, legs, water }) {
  const soft = legs && tiltDeg <= TOUCHDOWN.tiltDeg && Math.abs(vVert) < TOUCHDOWN.vVert && vHor < TOUCHDOWN.vHor;
  if (soft) return water ? 'splashed' : 'landed';
  if (water && Math.hypot(vVert, vHor) < 15) return 'splashed';
  return 'crashed';
}
