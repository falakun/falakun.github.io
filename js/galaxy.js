// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// The face-on Milky Way illustration: a density-wave model of a barred spiral, baked once into
// an image with light added up in floating point, a soft glow, and a filmic tone curve.
//
// Units: radius 1 is 50,000 light years, the edge of the drawn disk. The image's x axis points
// from the galactic centre to the Sun and its y axis is the galactic north pole crossed with x,
// so angles grow against the direction of rotation and trailing arms open outwards as the angle
// grows. The layout follows the published picture of the Galaxy (two major arms, Scutum-Centaurus
// and Perseus, two minor arms, Norma and Sagittarius-Carina, a bar about 27 degrees from the
// Sun-centre line with its near end at positive longitudes, and the Sun at the Orion spur), but
// it is an illustration, not a map. Pure: no DOM.
import { filmic, encode, bvToLinear } from './hdr.js';

const D2R = Math.PI / 180;
export const GALAXY = Object.freeze({
  rSun: 26670 / 50000, // GRAVITY (2019) distance to the centre, in drawn-disk radii
  pitch: 12 * D2R,
  a0: 0.237, // radius of arm 0 (Norma) on the Sun-centre line; each next arm is a quarter turn further
  arms: Object.freeze(['Norma', 'Scutum-Centaurus', 'Sagittarius-Carina', 'Perseus']),
  major: Object.freeze([false, true, false, true]),
  barAngle: -27 * D2R, barHalf: 0.2, barWidth: 0.05,
  diskScale: 0.17,
});
const TAN_P = Math.tan(GALAXY.pitch), SIN_P = Math.sin(GALAXY.pitch), QUARTER = Math.PI / 2;
const SPUR = { r0: 0.565, tan: Math.tan(16 * D2R), from: -0.55, to: 0.65 }; // the Orion spur, a short arm segment just outside the Sun

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Half-width (one sigma) of an arm at radius r: arms widen outwards. */
export const armWidth = (r) => 0.012 + 0.026 * r;
/** Strength of the arms with radius: they start at the bar and fade at the edge of the disk. */
const armEnvelope = (r) => smooth(0.13, 0.26, r) * (1 - smooth(0.82, 1.03, r));

/**
 * The nearest arm to a point: k (0 Norma, 1 Scutum-Centaurus, 2 Sagittarius-Carina, 3 Perseus),
 * d the signed distance from its centre line (positive outwards, negative on the inner edge) and
 * w its width there.
 */
export function armOffset(x, y, out = {}) {
  const r = Math.max(1e-4, Math.hypot(x, y)), phi = Math.atan2(y, x);
  const u = (Math.log(r / GALAXY.a0) / TAN_P - phi) / QUARTER, k = Math.round(u), dPhi = (k - u) * QUARTER;
  out.k = ((k % 4) + 4) % 4; out.d = -dPhi * r * SIN_P; out.w = armWidth(r); out.r = r; out.phi = phi;
  return out;
}
/** Signed distance from the Orion spur's centre line, and how strongly the spur is there. */
function spurOffset(r, phi, out) {
  const a = Math.max(SPUR.from - 0.4, Math.min(SPUR.to + 0.4, phi)), rc = SPUR.r0 * Math.exp(SPUR.tan * a);
  out.sd = (r - rc) * Math.cos(16 * D2R); out.ss = smooth(SPUR.from - 0.3, SPUR.from + 0.2, phi) * (1 - smooth(SPUR.to - 0.2, SPUR.to + 0.3, phi));
  return out;
}

/** Seeded random numbers (a small 32-bit generator), so the illustration is the same on every visit. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (rnd) => { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };
const gamma2 = (rnd, scale) => -scale * Math.log((rnd() || 1e-9) * (rnd() || 1e-9)); // surface density exp(-r/scale)

/** Lattice value noise in 0..1, smooth, with a few octaves. */
function hash(i, j) { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x, y) { return 0.55 * vnoise(x, y) + 0.3 * vnoise(x * 2.03 + 17.1, y * 2.03 - 3.7) + 0.15 * vnoise(x * 4.1 - 9.3, y * 4.1 + 5.2); }

/**
 * A young star placed by the density-wave model: on one arm (major arms more often), a little
 * downstream of the arm's centre line, where stars that formed in the arm's shock have moved to.
 */
export function sampleArmStar(rnd, spread = 0.6) {
  const k = Math.floor(rnd() * 4), weight = GALAXY.major[k] ? 1 : 0.7;
  if (rnd() > weight) return sampleArmStar(rnd, spread);
  let r; do { r = 0.16 + gamma2(rnd, 0.17); } while (r > 1);
  const w = armWidth(r), d = (0.25 + spread * gauss(rnd)) * w;
  const phi = Math.log(r / GALAXY.a0) / TAN_P - k * QUARTER - d / (r * SIN_P);
  return { x: r * Math.cos(phi), y: r * Math.sin(phi), k, r };
}

/** Separable box blur of an interleaved RGB float image, repeated three times (close to a Gaussian). */
function blur3(src, w, h, rad) {
  if (rad < 1) return src;
  const tmp = new Float32Array(src.length); let a = src, b = tmp;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { // rows a -> b
      const row = y * w * 3;
      for (let c = 0; c < 3; c++) {
        let s = 0; const n = 2 * rad + 1;
        for (let x = -rad; x <= rad; x++) s += a[row + Math.max(0, Math.min(w - 1, x)) * 3 + c];
        for (let x = 0; x < w; x++) {
          b[row + x * 3 + c] = s / n;
          s += a[row + Math.min(w - 1, x + rad + 1) * 3 + c] - a[row + Math.max(0, x - rad) * 3 + c];
        }
      }
    }
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { // columns b -> a
      let s = 0; const n = 2 * rad + 1;
      for (let y = -rad; y <= rad; y++) s += b[Math.max(0, Math.min(h - 1, y)) * w * 3 + x * 3 + c];
      for (let y = 0; y < h; y++) {
        a[y * w * 3 + x * 3 + c] = s / n;
        s += b[Math.min(h - 1, y + rad + 1) * w * 3 + x * 3 + c] - b[Math.max(0, y - rad) * w * 3 + x * 3 + c];
      }
    }
  }
  return a;
}
/** Shrinks an RGB float image by an integer factor, averaging. */
function shrink(src, w, h, f) {
  const W = Math.floor(w / f), H = Math.floor(h / f), out = new Float32Array(W * H * 3), k = 1 / (f * f);
  for (let y = 0; y < H * f; y++) for (let x = 0; x < W * f; x++) {
    const o = (Math.floor(y / f) * W + Math.floor(x / f)) * 3, i = (y * w + x) * 3;
    out[o] += src[i] * k; out[o + 1] += src[i + 1] * k; out[o + 2] += src[i + 2] * k;
  }
  return { a: out, w: W, h: H };
}
/** Adds a smaller RGB image back onto a larger one with bilinear upsampling, scaled by k. */
function addUp(dst, w, h, src, sw, sh, k) {
  const fx = sw / w, fy = sh / h;
  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(sh - 1.001, (y + 0.5) * fy - 0.5)), y0 = Math.floor(sy), ty = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(sw - 1.001, (x + 0.5) * fx - 0.5)), x0 = Math.floor(sx), tx = sx - x0, o = (y * w + x) * 3;
      const i00 = (y0 * sw + x0) * 3, i10 = i00 + 3, i01 = i00 + sw * 3, i11 = i01 + 3;
      for (let c = 0; c < 3; c++) dst[o + c] += k * ((src[i00 + c] * (1 - tx) + src[i10 + c] * tx) * (1 - ty) + (src[i01 + c] * (1 - tx) + src[i11 + c] * tx) * ty);
    }
  }
}

/** Tone curve and sRGB encoding as a table indexed by the square root of the light, up to 24. */
function toneTable(exposure, n = 4096) {
  const t = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) t[i] = encode(filmic(((i / (n - 1)) ** 2) * 24 * exposure));
  return t;
}

/**
 * Bakes the face-on disk into an N x N RGBA image (straight sRGB, opaque; black adds nothing when
 * drawn with additive blending). stars is the number of resolved stars. Returns {rgba, n}.
 */
export function bakeGalaxy(N = 1024, stars = 80000, seed = 7) {
  const buf = new Float32Array(N * N * 3), tau = new Float32Array(N * N), rnd = rng(seed), o = {}, s = {};
  const OLD = bvToLinear(0.95), BAR = bvToLinear(1.15), YOUNG = bvToLinear(-0.12), HII = [1, 0.3, 0.52], EXT = [0.62, 0.86, 1.25];
  const cb = Math.cos(GALAXY.barAngle), sb = Math.sin(GALAXY.barAngle), px = 2 / N;
  // Diffuse light and dust, pixel by pixel.
  for (let j = 0; j < N; j++) {
    const y = (j + 0.5) * px - 1;
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * px - 1, r = Math.hypot(x, y), q = (j * N + i) * 3;
      if (r > 1.08) continue;
      armOffset(x, y, o); spurOffset(r, o.phi, s);
      const n1 = fbm(x * 12 + 3, y * 12 - 1), n2 = fbm(x * 40 - 7, y * 40 + 11), n3 = fbm(x * 5 + 1.7, y * 5 - 2.2);
      const env = armEnvelope(r) * (0.35 + 1.3 * smooth(0.25, 0.75, n3)), w = o.w * (0.75 + 0.5 * n3), d = o.d, major = GALAXY.major[o.k];
      const edge = 1 - smooth(0.86, 1.06, r), disk = Math.exp(-r / GALAXY.diskScale) * edge + 0.02 * Math.exp(-r / 0.5) * edge;
      const gOld = Math.exp(-0.5 * (d / (1.4 * w)) ** 2), gYoung = Math.exp(-0.5 * ((d - 0.25 * w) / (0.62 * w)) ** 2);
      const gDust = Math.exp(-0.5 * ((d + 0.95 * w) / (0.45 * w)) ** 2), gHii = Math.exp(-0.5 * ((d + 0.1 * w) / (0.45 * w)) ** 2);
      const spur = s.ss * 0.45 * (r > 0.45 && r < 0.72 ? 1 : 0), sw = armWidth(r) * 0.8;
      const sYoung = spur * Math.exp(-0.5 * ((s.sd - 0.2 * sw) / (0.8 * sw)) ** 2), sDust = spur * Math.exp(-0.5 * ((s.sd + 0.9 * sw) / (0.4 * sw)) ** 2);
      const clump = 0.3 + 1.3 * smooth(0.2, 0.8, n1) * (0.55 + 0.9 * n2);
      const radial = Math.exp(-Math.max(0, r - 0.28) / 0.38);
      const old = disk * (1 + env * (major ? 1.2 : 0.3) * gOld);
      const young = (env * (major ? 1 : 0.55) * gYoung + sYoung) * radial * (0.4 + 1.0 * n2) * 0.2;
      const a = x * cb + y * sb, b = -x * sb + y * cb; // along and across the bar
      const bar = 1.3 * Math.exp(-(((a / (GALAXY.barHalf * 0.75)) ** 2 + (b / GALAXY.barWidth) ** 2) ** 0.85));
      // Dust lanes on the inner edge of each arm, two lanes on the bar's leading edges, and a patchy dusty disk.
      const laneOff = a > 0 ? -1 : 1, lane = 1.1 * Math.exp(-0.5 * ((b - laneOff * 0.035) / 0.009) ** 2) * smooth(0.05, 0.1, Math.abs(a)) * (1 - smooth(0.17, 0.24, Math.abs(a)));
      let t = (env * (major ? 1.6 : 1.25) * gDust + sDust * 1.3) * clump + lane * (0.6 + 0.6 * n1) + 0.28 * Math.exp(-r / 0.4) * clump * smooth(0.06, 0.2, r);
      t *= 1 - 0.7 * (1 - smooth(0.0, 0.12, r)); tau[j * N + i] = t;
      const hii = env * gHii * smooth(0.55, 0.85, n2) * radial * 0.06;
      for (let c = 0; c < 3; c++) buf[q + c] = old * OLD[c] * 0.34 + bar * BAR[c] + young * YOUNG[c] + hii * HII[c];
    }
  }
  // Point-like light: stars, young clusters and HII regions, splatted in floating point.
  const put = (x, y, f, col, sig) => {
    const fx = (x + 1) / px - 0.5, fy = (y + 1) / px - 0.5;
    if (sig) {
      const R = Math.ceil(sig * 2.5), cx = Math.round(fx), cy = Math.round(fy); let norm = 0;
      for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) norm += Math.exp(-((cx + u - fx) ** 2 + (cy + v - fy) ** 2) / (2 * sig * sig));
      for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) {
        const X = cx + u, Y = cy + v; if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
        const wgt = (f * Math.exp(-((X - fx) ** 2 + (Y - fy) ** 2) / (2 * sig * sig))) / norm, q = (Y * N + X) * 3;
        buf[q] += wgt * col[0]; buf[q + 1] += wgt * col[1]; buf[q + 2] += wgt * col[2];
      }
      return;
    }
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    for (const [X, Y, wgt] of [[x0, y0, (1 - tx) * (1 - ty)], [x0 + 1, y0, tx * (1 - ty)], [x0, y0 + 1, (1 - tx) * ty], [x0 + 1, y0 + 1, tx * ty]]) {
      if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
      const q = (Y * N + X) * 3; buf[q] += f * wgt * col[0]; buf[q + 1] += f * wgt * col[1]; buf[q + 2] += f * wgt * col[2];
    }
  };
  const lum = (rnd, alpha, cap) => Math.min(cap, rnd() ** (-1 / alpha) - 0.6); // many faint stars, a few bright ones
  const colours = new Map(), colourOf = (bv) => { const k = Math.round(bv * 20); if (!colours.has(k)) colours.set(k, bvToLinear(k / 20)); return colours.get(k); };
  const star = (x, y, f, bv) => put(x, y, f * 0.06, colourOf(bv), f > 6 ? 0.85 : 0);
  const nOld = Math.round(stars * 0.52), nYoung = Math.round(stars * 0.38), nClusters = Math.round((stars * 0.1) / 16);
  for (let n = 0; n < nOld; n++) {
    const r = gamma2(rnd, 0.2); if (r > 1) { n--; continue; }
    const phi = rnd() * 2 * Math.PI, x = r * Math.cos(phi), y = r * Math.sin(phi);
    armOffset(x, y, o);
    const g = Math.exp(-0.5 * (o.d / (1.4 * o.w)) ** 2) * armEnvelope(r) * (GALAXY.major[o.k] ? 0.9 : 0.3);
    if (rnd() * 1.9 > 1 + g) { n--; continue; }
    star(x, y, lum(rnd, 1.7, 30), Math.max(0.3, Math.min(1.9, 0.95 + 0.32 * gauss(rnd))));
  }
  for (let n = 0; n < nYoung; n++) { const p = sampleArmStar(rnd); star(p.x, p.y, lum(rnd, 1.35, 60), Math.max(-0.33, Math.min(0.9, -0.08 + 0.22 * gauss(rnd)))); }
  for (let n = 0; n < nClusters; n++) {
    const p = sampleArmStar(rnd, 0.35), m = 8 + Math.floor(rnd() * 18), sz = 0.0015 + 0.004 * rnd();
    for (let i = 0; i < m; i++) star(p.x + gauss(rnd) * sz, p.y + gauss(rnd) * sz, lum(rnd, 1.1, 80) * 1.4, Math.max(-0.33, Math.min(0.4, -0.2 + 0.12 * gauss(rnd))));
  }
  const nHii = Math.min(900, 160 + Math.round(stars / 300));
  for (let n = 0; n < nHii; n++) {
    const p = sampleArmStar(rnd, 0.3), w = armWidth(p.r), d = -0.4 * w; // nudge upstream, between the dust lane and the new stars
    const x = p.x - (d * p.x) / p.r, y = p.y - (d * p.y) / p.r, size = (0.0012 + 0.0065 * rnd() ** 3) / px, blobs = 1 + Math.floor(rnd() * 4);
    for (let b = 0; b < blobs; b++) { const sg = Math.max(0.7, size * (0.45 + 0.6 * rnd())); put(x + gauss(rnd) * size * px * 0.8, y + gauss(rnd) * size * px * 0.8, (0.04 + 0.14 * rnd()) * 6.28 * sg * sg, HII, sg); }
    star(x, y, 20 + 40 * rnd(), -0.25);
  }
  // Dust dims everything behind it, redder light less than blue.
  for (let p = 0, q = 0; p < N * N; p++, q += 3) { const t = tau[p]; if (t > 0.001) { buf[q] *= Math.exp(-t * EXT[0]); buf[q + 1] *= Math.exp(-t * EXT[1]); buf[q + 2] *= Math.exp(-t * EXT[2]); } }
  // Glow: the parts above white spread into a soft halo, and all light into a faint wide haze.
  const half = shrink(buf, N, N, 2), bright = new Float32Array(half.a.length);
  for (let i = 0; i < bright.length; i++) bright[i] = Math.max(0, half.a[i] - 0.7);
  addUp(buf, N, N, blur3(bright, half.w, half.h, Math.max(1, Math.round(N / 512))), half.w, half.h, 0.55);
  const q8 = shrink(half.a, half.w, half.h, 4);
  addUp(buf, N, N, blur3(q8.a, q8.w, q8.h, Math.max(1, Math.round(N / 400))), q8.w, q8.h, 0.22);
  const rgba = new Uint8ClampedArray(N * N * 4), lut = toneTable(0.85), L = lut.length - 1, top = 24;
  const look = (v) => lut[Math.min(L, Math.round(Math.sqrt(Math.max(0, v) / top) * L))];
  for (let p = 0, q = 0, k = 0; p < N * N; p++, q += 3, k += 4) { rgba[k] = look(buf[q]); rgba[k + 1] = look(buf[q + 1]); rgba[k + 2] = look(buf[q + 2]); rgba[k + 3] = 255; }
  return { rgba, n: N };
}
