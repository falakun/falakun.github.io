// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Light as numbers: a filmic tone curve for light that is added up beyond white, star colours
// from the B-V colour index through the blackbody temperature, and star flux from magnitude.
// Pure functions: no DOM.

const ACES_TOP = 2.51 / 2.43; // the fitted curve's limit, divided out so the curve approaches 1

/**
 * Filmic tone curve: linear light (0 and up) to display light below 1. A fit to the ACES
 * reference rendering transform (Narkowicz 2015), rescaled so very bright light rolls off
 * towards white instead of clipping. Monotonic, f(0) = 0, f(x) < 1 for every x.
 */
export function filmic(x) {
  if (!(x > 0)) return 0;
  return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14) / ACES_TOP;
}

/** Display light (0..1) to an sRGB byte. */
export function encode(v) {
  const c = v <= 0 ? 0 : v >= 1 ? 1 : v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(c * 255);
}
/** sRGB byte to linear light. */
export function decode(b) { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }

/** Effective temperature (K) from B-V, Ballesteros (2012), EPL 97, 34008. */
export function bvToTemperature(bv) {
  const b = Math.max(-0.4, Math.min(2.2, Number.isFinite(bv) ? bv : 0.6));
  return 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62));
}

// CIE 1931 2-degree colour matching functions, multi-lobe Gaussian fit (Wyman, Sloan and Shirley 2013).
const lobe = (l, mu, s1, s2) => { const t = (l - mu) / (l < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };
const cmfX = (l) => 1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2);
const cmfY = (l) => 0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1);
const cmfZ = (l) => 1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8);

/**
 * Linear sRGB chromaticity of a blackbody at temperature T (K), scaled so the largest channel is 1.
 * Planck's law integrated against the colour matching functions, then XYZ to linear sRGB (D65).
 */
export function blackbodyLinear(T) {
  let X = 0, Y = 0, Z = 0;
  for (let l = 380; l <= 780; l += 5) {
    const m = l * 1e-9, p = 1 / (m ** 5 * (Math.exp(1.4388e-2 / (m * T)) - 1));
    X += p * cmfX(l); Y += p * cmfY(l); Z += p * cmfZ(l);
  }
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  r = Math.max(0, r); g = Math.max(0, g); b = Math.max(0, b);
  const k = Math.max(r, g, b) || 1;
  return [r / k, g / k, b / k];
}

/** Linear colour of a star from B-V (largest channel 1). */
export const bvToLinear = (bv) => blackbodyLinear(bvToTemperature(bv));

/** sRGB bytes [r, g, b] of a star from B-V. */
export function bvToRgb(bv) { return bvToLinear(bv).map(encode); }

/** Pushes a linear colour away from grey by s (1 leaves it as it is), keeping the largest channel at 1. */
export function saturate(c, s) {
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const o = c.map((v) => Math.max(0, y + (v - y) * s)), k = Math.max(...o) || 1;
  return o.map((v) => v / k);
}

/** B-V bins used to share star sprites: -0.4 to 2.0 in steps of 0.1. */
export const BV_BINS = 25;
export const bvBin = (bv) => Math.max(0, Math.min(BV_BINS - 1, Math.round(((Number.isFinite(bv) ? bv : 0.6) + 0.4) * 10)));
export const binBv = (i) => i / 10 - 0.4;

/** Flux relative to a magnitude 0 star. */
export const flux = (mag) => 10 ** (-0.4 * mag);

// encode(filmic(x)) as a table indexed by the square root of the light, for per-pixel loops.
const TONE_TOP = 32, TONE_N = 4096, TONE = new Uint8Array(TONE_N);
for (let i = 0; i < TONE_N; i++) TONE[i] = encode(filmic(((i / (TONE_N - 1)) ** 2) * TONE_TOP));
/** sRGB byte of linear light x after the filmic curve (table lookup). */
export const toneByte = (x) => (x > 0 ? TONE[Math.min(TONE_N - 1, Math.round(Math.sqrt(x / TONE_TOP) * (TONE_N - 1)))] : 0);
