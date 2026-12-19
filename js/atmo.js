// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Sky colour from single scattering of sunlight in an exponential atmosphere (Rayleigh and Mie),
// with the Sun's true elevation. Earth uses published scattering coefficients; the other bodies
// use simplified models chosen to match their observed sky colours, and are labelled as such.

const EARTH = {
  name: 'Earth', R: 6371e3, top: 80e3,
  ray: { beta: [5.8e-6, 13.5e-6, 33.1e-6], H: 8e3 }, // Bruneton and Neyret (2008)
  mie: { beta: [21e-6, 21e-6, 21e-6], H: 1.2e3, g: 0.76, absorb: 1.1 },
  sun: 1, model: 'Rayleigh and Mie single scattering, coefficients from Bruneton and Neyret (2008)',
};

/** Atmosphere models by body. `null` means no atmosphere: a black sky. */
export const ATMOSPHERES = {
  Earth: EARTH,
  Mars: {
    name: 'Mars', R: 3389.5e3, top: 90e3, ray: { beta: [0.4e-6, 0.9e-6, 2.2e-6], H: 11.1e3 },
    // Suspended dust: absorbs blue overall (butterscotch sky) but scatters blue strongly forward (blue sunsets).
    mie: { beta: [5.2e-6, 3.0e-6, 1.6e-6], H: 11.1e3, g: 0.45, absorb: 3.2 }, mie2: { beta: [0.25e-6, 0.8e-6, 3.0e-6], H: 11.1e3, g: 0.95 },
    sun: 0.43, model: 'Simplified dust model matched to Mars rover sky images; scale height from the NASA Mars Fact Sheet',
  },
  Venus: {
    name: 'Venus', R: 6051.8e3, top: 70e3, overcast: [0.62, 0.42, 0.18], sun: 0.02,
    model: 'Overcast sulphuric acid cloud deck: diffuse orange light, Sun not visible from the surface (Venera lander images)',
  },
  Jupiter: { name: 'Jupiter', R: 69911e3, top: 200e3, ray: { beta: [1.2e-6, 2.6e-6, 5.0e-6], H: 27e3 }, mie: { beta: [3e-6, 2.6e-6, 2.0e-6], H: 27e3, g: 0.7, absorb: 1.2 }, sun: 0.037, model: 'Simplified hydrogen and haze model at the cloud tops; scale height from the NASA Jupiter Fact Sheet' },
  Saturn: { name: 'Saturn', R: 58232e3, top: 300e3, ray: { beta: [1.0e-6, 2.2e-6, 4.4e-6], H: 59.5e3 }, mie: { beta: [2.6e-6, 2.3e-6, 1.6e-6], H: 59.5e3, g: 0.7, absorb: 1.2 }, sun: 0.011, model: 'Simplified hydrogen and haze model at the cloud tops; scale height from the NASA Saturn Fact Sheet' },
  Uranus: { name: 'Uranus', R: 25362e3, top: 150e3, ray: { beta: [2.6e-6, 3.2e-6, 4.2e-6], H: 27.7e3 }, absorbRed: 3.2e-6, sun: 0.0027, model: 'Hydrogen Rayleigh scattering with methane absorbing red light; scale height from the NASA Uranus Fact Sheet' },
  Neptune: { name: 'Neptune', R: 24622e3, top: 150e3, ray: { beta: [2.4e-6, 3.4e-6, 5.0e-6], H: 20e3 }, absorbRed: 4e-6, sun: 0.0011, model: 'Hydrogen Rayleigh scattering with methane absorbing red light; scale height from the NASA Neptune Fact Sheet' },
  Moon: null, Mercury: null,
};

const rayPhase = (c) => (3 / (16 * Math.PI)) * (1 + c * c);
const miePhase = (c, g) => { const g2 = g * g; return (3 / (8 * Math.PI)) * ((1 - g2) * (1 + c * c)) / ((2 + g2) * (1 + g2 - 2 * g * c) ** 1.5); };

/** Path length through a spherical shell from altitude h along a ray at elevation `mu` (sine of elevation). */
function pathToTop(R, top, h, mu) {
  const r = R + h, b = r * mu, c = r * r - (R + top) ** 2;
  return -b + Math.sqrt(Math.max(0, b * b - c));
}
/** Optical depth along a ray: density-weighted length for a component of scale height H. */
function depth(R, top, H, h, mu, steps = 6) {
  const L = pathToTop(R, top, h, mu), ds = L / steps; let s = 0;
  for (let i = 0; i < steps; i++) { const d = (i + 0.5) * ds, r = Math.sqrt((R + h) ** 2 + d * d + 2 * (R + h) * d * mu); s += Math.exp(-(r - R) / H); }
  return s * ds;
}
/** True when a ray from altitude h with elevation sine mu hits the ground. */
const hitsGround = (R, h, mu) => mu < 0 && (R + h) ** 2 * (1 - mu * mu) < R * R;

/**
 * Sky radiance (linear RGB, roughly 0..several) for a view direction and a sun direction, both unit
 * vectors in a local frame with z up. Returns null for a body without an atmosphere.
 */
export function skyRadiance(atm, v, s, out = [0, 0, 0]) {
  if (!atm) return null;
  if (atm.overcast) { const k = Math.max(0, s[2] + 0.1) * (0.6 + 0.4 * Math.max(0, v[2])); out[0] = atm.overcast[0] * k; out[1] = atm.overcast[1] * k; out[2] = atm.overcast[2] * k; return out; }
  const { R, top, ray, mie, mie2 } = atm, h0 = 2, mu = v[2], c = v[0] * s[0] + v[1] * s[1] + v[2] * s[2];
  const L = pathToTop(R, top, h0, mu), steps = 8, ds = L / steps;
  const pr = rayPhase(c), pm = mie ? miePhase(c, mie.g) : 0, pm2 = mie2 ? miePhase(c, mie2.g) : 0;
  let tr = 0, tm = 0, tm2 = 0; out[0] = out[1] = out[2] = 0;
  for (let i = 0; i < steps; i++) {
    const d = (i + 0.5) * ds, r = Math.sqrt((R + h0) ** 2 + d * d + 2 * (R + h0) * d * mu), h = r - R;
    const dr = Math.exp(-h / ray.H) * ds, dm = mie ? Math.exp(-h / mie.H) * ds : 0, dm2 = mie2 ? Math.exp(-h / mie2.H) * ds : 0;
    tr += dr; tm += dm; tm2 += dm2;
    const smu = ((R + h0) * s[2] + d * c) / r; // sun elevation sine at the sample
    if (hitsGround(R, h, smu)) continue;
    const sr = depth(R, top, ray.H, h, smu, 4), sm = mie ? depth(R, top, mie.H, h, smu, 4) : 0, sm2 = mie2 ? depth(R, top, mie2.H, h, smu, 4) : 0;
    for (let k = 0; k < 3; k++) {
      const ext = ray.beta[k] * (tr + sr) + (mie ? mie.beta[k] * mie.absorb * (tm + sm) : 0) + (mie2 ? mie2.beta[k] * (tm2 + sm2) : 0) + (atm.absorbRed && k === 0 ? atm.absorbRed * (tr + sr) : 0);
      const sca = ray.beta[k] * pr * dr + (mie ? mie.beta[k] * pm * dm : 0) + (mie2 ? mie2.beta[k] * pm2 * dm2 : 0);
      out[k] += sca * Math.exp(-ext);
    }
  }
  const k = 22 * atm.sun ** 0.25; out[0] *= k; out[1] *= k; out[2] *= k; // photographic exposure, not absolute
  return out;
}

/** Linear radiance to an 8-bit display value with a soft shoulder. */
export const tone = (x) => Math.round(255 * Math.pow(1 - Math.exp(-x * 1.4), 1 / 2.2));
