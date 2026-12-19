// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Orbits: osculating elements, conic points for drawing, a coarse n-body forecast for encounters, ideal
// manoeuvre costs, and satellites from SGP4 (TEME) turned into the flight frame (EQJ). No DOM.
import { EARTH, MOON, BODIES, dot, cross, norm, sub, add, scale, unit, gravity, rk4, coastStep, dominantBody } from './physics.js';

const TAU = 2 * Math.PI;

/** Osculating elements of a state (r, v) relative to a body of gravitational parameter mu and radius R. */
export function elements(r, v, mu, R = 0, pole = [0, 0, 1]) {
  const rn = norm(r), vn = norm(v), h = cross(r, v), hn = norm(h);
  const ev = sub(scale(cross(v, h), 1 / mu), scale(r, 1 / rn)), e = norm(ev);
  const en = 0.5 * vn * vn - mu / rn, a = Math.abs(en) > 1e-12 ? -mu / (2 * en) : Infinity;
  const p = (hn * hn) / mu, rp = p / (1 + e), ra = e < 1 ? p / (1 - e) : Infinity;
  const inc = Math.acos(Math.max(-1, Math.min(1, dot(h, pole) / (hn || 1))));
  // true anomaly, measured from periapsis (or from the radius for a circle)
  let nu = 0;
  if (e > 1e-10) { nu = Math.acos(Math.max(-1, Math.min(1, dot(ev, r) / (e * rn)))); if (dot(r, v) < 0) nu = TAU - nu; }
  const o = { a, e, ev, h, hn, p, rp, ra, inc, nu, mu, R, energy: en, peAlt: rp - R, apAlt: ra - R, period: NaN, tPe: NaN, tAp: NaN };
  const n = Math.sqrt(mu / Math.abs(a) ** 3);
  if (e < 1) {
    o.period = TAU / n;
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2)), M = (E - e * Math.sin(E) + TAU) % TAU;
    o.tPe = (TAU - M) / n; o.tAp = ((Math.PI - M + TAU) % TAU) / n;
  } else if (e > 1) {
    const s = nu > Math.PI ? nu - TAU : nu, H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(s / 2)), M = e * Math.sinh(H) - H;
    o.tPe = M < 0 ? -M / n : NaN;
  }
  return o;
}

/** Points along the conic (inertial, relative to the body) from true anomaly f0 to f1. */
export function conicPoints(el, n = 180, f0, f1) {
  const P = el.e > 1e-9 ? unit(el.ev) : unit([1, 0, 0].map((x, i) => x - (el.h[i] / el.hn) * (el.h[0] / el.hn)));
  const W = scale(el.h, 1 / el.hn), Q = cross(W, P), pts = [];
  if (f0 === undefined) {
    if (el.e < 1) { f0 = 0; f1 = TAU; }
    else { const lim = Math.acos(-1 / el.e) * 0.97; f0 = -lim; f1 = lim; }
  }
  for (let i = 0; i <= n; i++) {
    const f = f0 + ((f1 - f0) * i) / n, rr = el.p / (1 + el.e * Math.cos(f));
    if (!(rr > 0) || rr > 5e9) continue;
    pts.push(add(scale(P, rr * Math.cos(f)), scale(Q, rr * Math.sin(f))));
  }
  return pts;
}
/** Position on the conic at a true anomaly. */
export function conicAt(el, f) { const p = conicPoints(el, 1, f, f); return p[0]; }

/** Circular speed and the Hohmann transfer cost between two circular radii. */
export const vCirc = (mu, r) => Math.sqrt(mu / r);
export function hohmann(mu, r1, r2) {
  const at = (r1 + r2) / 2, v1 = vCirc(mu, r1), v2 = vCirc(mu, r2);
  const vp = Math.sqrt(mu * (2 / r1 - 1 / at)), va = Math.sqrt(mu * (2 / r2 - 1 / at));
  return Math.abs(vp - v1) + Math.abs(v2 - va);
}
/**
 * Cost to make an orbit (rp, ra) round to eccentricity emax with the whole orbit between radii lo and hi: lift
 * periapsis at apoapsis when apoapsis is in the band, otherwise move apoapsis into the band at periapsis and then
 * lift periapsis there. The cheapest found.
 */
export function idealCircularise(mu, rp, ra, lo, hi, emax = 0) {
  const vAt = (r, a) => Math.sqrt(mu * (2 / r - 1 / a)), a0 = (rp + ra) / 2, opts = [];
  const lift = (r, a, rpNew) => Math.abs(vAt(r, (r + rpNew) / 2) - vAt(r, a));
  const need = (r) => Math.min(r, Math.max(lo, (r * (1 - emax)) / (1 + emax)));
  if (ra >= lo && ra <= hi) opts.push(rp >= need(ra) ? 0 : lift(ra, a0, need(ra)));
  const rt = Math.min(hi, Math.max(lo, ra)), a1 = (rp + rt) / 2;
  opts.push(Math.abs(vAt(rp, a1) - vAt(rp, a0)) + (rp >= need(rt) ? 0 : lift(rt, a1, need(rt))));
  return Math.min(...opts);
}
/** Plane change cost at speed v through an angle di. */
export const planeChange = (v, di) => 2 * v * Math.sin(di / 2);
/** Ideal landing cost from an orbit (rp, ra) about a body without air: lower periapsis to the surface at apoapsis, then stop. */
export function idealLanding(mu, R, rp, ra) {
  if (!(ra < Infinity)) return Math.sqrt(2 * mu / R);
  const a0 = (rp + ra) / 2, at = (ra + R) / 2, vA = Math.sqrt(mu * (2 / ra - 1 / a0)), vAt = Math.sqrt(mu * (2 / ra - 1 / at)), vP = Math.sqrt(mu * (2 / R - 1 / at));
  return Math.abs(vA - vAt) + vP;
}
/** Trans-lunar injection from a circular orbit of radius r: raise apoapsis to the Moon's distance. */
export const idealTransfer = (r) => Math.sqrt(EARTH.mu * (2 / r - 2 / (r + MOON.a))) - vCirc(EARTH.mu, r);

/** Dominant body and the craft's state relative to it. */
export function relative(r, v, world, t) {
  const env = world.at(t), dom = dominantBody(r, env.rm);
  if (dom === 'Moon') return { body: 'Moon', r: sub(r, env.rm), v: sub(v, world.vm), origin: [...env.rm] };
  if (dom === 'Sun') return { body: 'Sun', r: sub(r, env.rs), v: sub(v, world.vs), origin: [...env.rs] };
  return { body: 'Earth', r: [...r], v: [...v], origin: [0, 0, 0] };
}
/** Elements against the dominant body. Inclination is to the Earth's equator, or for the Moon to its orbit plane. */
export function navElements(r, v, world, t) {
  const rel = relative(r, v, world, t), b = BODIES[rel.body];
  const pole = rel.body === 'Earth' ? world.pole : rel.body === 'Moon' ? unit(cross(world.rm, world.vm)) : [0, 0, 1];
  return { ...rel, el: elements(rel.r, rel.v, b.mu, b.R || 0, pole) };
}

/**
 * Coast forecast with full n-body gravity at coarse steps: the path, sphere-of-influence changes, the
 * closest approach to the Moon (with the Moon's position then), and surface impact. Days ahead and a step budget.
 */
export function forecast(world, t0, r0, v0, { days = 4, maxSteps = 2500, eta = 0.02, stopAtImpact = true } = {}) {
  const r = [...r0], v = [...v0], tEnd = t0 + days * 86400, path = [], soi = [];
  const f = (tt, rr, vv, o) => gravity(o, rr, world.at(tt), 'nbody');
  let t = t0, steps = 0, dom = dominantBody(r, world.at(t).rm), best = { d: Infinity }, impact = null, every = 0;
  path.push([r[0], r[1], r[2], t]);
  while (t < tEnd && steps < maxSteps) {
    const env = world.at(t); let h = Math.max(1, coastStep(r, env, eta, 1800));
    const alt = norm(r) - EARTH.R, mAlt = Math.hypot(r[0] - env.rm[0], r[1] - env.rm[1], r[2] - env.rm[2]) - MOON.R;
    h = Math.min(h, Math.max(2, 0.2 * Math.min(alt, mAlt) / (norm(v) + 1)) * 4);
    rk4(t, h, r, v, f); t += h; steps++;
    const e2 = world.at(t), d = Math.hypot(r[0] - e2.rm[0], r[1] - e2.rm[1], r[2] - e2.rm[2]);
    if (d < best.d) best = { d, t, moon: [...e2.rm], r: [...r] };
    const nd = dominantBody(r, e2.rm);
    if (nd !== dom) { soi.push({ t, from: dom, to: nd, r: [...r] }); dom = nd; }
    if (++every >= 3 || steps < 4) { path.push([r[0], r[1], r[2], t]); every = 0; }
    if (norm(r) < EARTH.R) impact = { body: 'Earth', t, r: [...r] };
    if (d < MOON.R) impact = { body: 'Moon', t, r: [...r] };
    if (impact && stopAtImpact) break;
  }
  path.push([r[0], r[1], r[2], t]);
  return { path, soi, moon: best, impact, tEnd: t };
}

// ---------- satellites: SGP4 (TEME) to EQJ ----------
/**
 * Rotation from TEME (the frame SGP4 works in) to EQJ: TEME to the true equator and equinox of date by the
 * equation of the equinoxes (Astronomy Engine's apparent sidereal time less satellite.js's mean sidereal time),
 * then true of date to J2000 with Astronomy Engine. A: Astronomy Engine, gstime: satellite.js.
 */
export function temeToEqj(A, gstime, date, p, o = [0, 0, 0]) {
  const t = A.MakeTime(date), eqeq = (A.SiderealTime(t) * 15 * Math.PI) / 180 - gstime(date);
  const c = Math.cos(eqeq), s = Math.sin(eqeq), x = c * p[0] - s * p[1], y = s * p[0] + c * p[1], z = p[2];
  const m = A.Rotation_EQD_EQJ(t).rot;
  o[0] = m[0][0] * x + m[1][0] * y + m[2][0] * z; o[1] = m[0][1] * x + m[1][1] * y + m[2][1] * z; o[2] = m[0][2] * x + m[1][2] * y + m[2][2] * z;
  return o;
}
/** A satellite's EQJ state (m, m/s) from its satrec at a date, or null if SGP4 fails. */
export function satState(sat, A, date) {
  const pv = sat.propagate(sat.rec, date);
  if (!pv || !pv.position || Number.isNaN(pv.position.x)) return null;
  const p = pv.position, v = pv.velocity;
  return { r: temeToEqj(A, sat.gstime, date, [p.x * 1000, p.y * 1000, p.z * 1000]), v: temeToEqj(A, sat.gstime, date, [v.x * 1000, v.y * 1000, v.z * 1000]) };
}
/** Low orbit test from mean motion (revolutions per day): above 11.25, under about 1,700 km. */
export const isLow = (rec) => rec.mm > 11.25;
/**
 * Rendezvous candidates from loaded satellite groups ([{ key, recs }]): Starlink satellites if any are loaded,
 * else any low ones, with elements within five days of the flight's date. Returns { group, list } or null.
 */
export function targetCandidates(groups, epochMs) {
  const fresh = (rec) => Math.abs(Date.parse(String(rec.epoch).replace(/([^Zz])$/, '$1Z')) - epochMs) < 5 * 86400e3;
  const ordered = [...groups].sort((a, b) => (b.key === 'starlink') - (a.key === 'starlink'));
  for (const g of ordered) {
    const list = g.recs.filter((x) => isLow(x) && fresh(x) && x.s && !x.s.error);
    if (list.length) return { group: g.key, list };
  }
  return null;
}
/** Of the candidates, the one near 550 km and 53 degrees (easy from most sites), or the closest in orbit plane to `normal`. */
export function pickTarget(cands, normalOf, normal) {
  if (!cands || !cands.list.length) return null;
  const list = cands.list;
  if (!normal) {
    const cost = (x) => Math.abs(x.mm - 15.06) + Math.abs((x.s.inclo * 180) / Math.PI - 53) / 20;
    return list.reduce((b, x) => (cost(x) < cost(b) ? x : b));
  }
  let best = null, bc = -2;
  for (let i = 0; i < list.length; i += Math.max(1, Math.floor(list.length / 1500))) {
    const n = normalOf(list[i]); if (!n) continue;
    const c = dot(n, normal); if (c > bc) { bc = c; best = list[i]; }
  }
  return best;
}
