// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Drawing helpers for Canvas 2D that work in light: soft round star sprites cached by colour and
// brightness, tone-mapped glows, a limb-darkened Sun with its corona, shaded spheres with soft
// terminators and atmospheric rims, Saturn's rings from the ring-plane geometry, and a bloom pass.
// Canvases are made only when a function is called, so the module imports without a DOM.
import { toneByte, bvToLinear, saturate, BV_BINS, binBv, bvBin } from './hdr.js';

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgb = (c) => `rgb(${toneByte(c[0])},${toneByte(c[1])},${toneByte(c[2])})`;

// ---------- stars ----------
const M0 = -2, STEP = 0.5, LEVELS = 20, SIGMA = 0.5, HALO = 0.032, HALO_R = 1.1, COMPRESS = 0.34, F_FAINT = 0.12, M_FAINT = 6.5;
/** Peak light of a star of magnitude m in sprite units: brightness ratios compressed a little, as in a photograph. */
export const starPeak = (m) => F_FAINT * 10 ** (COMPRESS * (M_FAINT - m));
const STAR_COLOURS = Array.from({ length: BV_BINS }, (_, i) => saturate(bvToLinear(binBv(i)), 1.3));

/**
 * Pre-rendered star sprites: a Gaussian core and a faint wide halo, added up in light and passed
 * through the filmic curve, so bright stars get white cores and coloured glows instead of squares.
 * One sprite per colour bin and half magnitude, at the scene's pixel ratio.
 */
export class StarSprites {
  constructor() { this.cache = new Map(); this.scale = 1; this.halo = 1; }
  configure(scale, halo) { if (scale !== this.scale || halo !== this.halo) { this.cache.clear(); this.scale = scale; this.halo = halo; } }
  sprite(bin, level) {
    const key = bin * 64 + level; let s = this.cache.get(key);
    if (s) return s;
    const m = M0 + level * STEP, F = starPeak(m), col = STAR_COLOURS[bin], h = HALO * this.halo, cut = 0.0007;
    const sig = SIGMA + 0.07 * Math.max(0, 4 - m); // brighter stars spread a little wider, as in a photograph
    let R = Math.sqrt(2 * sig * sig * Math.log(Math.max(1.0001, F / cut)));
    if (F * h > cut) R = Math.max(R, HALO_R * Math.sqrt((F * h / cut) ** (2 / 3) - 1));
    R = Math.min(26, Math.max(1.2, R));
    const n = Math.max(3, Math.ceil(2 * R * this.scale) | 1), c = canvasOf(n, n), g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data, mid = n / 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const r = Math.hypot(i + 0.5 - mid, j + 0.5 - mid) / this.scale, I = F * (Math.exp(-(r * r) / (2 * sig * sig)) + h / (1 + (r / HALO_R) ** 2) ** 1.5) * (1 - smooth(R * 0.8, R, r)), q = (j * n + i) * 4;
      d[q] = toneByte(I * col[0]); d[q + 1] = toneByte(I * col[1]); d[q + 2] = toneByte(I * col[2]); d[q + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    s = { c, size: n / this.scale }; this.cache.set(key, s); return s;
  }
  /** Draws a star with additive blending (the caller sets 'lighter'). dim scales its light, 0..1 and up. */
  draw(ctx, x, y, mag, bin, dim = 1) {
    let m = mag - 2.5 * Math.log10(Math.max(1e-6, dim));
    if (starPeak(m) < 0.006) return false;
    m = Math.max(M0, m);
    const level = Math.min(LEVELS - 1, Math.floor((m - M0) / STEP)), s = this.sprite(bin, level);
    ctx.globalAlpha = Math.min(1, 10 ** (-COMPRESS * (m - (M0 + level * STEP))));
    ctx.drawImage(s.c, x - s.size / 2, y - s.size / 2, s.size, s.size);
    return true;
  }
}
export { bvBin };

// ---------- glows ----------
const glows = new Map();
/**
 * A round glow sprite of n x n pixels whose light at relative radius rho (0..1) is fn(rho),
 * linear RGB, tone-mapped into the sprite. Cached by key.
 */
export function glowSprite(key, n, fn) {
  let c = glows.get(key); if (c) return c;
  c = canvasOf(n, n); const g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data, mid = n / 2, out = [0, 0, 0];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const rho = Math.hypot(i + 0.5 - mid, j + 0.5 - mid) / mid, q = (j * n + i) * 4;
    if (rho >= 1) continue;
    fn(rho, out); d[q] = toneByte(out[0]); d[q + 1] = toneByte(out[1]); d[q + 2] = toneByte(out[2]); d[q + 3] = 255;
  }
  g.putImageData(img, 0, 0); glows.set(key, c); return c;
}
/** A soft glow of a linear colour, for planet dots and the galactic band; peak sets how hot its core is. */
export function softGlow(colour, peak = 1, falloff = 2.2) {
  const key = `g${colour.map((v) => v.toFixed(2)).join()},${peak},${falloff}`;
  return glowSprite(key, 64, (rho, o) => { const I = peak * Math.exp(-((rho * falloff) ** 2) * 1.5) * (1 - smooth(0.7, 1, rho)); o[0] = I * colour[0]; o[1] = I * colour[1]; o[2] = I * colour[2]; });
}
/** Linear colour from a CSS hex colour. */
export function hexLinear(hex) {
  const v = parseInt(hex.slice(1), 16), f = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return [f((v >> 16) & 255), f((v >> 8) & 255), f(v & 255)];
}

// ---------- the Sun ----------
const SUN = saturate(bvToLinear(0.65), 1.5), SUN_U = [0.5, 0.62, 0.78]; // limb darkening is stronger in blue light
/** The Sun: a corona glow added in light (corona scales it, lower in a bright sky), then a limb-darkened disc. r is the disc radius in px. */
export function drawSun(ctx, x, y, r, glow = 1, corona = 1) {
  const coronaImg = glowSprite('corona', 160, (rho, o) => {
    const p = Math.max(rho, 0.06) / 0.06, I = 1.8 * p ** -2.1 * (1 - smooth(0.55, 1, rho)) + 0.06 * Math.exp(-rho * 5);
    o[0] = I * SUN[0]; o[1] = I * SUN[1] * 0.93; o[2] = I * SUN[2] * 0.8;
  });
  const R = Math.max(r * 16, 26) * glow;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= corona; ctx.drawImage(coronaImg, x - R, y - R, 2 * R, 2 * R); ctx.restore();
  if (r < 0.8) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const t of [0, 0.35, 0.55, 0.7, 0.8, 0.88, 0.94, 0.98, 1]) {
    const mu = Math.sqrt(Math.max(0, 1 - t * t)), I = 1.7;
    g.addColorStop(t, rgb([0, 1, 2].map((k) => I * SUN[k] * (1 - SUN_U[k] * (1 - mu)))));
  }
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// ---------- shaded spheres ----------
/**
 * Looks of the bodies: albedo colour (linear), the light law, how soft the terminator is (wrap,
 * in units of the cosine of the Sun's angle), and the atmospheric rim on the lit limb.
 */
export const LOOKS = {
  Moon: { albedo: [0.62, 0.6, 0.57], law: 'lommel', soft: 0.015 },
  Mercury: { albedo: [0.55, 0.5, 0.45], law: 'lommel', soft: 0.015 },
  Venus: { albedo: [0.95, 0.82, 0.56], law: 'lambert', soft: 0.16, rim: [1.0, 0.7, 0.32], rimK: 0.9, rimW: 0.09 },
  Earth: { albedo: [0.25, 0.45, 0.9], law: 'lambert', soft: 0.09, rim: [0.35, 0.6, 1.0], rimK: 0.8, rimW: 0.06 },
  Mars: { albedo: [0.75, 0.38, 0.2], law: 'lambert', soft: 0.05, rim: [0.95, 0.66, 0.55], rimK: 0.35, rimW: 0.025 },
  Jupiter: { albedo: [0.85, 0.7, 0.52], law: 'gas', soft: 0.04 },
  Saturn: { albedo: [0.86, 0.76, 0.52], law: 'gas', soft: 0.04 },
  Uranus: { albedo: [0.55, 0.82, 0.86], law: 'gas', soft: 0.04 },
  Neptune: { albedo: [0.34, 0.5, 0.95], law: 'gas', soft: 0.04 },
};
const spheres = new Map();
/**
 * A shaded sphere for a body of `look`, n device pixels across the disc, lit from s (unit vector
 * in screen axes: x right, y up, z towards the viewer). ambient is extra light on the night side
 * (earthshine), linear RGB. Returns {disc, halo, ext}: the disc to draw normally and the rim halo
 * to draw additively, both spanning ext times the radius.
 */
export function sphere(name, n, s, ambient = null, exposure = 1.6) {
  const L = LOOKS[name] || LOOKS.Moon, N = Math.max(8, Math.min(320, Math.round(n / 4) * 4));
  const key = `${name},${N},${s.map((v) => v.toFixed(2)).join()},${ambient ? ambient.map((v) => v.toFixed(3)).join() : ''},${exposure}`;
  let o = spheres.get(key); if (o) return o;
  if (spheres.size > 48) spheres.clear();
  const ext = L.rim ? 1 + L.rimW * 3 : 1 + 2 / N, M = Math.ceil(N * ext), disc = canvasOf(M, M), halo = L.rim ? canvasOf(M, M) : null;
  const gd = disc.getContext('2d'), id = gd.createImageData(M, M), d = id.data, hd = halo ? halo.getContext('2d').createImageData(M, M) : null, h = hd?.data;
  const mid = M / 2, px = N / 2, back = Math.max(0, -s[2]), sl = Math.hypot(s[0], s[1]) || 1;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const u = (i + 0.5 - mid) / px, v = -(j + 0.5 - mid) / px, rho = Math.hypot(u, v), q = (j * M + i) * 4;
    if (rho < 1 + 1.5 / px) {
      const z = Math.sqrt(Math.max(0, 1 - rho * rho)), mu0 = u * s[0] + v * s[1] + z * s[2];
      let I;
      if (L.law === 'lommel') I = mu0 > 0 ? (2 * mu0) / (mu0 + Math.max(0.05, z)) : 0;
      else if (L.law === 'gas') I = Math.max(0, mu0) * z ** 0.3;
      else I = Math.max(0, mu0);
      I *= smooth(-L.soft, L.soft, mu0);
      const c = [0, 0, 0];
      for (let k = 0; k < 3; k++) c[k] = L.albedo[k] * I * exposure;
      if (L.rim) { const k2 = L.rimK * (1 - z) ** 2.5 * smooth(-0.2, 0.4, mu0); for (let k = 0; k < 3; k++) c[k] += L.rim[k] * k2; }
      if (ambient) { const a = (1 - smooth(-0.05, 0.15, mu0)) * (0.55 + 0.45 * z); for (let k = 0; k < 3; k++) c[k] += ambient[k] * a; }
      d[q] = toneByte(c[0]); d[q + 1] = toneByte(c[1]); d[q + 2] = toneByte(c[2]);
      d[q + 3] = Math.round(255 * Math.max(0, Math.min(1, (1 - rho) * px * 0.8 + 0.5))); // a soft, anti-aliased limb
    }
    if (h && rho > 0.96) {
      // The atmosphere seen beyond the limb: brightest towards the Sun, and all round when lit from behind.
      const toward = (u * s[0] + v * s[1]) / (rho * sl) * Math.min(1, sl * 1.5), lit = smooth(-0.35, 0.6, toward) * (0.35 + 0.65 * Math.min(1, sl + s[2] * 0.5 + 0.5)) + back * 0.8;
      const fall = Math.exp(-Math.max(0, rho - 1) / L.rimW) * smooth(0.96, 1.0, rho), k2 = L.rimK * 0.9 * fall * lit;
      h[q] = toneByte(L.rim[0] * k2); h[q + 1] = toneByte(L.rim[1] * k2); h[q + 2] = toneByte(L.rim[2] * k2); h[q + 3] = 255;
    }
  }
  gd.putImageData(id, 0, 0); if (halo) halo.getContext('2d').putImageData(hd, 0, 0);
  o = { disc, halo, ext: M / N }; spheres.set(key, o); return o;
}
/** Draws a shaded sphere of radius r at x, y (see sphere()). */
export function drawSphere(ctx, name, x, y, r, s, scale = 1, ambient = null, exposure) {
  const o = sphere(name, 2 * r * scale, s, ambient, exposure), R = r * o.ext;
  if (o.halo) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(o.halo, x - R, y - R, 2 * R, 2 * R); ctx.restore(); }
  ctx.drawImage(o.disc, x - R, y - R, 2 * R, 2 * R);
}

// ---------- Saturn's rings ----------
// Ring edges in Saturn equatorial radii (60,268 km): C ring 74,658 km, B ring 92,000 to 117,580 km,
// Cassini division to 122,170 km, A ring to 136,775 km (NASA Saturn Fact Sheet), scaled here to
// the mean radius that the planet is drawn with.
const EQ = 60268 / 58232;
const RINGS = [[74658, 92000, [0.42, 0.39, 0.34], 0.28], [92000, 117580, [0.92, 0.82, 0.62], 0.92], [122170, 136775, [0.8, 0.72, 0.56], 0.72]].map(([a, b, c, al]) => [(a / 60268) * EQ, (b / 60268) * EQ, c, al]);
/**
 * One half of Saturn's rings around a planet of radius r drawn at x, y: front true draws the half
 * nearer the viewer. pole is Saturn's north pole in screen axes (x right, y up, z towards the
 * viewer); sunSide tells whether the Sun lights the face of the rings we see.
 */
export function drawRings(ctx, x, y, r, pole, front, sunSide = true, alpha = 1) {
  const [px, py, pz] = pole; let e1 = [py, -px, 0]; const l1 = Math.hypot(e1[0], e1[1]);
  if (l1 < 1e-6) e1 = [1, 0, 0]; else e1 = [e1[0] / l1, e1[1] / l1, 0];
  const e2 = [py * e1[2] - pz * e1[1], pz * e1[0] - px * e1[2], px * e1[1] - py * e1[0]];
  const t0 = e2[2] >= 0 ? (front ? 0 : Math.PI) : (front ? Math.PI : 0), seg = 28;
  const pt = (rad, t) => [x + rad * r * (Math.cos(t) * e1[0] + Math.sin(t) * e2[0]), y - rad * r * (Math.cos(t) * e1[1] + Math.sin(t) * e2[1])];
  ctx.save();
  for (const [a, b, c, al] of RINGS) {
    ctx.beginPath();
    for (let i = 0; i <= seg; i++) { const p = pt(b, t0 + (Math.PI * i) / seg); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
    for (let i = seg; i >= 0; i--) { const p = pt(a, t0 + (Math.PI * i) / seg); ctx.lineTo(p[0], p[1]); }
    ctx.closePath(); ctx.globalAlpha = al * alpha; ctx.fillStyle = rgb(c.map((v) => v * (sunSide ? 1.4 : 0.35))); ctx.fill();
  }
  ctx.restore();
}

// ---------- bloom ----------
/**
 * Screen-space bloom: a quarter-size copy of the frame, raised to a power so only the bright parts
 * stay, blurred, and drawn back with additive blending.
 */
export class Bloom {
  constructor() { this.a = null; this.b = null; this.filter = null; }
  apply(ctx, src, strength = 0.6, squarings = 2) {
    const w = Math.max(8, Math.round(src.width / 4)), h = Math.max(8, Math.round(src.height / 4));
    if (!this.a || this.a.width !== w || this.a.height !== h) { this.a = canvasOf(w, h); this.b = canvasOf(w, h); }
    const A = this.a.getContext('2d'), B = this.b.getContext('2d');
    if (this.filter == null) this.filter = typeof A.filter === 'string';
    A.globalCompositeOperation = 'copy'; A.filter = 'none'; A.drawImage(src, 0, 0, w, h);
    for (let i = 0; i < squarings; i++) { // x -> x^2: a soft threshold that works without canvas filters
      B.globalCompositeOperation = 'copy'; B.drawImage(this.a, 0, 0);
      A.globalCompositeOperation = 'multiply'; A.drawImage(this.b, 0, 0);
    }
    if (this.filter) { B.globalCompositeOperation = 'copy'; B.filter = `blur(${Math.max(2, Math.round(w / 220))}px)`; B.drawImage(this.a, 0, 0); B.filter = 'none'; }
    else { // no canvas filters: blur by shrinking and growing again
      B.globalCompositeOperation = 'copy'; B.imageSmoothingEnabled = true; B.drawImage(this.a, 0, 0, w / 8, h / 8); B.drawImage(this.b, 0, 0, w / 8, h / 8, 0, 0, w, h);
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = strength; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.b, 0, 0, src.width, src.height); ctx.restore();
  }
}
