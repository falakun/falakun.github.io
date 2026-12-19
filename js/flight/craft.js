// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// The vehicle: a generic three-part rocket (Stage 1, Stage 2, Lander) with the rocket equation, thrust and
// Isp against ambient pressure, staging, RCS, and a rate-commanded attitude with hold modes. No DOM.
import { G0, dot, cross, unit, norm, sub, scale } from './physics.js';

const P0 = 101325;
/**
 * Stage figures: masses in kg, vacuum thrust in N, Isp in s, diameter in m, drag coefficient head-on.
 * Original figures, sized for low Earth orbit, a lunar transfer and a lunar landing with a modest margin.
 */
export const VEHICLE = Object.freeze([
  Object.freeze({ key: 's1', name: 'Stage 1', dry: 26000, prop: 440000, thrustVac: 7.72e6, ispSL: 290, ispVac: 320, diam: 4.6, length: 42, cd: 0.45 }),
  Object.freeze({ key: 's2', name: 'Stage 2', dry: 5500, prop: 50000, thrustVac: 9.0e5, ispSL: 300, ispVac: 440, diam: 4.6, length: 14, cd: 0.45 }),
  Object.freeze({ key: 'lander', name: 'Lander', dry: 2000, prop: 4000, thrustVac: 3.0e4, ispSL: 200, ispVac: 320, diam: 3.6, length: 6, cd: 0.9, legs: true }),
]);
/** RCS on the Lander: its own small propellant reserve, 450 N along each axis. */
export const RCS = Object.freeze({ prop: 80, thrust: 450, isp: 220 });
/** Attitude: maximum commanded rate and angular acceleration. */
export const ATT = Object.freeze({ maxRate: (14 * Math.PI) / 180, accel: (24 * Math.PI) / 180, holdGain: 1.6 });

/** Isp at an ambient pressure, interpolated linearly between sea level and vacuum. */
export const ispAt = (st, p) => st.ispVac - (st.ispVac - st.ispSL) * Math.min(1, Math.max(0, p / P0));
/** Rocket equation. */
export const rocketDv = (isp, m0, m1) => isp * G0 * Math.log(m0 / m1);
/** Mass flow at full throttle (constant with pressure; thrust follows Isp). */
export const massFlow = (st) => st.thrustVac / (st.ispVac * G0);

/** Vacuum delta-v of each remaining stage, from the bottom, with the masses carried above it. */
export function stageDv(stages, props = stages.map((s) => s.prop), rcs = RCS.prop) {
  const out = [];
  for (let i = 0; i < stages.length; i++) {
    let above = rcs; for (let j = i + 1; j < stages.length; j++) above += stages[j].dry + props[j];
    const m0 = above + stages[i].dry + props[i], m1 = above + stages[i].dry;
    out.push({ name: stages[i].name, dv: rocketDv(stages[i].ispVac, m0, m1), m0, m1 });
  }
  return out;
}
export const totalDv = (stages, props, rcs) => stageDv(stages, props, rcs).reduce((s, x) => s + x.dv, 0);

/** Delta-v the missions need, including typical gravity and drag losses (m/s). */
export const BUDGET = Object.freeze({ orbit: 9400, transfer: 3150, capture: 850, landing: 1900 });
export const BUDGET_TOTAL = BUDGET.orbit + BUDGET.transfer + BUDGET.capture + BUDGET.landing;

// ---------- quaternions (w, x, y, z), body to inertial ----------
export function qMul(a, b, o = [0, 0, 0, 0]) {
  const w = a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], x = a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2];
  const y = a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], z = a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0];
  o[0] = w; o[1] = x; o[2] = y; o[3] = z; return o;
}
export function qNorm(q) { const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1; q[0] /= n; q[1] /= n; q[2] /= n; q[3] /= n; return q; }
/** Rotates a body vector into the inertial frame. */
export function qRot(q, v, o = [0, 0, 0]) {
  const [w, x, y, z] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  o[0] = v[0] + w * tx + (y * tz - z * ty); o[1] = v[1] + w * ty + (z * tx - x * tz); o[2] = v[2] + w * tz + (x * ty - y * tx); return o;
}
/** Quaternion from three orthonormal body axes given in the inertial frame (columns). */
export function qFromAxes(a, b, c) {
  const m00 = a[0], m11 = b[1], m22 = c[2], tr = m00 + m11 + m22; let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [0.25 * s, (b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(b[2] - c[1]) / s, 0.25 * s, (b[0] + a[1]) / s, (c[0] + a[2]) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(c[0] - a[2]) / s, (b[0] + a[1]) / s, 0.25 * s, (c[1] + b[2]) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(a[1] - b[0]) / s, (c[0] + a[2]) / s, (c[1] + b[2]) / s, 0.25 * s]; }
  return qNorm(q);
}
/** Body axes: 0 nose, 1 right, 2 top (nose x right = top). */
export const AX = Object.freeze([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
export const axis = (q, i, o) => qRot(q, AX[i], o);

/** Hold modes in the order T cycles them. */
export const HOLDS = ['off', 'prograde', 'retrograde', 'surface-prograde', 'surface-retrograde', 'normal', 'anti-normal', 'radial-out', 'radial-in', 'target', 'anti-target'];
/** Number keys pick a hold directly: 1 off, 2 prograde, 3 retrograde, 4 surface prograde, 5 surface retrograde, 6 normal, 7 anti-normal, 8 radial out, 9 radial in, 0 target. */
export const HOLD_KEYS = { 1: 'off', 2: 'prograde', 3: 'retrograde', 4: 'surface-prograde', 5: 'surface-retrograde', 6: 'normal', 7: 'anti-normal', 8: 'radial-out', 9: 'radial-in', 0: 'target' };
export const HOLD_LABEL = { off: 'Off', prograde: 'Prograde', retrograde: 'Retrograde', 'radial-out': 'Radial out', 'radial-in': 'Radial in', normal: 'Normal', 'anti-normal': 'Anti-normal', 'surface-prograde': 'Surface prograde', 'surface-retrograde': 'Surface retrograde', target: 'Toward target', 'anti-target': 'Away from target' };

/**
 * Target direction for a hold mode. nav: { rRel, vRel (against the dominant body), up, vSurf (surface-relative
 * velocity), toTarget, vTargetRel }. Returns null when undefined.
 */
export function holdDirection(mode, nav) {
  const n = (v) => (norm(v) > 1e-6 ? unit(v) : null), neg = (v) => (v ? scale(v, -1) : null);
  switch (mode) {
    case 'prograde': return n(nav.vRel);
    case 'retrograde': return neg(n(nav.vRel));
    case 'radial-out': case 'radial-in': {
      const h = cross(nav.rRel, nav.vRel), d = n(cross(nav.vRel, h)); return mode === 'radial-out' ? d : neg(d);
    }
    case 'normal': return n(cross(nav.rRel, nav.vRel));
    case 'anti-normal': return neg(n(cross(nav.rRel, nav.vRel)));
    case 'surface-prograde': case 'surface-retrograde': {
      // straight up (or down) until the craft moves against the surface
      const s = norm(nav.vSurf) > 15 ? unit(nav.vSurf) : nav.up;
      return mode === 'surface-prograde' ? s : scale(s, -1);
    }
    case 'target': return nav.toTarget ? n(nav.toTarget) : null;
    case 'anti-target': return nav.toTarget ? neg(n(nav.toTarget)) : null;
    default: return null;
  }
}

/** The craft: stack, propellant, throttle, attitude and rates. */
export class Craft {
  constructor(opts = {}) {
    const from = opts.stage ?? 0;
    this.stages = VEHICLE.slice(from).map((s, i) => ({ ...s, left: opts.props?.[i] ?? s.prop }));
    this.rcsLeft = opts.rcs ?? RCS.prop;
    this.throttle = 0; this.rcsMode = false; this.hold = 'off';
    this.q = opts.q ? [...opts.q] : [1, 0, 0, 0]; this.w = [0, 0, 0]; // body rates: roll, about right, about top
    this.flameout = false;
  }
  get active() { return this.stages[0] || null; }
  get legs() { return this.stages.length === 1 && !!this.stages[0].legs; }
  get mass() { return this.stages.reduce((m, s) => m + s.dry + s.left, 0) + this.rcsLeft; }
  get cdA() { const s = this.active, d = Math.max(...this.stages.map((x) => x.diam)); return (s ? s.cd : 1) * Math.PI * (d / 2) ** 2; }
  get length() { return this.stages.reduce((m, s) => m + s.length, 0); }
  dvLeft() { return totalDv(this.stages, this.stages.map((s) => s.left), this.rcsLeft); }
  stageDvs() { return stageDv(this.stages, this.stages.map((s) => s.left), this.rcsLeft); }
  /** Thrust (N) and mass flow (kg/s) at the current throttle and ambient pressure. */
  thrust(p) {
    const s = this.active; if (!s || s.left <= 0 || this.throttle <= 0) return { F: 0, mdot: 0 };
    const mdot = this.throttle * massFlow(s);
    return { F: mdot * ispAt(s, p) * G0, mdot };
  }
  /** Burns propellant for dt seconds; returns true on flame-out. */
  burn(mdot, dt) {
    const s = this.active; if (!s || mdot <= 0) return false;
    s.left = Math.max(0, s.left - mdot * dt);
    if (s.left <= 0 && !this.flameout) { this.flameout = true; return true; }
    return false;
  }
  /** Drops the bottom part. Returns the part dropped, or null when only the Lander is left. */
  stage() {
    if (this.stages.length <= 1) return null;
    const s = this.stages.shift(); this.flameout = false; return s;
  }
  /** RCS force in body axes (N) for translation input [fore, right, up] in -1..1, and its mass flow. */
  rcs(input) {
    if (!this.rcsMode || this.rcsLeft <= 0) return { f: [0, 0, 0], mdot: 0 };
    const f = input.map((x) => Math.max(-1, Math.min(1, x)) * RCS.thrust), mag = Math.abs(f[0]) + Math.abs(f[1]) + Math.abs(f[2]);
    return { f, mdot: mag / (RCS.isp * G0) };
  }
  /**
   * Attitude for dt seconds: pilot rates in -1..1 [roll, pitch (nose toward top), yaw (nose toward right)], or,
   * on axes without input, the hold mode's target direction, or zero rate (the craft holds its attitude).
   */
  steer(dt, input, target) {
    const cmd = [0, 0, 0], q = this.q;
    if (target) {
      const nose = axis(q, 0), err = cross(nose, target), s = norm(err), c = dot(nose, target), ang = Math.atan2(s, c);
      if (ang > 1e-5) {
        const ax = s > 1e-9 ? scale(err, 1 / s) : axis(q, 2);
        const body = [dot(ax, axis(q, 0)), dot(ax, axis(q, 1)), dot(ax, axis(q, 2))];
        const rate = Math.min(ATT.maxRate, Math.sqrt(2 * ATT.accel * 0.8 * ang), ATT.holdGain * ang);
        cmd[1] = body[1] * rate; cmd[2] = body[2] * rate;
      }
    }
    // pilot input: roll about the nose, pitch nose-to-top is a negative rate about the right axis, yaw positive about top
    if (input[0]) cmd[0] = -input[0] * ATT.maxRate;
    if (input[1]) cmd[1] = -input[1] * ATT.maxRate;
    if (input[2]) cmd[2] = input[2] * ATT.maxRate;
    const dw = ATT.accel * dt;
    for (let i = 0; i < 3; i++) this.w[i] += Math.max(-dw, Math.min(dw, cmd[i] - this.w[i]));
    const w = this.w, mag = Math.hypot(w[0], w[1], w[2]);
    if (mag > 0) {
      const h = 0.5 * mag * dt, s = Math.sin(h) / mag;
      qMul(q, [Math.cos(h), w[0] * s, w[1] * s, w[2] * s], q); qNorm(q);
    }
  }
  /** Points the nose straight at a direction (used at high time warp, where nothing burns). */
  snap(target) {
    const nose = axis(this.q, 0), err = cross(nose, target), s = norm(err), c = dot(nose, target);
    if (s < 1e-12 && c > 0) return;
    const ax = s > 1e-12 ? scale(err, 1 / s) : axis(this.q, 2), ang = Math.atan2(s, c), h = ang / 2;
    qMul([Math.cos(h), ax[0] * Math.sin(h), ax[1] * Math.sin(h), ax[2] * Math.sin(h)], this.q, this.q); qNorm(this.q);
    this.w = [0, 0, 0];
  }
  snapshot() { return { stage: VEHICLE.length - this.stages.length, props: this.stages.map((s) => s.left), rcs: this.rcsLeft, q: [...this.q] }; }
}

/** Attitude that points the nose along `nose` with the top along `top` (made orthogonal). */
export function attitude(nose, top) {
  const a = unit(nose), t = unit(sub(top, scale(a, dot(top, a)))), b = cross(t, a);
  return qFromAxes(a, b, t);
}
