// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// The flight: the craft integrated in the EQJ frame against the World, launch and landing, time warp, the
// navigation read-outs and the flight recorder. No DOM.
import { EARTH, MOON, World, gravity, rk4, coastStep, atmosphere, local, contact, geodeticToFixed, dot, cross, norm, sub, add, scale, unit, ATMO_TOP } from './physics.js';
import { Craft, VEHICLE, attitude, axis, qRot, qMul, qNorm, holdDirection, HOLDS, HOLD_LABEL } from './craft.js';
import { navElements, satState, vCirc } from './orbit.js';
import { Recorder } from './missions.js';

export const WARPS = [1, 5, 10, 50, 100, 1000, 10000, 100000];
/** Above this altitude the Earth's air no longer limits time warp (the conventional edge of space). */
export const AIR_EDGE = 100e3;
/** Launch sites by plain geographic name: latitude, longitude (degrees). */
export const SITES = [
  { id: 'canaveral', name: 'Cape Canaveral, Florida', lat: 28.573, lon: -80.649 },
  { id: 'kourou', name: 'Kourou, French Guiana', lat: 5.236, lon: -52.769 },
  { id: 'sriharikota', name: 'Sriharikota, India', lat: 13.720, lon: 80.230 },
  { id: 'baikonur', name: 'Baikonur, Kazakhstan', lat: 45.965, lon: 63.305 },
  { id: 'wenchang', name: 'Wenchang, China', lat: 19.614, lon: 110.951 },
  { id: 'tanegashima', name: 'Tanegashima, Japan', lat: 30.401, lon: 130.975 },
];
export const HEADINGS = [{ deg: 90, name: 'East' }, { deg: 45, name: 'North-east' }, { deg: 135, name: 'South-east' }, { deg: 0, name: 'North (polar)' }, { deg: 180, name: 'South (polar)' }];

/** East and north unit vectors at a local up, given the pole. */
export function enu(up, pole) {
  let e = cross(pole, up); if (norm(e) < 1e-9) e = cross([1, 0, 0], up);
  e = unit(e); return { east: e, north: cross(up, e) };
}

export class Flight {
  /**
   * A: Astronomy Engine; sat: { propagate, gstime } from satellite.js; epochMs: flight clock start (UTC ms);
   * site: { name, lat, lon }; heading: degrees from north; gravity: 'nbody' or 'patched'.
   */
  constructor({ A, sat = null, epochMs, site = SITES[0], heading = 90, gravity: gmode = 'nbody', isWater = () => false }) {
    this.A = A; this.sat = sat; this.world = new World(A, epochMs); this.epochMs = epochMs;
    this.site = site; this.heading = heading; this.gravityMode = gmode; this.isWater = isWater;
    this.warpIdx = 0; this.paused = false; this.messages = []; this.events = [];
    this.recorder = new Recorder(); this.target = null; this.dvUsed = 0; this.maxQ = 0;
    this.moonClosest = Infinity; this.inMoonSoi = false; this.touch = null;
    this.input = { roll: 0, pitch: 0, yaw: 0, fore: 0, right: 0, up: 0 };
    this.launchOnPad();
  }
  get warp() { return WARPS[this.warpIdx]; }
  get met() { return this.launchT == null ? 0 : this.t - this.launchT; }
  date(t = this.t) { return new Date(this.epochMs + t * 1000); }
  say(text, kind = 'info') { this.messages.push({ text, kind, at: this.t, real: Date.now() }); if (this.messages.length > 6) this.messages.shift(); }
  log(text) { this.events.push({ t: this.t, text }); this.recorder.event(this.t, text); }

  // ---------- starting states ----------
  reset(t = 0) {
    this.t = t; this.status = 'flying'; this.landed = null; this.dvUsed = 0; this.maxQ = 0; this.touch = null;
    this.moonClosest = Infinity; this.inMoonSoi = false; this.launchT = null; this.warpIdx = 0; this.paused = false;
    this.events = []; this.recorder = new Recorder();
  }
  /** On the pad at the launch site, nose up, top facing away from the launch heading so a pitch down heads along it. */
  launchOnPad(craft = new Craft()) {
    this.reset(0); this.craft = craft;
    const fixed = geodeticToFixed(this.site.lat, this.site.lon, 0);
    this.r = this.world.fromFixed(0, fixed); this.world.at(0);
    this.v = scale(cross(this.world.pole, this.r), EARTH.omega);
    const up = unit(this.r), { east, north } = enu(up, this.world.pole), h = (this.heading * Math.PI) / 180;
    const dir = add(scale(north, Math.cos(h)), scale(east, Math.sin(h)));
    craft.q = attitude(up, scale(dir, -1));
    this.landed = { body: 'Earth', fixed, pad: true };
    this.log(`On the pad at ${this.site.name}`);
  }
  /** A free state: position and velocity (EQJ), craft, and the nose along a direction. */
  place(r, v, craft, nose, top) {
    this.reset(this.t || 0); this.r = [...r]; this.v = [...v]; this.craft = craft;
    craft.q = attitude(nose || v, top || r); this.launchT = this.t;
  }
  /** Circular-or-elliptic orbit about a body: periapsis radius rp, apoapsis ra, at periapsis, in the plane with unit normal n, periapsis along u. */
  placeOrbit(body, rp, ra, u, n, craft, at = 'pe') {
    const env = this.world.at(this.t), mu = body === 'Moon' ? MOON.mu : EARTH.mu, a = (rp + ra) / 2;
    const rr = at === 'pe' ? rp : ra, sp = Math.sqrt(mu * (2 / rr - 1 / a)), along = unit(cross(n, u));
    let r = scale(unit(u), rr), v = scale(along, sp);
    if (body === 'Moon') { r = add(r, env.rm); v = add(v, this.world.vm); }
    this.place(r, v, craft, along, unit(u));
  }

  // ---------- time warp ----------
  burning() { const c = this.craft, s = c.active; return (c.throttle > 0 && s && s.left > 0) || (c.rcsMode && (this.input.fore || this.input.right || this.input.up)); }
  inAir() { return this.nav && this.nav.surfaceBody === 'Earth' && this.nav.alt < AIR_EDGE; }
  setWarp(i) {
    i = Math.max(0, Math.min(WARPS.length - 1, i));
    if (WARPS[i] > 4 && this.burning()) { this.say('Time warp above 4× waits until the engine stops.', 'warn'); return false; }
    if (WARPS[i] > 4 && this.inAir()) { this.say('Time warp above 4× waits until the craft is above the air (100 km).', 'warn'); return false; }
    if (this.status !== 'flying' && this.status !== 'landed') return false;
    this.warpIdx = i; return true;
  }
  warpUp() { return this.setWarp(this.warpIdx + 1); }
  warpDown() { return this.setWarp(this.warpIdx - 1); }

  // ---------- controls ----------
  stage() {
    if (this.status !== 'flying' && !(this.landed && !this.landed.pad)) return;
    const s = this.craft.stage();
    if (s) { this.log(`${s.name} separated`); this.say(`${s.name} separated. ${this.craft.active.name} now.`); }
    else this.say('Only the Lander is left.');
  }
  cycleHold() {
    const c = this.craft; let i = HOLDS.indexOf(c.hold);
    do { i = (i + 1) % HOLDS.length; } while ((HOLDS[i] === 'target' || HOLDS[i] === 'anti-target') && !this.target);
    c.hold = HOLDS[i]; this.say(`Hold: ${HOLD_LABEL[c.hold]}`);
  }
  setHold(h) { if (HOLDS.includes(h)) { this.craft.hold = h; this.say(`Hold: ${HOLD_LABEL[h]}`); } }
  toggleRcs() { const c = this.craft; c.rcsMode = !c.rcsMode; this.say(c.rcsMode ? 'RCS translation on: W/S fore and aft, A/D left and right, Q/E up and down.' : 'RCS translation off.'); }
  setThrottle(x) {
    const c = this.craft, was = c.throttle; c.throttle = Math.max(0, Math.min(1, x));
    if (c.throttle > 0 && was === 0 && c.active && c.active.left <= 0) this.say(`${c.active.name} is out of propellant. Stage with Space.`, 'warn');
  }

  // ---------- target satellite ----------
  setTarget(t) { this.target = t; if (t) this.updateTarget(); }
  updateTarget() {
    const tg = this.target; if (!tg || !this.sat) return;
    const s = satState({ rec: tg.rec.s, propagate: this.sat.propagate, gstime: this.sat.gstime }, this.A, this.date());
    tg.state = s; tg.ok = !!s;
  }

  // ---------- stepping ----------
  /** Advances by real seconds `dt` at the current warp. Returns the simulated seconds done. */
  update(dt, maxSteps = 3000) {
    if (this.paused || this.status === 'crashed' || this.status === 'splashed') { this.computeNav(); return 0; }
    let remain = Math.min(dt, 0.1) * this.warp, steps = 0, done = 0;
    while (remain > 1e-9 && steps < maxSteps) {
      if (this.warp > 4 && (this.burning() || this.inAir())) {
        const why = this.burning() ? 'the engine is burning' : 'the craft is in the air';
        this.warpIdx = 0; this.say(`Time warp back to 1× because ${why}.`, 'warn');
        remain = Math.min(remain, dt);
      }
      const h = this.stepSize(remain);
      this.step(h); remain -= h; done += h; steps++;
      if (this.status === 'crashed' || this.status === 'splashed') break;
    }
    this.computeNav();
    return done;
  }
  stepSize(remain) {
    const env = this.world.at(this.t);
    if (this.landed) return Math.min(remain, this.warp > 4 ? 60 : 0.05);
    const n = this.nav, active = this.burning() || (n && n.alt < (n.surfaceBody === 'Earth' ? 150e3 : 20e3)) || this.warp <= 4;
    let h = active ? Math.min(0.05 * Math.max(1, this.warp), 0.1) : coastStep(this.r, env, 0.004, this.warp > 1000 ? this.warp / 1000 : 1);
    if (n && n.vVert < 0 && n.alt > 0) h = Math.min(h, Math.max(0.02, (0.3 * n.alt) / -n.vVert));
    return Math.min(remain, h);
  }
  holdTarget() {
    const c = this.craft; if (c.hold === 'off') return null;
    const n = this.nav || this.computeNav();
    return holdDirection(c.hold, { rRel: n.rel.r, vRel: n.rel.v, up: n.up, vSurf: n.vSurfVec, toTarget: n.target ? n.target.toTarget : null });
  }
  step(h) {
    const c = this.craft, w = this.world, t0 = this.t, env = w.at(t0), inp = this.input;
    // attitude
    if (!this.landed) {
      const target = this.holdTarget();
      if (this.warp > 4) { if (target) c.snap(target); c.w = [0, 0, 0]; }
      else c.steer(h, c.rcsMode ? [inp.roll, inp.pitch, inp.yaw] : [inp.roll, inp.pitch, inp.yaw], target);
    }
    // forces held constant over the step
    const n = this.nav || this.computeNav(), air = n.surfaceBody === 'Earth' ? atmosphere(n.alt) : { rho: 0, p: 0 };
    const { F, mdot } = c.thrust(air.p), rc = c.rcs([inp.fore, inp.right, inp.up]), m0 = c.mass;
    const nose = axis(c.q, 0), fRcs = qRot(c.q, rc.f), mtot = mdot + rc.mdot;
    const fx = nose[0] * F + fRcs[0], fy = nose[1] * F + fRcs[1], fz = nose[2] * F + fRcs[2];
    if (this.landed) {
      const up = n.up, weight = (m0 * (this.landed.body === 'Moon' ? MOON.mu : EARTH.mu)) / dot(n.rel.r, n.rel.r);
      if (fx * up[0] + fy * up[1] + fz * up[2] > weight * 1.001) {
        if (this.landed.pad) { this.launchT = t0; this.log('Lift-off'); this.say('Lift-off.'); }
        else this.log(`Lift-off from the ${this.landed.body}`);
        this.landed = null; this.status = 'flying';
      } else { this.followSurface(h); c.burn(mdot, h); this.t += h; this.record(); return; }
    }
    const gm = this.gravityMode, cdA = c.cdA, pole = env.pole;
    const f = (tt, rr, vv, o) => {
      gravity(o, rr, w.at(tt), gm, gm === 'nbody');
      const m = m0 - mtot * (tt - t0);
      o[0] += fx / m; o[1] += fy / m; o[2] += fz / m;
      const rn = Math.hypot(rr[0], rr[1], rr[2]);
      if (rn < EARTH.R + ATMO_TOP + 25e3) {
        const ax = EARTH.omega, vrx = vv[0] - ax * (pole[1] * rr[2] - pole[2] * rr[1]), vry = vv[1] - ax * (pole[2] * rr[0] - pole[0] * rr[2]), vrz = vv[2] - ax * (pole[0] * rr[1] - pole[1] * rr[0]);
        const z = rr[0] * pole[0] + rr[1] * pole[1] + rr[2] * pole[2], s2 = (z * z) / (rn * rn);
        const alt = rn - EARTH.R * (1 - EARTH.f * s2); // close to the WGS84 height at these altitudes
        const rho = atmosphere(alt).rho;
        if (rho > 0) {
          const vr = Math.hypot(vrx, vry, vrz), ca = vr > 0 ? (vrx * nose[0] + vry * nose[1] + vrz * nose[2]) / vr : 1;
          const k = (-0.5 * rho * vr * cdA * (1 + 3 * (1 - ca * ca))) / m;
          o[0] += k * vrx; o[1] += k * vry; o[2] += k * vrz;
        }
      }
    };
    rk4(t0, h, this.r, this.v, f);
    if (m0 > 0) this.dvUsed += (Math.hypot(fx, fy, fz) / Math.max(1, m0 - (mtot * h) / 2)) * h;
    if (c.burn(mdot, h)) { this.log(`${c.active.name} burned out`); this.say(`${c.active.name} is out of propellant. Stage with Space.`, 'warn'); }
    if (rc.mdot > 0) c.rcsLeft = Math.max(0, c.rcsLeft - rc.mdot * h);
    this.t = t0 + h;
    this.computeNav();
    this.checkContact();
    this.record();
  }
  /** Keeps a landed craft on the turning surface. */
  followSurface(h) {
    const L = this.landed, w = this.world, t = this.t + h, c = this.craft;
    if (L.body === 'Earth') {
      this.r = w.fromFixed(t, L.fixed); w.at(t); this.v = scale(cross(w.pole, this.r), EARTH.omega);
      const ang = EARTH.omega * h, p = w.pole, s = Math.sin(ang / 2);
      qMul([Math.cos(ang / 2), p[0] * s, p[1] * s, p[2] * s], c.q, c.q); qNorm(c.q);
    } else {
      const env = w.at(t), spin = w.moonSpin(t), ang = norm(spin) * h, ax = unit(spin), s = Math.sin(ang / 2), dq = [Math.cos(ang / 2), ax[0] * s, ax[1] * s, ax[2] * s];
      L.rel = qRot(dq, L.rel); qMul(dq, c.q, c.q); qNorm(c.q);
      this.r = add(env.rm, L.rel); this.v = add(w.vm, cross(spin, L.rel));
    }
    c.w = [0, 0, 0];
  }
  checkContact() {
    const n = this.nav; if (!n || n.alt > 0) return;
    const nose = axis(this.craft.q, 0), tilt = (Math.acos(Math.max(-1, Math.min(1, dot(nose, n.up)))) * 180) / Math.PI;
    const water = n.surfaceBody === 'Earth' && this.isWater((n.lat * 180) / Math.PI, n.lon);
    const res = contact({ tiltDeg: tilt, vVert: n.vVert, vHor: n.vHor, legs: this.craft.legs, water });
    this.touch = { body: n.surfaceBody, tiltDeg: tilt, vVert: n.vVert, vHor: n.vHor, result: res, t: this.t };
    const desc = `${Math.abs(n.vVert).toFixed(1)} m/s down, ${n.vHor.toFixed(1)} m/s across, ${tilt.toFixed(0)}° from upright`;
    // put the craft back on the surface
    const up = n.up;
    if (n.surfaceBody === 'Moon') { const env = this.world.at(this.t); this.r = add(env.rm, scale(up, MOON.R)); }
    else this.r = sub(this.r, scale(up, n.alt));
    this.craft.throttle = 0; this.warpIdx = 0;
    if (res === 'landed') {
      this.status = 'landed';
      if (n.surfaceBody === 'Moon') this.landed = { body: 'Moon', rel: sub(this.r, this.world.at(this.t).rm) };
      else this.landed = { body: 'Earth', fixed: this.world.toFixed(this.t, this.r) };
      this.log(`Touchdown on the ${n.surfaceBody}: ${desc}`); this.say(`Touchdown on the ${n.surfaceBody}.`, 'good');
    } else if (res === 'splashed') { this.status = 'splashed'; this.log(`Splash-down: ${desc}`); this.say('Splash-down in the sea.', 'good'); }
    else { this.status = 'crashed'; this.log(`Crashed on the ${n.surfaceBody}: ${desc}`); this.say(`Crashed: ${desc}.`, 'bad'); }
    this.computeNav();
  }

  // ---------- navigation read-outs ----------
  computeNav() {
    const w = this.world, t = this.t, env = w.at(t), ne = navElements(this.r, this.v, w, t);
    const surfaceBody = ne.body === 'Moon' ? 'Moon' : 'Earth', L = local(surfaceBody, this.r, this.v, w, t);
    let lon = 0;
    if (surfaceBody === 'Earth') { const f = w.toFixed(t, this.r); lon = (Math.atan2(f[1], f[0]) * 180) / Math.PI; }
    const air = surfaceBody === 'Earth' ? atmosphere(L.alt) : { rho: 0, p: 0 }, q = 0.5 * air.rho * L.vSurf * L.vSurf;
    if (!this.landed && q > this.maxQ) this.maxQ = q;
    const mAlt = Math.hypot(this.r[0] - env.rm[0], this.r[1] - env.rm[1], this.r[2] - env.rm[2]) - MOON.R;
    if (ne.body === 'Moon') { if (!this.inMoonSoi) { this.inMoonSoi = true; this.log("Entered the Moon's sphere of influence"); } this.moonClosest = Math.min(this.moonClosest, mAlt); }
    else if (this.inMoonSoi) { this.inMoonSoi = false; this.log("Left the Moon's sphere of influence"); }
    const c = this.craft, th = c.thrust(air.p);
    const nav = {
      t, met: this.met, body: ne.body, surfaceBody, rel: { r: ne.r, v: ne.v }, el: ne.el, alt: L.alt, lat: L.lat, lon, up: L.up,
      vVert: L.vVert, vHor: L.vHor, vSurf: L.vSurf, vSurfVec: L.vRel, vOrb: norm(ne.v), q, rho: air.rho, p: air.p,
      throttle: c.throttle, thrust: th.F, mass: c.mass, twr: th.F / (c.mass * (surfaceBody === 'Moon' ? 1.625 : 9.81)),
      dvLeft: c.dvLeft(), stages: c.stages.map((s) => ({ name: s.name, left: s.left, prop: s.prop })), rcs: c.rcsLeft,
      moonAlt: mAlt, moonClosest: this.moonClosest, inMoonSoi: this.inMoonSoi, status: this.status, touch: this.touch,
      hold: c.hold, rcsMode: c.rcsMode, warp: this.warp, dvUsed: this.dvUsed, maxQ: this.maxQ, target: null,
    };
    const tg = this.target;
    if (tg && tg.state) {
      const d = sub(tg.state.r, this.r), dv = sub(this.v, tg.state.v);
      nav.target = { name: tg.name, id: tg.id, dist: norm(d), relSpeed: norm(dv), toTarget: d, vRel: dv, closing: -dot(dv, d) / (norm(d) || 1) };
    }
    this.nav = nav;
    return nav;
  }
  record() {
    const interval = this.warp > 1000 ? this.warp / 1000 : 1;
    if (this.t - (this.recorder.lastT ?? -Infinity) < interval) return;
    const n = this.nav; if (!n) return;
    this.recorder.row(this.t, this.met, n.alt, n.vOrb, n.vSurf, n.el.apAlt, n.el.peAlt, n.throttle, n.mass, n.body);
  }
  /** A copy of the state to restart from. */
  snapshot() { return { t: this.t, r: [...this.r], v: [...this.v], craft: this.craft.snapshot(), landed: this.landed ? JSON.parse(JSON.stringify(this.landed)) : null, launchT: this.launchT, dvUsed: this.dvUsed }; }
  restore(s) {
    this.reset(s.t); this.r = [...s.r]; this.v = [...s.v];
    this.craft = new Craft(s.craft); this.craft.q = [...s.craft.q];
    this.landed = s.landed ? JSON.parse(JSON.stringify(s.landed)) : null; this.launchT = s.launchT; this.dvUsed = s.dvUsed;
    this.computeNav();
  }
}

export { VEHICLE, vCirc };
