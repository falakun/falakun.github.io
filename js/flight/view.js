// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Drawing: the chase view (sky, Earth and Moon traced per pixel at a reduced resolution, stars, the rocket and
// its flame), the map view (bodies, the Moon's orbit, the predicted conic, Ap/Pe, the forecast and the target)
// and the attitude indicator.
import { EARTH, MOON, dot, cross, norm, sub, add, scale, unit } from './physics.js';
import { axis, qRot } from './craft.js';
import { conicPoints, elements, conicAt } from './orbit.js';
import { sampleGrid, hypsoColour } from '../shape.js';

const D2R = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C3 = [0, 0, 0];
/** Value noise in 0..1 on a plane, for ground detail near the surface. */
function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fmtDist(m) {
  if (!Number.isFinite(m)) return '—';
  const a = Math.abs(m); if (a < 0.5) m = 0;
  if (a < 1000) return `${m.toFixed(0)} m`;
  if (a < 100e3) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.round(m / 1000).toLocaleString('en')} km`;
}
export function fmtDur(s) {
  if (!Number.isFinite(s)) return '—';
  const neg = s < 0; s = Math.abs(s);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
  const p2 = (n) => String(n).padStart(2, '0');
  return (neg ? '−' : '') + (d ? `${d}d ${p2(h)}:${p2(m)}:${p2(x)}` : `${p2(h)}:${p2(m)}:${p2(x)}`);
}

/** The Earth as a sphere through the ground under the craft (the WGS84 radius there). */
const localR = (fl) => (fl.nav && fl.nav.surfaceBody === 'Earth' ? norm(fl.r) - fl.nav.alt : EARTH.R);

/** Body-fixed bases: Earth from the World's rotation; the Moon facing the Earth with its pole on its orbit normal. */
function bodyBasis(fl, body) {
  const w = fl.world, t = fl.t;
  if (body === 'Earth') return [w.fromFixed(t, [1, 0, 0]), w.fromFixed(t, [0, 1, 0]), w.fromFixed(t, [0, 0, 1])];
  w.at(t); const x = scale(unit(w.rm), -1), z = unit(cross(w.rm, w.vm)), y = cross(z, x);
  return [x, y, z];
}

export class View {
  constructor(canvas, assets) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.assets = assets;
    this.ray = document.createElement('canvas'); this.rg = this.ray.getContext('2d'); this.img = null;
    this.step = 4; this.cam = { az: 1.15, el: 0.2, dist: null, mode: 'level', zoom: 1 };
    this.map = { yaw: 0, pitch: 0, zoom: 1, center: 'auto', drag: false };
    this.globe = { Earth: document.createElement('canvas'), Moon: document.createElement('canvas'), at: {} };
    this.flick = 0;
  }
  size() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = this.c.clientWidth, h = this.c.clientHeight;
    if (this.c.width !== Math.round(w * dpr) || this.c.height !== Math.round(h * dpr)) { this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr); }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0); return { w, h, dpr };
  }

  // ---------- chase view ----------
  camera(fl) {
    const c = fl.craft, q = c.q, nose = axis(q, 0), right = axis(q, 1), top = axis(q, 2), L = c.length;
    const narrow = this.c.clientWidth < 600, want = Math.max(narrow ? 24 : 18, L * (narrow ? 3.1 : 2.1)) * this.cam.zoom;
    this.cam.dist = this.cam.dist ? this.cam.dist + (want - this.cam.dist) * 0.06 : want;
    const D = this.cam.dist, { az, el } = this.cam, n = fl.nav;
    let off, up;
    if (this.cam.mode === 'level' && n) {
      // behind the craft's heading and above it; the horizon tilts with the craft's bank
      const u = n.up, nu = dot(nose, u), hz = sub(nose, scale(u, nu)), h0 = norm(hz) > 0.05 ? unit(hz) : unit(sub(right, scale(u, dot(right, u))));
      if (!this.cam.h0) this.cam.h0 = h0; else this.cam.h0 = unit(add(scale(this.cam.h0, 0.9), scale(h0, 0.1)));
      const hh = unit(sub(this.cam.h0, scale(u, dot(this.cam.h0, u)))), side = cross(hh, u);
      const dir = add(scale(hh, -Math.cos(az)), scale(side, Math.sin(az)));
      off = add(scale(dir, Math.cos(el) * D), scale(u, Math.sin(el) * D));
      const wgt = smooth(0.97, 0.85, Math.abs(nu)), bank = wgt * Math.atan2(dot(top, side), dot(top, u) || 1e-9);
      const bk = Math.abs(bank) > Math.PI / 2 ? 0 : bank;
      up = add(scale(u, Math.cos(bk)), scale(cross(unit(scale(dir, -1)), u), -Math.sin(bk)));
    } else {
      const ring = add(scale(right, -Math.cos(az)), scale(top, Math.sin(az)));
      off = add(scale(ring, Math.cos(el) * D), scale(nose, -Math.sin(el) * D)); up = nose;
    }
    const look = add(fl.r, scale(nose, L * 0.5));
    let pos = add(look, off);
    if (n) { // stay above the ground or the Moon's surface
      const env = fl.world.at(fl.t), c = n.surfaceBody === 'Moon' ? env.rm : [0, 0, 0], R = n.surfaceBody === 'Moon' ? MOON.R : localR(fl);
      const d = sub(pos, c), h0 = norm(d) - R; if (h0 < 3) pos = add(pos, scale(unit(d), 3 - h0));
    }
    const F = unit(sub(look, pos));
    const R = unit(cross(F, up)), U = cross(R, F);
    return { pos, F, R, U, look };
  }
  /** Draws the chase view. */
  drawChase(fl, now) {
    if (!this.c.clientWidth || !this.c.clientHeight) return;
    const { w, h } = this.size(), g = this.g, cam = this.camera(fl), fov = 55 * D2R, f = h / 2 / Math.tan(fov / 2);
    this.cy = h * (w < 600 ? 0.45 : 0.42);
    const t0 = performance.now();
    this.raster(fl, cam, w, h, f);
    g.imageSmoothingEnabled = true; g.drawImage(this.ray, 0, 0, w, h);
    const dt = performance.now() - t0;
    if (dt > 9 && this.step < 6) this.step++; else if (dt < 4 && this.step > 3) this.step--;
    this.stars(fl, cam, w, h, f);
    this.drawTarget(fl, cam, w, h, f);
    this.rocket(fl, cam, w, h, f, now);
  }
  project(cam, p, w, h, f, out = C3) {
    const d = sub(p, cam.pos), z = dot(d, cam.F); if (z <= 0.01) return null;
    out[0] = w / 2 + (f * dot(d, cam.R)) / z; out[1] = this.cy - (f * dot(d, cam.U)) / z; out[2] = z; return out;
  }
  raster(fl, cam, w, h, f) {
    const s = this.step, rw = Math.ceil(w / s), rh = Math.ceil(h / s);
    if (this.ray.width !== rw || this.ray.height !== rh) { this.ray.width = rw; this.ray.height = rh; this.img = this.rg.createImageData(rw, rh); }
    const img = this.img, px = img.data, wd = fl.world, env = wd.at(fl.t);
    const sun = unit(sub(env.rs, fl.r)), A = this.assets;
    const bodies = [];
    for (const name of ['Earth', 'Moon']) {
      const c = name === 'Earth' ? [0, 0, 0] : env.rm, P = sub(c, cam.pos), R = name === 'Earth' ? localR(fl) : MOON.R, d = norm(P);
      bodies.push({ name, P, R, alt: d - R, basis: bodyBasis(fl, name), grid: name === 'Earth' ? A.earth : A.moon });
    }
    const air = bodies[0], camUp = unit(scale(air.P, -1)), camAlt = air.alt;
    const sunUp = dot(camUp, sun), col3 = [0, 0, 0];
    const F = cam.F, R = cam.R, U = cam.U, fs = f / s, cyr = this.cy / s;
    const H = 8500, densCam = Math.exp(-Math.max(0, camAlt) / H), tangent = Math.sqrt(2 * Math.PI * air.R * H);
    // ground detail scale: tied to the height over the nearer surface so it stays a few pixels across
    const near = Math.min(bodies[0].alt, bodies[1].alt), dScale = Math.max(30, near * 0.6), detail = near < 60e3;
    let i = 0;
    for (let y = 0; y < rh; y++) {
      const vy = (cyr - y - 0.5) / fs;
      for (let x = 0; x < rw; x++, i += 4) {
        const vx = (x + 0.5 - rw / 2) / fs;
        let dx = F[0] + vx * R[0] + vy * U[0], dy = F[1] + vx * R[1] + vy * U[1], dz = F[2] + vx * R[2] + vy * U[2];
        const il = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= il; dy *= il; dz *= il;
        let hit = null, ht = Infinity;
        for (let k = 0; k < 2; k++) {
          const B = bodies[k], b = dx * B.P[0] + dy * B.P[1] + dz * B.P[2], c = B.alt * (2 * B.R + B.alt), disc = b * b - c;
          if (disc >= 0) { const tt = b - Math.sqrt(disc); if (tt > 0 && tt < ht) { ht = tt; hit = B; } }
        }
        let r = 0, gC = 0, bC = 0;
        // air along the ray, in scale heights: plane-parallel looking up, the tangent column when the ray dips past the Earth
        const b0 = dx * air.P[0] + dy * air.P[1] + dz * air.P[2];
        let col, gl;
        if (b0 > 0) {
          const hmin = Math.sqrt(Math.max(0, (air.R + camAlt) ** 2 - b0 * b0)) - air.R;
          col = Math.min((Math.exp(-Math.max(0, hmin) / H) * tangent) / H, densCam > 0.02 ? densCam / 0.03 : Infinity);
          const cx = dx * b0 - air.P[0], cy = dy * b0 - air.P[1], cz = dz * b0 - air.P[2], cl = Math.hypot(cx, cy, cz) || 1;
          gl = smooth(-0.22, 0.18, (cx * sun[0] + cy * sun[1] + cz * sun[2]) / cl);
        } else {
          const e = -(dx * air.P[0] + dy * air.P[1] + dz * air.P[2]) / (air.R + camAlt);
          col = densCam / Math.max(0.03, e + 0.02); gl = smooth(-0.22, 0.18, sunUp);
        }
        if (hit) {
          const nx = (dx * ht - hit.P[0]) / hit.R, ny = (dy * ht - hit.P[1]) / hit.R, nz = (dz * ht - hit.P[2]) / hit.R, bs = hit.basis;
          const lx = nx * bs[0][0] + ny * bs[0][1] + nz * bs[0][2], ly = nx * bs[1][0] + ny * bs[1][1] + nz * bs[1][2], lz = nx * bs[2][0] + ny * bs[2][1] + nz * bs[2][2];
          const lat = Math.asin(Math.max(-1, Math.min(1, lz))) / D2R, lon = Math.atan2(ly, lx) / D2R;
          const lit = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);
          let dn = 1;
          if (detail) {
            const mpd = (hit.R * Math.PI) / 180, gx = (lon * mpd * Math.cos(lat * D2R)) / dScale, gy = (lat * mpd) / dScale;
            dn = 0.78 + 0.3 * vnoise(gx, gy) + 0.14 * vnoise(gx * 4.3, gy * 4.3) - 0.11;
            dn = 1 + (dn - 1) * Math.min(1, 6000 / (ht + 1)) * (hit.name === 'Moon' ? 1.4 : 0.7);
          }
          if (hit.name === 'Earth') {
            if (hit.grid) hypsoColour(sampleGrid(hit.grid, lat, lon), col3); else { col3[0] = 40; col3[1] = 80; col3[2] = 140; }
            const mu = Math.max(0.05, -(dx * nx + dy * ny + dz * nz)), path = Math.min((ht * densCam) / H, 1 / mu);
            const haze = 1 - Math.exp(-path / 5), L = 0.03 + 0.25 * gl * densCam + 0.75 * Math.pow(lit, 0.8), hl = 0.04 + 0.96 * gl;
            r = col3[0] * L * dn * (1 - haze) + 175 * haze * hl; gC = col3[1] * L * dn * (1 - haze) + 200 * haze * hl; bC = col3[2] * L * dn * (1 - haze) + 238 * haze * hl;
          } else {
            const hgt = hit.grid ? sampleGrid(hit.grid, lat, lon) : 0, gry = Math.max(60, Math.min(210, 135 + hgt / 70)) * dn, L = 0.02 + 0.98 * lit;
            r = gry * L; gC = gry * L * 0.98; bC = gry * L * 0.95;
            if (densCam > 0.01) { const k = (1 - Math.exp(-col * 0.4)) * gl * 0.85; r = r * (1 - k) + 120 * k; gC = gC * (1 - k) + 165 * k; bC = bC * (1 - k) + 235 * k; }
          }
        } else {
          const B = (1 - Math.exp(-col * 1.2)) * gl, W = 1 - Math.exp(-col * 0.22);
          r = B * (55 + 150 * W); gC = B * (115 + 105 * W); bC = B * (215 + 28 * W);
          const tw = gl * (1 - gl) * 4 * Math.min(1, col * 0.3); r += 110 * tw; gC += 30 * tw; // sunset tint near the terminator
        }
        px[i] = r; px[i + 1] = gC; px[i + 2] = bC; px[i + 3] = 255;
      }
    }
    this.rg.putImageData(img, 0, 0);
    this.skyBright = smooth(-0.2, 0.15, sunUp) * Math.exp(-Math.max(0, camAlt) / 9000);
    this.sunDir = sun; this.bodies = bodies;
  }
  occluded(d) {
    for (const B of this.bodies) { const b = dot(d, B.P), c = B.alt * (2 * B.R + B.alt); if (b > 0 && b * b - c >= 0) return true; }
    return false;
  }
  stars(fl, cam, w, h, f) {
    const g = this.g, S = this.assets.stars; if (!S) return;
    const k = 1 - Math.min(1, this.skyBright * 4); if (k <= 0.02) return;
    const F = cam.F, R = cam.R, U = cam.U;
    for (let i = 0; i < S.n; i++) {
      const x = S.v[i * 3], y = S.v[i * 3 + 1], z = S.v[i * 3 + 2], dz = x * F[0] + y * F[1] + z * F[2];
      if (dz <= 0.2) continue;
      const sx = w / 2 + (f * (x * R[0] + y * R[1] + z * R[2])) / dz, sy = this.cy - (f * (x * U[0] + y * U[1] + z * U[2])) / dz;
      if (sx < 0 || sy < 0 || sx > w || sy > h) continue;
      if (this.occluded([x, y, z])) continue;
      const m = S.mag[i], a = Math.min(1, (5.2 - m) / 4) * k; if (a <= 0.03) continue;
      g.globalAlpha = a; g.fillStyle = S.col[i]; const sz = Math.max(0.7, 2.6 - m * 0.4); g.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
    }
    g.globalAlpha = 1;
    // the Sun
    const sd = this.sunDir, p = this.project(cam, add(cam.pos, scale(sd, 1e6)), w, h, f, [0, 0, 0]);
    if (p && !this.occluded(sd)) {
      const gr = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], 60);
      gr.addColorStop(0, 'rgba(255,252,235,1)'); gr.addColorStop(0.12, 'rgba(255,240,200,.85)'); gr.addColorStop(1, 'rgba(255,220,160,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(p[0], p[1], 60, 0, 7); g.fill();
    }
  }
  drawTarget(fl, cam, w, h, f) {
    const n = fl.nav, tg = fl.target; if (!n || !n.target || !tg.state) return;
    const g = this.g, p = this.project(cam, tg.state.r, w, h, f, [0, 0, 0]);
    const label = `${tg.name} · ${fmtDist(n.target.dist)} · ${n.target.relSpeed.toFixed(1)} m/s`;
    g.font = '600 12px Inter, system-ui, sans-serif';
    if (p && p[0] > 0 && p[0] < w && p[1] > 0 && p[1] < h) {
      const sz = Math.max(3, (f * 6) / p[2]);
      g.save(); g.translate(p[0], p[1]); g.fillStyle = '#cfd6e6'; g.fillRect(-sz * 0.3, -sz * 0.3, sz * 0.6, sz * 0.6);
      g.fillStyle = '#2f4d8a'; g.fillRect(-sz * 1.9, -sz * 0.22, sz * 1.4, sz * 0.44); g.fillRect(sz * 0.5, -sz * 0.22, sz * 1.4, sz * 0.44); g.restore();
      g.strokeStyle = 'rgba(242,196,109,.9)'; g.lineWidth = 1.5; g.strokeRect(p[0] - sz * 2 - 6, p[1] - sz - 6, sz * 4 + 12, sz * 2 + 12);
      g.fillStyle = '#f2c46d'; const tw = g.measureText(label).width; g.fillText(label, p[0] + sz * 2 + 10 + tw > w - 250 ? p[0] - sz * 2 - 10 - tw : p[0] + sz * 2 + 10, p[1] + 4);
    } else {
      // an arrow on the screen edge toward the target
      const d = sub(tg.state.r, cam.pos), x = dot(d, cam.R), y = dot(d, cam.U), a = Math.atan2(-y, x), rr = Math.min(w, h) * 0.36;
      const ex = w / 2 + Math.cos(a) * rr, ey = this.cy + Math.sin(a) * rr;
      g.save(); g.translate(ex, ey); g.rotate(a); g.fillStyle = '#f2c46d'; g.beginPath(); g.moveTo(12, 0); g.lineTo(-6, -8); g.lineTo(-6, 8); g.fill(); g.restore();
      g.fillStyle = '#f2c46d'; const tw = g.measureText(label).width; g.fillText(label, Math.min(w - tw - 8, Math.max(8, ex - tw / 2)), ey + (ey > this.cy ? -16 : 24));
    }
  }
  rocket(fl, cam, w, h, f, now) {
    const g = this.g, c = fl.craft, q = c.q, nose = axis(q, 0), base = fl.r;
    const pb = this.project(cam, base, w, h, f, [0, 0, 0]), pt = this.project(cam, add(base, scale(nose, c.length)), w, h, f, [0, 0, 0]);
    if (!pb || !pt) return;
    const dx = pt[0] - pb[0], dy = pt[1] - pb[1], len = Math.hypot(dx, dy);
    const k = (f / ((pb[2] + pt[2]) / 2)); // pixels per metre at the craft
    const ang = Math.atan2(dy, dx) + Math.PI / 2, sx = len / Math.max(1e-3, c.length); // along-axis pixels per metre (foreshortened)
    g.save(); g.translate(pb[0], pb[1]); g.rotate(ang);
    // local frame: y up the rocket is negative; draw in metres scaled (width k, length sx)
    const W = (m) => m * k, Lm = (m) => -m * Math.max(sx, k * 0.25);
    const sunSide = dot(this.sunDir || [1, 0, 0], cam.R) >= 0 ? 1 : -1, shade = (x0, x1, c0, c1) => { const gr = g.createLinearGradient(x0 * sunSide, 0, x1 * sunSide, 0); gr.addColorStop(0, c0); gr.addColorStop(1, c1); return gr; };
    let y = 0;
    const n = fl.nav, p = n ? n.p : 0, thr = n && n.thrust > 0 ? c.throttle : 0;
    // flame from the active stage
    if (thr > 0) {
      this.flick = (this.flick + 1) % 1000;
      const vac = 1 - Math.min(1, p / 101325), d = c.active.diam, big = Math.min(1, 0.45 + Math.sqrt(c.active.thrustVac / 2e6)), fl0 = W(d * (0.45 + 0.4 * vac) * big), L0 = W(d * (1.5 + 2.2 * thr) * (1 + vac * 0.45) * big) * (0.92 + 0.08 * Math.sin(now / 37 + this.flick));
      const gr = g.createLinearGradient(0, 0, 0, L0);
      gr.addColorStop(0, 'rgba(255,250,230,.92)'); gr.addColorStop(0.22, vac > 0.7 ? 'rgba(170,195,255,.5)' : 'rgba(255,190,90,.85)'); gr.addColorStop(1, vac > 0.7 ? 'rgba(140,170,255,0)' : 'rgba(255,120,40,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(-W(d * 0.3), 0); g.quadraticCurveTo(-fl0, L0 * 0.45, 0, L0); g.quadraticCurveTo(fl0, L0 * 0.45, W(d * 0.3), 0); g.fill();
    }
    const parts = c.stages;
    parts.forEach((st, i) => {
      const r = st.diam / 2, top = y + st.length;
      if (st.key === 's1') {
        g.fillStyle = '#3a3f4c'; g.beginPath(); g.moveTo(-W(r * 0.55), Lm(y)); g.lineTo(-W(r * 0.8), Lm(y - 1.6)); g.lineTo(W(r * 0.8), Lm(y - 1.6)); g.lineTo(W(r * 0.55), Lm(y)); g.fill();
        g.fillStyle = shade(-W(r), W(r), '#f1f3f8', '#9aa2b4'); g.fillRect(-W(r), Lm(top), W(2 * r), Lm(y) - Lm(top));
        g.fillStyle = '#2b2f3a'; g.fillRect(-W(r), Lm(y + 3), W(2 * r), Lm(y) - Lm(y + 3)); g.fillRect(-W(r), Lm(top), W(2 * r), Lm(top - 1.2) - Lm(top));
        g.fillStyle = '#c98f3d'; g.fillRect(-W(r), Lm(y + 22), W(2 * r), Lm(y + 21) - Lm(y + 22));
        g.fillStyle = '#4a5060'; for (const sgn of [-1, 1]) { g.beginPath(); g.moveTo(sgn * W(r), Lm(y + 7)); g.lineTo(sgn * W(r + 1.8), Lm(y + 0.5)); g.lineTo(sgn * W(r + 1.8), Lm(y)); g.lineTo(sgn * W(r), Lm(y)); g.fill(); }
      } else if (st.key === 's2') {
        if (i === 0) { g.fillStyle = '#5a5f6c'; g.beginPath(); g.moveTo(-W(r * 0.35), Lm(y)); g.lineTo(-W(r * 0.6), Lm(y - 2.4)); g.lineTo(W(r * 0.6), Lm(y - 2.4)); g.lineTo(W(r * 0.35), Lm(y)); g.fill(); }
        g.fillStyle = shade(-W(r), W(r), '#ffffff', '#a8b0c2'); g.fillRect(-W(r), Lm(top), W(2 * r), Lm(y) - Lm(top));
        g.fillStyle = '#c98f3d'; g.fillRect(-W(r), Lm(y + 1.4), W(2 * r), Lm(y) - Lm(y + 1.4));
      } else {
        const alone = parts.length === 1, rr = r;
        if (alone) { g.fillStyle = '#6b6f7a'; g.beginPath(); g.moveTo(-W(0.45), Lm(y + 0.6)); g.lineTo(-W(0.8), Lm(y - 0.6)); g.lineTo(W(0.8), Lm(y - 0.6)); g.lineTo(W(0.45), Lm(y + 0.6)); g.fill(); }
        // legs: folded along the body in the stack, spread when alone
        g.strokeStyle = '#b9bfcc'; g.lineWidth = Math.max(1, W(0.18));
        for (const sgn of [-1, 1]) { g.beginPath(); if (alone) { g.moveTo(sgn * W(rr * 0.8), Lm(y + 2.2)); g.lineTo(sgn * W(rr * 1.35), Lm(y - 0.9)); g.moveTo(sgn * W(rr * 1.6), Lm(y - 0.9)); g.lineTo(sgn * W(rr * 1.1), Lm(y - 0.9)); } else { g.moveTo(sgn * W(rr * 0.95), Lm(y + 0.5)); g.lineTo(sgn * W(rr * 0.95), Lm(y + 3)); } g.stroke(); }
        g.fillStyle = shade(-W(rr), W(rr), '#e9c46a', '#9a7428'); g.beginPath();
        g.moveTo(-W(rr * 0.85), Lm(y + 0.6)); g.lineTo(-W(rr), Lm(y + 1.4)); g.lineTo(-W(rr), Lm(y + 3.4)); g.lineTo(-W(rr * 0.6), Lm(y + 4.2)); g.lineTo(W(rr * 0.6), Lm(y + 4.2)); g.lineTo(W(rr), Lm(y + 3.4)); g.lineTo(W(rr), Lm(y + 1.4)); g.lineTo(W(rr * 0.85), Lm(y + 0.6)); g.closePath(); g.fill();
        g.fillStyle = shade(-W(rr), W(rr), '#f4f6fb', '#9ca4b6'); g.beginPath(); g.moveTo(-W(rr * 0.6), Lm(y + 4.2)); g.quadraticCurveTo(-W(rr * 0.55), Lm(top + 0.4), 0, Lm(top + 0.6)); g.quadraticCurveTo(W(rr * 0.55), Lm(top + 0.4), W(rr * 0.6), Lm(y + 4.2)); g.fill();
        g.fillStyle = '#1d2a44'; g.beginPath(); g.arc(W(rr * 0.15), Lm(y + 3.3), Math.max(1, W(0.35)), 0, 7); g.fill();
      }
      y = top;
    });
    // RCS puffs
    if (c.rcsMode && c.rcsLeft > 0) {
      const inp = fl.input, top = c.length - 2.5;
      g.fillStyle = 'rgba(235,240,255,.8)';
      const puff = (x0, y0, dxp, dyp) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + dxp - dyp * 0.3, y0 + dyp - dxp * 0.3); g.lineTo(x0 + dxp + dyp * 0.3, y0 + dyp + dxp * 0.3); g.fill(); };
      const rr = parts[parts.length - 1].diam / 2;
      if (inp.right) puff(-Math.sign(inp.right) * W(rr), Lm(top), -Math.sign(inp.right) * W(2.5), 0);
      if (inp.fore) puff(W(rr), Lm(top + (inp.fore > 0 ? -1 : 1)), 0, inp.fore > 0 ? W(2.5) : -W(2.5));
      if (inp.up) puff(0, Lm(top), 0, 0);
    }
    g.restore();
  }

  // ---------- map view ----------
  mapBasis(fl) {
    const n = fl.nav, hv = n ? unit(cross(n.rel.r, n.rel.v)) : [0, 0, 1];
    let ez = norm(hv) > 0.5 ? hv : [0, 0, 1];
    if (!this.map.base || this.map.reset) { this.map.base = ez; this.map.reset = false; }
    ez = this.map.base;
    const ref = Math.abs(ez[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let ex = unit(cross(ref, ez)), ey = cross(ez, ex);
    // user rotation: yaw about ey, then pitch about ex
    const rotv = (v, a, ang) => add(add(scale(v, Math.cos(ang)), scale(cross(a, v), Math.sin(ang))), scale(a, dot(a, v) * (1 - Math.cos(ang))));
    const { yaw, pitch } = this.map;
    ez = rotv(ez, ey, yaw); ex = rotv(ex, ey, yaw); ez = rotv(ez, ex, pitch); ey = cross(ez, ex);
    return { ex, ey, ez };
  }
  drawMap(fl, extra) {
    if (!this.c.clientWidth || !this.c.clientHeight) return;
    const { w, h } = this.size(), g = this.g, n = fl.nav; if (!n) return;
    const env = fl.world.at(fl.t), B = this.mapBasis(fl), center = n.body === 'Moon' ? env.rm : [0, 0, 0];
    g.fillStyle = '#04060f'; g.fillRect(0, 0, w, h);
    const el = n.el, R = n.body === 'Moon' ? MOON.R : EARTH.R;
    let ext = Math.max(norm(n.rel.r), R * 1.6);
    if (el.e < 1 && el.ra < 2 * MOON.a) ext = Math.max(ext, el.ra);
    if (n.body === 'Earth' && (el.e >= 1 || el.ra > 1.2e8)) ext = Math.max(ext, MOON.a * 1.1);
    const narrow = w < 600, room = narrow ? Math.min(w * 0.44, h * 0.19) : Math.min(w, h) * 0.42;
    const sc = room / ext * this.map.zoom, cx = w / 2, cy = narrow ? h * 0.485 : h * 0.45;
    const P = (p) => { const d = sub(p, center); return [cx + dot(d, B.ex) * sc, cy - dot(d, B.ey) * sc, dot(d, B.ez)]; };
    const line = (pts, style, width = 1.5, dash = null) => {
      g.strokeStyle = style; g.lineWidth = width; g.setLineDash(dash || []); g.beginPath();
      pts.forEach((p, i) => { const s = P(p); i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]); }); g.stroke(); g.setLineDash([]);
    };
    // faint stars for depth
    g.fillStyle = 'rgba(200,210,255,.35)'; for (let i = 0; i < 90; i++) { const x = (i * 7919) % w, y = (i * 104729) % h; g.fillRect(x, y, 1, 1); }
    // the Moon's orbit
    const mo = extra.moonOrbit; if (mo) line(mo.map((p) => (n.body === 'Moon' ? p : p)), 'rgba(160,170,210,.35)', 1, [4, 6]);
    // bodies
    const drawBody = (name, pos, rad) => {
      const s = P(pos), rp = Math.max(name === 'Moon' ? 5 : 6, rad * sc);
      const img = this.globeImage(fl, name, B, rp);
      if (img && rp > 6) g.drawImage(img, s[0] - rp, s[1] - rp, rp * 2, rp * 2);
      else { g.fillStyle = name === 'Moon' ? '#b9bcc6' : '#3d7bd6'; g.beginPath(); g.arc(s[0], s[1], rp, 0, 7); g.fill(); }
      g.fillStyle = '#c8cff0'; g.font = '600 12px Inter, system-ui, sans-serif'; g.fillText(name, s[0] + rp * 0.75 + 4, s[1] + rp * 0.75 + 12);
      return s;
    };
    drawBody('Earth', [0, 0, 0], EARTH.R); drawBody('Moon', env.rm, MOON.R);
    // forecast path (relative positions kept at the times of the points when centred on the Moon)
    const fc = extra.forecast;
    if (fc && fc.path.length > 1) {
      const pts = n.body === 'Moon' ? fc.pathMoonRel.map((p) => add(p, env.rm)) : fc.path;
      line(pts, 'rgba(111,182,255,.55)', 1.2, [3, 4]);
      if (fc.moon && fc.moon.d < MOON.soi * 1.5 && n.body !== 'Moon') {
        const gm = P(fc.moon.moon), rp = Math.max(5, MOON.R * sc);
        g.strokeStyle = 'rgba(200,205,220,.8)'; g.setLineDash([3, 3]); g.beginPath(); g.arc(gm[0], gm[1], rp, 0, 7); g.stroke();
        g.beginPath(); g.arc(gm[0], gm[1], MOON.soi * sc, 0, 7); g.strokeStyle = 'rgba(200,205,220,.25)'; g.stroke(); g.setLineDash([]);
        const cp = P(fc.moon.r); g.fillStyle = '#6fb6ff'; g.beginPath(); g.arc(cp[0], cp[1], 4, 0, 7); g.fill();
        g.fillStyle = '#cfe3ff'; g.fillText(fc.moon.d <= MOON.R ? `On course to hit the Moon in ${fmtDur(fc.moon.t - fl.t)}` : `Moon encounter: closest ${fmtDist(fc.moon.d - MOON.R)} up, in ${fmtDur(fc.moon.t - fl.t)}`, cp[0] + 8, cp[1] + 16);
      }
    }
    // the predicted conic and its apsides
    const org = n.body === 'Moon' ? env.rm : [0, 0, 0];
    if (n.status === 'flying' || n.status === 'landed') {
      const pts = conicPoints(el, 240).map((p) => add(p, org));
      line(pts, '#3ccf8e', 2);
      g.font = '600 12px Inter, system-ui, sans-serif';
      const mark = (f, label, col) => { const p = conicAt(el, f); if (!p) return; const s = P(add(p, org)); g.fillStyle = col; g.beginPath(); g.moveTo(s[0], s[1] - 7); g.lineTo(s[0] + 6, s[1] + 4); g.lineTo(s[0] - 6, s[1] + 4); g.fill(); g.fillText(label, s[0] + 9, s[1] + 4); };
      if (el.e > 1e-4) mark(0, `Pe ${fmtDist(el.peAlt)}`, '#f2c46d');
      if (el.e < 1 && el.e > 1e-4) mark(Math.PI, `Ap ${fmtDist(el.apAlt)}`, '#f2c46d');
    }
    // a suggested burn point for the Moon transfer (mission 4), on the current orbit
    if (extra.tli && n.body === 'Earth' && el.e < 0.2) {
      const r0 = norm(n.rel.r), d = extra.tli.b, s0 = P(scale(d, r0 * 0.93)), s1 = P(scale(d, r0 * 1.1));
      g.strokeStyle = '#f2c46d'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(s0[0], s0[1]); g.lineTo(s1[0], s1[1]); g.stroke();
      g.fillStyle = '#f2c46d'; g.font = '600 12px Inter, system-ui, sans-serif'; g.fillText('Burn prograde about here for the Moon', s1[0] + 6, s1[1]);
    }
    // target satellite and its orbit
    if (fl.target && fl.target.state && n.body === 'Earth') {
      const te = elements(fl.target.state.r, fl.target.state.v, EARTH.mu, EARTH.R);
      line(conicPoints(te, 180), 'rgba(242,196,109,.55)', 1.2);
      const s = P(fl.target.state.r); g.strokeStyle = '#f2c46d'; g.lineWidth = 2; g.strokeRect(s[0] - 5, s[1] - 5, 10, 10);
      g.fillStyle = '#f2c46d'; g.fillText(fl.target.name, s[0] + 9, s[1] - 6);
    }
    // the craft
    const s = P(fl.r), vv = n.rel.v, ahead = P(add(fl.r, scale(unit(vv), ext * 0.05)));
    const a = Math.atan2(ahead[1] - s[1], ahead[0] - s[0]);
    g.save(); g.translate(s[0], s[1]); g.rotate(a); g.fillStyle = '#ffffff'; g.strokeStyle = '#04060f'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(10, 0); g.lineTo(-6, -6); g.lineTo(-3, 0); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
    // scale bar
    const bar = Math.pow(10, Math.floor(Math.log10((w * 0.2) / sc))), bp = bar * sc;
    const by = narrow ? h * 0.485 + room + 26 : h - 26;
    g.fillStyle = '#9aa3c7'; g.fillRect(16, by, bp, 2); g.font = '500 11px Inter, system-ui, sans-serif'; g.fillText(fmtDist(bar), 16, by - 6);
  }
  /** Orthographic globe image of a body under the map's basis, lit by the Sun, cached briefly. */
  globeImage(fl, name, B, rp) {
    const grid = name === 'Earth' ? this.assets.earth : this.assets.moon; if (!grid) return null;
    const N = Math.max(32, Math.min(220, Math.round(rp * 1.2) & ~1)), cv = this.globe[name];
    const key = `${N}|${B.ez.map((x) => x.toFixed(3))}|${Math.round(fl.t / (name === 'Earth' ? 60 : 3600))}`;
    if (this.globe.at[name] === key) return cv;
    this.globe.at[name] = key; cv.width = cv.height = N;
    const gg = cv.getContext('2d'), img = gg.createImageData(N, N), d = img.data, bs = bodyBasis(fl, name), env = fl.world.at(fl.t);
    const sun = unit(sub(env.rs, name === 'Moon' ? env.rm : [0, 0, 0])), col = [0, 0, 0];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N * 2 - 1, v = 1 - (y + 0.5) / N * 2, r2 = u * u + v * v, i = (y * N + x) * 4;
      if (r2 > 1) { d[i + 3] = 0; continue; }
      const zz = Math.sqrt(1 - r2), nx = u * B.ex[0] + v * B.ey[0] + zz * B.ez[0], ny = u * B.ex[1] + v * B.ey[1] + zz * B.ez[1], nz = u * B.ex[2] + v * B.ey[2] + zz * B.ez[2];
      const lx = nx * bs[0][0] + ny * bs[0][1] + nz * bs[0][2], ly = nx * bs[1][0] + ny * bs[1][1] + nz * bs[1][2], lz = nx * bs[2][0] + ny * bs[2][1] + nz * bs[2][2];
      const lat = Math.asin(Math.max(-1, Math.min(1, lz))) / D2R, lon = Math.atan2(ly, lx) / D2R, hh = sampleGrid(grid, lat, lon);
      const L = 0.12 + 0.88 * Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);
      if (name === 'Earth') hypsoColour(hh, col); else { const gry = Math.max(60, Math.min(210, 135 + hh / 70)); col[0] = col[1] = gry; col[2] = gry * 0.96; }
      d[i] = col[0] * L; d[i + 1] = col[1] * L; d[i + 2] = col[2] * L; d[i + 3] = 255;
    }
    gg.putImageData(img, 0, 0); return cv;
  }
}

/**
 * Attitude indicator: the sphere of directions around the craft seen along its nose (front half), sky above the
 * local horizon and ground below, a pitch scale, compass marks on the horizon, the velocity markers and the hold.
 */
export class Attitude {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.buf = document.createElement('canvas'); this.bg = this.buf.getContext('2d'); }
  draw(fl) {
    const n = fl.nav; if (!n) return;
    const dpr = Math.min(2, devicePixelRatio || 1), S = this.c.clientWidth; if (!S) return;
    if (this.c.width !== Math.round(S * dpr)) { this.c.width = this.c.height = Math.round(S * dpr); }
    const g = this.g; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, S, S);
    const q = fl.craft.q, nose = axis(q, 0), right = axis(q, 1), top = axis(q, 2), up = n.up;
    const N = 72; if (this.buf.width !== N) { this.buf.width = this.buf.height = N; this.img = this.bg.createImageData(N, N); }
    const d = this.img.data, pole = fl.world.pole, en = cross(n.surfaceBody === 'Earth' ? pole : unit(cross(fl.world.rm, fl.world.vm)), up), east = norm(en) > 1e-6 ? unit(en) : right, north = cross(up, east);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N * 2 - 1, v = 1 - (y + 0.5) / N * 2, r2 = u * u + v * v, i = (y * N + x) * 4;
      if (r2 > 1) { d[i + 3] = 0; continue; }
      const z = Math.sqrt(1 - r2), dx = z * nose[0] + u * right[0] + v * top[0], dy = z * nose[1] + u * right[1] + v * top[1], dz = z * nose[2] + u * right[2] + v * top[2];
      const e = dx * up[0] + dy * up[1] + dz * up[2], lat = Math.asin(Math.max(-1, Math.min(1, e))) / D2R;
      const az = Math.atan2(dx * east[0] + dy * east[1] + dz * east[2], dx * north[0] + dy * north[1] + dz * north[2]) / D2R;
      const ring = Math.abs(lat % 30) < 0.9 || (Math.abs(lat) < 30 && Math.abs(((az % 45) + 45) % 45) < 0.9 && Math.abs(lat) < 6);
      const shadeK = 0.55 + 0.45 * z;
      let r, gC, b;
      if (e >= 0) { r = 46; gC = 92; b = 158; } else { r = 120; gC = 84; b = 52; }
      if (Math.abs(lat) < 0.9) { r = gC = b = 235; } else if (ring) { r = r * 0.6 + 90; gC = gC * 0.6 + 90; b = b * 0.6 + 90; }
      d[i] = r * shadeK; d[i + 1] = gC * shadeK; d[i + 2] = b * shadeK; d[i + 3] = 255;
    }
    this.bg.putImageData(this.img, 0, 0);
    const cx = S / 2, cy = S / 2, R = S / 2 - 6;
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(this.buf, cx - R, cy - R, 2 * R, 2 * R); g.restore();
    g.strokeStyle = 'rgba(120,132,190,.6)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    const P = (dir) => { const z = dot(dir, nose); return { x: cx + dot(dir, right) * R, y: cy - dot(dir, top) * R, front: z >= 0 }; };
    const mk = (dir, draw) => { if (!dir || norm(dir) < 1e-9) return; const p = P(unit(dir)); if (!p.front) return; draw(p.x, p.y); };
    const vr = n.rel.v, h = cross(n.rel.r, vr), radial = cross(vr, h);
    g.lineWidth = 2;
    mk(vr, (x, y) => { g.strokeStyle = '#3ccf8e'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); g.fillStyle = '#3ccf8e'; g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill(); });
    mk(scale(vr, -1), (x, y) => { g.strokeStyle = '#3ccf8e'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke(); });
    mk(h, (x, y) => { g.strokeStyle = '#b991ff'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.stroke(); });
    mk(scale(h, -1), (x, y) => { g.strokeStyle = '#b991ff'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x + 3, y); g.stroke(); });
    mk(radial, (x, y) => { g.strokeStyle = '#6fd6ff'; g.strokeRect(x - 5, y - 5, 10, 10); });
    if (n.target) mk(n.target.toTarget, (x, y) => { g.strokeStyle = '#f2c46d'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.moveTo(x, y - 10); g.lineTo(x, y - 4); g.moveTo(x, y + 4); g.lineTo(x, y + 10); g.stroke(); });
    if (n.vSurf > 1 && n.alt < 80e3) mk(n.vSurfVec, (x, y) => { g.strokeStyle = '#ffffff'; g.setLineDash([2, 2]); g.beginPath(); g.arc(x, y, 5, 0, 7); g.stroke(); g.setLineDash([]); });
    // fixed craft symbol
    g.strokeStyle = '#f2c46d'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx - 18, cy); g.lineTo(cx - 7, cy); g.lineTo(cx, cy + 6); g.lineTo(cx + 7, cy); g.lineTo(cx + 18, cy); g.stroke();
    g.fillStyle = '#f2c46d'; g.beginPath(); g.arc(cx, cy, 2, 0, 7); g.fill();
    // heading and pitch read-outs
    const hz = sub(nose, scale(up, dot(nose, up))), hd = norm(hz) > 0.01 ? ((Math.atan2(dot(hz, east), dot(hz, north)) / D2R) + 360) % 360 : NaN;
    const pitch = Math.asin(Math.max(-1, Math.min(1, dot(nose, up)))) / D2R;
    this.read = { heading: hd, pitch };
  }
}
