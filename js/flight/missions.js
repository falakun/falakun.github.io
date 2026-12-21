// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// The game: five missions with briefs, objectives, success tests and scores; the session summary; and the
// flight recorder with its CSV. No DOM.
import { EARTH, MOON } from './physics.js';
import { BUDGET } from './craft.js';

export const SOURCES = [
  'Sun and Moon positions: Astronomy Engine (MIT licence).',
  'Satellite: CelesTrak orbital elements, propagated with SGP4 by satellite.js (MIT licence); TEME turned into J2000 through the true equator of date.',
  'Air: US Standard Atmosphere 1976 (layers to 86 km, the table densities joined exponentially above, none above 600 km).',
  'Earth shape: WGS84 ellipsoid (a = 6,378,137 m, f = 1/298.257223563). Earth J2 = 1.0826359e-3 (IERS Conventions 2010).',
  'Moon radius: 1,737.4 km (IAU mean radius).',
];

const km = (m) => m / 1000;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const fmtKm = (m) => `${Math.round(km(m)).toLocaleString('en')} km`;

/**
 * Missions. Each: id, title, brief (plain English), idealText (how the ideal delta-v is set), ideal(ctx) in m/s
 * from the state at the mission's start, tRef (s) for a full time score, objectives [{ text, test(n) }],
 * success(n), accuracy(n) in 0..1. n is the flight's navigation snapshot (see Flight.computeNav).
 */
export const MISSIONS = [
  {
    id: 'orbit', title: 'Reach orbit',
    brief: 'Full throttle (Z) to lift off. At about 60 m/s, pitch about 12° toward your heading (hold I), then hold surface prograde (4) and let gravity turn you. Stage (Space) when Stage 1 runs dry, hold prograde (2), and burn until apoapsis is near 200 km; coast to it and burn again until periapsis is above 140 km.',
    idealText: `${BUDGET.orbit.toLocaleString('en')} m/s: orbital speed plus typical gravity and air losses, less the push the Earth's spin gives at your site.`,
    ideal: (c) => BUDGET.orbit - EARTH.omega * EARTH.R * Math.cos(c.lat) * Math.max(0, Math.sin(c.heading)),
    tRef: 540,
    objectives: [
      { text: 'Lift off', test: (n) => n.met > 0 },
      { text: 'Climb above 100 km', test: (n) => n.alt > 100e3 },
      { text: 'Periapsis above 140 km', test: (n) => n.body === 'Earth' && n.el.e < 1 && n.el.peAlt > 140e3 },
    ],
    success: (n) => n.status === 'flying' && n.body === 'Earth' && n.el.e < 1 && n.el.peAlt > 140e3,
    accuracy: (n) => clamp01(1 - n.el.e / 0.05),
  },
  {
    id: 'circ', title: 'Circularise',
    brief: 'Make the orbit round: eccentricity under 0.01 with the whole orbit between 200 and 600 km. Burn prograde at apoapsis to lift the low side.',
    idealText: 'The cheapest burns from your starting orbit to one that meets the goal (lift periapsis at apoapsis, or move apoapsis into the band first).',
    ideal: (c) => c.idealCirc,
    tRef: 3000,
    objectives: [
      { text: 'Periapsis above 200 km', test: (n) => n.body === 'Earth' && n.el.peAlt >= 200e3 },
      { text: 'Apoapsis under 600 km', test: (n) => n.body === 'Earth' && n.el.e < 1 && n.el.apAlt <= 600e3 },
      { text: 'Eccentricity under 0.01', test: (n) => n.body === 'Earth' && n.el.e < 0.01 },
    ],
    success: (n) => n.status === 'flying' && n.body === 'Earth' && n.el.e < 0.01 && n.el.peAlt >= 200e3 && n.el.apAlt <= 600e3,
    accuracy: (n) => clamp01(1 - n.el.e / 0.01),
  },
  {
    id: 'rendezvous', title: 'Rendezvous with a satellite',
    brief: 'Meet a real satellite in its live orbit: come within 2 km of it, moving less than 10 m/s relative to it. Drop slightly lower to catch up, rise to meet it, then use the target holds and RCS (R) to match speed.',
    idealText: 'A two-burn transfer between round orbits at your height and the target\'s, plus the plane change between them.',
    ideal: (c) => c.idealRdv,
    tRef: 14400,
    objectives: [
      { text: 'Within 50 km of the target', test: (n) => !!n.target && n.target.dist < 50e3 },
      { text: 'Within 2 km', test: (n) => !!n.target && n.target.dist < 2000 },
      { text: 'Relative speed under 10 m/s within 2 km', test: (n) => !!n.target && n.target.dist < 2000 && n.target.relSpeed < 10 },
    ],
    success: (n) => n.status === 'flying' && !!n.target && n.target.dist < 2000 && n.target.relSpeed < 10,
    accuracy: (n) => (n.target ? 0.5 * clamp01(1 - n.target.dist / 2000) + 0.5 * clamp01(1 - n.target.relSpeed / 10) : 0),
  },
  {
    id: 'flyby', title: 'Moon flyby',
    brief: 'Burn prograde from Earth orbit until the forecast meets the Moon, then coast (time warp helps). Enter the Moon\'s sphere of influence and pass within 10,000 km of its surface.',
    idealText: 'A single prograde burn from your orbit that lifts apoapsis to the Moon\'s distance.',
    ideal: (c) => c.idealTli,
    tRef: 3.5 * 86400,
    objectives: [
      { text: 'Apoapsis beyond 300,000 km', test: (n, m) => m.seenHighAp || (n.body === 'Earth' && (n.el.e >= 1 || n.el.apAlt > 300e6)) },
      { text: "Enter the Moon's sphere of influence", test: (n, m) => m.seenSoi || n.inMoonSoi },
      { text: 'Pass within 10,000 km of the Moon', test: (n) => n.moonClosest < 10000e3 },
    ],
    success: (n) => n.status === 'flying' && n.inMoonSoi && n.moonClosest < 10000e3 && n.moonClosest > 0 && n.body === 'Moon' && n.el.nu < Math.PI && n.el.nu > 0.02,
    accuracy: (n) => clamp01(1 - n.moonClosest / 10000e3),
  },
  {
    id: 'land', title: 'Land on the Moon',
    brief: 'Bring the Lander down softly: upright within 10°, under 3 m/s down and 2 m/s across. Burn retrograde (3) to lower periapsis to about 15 km, coast down, then hold surface retrograde (5) and brake; near the ground, ease the throttle to keep the descent slow.',
    idealText: 'From your orbit at the start: lower periapsis to the surface at apoapsis, then stop there (no gravity loss).',
    ideal: (c) => c.idealLand,
    tRef: 2400,
    objectives: [
      { text: 'Lander alone (Stage 2 dropped)', test: (n) => n.stages.length === 1 },
      { text: 'Below 10 km over the Moon', test: (n) => n.surfaceBody === 'Moon' && n.alt < 10e3 },
      { text: 'Safe touchdown', test: (n) => n.status === 'landed' && n.surfaceBody === 'Moon' },
    ],
    success: (n) => n.status === 'landed' && n.surfaceBody === 'Moon' && !!n.touch && n.touch.result === 'landed',
    accuracy: (n) => (n.touch ? clamp01(1 - 0.5 * Math.abs(n.touch.vVert) / 3 - 0.25 * n.touch.vHor / 2 - 0.25 * n.touch.tiltDeg / 10) : 0),
  },
];
export const MISSION_BY_ID = Object.fromEntries(MISSIONS.map((m) => [m.id, m]));

/** Score out of 1,000: fuel efficiency 400 (ideal over used), accuracy 400, time 200 (reference over taken). */
export function score(mission, { ideal, used, elapsed, nav }) {
  const fuel = Math.round(400 * clamp01(used > 0 ? ideal / used : 1));
  const accuracy = Math.round(400 * clamp01(mission.accuracy(nav)));
  const time = Math.round(200 * clamp01(elapsed > 0 ? mission.tRef / elapsed : 1));
  return { fuel, accuracy, time, total: fuel + accuracy + time };
}

/** Tracks one mission run: ticks objectives and decides success or failure. */
export class MissionRun {
  constructor(mission, { startT, startDv, ideal }) {
    this.mission = mission; this.startT = startT; this.startDv = startDv; this.ideal = ideal;
    this.done = mission.objectives.map(() => false); this.result = null; this.memo = {};
  }
  /** Updates from a navigation snapshot. Returns 'success', 'failed' or null. */
  update(n) {
    if (this.result) return null;
    const m = this.memo;
    if (n.body === 'Earth' && (n.el.e >= 1 || n.el.apAlt > 300e6)) m.seenHighAp = true;
    if (n.inMoonSoi) m.seenSoi = true;
    this.mission.objectives.forEach((o, i) => { if (!this.done[i] && o.test(n, m)) this.done[i] = true; });
    if (n.status === 'crashed' || n.status === 'splashed') {
      this.result = { ok: false, why: n.status === 'crashed' ? 'The craft crashed.' : 'The craft came down in the sea.', ...this.figures(n), score: { fuel: 0, accuracy: 0, time: 0, total: 0 } };
      return 'failed';
    }
    if (this.mission.success(n)) {
      this.done = this.done.map(() => true);
      const f = this.figures(n);
      this.result = { ok: true, ...f, score: score(this.mission, { ideal: this.ideal, used: f.used, elapsed: f.elapsed, nav: n }) };
      return 'success';
    }
    return null;
  }
  figures(n) { return { used: n.dvUsed - this.startDv, elapsed: n.t - this.startT, ideal: this.ideal }; }
}

/** Session summary: results per mission and a best total kept in storage (localStorage in the page). */
export const BEST_KEY = 'falakun.flight.best';
export class Session {
  constructor(storage = null) { this.storage = storage; this.results = {}; }
  add(id, result) {
    const prev = this.results[id];
    if (!prev || (result.ok && (!prev.ok || result.score.total > prev.score.total))) this.results[id] = result;
    return this.saveBest();
  }
  get total() { return Object.values(this.results).reduce((s, r) => s + (r.ok ? r.score.total : 0), 0); }
  get best() { try { return Number(this.storage?.getItem(BEST_KEY)) || 0; } catch { return 0; } }
  saveBest() { const t = this.total; if (t > this.best) { try { this.storage?.setItem(BEST_KEY, String(t)); } catch { /* private mode */ } } return this.best; }
}

/** Flight recorder: one row per simulated second (thinned above 1,000x warp), events alongside. */
export class Recorder {
  constructor() { this.rows = []; this.events = []; this.lastT = null; this.pendingEvents = []; }
  event(t, text) { this.events.push([t, text]); this.pendingEvents.push(text); }
  row(t, met, alt, vOrb, vSurf, ap, pe, thr, mass, body) {
    this.rows.push([t, met, alt, vOrb, vSurf, ap, pe, thr, mass, body, this.pendingEvents.splice(0).join('; ')]);
    this.lastT = t;
    if (this.rows.length > 400000) this.rows.splice(0, 100000);
  }
  csv(epochMs) {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`, n = (x, d) => (Number.isFinite(x) ? x.toFixed(d) : '');
    const head = ['# Falakun flight recorder', '# Cite as: Abdul, Hashim. (2026). Falakun: An interactive world-and-beyond simulator [Computer software]. https://falakun.github.io/', '# Copyright (c) 2026 Hashim Abdul. All rights reserved.', `# Start (UTC): ${new Date(epochMs).toISOString()}`, '# Sources:', ...SOURCES.map((s) => `#   ${s}`),
      '# Frame: geocentric J2000 equatorial. Altitude over the WGS84 ellipsoid (Earth) or the 1,737.4 km sphere (Moon).',
      '# One row per simulated second; above 1,000x time warp, one row per (warp / 1,000) seconds.',
      'utc,met_s,body,altitude_m,orbital_speed_m_s,surface_speed_m_s,apoapsis_m,periapsis_m,throttle,mass_kg,events'];
    const lines = this.rows.map((r) => [new Date(epochMs + r[0] * 1000).toISOString(), n(r[1], 1), r[9], n(r[2], 1), n(r[3], 2), n(r[4], 2), n(r[5], 0), n(r[6], 0), n(r[7], 3), n(r[8], 1), r[10] ? q(r[10]) : ''].join(','));
    return head.concat(lines).join('\n') + '\n';
  }
}

/** Plain text for a result line. */
export const resultText = (r) => (r.ok ? `${r.score.total} points` : 'Not completed');
export { fmtKm, MOON };
