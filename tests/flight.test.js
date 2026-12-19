// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../vendor/astronomy.min.js';
import { json2satrec, propagate, gstime, eciToEcf } from '../vendor/satellite.min.js';
import { unpack } from '../js/sats-format.js';
import { G0, EARTH, MOON, atmosphere, dragForce, gravity, rk4, coastStep, energy, dominantBody, contact, World, norm, sub } from '../js/flight/physics.js';
import { VEHICLE, RCS, BUDGET, BUDGET_TOTAL, rocketDv, stageDv, totalDv, ispAt, Craft } from '../js/flight/craft.js';
import { elements, temeToEqj, idealCircularise, hohmann, idealLanding, idealTransfer, targetCandidates, pickTarget } from '../js/flight/orbit.js';
import { MISSIONS, MISSION_BY_ID, MissionRun, score, Session, Recorder } from '../js/flight/missions.js';
import { keyControls, keyAction, padControls, padActive, padEdges, emptyPad, readPad, stickDead, triggerDead, combine, DEAD, KEY_LEVEL } from '../js/flight/input.js';
import { Flight, WARPS } from '../js/flight/flight.js';

const rel = (a, b) => Math.abs(a - b) / Math.abs(b);

test('rocket equation and delta-v per stage', () => {
  assert.ok(Math.abs(rocketDv(300, 2, 1) - 300 * G0 * Math.LN2) < 1e-9);
  const d = stageDv(VEHICLE);
  // hand check of the Lander: it carries only the RCS reserve above it
  const lander = VEHICLE[2], m0 = lander.dry + lander.prop + RCS.prop, m1 = lander.dry + RCS.prop;
  assert.ok(Math.abs(d[2].dv - lander.ispVac * G0 * Math.log(m0 / m1)) < 1e-6);
  // Stage 1 carries Stage 2 and the Lander, full
  const above = VEHICLE[1].dry + VEHICLE[1].prop + lander.dry + lander.prop + RCS.prop;
  assert.ok(Math.abs(d[0].m0 - (above + VEHICLE[0].dry + VEHICLE[0].prop)) < 1e-9);
  assert.equal(ispAt(VEHICLE[0], 101325), VEHICLE[0].ispSL); assert.equal(ispAt(VEHICLE[0], 0), VEHICLE[0].ispVac);
  assert.ok(Math.abs(ispAt(VEHICLE[0], 101325 / 2) - (VEHICLE[0].ispSL + VEHICLE[0].ispVac) / 2) < 1e-9);
  // liftoff thrust-to-weight above 1.2
  const sl = VEHICLE[0].thrustVac * (VEHICLE[0].ispSL / VEHICLE[0].ispVac), m = d[0].m0;
  assert.ok(sl / (m * G0) > 1.2, `TWR ${sl / (m * G0)}`);
});

test('total delta-v covers orbit, transfer, capture and landing with a modest margin', () => {
  const total = totalDv(VEHICLE);
  assert.ok(total > BUDGET_TOTAL * 1.03, `total ${total} vs ${BUDGET_TOTAL}`);
  assert.ok(total < BUDGET_TOTAL * 1.15, `margin too large: ${total}`);
  // and the Lander alone can capture and land
  assert.ok(stageDv(VEHICLE)[2].dv > BUDGET.capture + BUDGET.landing);
});

test('two-body coast conserves energy to 1e-6 over several orbits', () => {
  const rp = 6778e3, ra = 12000e3, a = (rp + ra) / 2, sp = Math.sqrt(EARTH.mu * (2 / rp - 1 / a));
  const r = [rp, 0, 0], v = [0, sp * 0.8, sp * 0.6], env = {}, f = (t, rr, vv, o) => gravity(o, rr, env, 'nbody', false);
  const e0 = energy(r, v, EARTH.mu), T = elements(r, v, EARTH.mu).period;
  let t = 0;
  while (t < 5 * T) { const h = Math.min(coastStep(r, env, 0.004, 1e9), 5 * T - t); rk4(t, h, r, v, f); t += h; }
  assert.ok(rel(energy(r, v, EARTH.mu), e0) < 1e-6);
});

test('a circular orbit has e < 1e-6 and the period 2 pi sqrt(a^3 / mu)', () => {
  const r0 = EARTH.R + 400e3, el = elements([r0, 0, 0], [0, Math.sqrt(EARTH.mu / r0), 0], EARTH.mu, EARTH.R);
  assert.ok(el.e < 1e-6);
  assert.ok(rel(el.period, 2 * Math.PI * Math.sqrt(r0 ** 3 / EARTH.mu)) < 1e-9);
  assert.ok(Math.abs(el.peAlt - 400e3) < 1e-3);
  // and it stays round after a coast of one period with the integrator
  const r = [r0, 0, 0], v = [0, Math.sqrt(EARTH.mu / r0), 0], env = {}, f = (t, rr, vv, o) => gravity(o, rr, env, 'nbody', false);
  let t = 0; while (t < el.period) { const h = Math.min(coastStep(r, env, 0.004, 1e9), el.period - t); rk4(t, h, r, v, f); t += h; }
  assert.ok(elements(r, v, EARTH.mu).e < 1e-6);
  assert.ok(norm(sub(r, [r0, 0, 0])) < 1);
});

test('the 1976 atmosphere: table densities and no drag above 600 km', () => {
  for (const [km, rho] of [[0, 1.2250], [11, 0.36391], [20, 0.088035], [50, 1.0269e-3], [86, 6.958e-6], [300, 1.916e-11]]) {
    assert.ok(rel(atmosphere(km * 1000).rho, rho) < 0.01, `${km} km: ${atmosphere(km * 1000).rho}`);
  }
  assert.equal(atmosphere(600.1e3).rho, 0); assert.equal(atmosphere(800e3).rho, 0);
  assert.equal(dragForce(atmosphere(650e3).rho, 7500, 16), 0);
  assert.ok(Math.abs(atmosphere(0).p - 101325) < 1e-6);
});

test('patched conics pick the Moon inside its sphere of influence and the Earth outside', () => {
  const rm = [384400e3, 0, 0], rs = [-1.496e11, 0, 0];
  assert.equal(dominantBody([384400e3 - 50000e3, 0, 0], rm), 'Moon');
  assert.equal(dominantBody([384400e3 - 80000e3, 0, 0], rm), 'Earth');
  assert.equal(dominantBody([7000e3, 0, 0], rm), 'Earth');
  assert.equal(dominantBody([0, 2e9, 0], rm), 'Sun');
  assert.ok(MOON.soi > 60000e3 && MOON.soi < 70000e3);
  // inside: the acceleration relative to the Moon is the Moon's alone
  const r = [384400e3 - 10000e3, 0, 0], o = [0, 0, 0];
  gravity(o, r, { rm, rs, pole: [0, 0, 1] }, 'patched');
  const am = -(EARTH.mu + MOON.mu) / 384400e3 ** 2, relA = o[0] - am;
  assert.ok(rel(relA, MOON.mu / 10000e3 ** 2) < 1e-9);
  // outside: the Earth's point mass alone
  const r2 = [7000e3, 0, 0]; gravity(o, r2, { rm, rs, pole: [0, 0, 1] }, 'patched');
  assert.ok(rel(o[0], -EARTH.mu / 7000e3 ** 2) < 1e-12 && o[1] === 0);
});

test('TEME to EQJ for a satellite agrees with a direct check through the Earth-fixed frame', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/sats-starlink.json', import.meta.url)));
  const rec = json2satrec(unpack(fx.groups.starlink.rows[0])), date = new Date('2026-12-19T06:00:00Z');
  const p = propagate(rec, date).position, teme = [p.x * 1000, p.y * 1000, p.z * 1000];
  const eqj = temeToEqj(A, gstime, date, teme);
  // direct: TEME -> Earth-fixed with satellite.js, then the Earth's spin (apparent sidereal time) and J2000 with Astronomy Engine
  const f = eciToEcf(p, gstime(date)), t = A.MakeTime(date), th = (A.SiderealTime(t) * 15 * Math.PI) / 180;
  const eqd = { x: Math.cos(th) * f.x - Math.sin(th) * f.y, y: Math.sin(th) * f.x + Math.cos(th) * f.y, z: f.z, t };
  const j = A.RotateVector(A.Rotation_EQD_EQJ(t), new A.Vector(eqd.x, eqd.y, eqd.z, t));
  const err = Math.hypot(j.x * 1000 - eqj[0], j.y * 1000 - eqj[1], j.z * 1000 - eqj[2]);
  assert.ok(err < 1, `${err} m`);
  // the rotation is mostly precession since J2000: about 0.36 degrees by 2026
  const ang = (Math.acos((teme[0] * eqj[0] + teme[1] * eqj[1] + teme[2] * eqj[2]) / (norm(teme) * norm(eqj))) * 180) / Math.PI;
  assert.ok(ang > 0.2 && ang < 0.5, `angle ${ang}`);
  // the leftover mismatch between the sidereal models (IAU 1982 mean vs Astronomy Engine apparent less nutation) is far under 100 m
  const eqeq = th - gstime(date); assert.ok(Math.abs(eqeq) * norm(teme) < 100 * 30, 'equation of the equinoxes stays near 1 second of time');
});

test('touchdown and crash rules', () => {
  assert.equal(contact({ tiltDeg: 5, vVert: -2, vHor: 1, legs: true }), 'landed');
  assert.equal(contact({ tiltDeg: 12, vVert: -2, vHor: 1, legs: true }), 'crashed');
  assert.equal(contact({ tiltDeg: 5, vVert: -3.5, vHor: 1, legs: true }), 'crashed');
  assert.equal(contact({ tiltDeg: 5, vVert: -2, vHor: 2.5, legs: true }), 'crashed');
  assert.equal(contact({ tiltDeg: 5, vVert: -1, vHor: 0.5, legs: false }), 'crashed');
  assert.equal(contact({ tiltDeg: 40, vVert: -8, vHor: 3, legs: false, water: true }), 'splashed');
  assert.equal(contact({ tiltDeg: 40, vVert: -80, vHor: 3, legs: false, water: true }), 'crashed');
});

const navBase = (o = {}) => ({ t: 1000, met: 500, body: 'Earth', surfaceBody: 'Earth', status: 'flying', alt: 200e3, dvUsed: 9000, inMoonSoi: false, moonClosest: Infinity, stages: [{}, {}], target: null, touch: null, el: { e: 0.02, peAlt: 150e3, apAlt: 420e3, nu: 1 }, ...o });

test('each mission has a success test and a score', () => {
  const ok = {
    orbit: navBase(),
    circ: navBase({ el: { e: 0.004, peAlt: 300e3, apAlt: 350e3 } }),
    rendezvous: navBase({ target: { dist: 900, relSpeed: 4 } }),
    flyby: navBase({ body: 'Moon', inMoonSoi: true, moonClosest: 3000e3, el: { e: 1.4, peAlt: 3000e3, apAlt: Infinity, nu: 0.3 } }),
    land: navBase({ body: 'Moon', surfaceBody: 'Moon', status: 'landed', stages: [{}], touch: { result: 'landed', vVert: -1.2, vHor: 0.4, tiltDeg: 3 } }),
  };
  const bad = {
    orbit: navBase({ el: { e: 0.3, peAlt: 90e3, apAlt: 300e3 } }),
    circ: navBase({ el: { e: 0.02, peAlt: 300e3, apAlt: 560e3 } }),
    rendezvous: navBase({ target: { dist: 900, relSpeed: 14 } }),
    flyby: navBase({ body: 'Moon', inMoonSoi: true, moonClosest: 12000e3, el: { e: 1.4, peAlt: 12000e3, nu: 0.3 } }),
    land: navBase({ body: 'Moon', surfaceBody: 'Moon', status: 'crashed', touch: { result: 'crashed', vVert: -6, vHor: 0, tiltDeg: 0 } }),
  };
  for (const m of MISSIONS) {
    assert.equal(m.success(ok[m.id]), true, `${m.id} success`);
    assert.equal(m.success(bad[m.id]), false, `${m.id} not yet`);
    const s = score(m, { ideal: 1000, used: 1250, elapsed: m.tRef * 2, nav: ok[m.id] });
    assert.equal(s.fuel, 320); assert.equal(s.time, 100);
    assert.ok(s.accuracy > 0 && s.accuracy <= 400 && s.total === s.fuel + s.accuracy + s.time);
  }
  // a run ticks objectives and stops at success
  const run = new MissionRun(MISSION_BY_ID.circ, { startT: 0, startDv: 8800, ideal: 100 });
  assert.equal(run.update(navBase({ el: { e: 0.02, peAlt: 210e3, apAlt: 500e3 } })), null);
  assert.deepEqual(run.done, [true, true, false]);
  assert.equal(run.update(ok.circ), 'success');
  assert.ok(run.result.ok && run.result.used === 200);
  const crash = new MissionRun(MISSION_BY_ID.land, { startT: 0, startDv: 0, ideal: 1700 });
  assert.equal(crash.update(bad.land), 'failed');
  // ideal costs
  assert.ok(Math.abs(hohmann(EARTH.mu, 6678e3, 6678e3)) < 1e-9);
  assert.ok(Math.abs(idealCircularise(EARTH.mu, EARTH.R + 200e3, EARTH.R + 400e3, EARTH.R + 200e3, EARTH.R + 600e3) - 57) < 3);
  assert.ok(Math.abs(idealLanding(MOON.mu, MOON.R, MOON.R + 100e3, MOON.R + 100e3) - 1726) < 5);
  assert.ok(Math.abs(idealTransfer(EARTH.R + 250e3) - 3130) < 40);
  // session: best total kept in storage
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const ses = new Session(storage); ses.add('orbit', run.result); assert.equal(ses.best, run.result.score.total);
});

test('the flight recorder writes CSV with sources at the top', () => {
  const r = new Recorder(); r.event(0, 'Lift-off'); r.row(0, 0, 10, 400, 5, 0, -6e6, 1, 5e5, 'Earth');
  const csv = r.csv(Date.parse('2026-12-19T12:00:00Z')).split('\n');
  assert.ok(csv[0].startsWith('# ')); assert.ok(csv.some((l) => l.includes('US Standard Atmosphere 1976')));
  const head = csv.findIndex((l) => l.startsWith('utc,')); assert.ok(csv[head + 1].endsWith('"Lift-off"'));
});

test('input: Rushdun keys and pad controls map to the flight actions', () => {
  const k = (...keys) => keyControls(new Set(keys));
  assert.equal(k('w').throttleRate, KEY_LEVEL.up); assert.equal(k('arrowup').throttleRate, KEY_LEVEL.up);
  assert.equal(k('s').throttleRate, -KEY_LEVEL.down); assert.equal(k('arrowdown').throttleRate, -KEY_LEVEL.down);
  assert.equal(k('a').yaw, -KEY_LEVEL.turn); assert.equal(k('arrowleft').yaw, -KEY_LEVEL.turn);
  assert.equal(k('d').yaw, KEY_LEVEL.turn); assert.equal(k('arrowright').yaw, KEY_LEVEL.turn);
  assert.ok(k('i').pitch < 0 && k('k').pitch > 0); assert.ok(k('q').roll < 0 && k('e').roll > 0);
  assert.equal(keyAction('4'), 'hold:4');
  for (const [key, act] of [[' ', 'stage'], ['z', 'full'], ['x', 'cut'], ['r', 'rcs'], ['t', 'hold'], ['m', 'map'], [',', 'warpDown'], ['.', 'warpUp'], ['p', 'pause'], ['Escape', 'pause']]) assert.equal(keyAction(key), act, key);
  const rcs = keyControls(new Set(['w', 'd', 'q']), true);
  assert.deepEqual([rcs.fore, rcs.right, rcs.up, rcs.throttleRate], [1, 1, 1, 0]);
  assert.equal(keyControls(new Set(['s', 'a', 'e']), true).fore, -1);
  // pad: dead zones, idle pad ignored, triggers and sticks
  assert.deepEqual(stickDead(0.05, 0.05), [0, 0]); assert.equal(triggerDead(DEAD.trigger), 0);
  assert.equal(padControls(emptyPad()), null); assert.equal(padActive({ ...emptyPad(), lx: 0.04 }), false);
  const p = padControls({ ...emptyPad(), rt: 0.8, lt: 0.2, lx: -0.5, ly: 0.3, rx: 0.4 });
  assert.ok(Math.abs(p.throttleRate - 0.6) < 1e-12); assert.equal(p.yaw, -0.5); assert.equal(p.pitch, 0.3); assert.equal(p.roll, 0.4);
  const edges = padEdges(emptyPad(), { ...emptyPad(), b: true, a: true, y: true, x: true, lb: true, rb: true, start: true });
  assert.deepEqual(edges.sort(), ['hold', 'map', 'pause', 'rcs', 'stage', 'warpDown', 'warpUp']);
  assert.deepEqual(padEdges({ ...emptyPad(), b: true }, { ...emptyPad(), b: true }), []);
  // a standard-mapping Gamepad: RT and LT buttons, sticks with the radial dead zone
  const gp = { mapping: 'standard', axes: [0.5, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 1, value: i === 7 ? 1 : 0 })) };
  const s = readPad(gp); assert.equal(s.rt, 1); assert.equal(s.b, true); assert.ok(Math.abs(s.lx - (0.5 - 0.08) / 0.92) < 1e-12);
  // the keys stay in charge while the pad is idle
  assert.equal(combine(k('w'), padControls(emptyPad()), null).throttleRate, KEY_LEVEL.up);
});

test('a flight lifts off from the pad with the Earth turning under it, and warp is refused in the air', () => {
  const fl = new Flight({ A, epochMs: Date.parse('2026-12-19T12:00:00Z') });
  const n0 = fl.computeNav();
  assert.ok(Math.abs(n0.alt) < 1 && n0.vSurf < 0.01 && n0.vOrb > 350 && n0.vOrb < 450); // 408 m/s at Cape Canaveral
  assert.equal(fl.setWarp(WARPS.indexOf(10)), false);
  fl.setThrottle(1);
  for (let i = 0; i < 600; i++) fl.update(1 / 60);
  const n = fl.nav;
  assert.equal(fl.status, 'flying'); assert.ok(n.alt > 120 && n.alt < 2000, `alt ${n.alt}`); assert.ok(n.vVert > 20);
  assert.ok(fl.events.some((e) => e.text === 'Lift-off'));
  assert.ok(n.q > 0 && fl.recorder.rows.length >= 9);
  // a moving craft turned off at high speed falls back and crashes
  const fl2 = new Flight({ A, epochMs: Date.parse('2026-12-19T12:00:00Z') });
  fl2.place([EARTH.R + 1000, 0, 0], [-200, 0, 0], new Craft({ stage: 2 }));
  for (let i = 0; i < 1200 && fl2.status === 'flying'; i++) fl2.update(1 / 60);
  assert.equal(fl2.status, 'crashed');
});

test('a gentle descent lands on the Moon and a hard one crashes', () => {
  for (const soft of [true, false]) {
    const fl = new Flight({ A, epochMs: Date.parse('2026-12-19T21:00:00Z') }), w = fl.world; w.at(0);
    const up = [-w.rm[0] / norm(w.rm), -w.rm[1] / norm(w.rm), -w.rm[2] / norm(w.rm)], spin = w.moonSpin(0), rel = up.map((x) => x * (MOON.R + 1500));
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], vs = cr(spin, rel);
    fl.place(rel.map((x, i) => x + w.rm[i]), vs.map((x, i) => x + w.vm[i]), new Craft({ stage: 2, props: [1500] }), up, cr(spin, up));
    for (let k = 0; k < 60 * 400 && fl.status === 'flying'; k++) {
      const n = fl.nav || fl.computeNav(), g = MOON.mu / norm(n.rel.r) ** 2, amax = 30000 / fl.craft.mass, target = soft ? -Math.max(1, Math.min(30, n.alt / 12)) : -8;
      fl.setThrottle(Math.max(0, Math.min(1, (g + (target - n.vVert) * 1.5) / amax))); fl.update(1 / 60);
    }
    assert.equal(fl.status, soft ? 'landed' : 'crashed');
    if (soft) { const m = MISSION_BY_ID.land; assert.equal(m.success(fl.computeNav()), true); fl.update(1); assert.ok(Math.abs(fl.nav.alt) < 0.01); }
  }
});

test('the Moon ephemeris interpolation agrees with Astronomy Engine', () => {
  const w = new World(A, Date.parse('2026-12-19T12:00:00Z')), t = 5000.5;
  w.at(t); const m = A.GeoMoon(A.MakeTime(new Date(w.epochMs + t * 1000))), au = 149597870700;
  assert.ok(Math.hypot(w.rm[0] - m.x * au, w.rm[1] - m.y * au, w.rm[2] - m.z * au) < 5);
});

test('rendezvous target: a Starlink satellite is preferred and picked by plane', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/sats-starlink.json', import.meta.url)));
  const recs = fx.groups.starlink.rows.slice(0, 50).map((row) => { const o = unpack(row); return { s: json2satrec(o), name: o.OBJECT_NAME, id: o.NORAD_CAT_ID, mm: o.MEAN_MOTION, epoch: o.EPOCH }; });
  const cands = targetCandidates([{ key: 'gps', recs: [] }, { key: 'starlink', recs }], Date.parse('2026-12-19T12:00:00Z'));
  assert.equal(cands.group, 'starlink');
  assert.ok(pickTarget(cands));
});
