// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// One live view: space (from the Earth out to the Milky Way) and the sky from a place on Earth,
// on a shared clock, with satellites, Earth care indicators and data packs.
import * as A from '../vendor/astronomy.min.js';
import { json2satrec, propagate, gstime, eciToEcf, ecfToLookAngles } from '../vendor/satellite.min.js';
import { unpack } from './sats-format.js';
import { EARTH_KM, lonLatToVec, viewOf, project, hidden, stamp } from './globe.js';
import { Clock, RATES, RATE_LABEL, yearOf, rot, sample, careBand, fixedToEcliptic } from './sim.js';
import { BODIES, PLANETS, RADIUS_KM, PERIOD_DAYS, GALACTIC_CENTRE, galToEq, SOURCES } from './facts.js';
import { loadPacks, indexRecords } from './packs.js';
import * as DATA from './data.js';
import { supportHtml, watchSupport } from './support.js';
import { OBSERVER_BODIES, localFrame, horizonRotation, azAlt, directionTo, reflectedLight, NOT_MODELLED } from './bodies.js';
import { ATMOSPHERES, skyRadiance, tone } from './atmo.js';
import { earthDay, moonFacts, moonlightOnEarth, bodyDay, toCsv, toIcs } from './light.js';
import { Weather, WEATHER_LAYERS, weatherColour, colourOutlook, bilinear } from './weather.js';
import { SHAPES, geoidGrid, reliefGrid, sampleGrid, surfaceRadius, hypsoColour, geoidColour, slope, lightsGrid, sampleCells } from './shape.js';
import { TIER_SETTINGS, PRESETS, PRESET_LABEL, tierFromHints, deviceHints, pixelRatioFor, Governor, readPreset, writePreset } from './quality.js';
import { bvBin, bvToLinear, saturate, toneByte } from './hdr.js';
import { StarSprites, softGlow, glowSprite, hexLinear, drawSun, drawSphere, drawRings, Bloom } from './sprites.js';
import { bakeGalaxy } from './galaxy.js';
import { ADSB, USGS, LiveFeed, dayCounter, adsbUrl, parseAdsb, parseQuakes, ALT_BANDS, altBand, deadReckon, travel, distanceKm, altText, speedText, nmKm, quakeRadius, quakeColour, planeOutline, CATEGORY } from './live.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'), ctx = canvas.getContext('2d'), hud = $('hud'), hctx = hud.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const AU_KM = 149597870.7, LY_AU = 63241.077, R_EARTH_AU = EARTH_KM / AU_KM, D2R = Math.PI / 180;
const CARE = { green: '#3ccf8e', band: '#f2c46d', red: '#ff5a4f' };
const SAT_GROUPS = { stations: '#f2f2f5', gps: '#f2c46d', glonass: '#ff7a6b', galileo: '#6fb6ff', beidou: '#b991ff', starlink: '#cfe3f2' };
const SAT_GROUP_NAME = { stations: 'Stations and telescopes', starlink: 'Starlink' };
/** Named spacecraft in the stations group: the name shown, a short label, and the 3D model in assets/models/. */
const CRAFT = { 25544: ['International Space Station', 'ISS', 'iss'], 48274: ['Tiangong space station', 'Tiangong', null], 20580: ['Hubble Space Telescope', 'Hubble', 'hubble'] };
/** A generic model for the other groups; each is marked as an illustration on the card. */
const GROUP_MODEL = { gps: 'navsat', glonass: 'navsat', galileo: 'navsat', beidou: 'navsat', starlink: 'flatsat' };
const PLACES = {
  makkah: ['Makkah', 21.4225, 39.8262, 'Asia/Riyadh'], madinah: ['Madinah', 24.4672, 39.6111, 'Asia/Riyadh'], detroit: ['Detroit', 42.3314, -83.0458, 'America/Detroit'],
  hyderabad: ['Hyderabad', 17.385, 78.4867, 'Asia/Kolkata'], doha: ['Doha', 25.2854, 51.531, 'Asia/Qatar'],
};
const SAT_DAYS = 14; // satellites are drawn only this close to their orbital data
const STOPS = { earth: -3.5, moon: -2.25, planets: 1.55, stars: 6.1, galaxy: 9.45 };
/** Closest zoom: the Earth about 8.5 times the shorter half of the view, so the 250 nm aircraft area fills much of it. */
const MIN_LOGS = -5.3;
/** Aircraft are fetched and drawn once the Earth fills the shorter side of the view (its radius on screen reaches half that side). */
const AIR_LOGS = Math.log10(R_EARTH_AU);
const TL_MIN = 1850, TL_MAX = 2100;

const clock = new Clock();
const S = {
  mode: 'space',
  space: { yaw: 180.02, pitch: 29.81, logS: STOPS.galaxy }, // looking down on the galactic plane
  sky: { az: 180, alt: 30, fov: 100 },
  place: 'makkah', obs: null, obsBody: 'Earth', bodyLat: 0, bodyLon: 0,
  layers: { milkyway: true, stars: true, near: true, planets: true, moon: true, stations: true, gps: true, glonass: true, galileo: true, beidou: true, starlink: false, daylight: true, care: true, packStars: true, packRoutes: true, packEvents: true, 'clouds-total': true, precip: false, temp: false, wind: false, relief: false, geoid: false, aircraft: false, quakes: false },
  sats: new Map(), satEpoch: 0, satT: 0, land: [], stars: null, near: null, impact: null, scenario: 'SSP2-4.5',
  packs: { byObject: new Map(), starNames: new Map(), routes: [], events: [] }, packProblems: [], packCount: 0,
  picks: [], selected: null, dirty: true,
  wx: new Weather(), wxImg: document.createElement('canvas'),
  shape: { mode: 'true', geoid: null, relief: null, img: document.createElement('canvas') },
  terrain: { Moon: undefined, Mars: undefined }, // undefined: not asked for yet; null: loading or missing
  bg: document.createElement('canvas'), bgKey: '', shade: document.createElement('canvas'), shadeKey: '', glow: document.createElement('canvas'), glowKey: '', lights: null,
};
const P = [0, 0, 0], Q = [0, 0, 0];

// ---------- live data (js/live.js): fetched by the browser straight from the source while a layer is on ----------
const LIVE = {
  air: new LiveFeed({ parse: parseAdsb, every: ADSB.everyMs, perDay: ADSB.perDay, counter: dayCounter('falakun.adsb-requests'), onData: () => { LIVE.airAt = Date.now(); liveArrived('aircraft'); } }),
  quakes: new LiveFeed({ parse: parseQuakes, every: USGS.everyMs, minGap: 60_000, onData: () => liveArrived('quakes') }),
  airAt: 0, airWant: null, airCentre: null, quakeOn: false,
};
function liveArrived(k) { S.dirty = true; const b = $(`lc-${k}`); if (b) b.textContent = liveNote(k); }
/** The count or state shown beside a live layer in the Layers panel. */
function liveNote(k) {
  const f = k === 'aircraft' ? LIVE.air : LIVE.quakes;
  if (f.state === 'limit') return 'Paused for today';
  if (f.state === 'error' && !f.data) return 'Unavailable';
  return f.data ? f.data.list.length.toLocaleString('en') : '';
}

// ---------- graphics quality ----------
// The viewer picks Auto, High or Low. Auto starts from the device's hints and a governor follows
// the cost of each frame, stepping down when frames run slow and back up when there is headroom.
const hints = deviceHints();
const G = { preset: readPreset(), hinted: tierFromHints(hints), tier: null, gov: null, set: TIER_SETTINGS.medium };
const stars = new StarSprites(), bloom = new Bloom();
function setTier(t) {
  if (!TIER_SETTINGS[t]) return;
  const changed = t !== G.tier; G.tier = t; G.set = TIER_SETTINGS[t];
  if (changed) { resize(); requestGalaxy(); syncGraphics(); }
}
function setPreset(p) {
  G.preset = PRESETS.includes(p) ? p : 'auto'; writePreset(G.preset);
  G.gov = G.preset === 'auto' ? new Governor({ tier: G.hinted, ceiling: G.hinted === 'low' ? 'medium' : 'high' }) : null;
  setTier(G.preset === 'auto' ? G.hinted : G.preset); syncGraphics();
}
function syncGraphics() {
  const n = $('graphics-now'); if (n) n.textContent = G.preset === 'auto' ? `Drawing at ${G.tier} quality now.` : '';
}

// ---------- data ----------
/** Loads a PNG and returns its pixels. */
const getPixels = (u) => new Promise((ok, no) => {
  const img = new Image(); img.decoding = 'async';
  img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); ok({ rgba: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }); };
  img.onerror = () => no(new Error(u)); img.src = u;
});
const getJSON = async (u) => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };

async function loadAll() {
  await Promise.allSettled([
    getJSON('data/land.json').then((l) => {
      S.land = l.rings.map((r) => { const o = new Float32Array(r.length * 1.5); for (let k = 0, j = 0; k < r.length; k += 2, j += 3) o.set(lonLatToVec(r[k] / 10, r[k + 1] / 10), j); return o; });
      // Land rings turn clockwise in longitude and latitude; the few that turn the other way are lakes cut out of the land (the Caspian Sea).
      S.lakes = l.rings.map((r) => { let a = 0, lo = 999, hi = -999; const n = r.length / 2; for (let k = 0; k < n; k++) { const j = (k + 1) % n; a += r[2 * k] * r[2 * j + 1] - r[2 * j] * r[2 * k + 1]; lo = Math.min(lo, r[2 * k]); hi = Math.max(hi, r[2 * k]); } return hi - lo < 3000 && a > 0; });
    }),
    getJSON('data/stars.json').then((s) => {
      const n = s.rows.length, v = new Float32Array(n * 3), mag = new Float32Array(n), col = new Uint8Array(n);
      s.rows.forEach(([, ra, dec, m, bv], i) => { const c = Math.cos(dec * D2R); v[i * 3] = c * Math.cos(ra * D2R); v[i * 3 + 1] = c * Math.sin(ra * D2R); v[i * 3 + 2] = Math.sin(dec * D2R); mag[i] = m; col[i] = bvBin(bv); });
      S.stars = { rows: s.rows, v, mag, col, names: s.names };
    }),
    getJSON('data/near-stars.json').then((d) => {
      const n = d.rows.length, pos = new Float32Array(n * 3), am = new Float32Array(n), col = new Uint8Array(n);
      d.rows.forEach(([x, y, z, m, ci], i) => { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; am[i] = m; col[i] = bvBin(ci); });
      S.near = { rows: d.rows, pos, am, col };
    }),
    getJSON('data/impact.json').then((d) => { S.impact = d; renderCare(); }),
    getJSON('data/sats-nav.json').then(addSats),
    S.wx.load().catch(() => {}),
    DATA.configure(),
    getPixels('data/geoid.png').then(({ rgba, w, h }) => { S.shape.geoid = geoidGrid(rgba, w, h); }).catch(() => {}),
    getPixels('data/relief/earth.png').then(({ rgba, w, h }) => { S.shape.relief = reliefGrid(rgba, w, h); S.glowKey = ''; }).catch(() => {}),
    // City lights (NASA Black Marble), when the file has been fetched by tools/fetch-night-lights.py; skipped when it is missing.
    getPixels('data/night-lights.png').then(({ rgba, w, h }) => { S.lights = lightsGrid(rgba, w, h); S.glowKey = ''; }).catch(() => {}),
  ]);
  S.wx.onload = () => { S.dirty = true; };
  S.dirty = true;
  const idx = new URLSearchParams(location.search).get('packs') || 'packs/index.json';
  if (/^(https:\/\/[^\s]+|[\w./-]+)$/.test(idx)) {
    const { packs, problems } = await loadPacks(idx);
    S.packs = indexRecords(packs); S.packProblems = problems; S.packCount = packs.length;
    renderEvents(); S.dirty = true;
  }
  renderLayers(); renderCredits();
}
let starlinkLoading = null;
function loadStarlink() { starlinkLoading ||= getJSON('data/sats-starlink.json').then(addSats).catch(() => {}); return starlinkLoading; }

function addSats(file) {
  S.satFetched = file.fetched;
  for (const [key, g] of Object.entries(file.groups)) {
    const recs = [];
    for (const row of g.rows) { try { const o = unpack(row); recs.push({ s: json2satrec(o), name: o.OBJECT_NAME, id: o.NORAD_CAT_ID, mm: o.MEAN_MOTION, epoch: o.EPOCH }); } catch { /* skip */ } }
    S.sats.set(key, { key, name: g.name, recs, pos: new Float32Array(recs.length * 3), ok: new Uint8Array(recs.length) });
  }
  S.satEpoch = Date.parse(file.fetched); S.satT = 0; S.dirty = true;
  renderLayers(); renderCredits();
}


// ---------- per-frame astronomy ----------
const F = {};
function updateAstro(ms) {
  const date = new Date(ms), t = A.MakeTime(date);
  F.ms = ms; F.t = t; F.year = yearOf(ms);
  const toEcl = A.Rotation_EQJ_ECL(); F.toEcl = toEcl;
  F.helio = {}; for (const p of PLANETS) { const v = A.HelioVector(p, t); F.helio[p] = rot(toEcl.rot, v.x, v.y, v.z, [0, 0, 0]); }
  const mv = A.GeoMoon(t); F.moonGeo = rot(toEcl.rot, mv.x, mv.y, mv.z, [0, 0, 0]);
  // Earth-fixed -> ecliptic J2000: spin by GAST, then equator of date -> J2000 -> ecliptic.
  F.fixedToEcl = fixedToEcliptic(A, t);
  const e = F.helio.Earth, m = Math.hypot(...e); F.sunDir = [-e[0] / m, -e[1] / m, -e[2] / m];
  F.satOn = Math.abs(ms - S.satEpoch) < SAT_DAYS * 864e5;
  if (F.satOn && Math.abs(ms - S.satT) >= 1000) {
    S.satT = ms; const gm = gstime(date);
    for (const sg of S.sats.values()) {
      if (!S.layers[sg.key]) continue;
      for (let i = 0; i < sg.recs.length; i++) {
        const pv = propagate(sg.recs[i].s, date), p = pv && pv.position;
        if (!p || Number.isNaN(p.x)) { sg.ok[i] = 0; continue; }
        const f = eciToEcf(p, gm); sg.pos[i * 3] = f.x; sg.pos[i * 3 + 1] = f.y; sg.pos[i * 3 + 2] = f.z; sg.ok[i] = 1;
      }
    }
  }
  const [, lat, lon] = S.obs || PLACES[S.place];
  F.observer = new A.Observer(lat, lon, 0);
  F.onEarth = S.obsBody === 'Earth';
  if (S.mode === 'sky') {
    if (F.onEarth) F.toHor = A.Rotation_EQJ_HOR(t, F.observer);
    else { F.frame = localFrame(A, S.obsBody, t, S.bodyLat, S.bodyLon); F.toHor = horizonRotation(F.frame); }
    F.sunHor = horOf('Sun');
  }
}

function horOf(body, t = F.t) {
  if (!F.onEarth) return azAlt(t === F.t ? F.frame : localFrame(A, S.obsBody, t, S.bodyLat, S.bodyLon), directionTo(A, S.obsBody, body, t));
  const eq = A.Equator(body, t, F.observer, true, true);
  const h = A.Horizon(t, F.observer, eq.ra, eq.dec, 'normal');
  return { az: h.azimuth, alt: h.altitude };
}

// ---------- canvas helpers ----------
const size = () => ({ w: canvas.clientWidth, h: canvas.clientHeight });
let DPR = 1, HDPR = 1;
/** The scene draws at the tier's pixel ratio; labels draw on their own canvas at the device's, so text stays crisp. */
function resize() {
  const d = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  DPR = pixelRatioFor(G.tier, d); HDPR = Math.min(d, 3);
  canvas.width = Math.round(w * DPR); canvas.height = Math.round(h * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  hud.width = Math.round(w * HDPR); hud.height = Math.round(h * HDPR); hctx.setTransform(HDPR, 0, 0, HDPR, 0, 0);
  stars.configure(DPR, G.set.halo); ctx.imageSmoothingQuality = G.tier === 'high' ? 'high' : 'medium';
  S.bgKey = ''; S.shadeKey = ''; S.glowKey = ''; S.dirty = true;
}
const LABEL_FONT = '500 12px Inter, "Segoe UI", system-ui, sans-serif';
let labels = [];
/** Queues text for the label canvas, drawn after the scene (and its glow) at the device pixel ratio. */
function label(text, x, y, color = '#c9d1f0', font = LABEL_FONT, dx = 7, dy = -6) { if (S.gated) return; labels.push([text, x + dx, y + dy, color, ctx.globalAlpha, font]); }
function flushLabels() {
  const { w, h } = size(); hctx.clearRect(0, 0, w, h);
  for (const [text, x, y, color, a, font, bw, bh] of labels) {
    if (!text) continue;
    hctx.globalAlpha = a;
    if (bw) { hctx.fillStyle = color; hctx.fillRect(x, y, bw, bh); continue; }
    hctx.font = font; hctx.fillStyle = color; hctx.fillText(text, x, y);
  }
  hctx.globalAlpha = 1; labels = [];
}
/** A dark box behind a line of label text. */
function labelBox(x, y, bw, bh) { labels.push([' ', x, y, 'rgba(5,8,20,.66)', 1, '', bw, bh]); }
/** Lit sphere: disc of radius r, lit side toward screen angle `ang`, `cz` the cosine of the phase angle. */
function litDisc(x, y, r, ang, cz, lit, dark) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = dark; ctx.fill();
  ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  const rx = Math.max(0.01, r * Math.abs(cz));
  if (cz >= 0) ctx.ellipse(0, 0, rx, r, 0, Math.PI / 2, (3 * Math.PI) / 2, false); else ctx.ellipse(0, 0, rx, r, 0, Math.PI / 2, -Math.PI / 2, true);
  ctx.fillStyle = lit; ctx.fill(); ctx.restore();
}
const pick = (x, y, r, obj) => S.picks.push({ x, y, r: Math.max(r, 9), obj });

/**
 * A planet: a shaded sphere with a soft terminator and its atmospheric rim when it is large enough
 * to see, otherwise a soft glowing point. s is the direction to the Sun in screen axes (x right,
 * y up, z towards the viewer); ring is Saturn's ring geometry from saturnPole().
 */
function drawPlanet(name, x, y, r, s, ring) {
  const { w, h } = size(), m = r * 2.6 + 4; if (x < -m || y < -m || x > w + m || y > h + m) return; // off screen
  const col = hexLinear(BODIES[name].color), a = ctx.globalAlpha;
  if (ring) drawRings(ctx, x, y, r, ring.pole, false, ring.sunSide, a);
  if (r > 3.5) drawSphere(ctx, name, x, y, r, s, DPR);
  else {
    const g = softGlow(col, 1.4, 2.4), R = r * 3.2;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * 0.8; ctx.drawImage(g, x - R, y - R, 2 * R, 2 * R); ctx.restore();
    // The point itself, with its phase: brighter on the side towards the Sun.
    const lit = 0.55 + 0.45 * Math.max(0, s[2]), c = col.map((v) => Math.min(1, v * (0.7 + 0.6 * lit)));
    ctx.fillStyle = `rgb(${c.map((v) => Math.round(255 * v ** (1 / 2.2))).join()})`; ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.fill();
  }
  if (ring) drawRings(ctx, x, y, r, ring.pole, true, ring.sunSide, a);
}
// Saturn's north pole of rotation, the normal of its ring plane (IAU WGCCRE 2015, J2000: RA 40.589 deg, Dec 83.537 deg).
const SATURN_POLE = (() => { const ra = 40.589 * D2R, de = 83.537 * D2R; return [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)]; })();
/**
 * Saturn's ring plane on screen: pole in screen axes from proj (a function taking an ecliptic
 * direction and returning [x right, y up, z towards the viewer]), and whether the Sun lights the
 * face of the rings that faces the viewer. helio is Saturn's heliocentric ecliptic position.
 */
function saturnPole(proj, helio) {
  const pe = rot(F.toEcl.rot, ...SATURN_POLE, [0, 0, 0]), q = proj(pe[0], pe[1], pe[2]), m = Math.hypot(...helio);
  const sunDot = -(pe[0] * helio[0] + pe[1] * helio[1] + pe[2] * helio[2]) / m; // the pole's side the Sun is on
  return { pole: [q[0], q[1], q[2]], sunSide: Math.sign(sunDot) === Math.sign(q[2]) || Math.abs(q[2]) < 1e-3 };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- space view ----------
function drawSpace() {
  const { w, h } = size(), cx = w / 2, cy = h / 2, half = Math.min(w, h) / 2, L = S.space.logS;
  const v = viewOf(S.space.yaw, S.space.pitch), k = half / 10 ** L; // pixels per AU
  const e = F.helio.Earth, ws = smooth(-2.2, 0.3, L), wg = smooth(7.6, 9.2, L), gc = gcPos();
  const C = [e[0] * (1 - ws) + gc[0] * wg, e[1] * (1 - ws) + gc[1] * wg, e[2] * (1 - ws) + gc[2] * wg];
  const toScreen = (x, y, z, out) => { project(v, x - C[0], y - C[1], z - C[2], out); out[0] = cx + out[0] * k; out[1] = cy - out[1] * k; return out; };
  ctx.fillStyle = '#03050d'; ctx.fillRect(0, 0, w, h);
  const gal = smooth(6.8, 8.4, L), nearIn = smooth(4.2, 5.4, L) * (1 - smooth(7.4, 8.4, L));
  drawBackdrop(v, w, h, (1 - gal) * (1 - nearIn * 0.85));
  if (gal > 0 && S.layers.milkyway) drawGalaxy(toScreen, gal, k);
  if (nearIn > 0.02 && S.layers.near) drawNearStars(toScreen, k, nearIn, w, h);
  const sys = 1 - smooth(4.5, 6.5, L);
  if (sys > 0.02 && S.layers.planets) {
    ctx.globalAlpha = sys * smooth(-2.4, -1.0, L); ctx.lineWidth = 1;
    for (const p of PLANETS) {
      const orb = orbitOf(p); ctx.beginPath();
      for (let i = 0; i < orb.length; i += 3) { toScreen(orb[i], orb[i + 1], orb[i + 2], P); i ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1]); }
      ctx.closePath(); ctx.strokeStyle = p === 'Earth' ? 'rgba(111,182,255,.35)' : 'rgba(150,160,200,.18)'; ctx.stroke();
    }
    ctx.globalAlpha = sys;
    toScreen(0, 0, 0, P);
    const rs = Math.max(3, (RADIUS_KM.Sun / AU_KM) * k);
    drawSun(ctx, P[0], P[1], rs, rs > 3 ? 1 : 0.8);
    pick(P[0], P[1], rs, { kind: 'body', name: 'Sun' }); if (L > -1.2) label('Sun', P[0], P[1]);
    applyBloom(); // glow from the light sources only; lit bodies are drawn after it
    for (const p of PLANETS) {
      if (p === 'Earth') continue;
      const hp = F.helio[p]; toScreen(hp[0], hp[1], hp[2], P);
      const rp = Math.max(2.5, (RADIUS_KM[p] / AU_KM) * k), m = Math.hypot(...hp);
      project(v, -hp[0] / m, -hp[1] / m, -hp[2] / m, Q);
      drawPlanet(p, P[0], P[1], rp, [Q[0], Q[1], Q[2]], p === 'Saturn' ? saturnPole((x, y, z) => project(v, x, y, z, [0, 0, 0]), hp) : null);
      pick(P[0], P[1], rp, { kind: 'body', name: p }); if (L > -1.2 || rp > 8) label(p, P[0], P[1]);
    }
    ctx.globalAlpha = 1;
  }
  applyBloom();
  if (L < 4.5) drawEarthSystem(v, toScreen, k);
}

const orbits = new Map();
function orbitOf(p) {
  if (orbits.has(p)) return orbits.get(p);
  const n = 240, out = new Float32Array(n * 3), t0 = A.MakeTime(new Date(F.ms));
  for (let i = 0; i < n; i++) { const v = A.HelioVector(p, t0.AddDays((PERIOD_DAYS[p] * i) / n)); rot(F.toEcl.rot, v.x, v.y, v.z, P); out.set(P, i * 3); }
  orbits.set(p, out); return out;
}

function drawBackdrop(v, w, h, alpha) {
  if (!S.stars || alpha < 0.02) return;
  const f = Math.max(w, h) * 0.55, cx = w / 2, cy = h / 2, st = S.stars, r = F.toEcl.rot;
  if (S.layers.milkyway) drawGalacticBand((x, y, z) => { rot(r, x, y, z, Q); project(v, Q[0], Q[1], Q[2], P); return P[2] > -0.05 ? null : [cx + (P[0] / -P[2]) * f, cy - (P[1] / -P[2]) * f]; }, 0.9 * alpha, f * D2R);
  if (S.layers.stars) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < st.mag.length; i++) {
      rot(r, st.v[i * 3], st.v[i * 3 + 1], st.v[i * 3 + 2], Q); project(v, Q[0], Q[1], Q[2], P);
      if (P[2] > -0.05) continue;
      const x = cx + (P[0] / -P[2]) * f, y = cy - (P[1] / -P[2]) * f;
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      stars.draw(ctx, x, y, st.mag[i], st.col[i], alpha);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// Galactic plane samples as J2000 equatorial unit vectors, brighter toward the centre.
// Galactic -> equatorial matrix from the Hipparcos catalogue (ESA 1997, vol. 1, sec. 1.5.3).
const GAL_BAND = (() => {
  const out = [];
  for (let l = 0; l < 360; l += 1.5) for (const b of [-6, -2, 2, 6]) {
    const cb = Math.cos(b * D2R), g = [cb * Math.cos(l * D2R), cb * Math.sin(l * D2R), Math.sin(b * D2R)];
    const [x, y, z] = galToEq(g);
    const ll = l > 180 ? 360 - l : l; out.push([x, y, z, (0.35 + 0.65 * Math.exp(-ll / 70)) * (1 - Math.abs(b) / 9), ll < 35 ? 1 : 0]);
  }
  return out;
})();
// The band's glow: one cached sprite drawn many times, warmer towards the galactic centre.
const BAND_COOL = saturate(bvToLinear(0.35), 1.6), BAND_WARM = saturate(bvToLinear(0.95), 1.3);
function drawGalacticBand(map, strength, pxPerDeg = 6) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const rr = Math.max(26, pxPerDeg * 4.5), a0 = strength * 0.11 * Math.min(1, 26 / rr) ** 0.5, step = G.set.bandStep;
  const cool = softGlow(BAND_COOL, 0.12, 1.2), warm = softGlow(BAND_WARM, 0.12, 1.2); // a low peak keeps the profile Gaussian, so the samples blend into a smooth band
  for (let n = 0; n < GAL_BAND.length; n++) {
    if (step > 1 && (n >> 2) % step) continue; // every other longitude on low
    const [x, y, z, b, c] = GAL_BAND[n], s = map(x, y, z); if (!s) continue;
    ctx.globalAlpha = Math.min(1, a0 * b * step); ctx.drawImage(c > 0.5 ? warm : cool, s[0] - rr, s[1] - rr, rr * 2, rr * 2);
  }
  ctx.restore();
}

function eclDir(raDeg, decDeg) { const ra = raDeg * D2R, dec = decDeg * D2R, c = Math.cos(dec); return rot(F.toEcl.rot, c * Math.cos(ra), c * Math.sin(ra), Math.sin(dec), [0, 0, 0]); }
function gcPos() { const d = eclDir(GALACTIC_CENTRE.ra, GALACTIC_CENTRE.dec), q = GALACTIC_CENTRE.ly * LY_AU; return [d[0] * q, d[1] * q, d[2] * q]; }
const PC_AU = 206264.806;

// Face-on illustration of a barred spiral (js/galaxy.js), baked off the main thread at the tier's
// size. A quick small bake on the main thread fills in until the full one arrives.
const galaxy = { img: null, n: 0, want: 0, worker: undefined, id: 0, cache: new Map() };
function galaxyCanvas(rgba, n) { const c = document.createElement('canvas'); c.width = c.height = n; c.getContext('2d').putImageData(new ImageData(rgba, n, n), 0, 0); return c; }
function requestGalaxy() {
  const n = G.set.galaxy, count = G.set.stars; galaxy.want = n;
  if (galaxy.cache.has(n)) { galaxy.img = galaxy.cache.get(n); galaxy.n = n; S.dirty = true; return; }
  if (!galaxy.img) { const q = bakeGalaxy(256, 6000); galaxy.img = galaxyCanvas(q.rgba, q.n); galaxy.n = q.n; }
  const done = (rgba, size) => { const c = galaxyCanvas(rgba, size); galaxy.cache.set(size, c); if (galaxy.want === size) { galaxy.img = c; galaxy.n = size; S.dirty = true; } };
  if (galaxy.worker === undefined) {
    try { galaxy.worker = new Worker(new URL('./galaxy-worker.js', import.meta.url), { type: 'module' }); galaxy.worker.onmessage = (e) => done(e.data.rgba, e.data.n); galaxy.worker.onerror = () => { galaxy.worker = null; bakeHere(n, count, done); }; }
    catch { galaxy.worker = null; }
  }
  if (galaxy.worker) galaxy.worker.postMessage({ n, stars: count, id: ++galaxy.id });
  else bakeHere(n, count, done);
}
function bakeHere(n, count, done) { setTimeout(() => { const q = bakeGalaxy(n, count); done(q.rgba, q.n); }, 50); }
// The bulge as layered glows of a flattened, bar-aligned ellipsoid, drawn in 3D so it stays round when the disk is seen at a slant.
const BULGE = [
  { a: [0.045, 0.04, 0.036], col: saturate(bvToLinear(0.8), 1.2), peak: 2.2, k: 2.8 }, // the bright nucleus
  { a: [0.15, 0.1, 0.075], col: saturate(bvToLinear(1.05), 1.3), peak: 0.55, k: 2.6 },
  { a: [0.28, 0.19, 0.12], col: saturate(bvToLinear(1.3), 1.4), peak: 0.16, k: 2.2 }, // faint outer bulge
];
const BAR_ANGLE = -27 * D2R;
function drawGalaxy(toScreen, alpha) {
  const d = eclDir(GALACTIC_CENTRE.ra, GALACTIC_CENTRE.dec), c = gcPos(), n = eclDir(192.85948, 27.12825); // galactic north pole, J2000
  const u = [-d[0], -d[1], -d[2]], w2 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], R = 50000 * LY_AU;
  const o = toScreen(...c, [0, 0, 0]), a = toScreen(c[0] + u[0] * R, c[1] + u[1] * R, c[2] + u[2] * R, [0, 0, 0]), b = toScreen(c[0] + w2[0] * R, c[1] + w2[1] * R, c[2] + w2[2] * R, [0, 0, 0]);
  const up = toScreen(c[0] + n[0] * R, c[1] + n[1] * R, c[2] + n[2] * R, [0, 0, 0]);
  if (!galaxy.img) requestGalaxy();
  const img = galaxy.img, hN = img.width / 2, A = [a[0] - o[0], a[1] - o[1]], B = [b[0] - o[0], b[1] - o[1]], Nv = [up[0] - o[0], up[1] - o[1]];
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'lighter';
  ctx.transform(A[0] / hN, A[1] / hN, B[0] / hN, B[1] / hN, o[0], o[1]);
  ctx.drawImage(img, -hN, -hN); ctx.restore();
  // Bulge: each layer's three semi-axes projected to the screen; the outline of a projected ellipsoid is
  // the ellipse whose matrix is the square root of the sum of the axes' outer products.
  const cb = Math.cos(BAR_ANGLE), sb = Math.sin(BAR_ANGLE);
  const e1 = [cb * A[0] + sb * B[0], cb * A[1] + sb * B[1]], e2 = [-sb * A[0] + cb * B[0], -sb * A[1] + cb * B[1]];
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const L of BULGE) {
    const s1 = [e1[0] * L.a[0], e1[1] * L.a[0]], s2 = [e2[0] * L.a[1], e2[1] * L.a[1]], s3 = [Nv[0] * L.a[2], Nv[1] * L.a[2]];
    const xx = s1[0] ** 2 + s2[0] ** 2 + s3[0] ** 2, yy = s1[1] ** 2 + s2[1] ** 2 + s3[1] ** 2, xy = s1[0] * s1[1] + s2[0] * s2[1] + s3[0] * s3[1];
    const det = Math.sqrt(Math.max(0, xx * yy - xy * xy)), t = Math.sqrt(xx + yy + 2 * det) || 1;
    const m = [(xx + det) / t, xy / t, (yy + det) / t], spr = glowSprite(`bulge${L.peak}`, 128, (rho, out) => { const I = L.peak * Math.exp(-L.k * 2.2 * rho ** 0.9) * (1 - smooth(0.75, 1, rho)); out[0] = I * L.col[0]; out[1] = I * L.col[1]; out[2] = I * L.col[2]; });
    ctx.setTransform(DPR * m[0], DPR * m[1], DPR * m[1], DPR * m[2], DPR * o[0], DPR * o[1]); ctx.globalAlpha = alpha * 0.8;
    ctx.drawImage(spr, -1, -1, 2, 2);
  }
  ctx.restore();
  ctx.globalAlpha = alpha;
  pick(o[0], o[1], 12, { kind: 'galactic-centre' }); label('Galactic centre', o[0], o[1]);
  const sun = toScreen(0, 0, 0, [0, 0, 0]);
  ctx.strokeStyle = '#f2c46d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sun[0], sun[1], 7, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffe2a0'; ctx.beginPath(); ctx.arc(sun[0], sun[1], 2.5, 0, Math.PI * 2); ctx.fill();
  pick(sun[0], sun[1], 10, { kind: 'body', name: 'Sun' }); label('Sun', sun[0], sun[1], '#f2c46d');
  const lb = toScreen(c[0] - w2[0] * R * 0.8, c[1] - w2[1] * R * 0.8, c[2] - w2[2] * R * 0.8, [0, 0, 0]); label('Milky Way (illustration)', lb[0], lb[1], 'rgba(201,209,240,.75)');
  ctx.globalAlpha = 1;
}

function drawNearStars(toScreen, k, alpha, w, h) {
  if (!S.near) return;
  const nr = S.near, toEcl = F.toEcl.rot, L = S.space.logS, out = [0, 0, 0];
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < nr.am.length; i++) {
    rot(toEcl, nr.pos[i * 3] * PC_AU, nr.pos[i * 3 + 1] * PC_AU, nr.pos[i * 3 + 2] * PC_AU, Q); toScreen(Q[0], Q[1], Q[2], out);
    if (out[0] < -4 || out[1] < -4 || out[0] > w + 4 || out[1] > h + 4) continue;
    // Absolute magnitude sets the light: the Sun's (4.8) shows like a magnitude 2 star here.
    const m = nr.am[i], s = Math.max(1.5, 3.4 - (m + 2) * 0.25);
    stars.draw(ctx, out[0], out[1], m * 0.6 - 0.9, nr.col[i], alpha);
    const name = nr.rows[i][6];
    if (name && L < 6.6) { ctx.globalAlpha = alpha; label(name, out[0], out[1], 'rgba(201,209,240,.8)'); }
    if (name || nr.rows[i][5]) pick(out[0], out[1], s, { kind: 'near', i });
  }
  ctx.restore(); ctx.globalAlpha = 1;
}

function drawEarthSystem(v, toScreen, k) {
  const e = F.helio.Earth, E = toScreen(e[0], e[1], e[2], [0, 0, 0]), R = R_EARTH_AU * k, care = S.layers.care ? careNow() : null, mg = F.moonGeo;
  if (S.space.logS < 0.2 && S.layers.moon) {
    const path = moonPath(); ctx.beginPath();
    for (let i = 0; i < path.length; i += 3) { toScreen(e[0] + path[i], e[1] + path[i + 1], e[2] + path[i + 2], P); i ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1]); }
    ctx.strokeStyle = 'rgba(217,219,228,.22)'; ctx.lineWidth = 1; ctx.stroke();
    const M = toScreen(e[0] + mg[0], e[1] + mg[1], e[2] + mg[2], [0, 0, 0]), rm = Math.max(2.2, (RADIUS_KM.Moon / AU_KM) * k);
    project(v, mg[0] / R_EARTH_AU, mg[1] / R_EARTH_AU, mg[2] / R_EARTH_AU, P);
    if (!hidden(P)) {
      project(v, ...F.sunDir, Q);
      const { w: cw, h: ch } = size(), off = M[0] < -rm || M[1] < -rm || M[0] > cw + rm || M[1] > ch + rm;
      if (off) { /* off screen */ } else if (rm > 3.5) drawSphere(ctx, 'Moon', M[0], M[1], rm, [Q[0], Q[1], Q[2]], DPR, earthshine());
      else { glowDot(M[0], M[1], rm, [0.8, 0.8, 0.82], 0.5); litDisc(M[0], M[1], rm, Math.atan2(-Q[1], Q[0]), Q[2], '#e4e6ee', earthshineTint()); }
      pick(M[0], M[1], rm, { kind: 'body', name: 'Moon' }); if (Math.hypot(M[0] - E[0], M[1] - E[1]) > 28) label('Moon', M[0], M[1]);
    }
  }
  if (R < 5) {
    glowDot(E[0], E[1], 3, hexLinear(BODIES.Earth.color), 0.7);
    ctx.fillStyle = BODIES.Earth.color; ctx.beginPath(); ctx.arc(E[0], E[1], 3, 0, Math.PI * 2); ctx.fill();
    if (care) { ctx.strokeStyle = CARE[care]; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(E[0], E[1], 6, 0, Math.PI * 2); ctx.stroke(); }
    pick(E[0], E[1], 4, { kind: 'body', name: 'Earth' }); label('Earth', E[0], E[1]); return;
  }
  drawSatellites(v, E, R, -1); drawGlobe(v, E, R, care); pick(E[0], E[1], R, { kind: 'body', name: 'Earth' });
  drawQuakes(v, E, R); drawAircraft(v, E, R); drawSatellites(v, E, R, 1);
}

let moonCache = null;
/** Geocentric path of the Moon over one orbit centred on the current time, refreshed each simulated day. */
function moonPath() {
  const day = Math.floor(F.ms / 864e5);
  if (moonCache && moonCache.day === day) return moonCache.pts;
  const n = 110, pts = new Float32Array(n * 3), t0 = A.MakeTime(new Date(F.ms));
  for (let i = 0; i < n; i++) { const m = A.GeoMoon(t0.AddDays(-13.66 + (27.32 * i) / (n - 1))); rot(F.toEcl.rot, m.x, m.y, m.z, P); pts.set(P, i * 3); }
  moonCache = { day, pts }; return pts;
}

/** Dark side of the Moon lit by earthshine: brighter when more of the Earth is lit as seen from the Moon. */
const earthshineK = () => Math.min(1, (reflectedLight(A, 'Moon', F.t)[0]?.lux || 0) / 14);
function earthshineTint() {
  const k = earthshineK(), c = (a, b) => Math.round(a + (b - a) * k); return `rgb(${c(22, 64)},${c(26, 76)},${c(38, 104)})`;
}
/** The same earthshine as extra light (linear RGB) on the Moon's night side, a little blue from the Earth's sky and oceans. */
function earthshine() { const k = 0.015 + 0.075 * earthshineK(); return [0.62 * k, 0.75 * k, 1.0 * k]; }
const dots = new Map();
/** A small round marker of a CSS colour, drawn as an image so thousands stay cheap. */
function dotSprite(colour) {
  const key = `${colour},${DPR}`; let c = dots.get(key); if (c) return c;
  const n = Math.max(4, Math.round(4 * DPR)); c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'); g.fillStyle = colour; g.beginPath(); g.arc(n / 2, n / 2, n / 2 - 0.3, 0, Math.PI * 2); g.fill();
  dots.set(key, c); return c;
}
/** A soft glow around a small point of light, added in light. */
function glowDot(x, y, r, col, a = 1) {
  const g = softGlow(col, 1.2, 2.4), R = r * 3.4;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= a; ctx.drawImage(g, x - R, y - R, 2 * R, 2 * R); ctx.restore();
}

function drawGlobe(v, E, R, care) {
  const [x, y] = E, M = F.fixedToEcl.rot;
  if (S.shape.mode !== 'true' && R > 25 && (S.shape.geoid || S.shape.relief)) { drawShaped(v, x, y, R, care); return; }
  if (care) { const g = ctx.createRadialGradient(x, y, R * 0.98, x, y, R * 1.12); g.addColorStop(0, CARE[care] + 'aa'); g.addColorStop(1, CARE[care] + '00'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 1.12, 0, Math.PI * 2); ctx.fill(); }
  ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fillStyle = '#123566'; ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = '#41604f';
  S.land.forEach((ring, i) => { if (!S.lakes?.[i]) landRing(ring, M, v, x, y, R, false); });
  ctx.fillStyle = '#123566'; S.land.forEach((ring, i) => { if (S.lakes?.[i]) landRing(ring, M, v, x, y, R, true); });
  if (S.layers.packRoutes && S.packs.routes.length && R > 30) drawRoutesOnGlobe(v, x, y, R);
  if (R > 25 && ((S.layers.relief && S.shape.relief) || (S.layers.geoid && S.shape.geoid))) { surfaceRaster(v, R, 1, false); ctx.drawImage(S.shape.img, x - R, y - R, R * 2, R * 2); }
  project(v, ...F.sunDir, Q); const sun = [Q[0], Q[1], Q[2]], N = Math.max(48, Math.min(G.set.globeN, Math.round(R * 2 * DPR)));
  surfaceLight(v, sun, N);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(S.glow, 0, 0, N, N, x - R, y - R, R * 2, R * 2); ctx.restore(); // sunglint on the sea, under the clouds
  if (R > 25) drawWeather(v, x, y, R);
  shadeMask(sun, N); ctx.drawImage(S.shade, x - R, y - R, R * 2, R * 2);
  if (S.lights) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(S.glow, N, 0, N, N, x - R, y - R, R * 2, R * 2); ctx.restore(); } // city lights on the night side
  ctx.restore();
  // The atmosphere: blue haze towards the lit limb and a thin glowing rim beyond it.
  const atm = drawSphereRim(sun, N), Ra = R * atm;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(S.atmo, x - Ra, y - Ra, Ra * 2, Ra * 2); ctx.restore();
  if (care) { ctx.strokeStyle = CARE[care]; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, R * 1.035, 0, Math.PI * 2); ctx.stroke(); }
}

let ringBuf = new Float32Array(0);
/**
 * Fills one land ring (or, with lake true, one lake cut out of the land) clipped to the visible
 * hemisphere. The outline is cut where it goes behind the limb, and each place where it leaves is
 * joined along the limb to the next place where it comes back, going the way that keeps the land
 * on the same side (Natural Earth rings, as packaged by world-atlas, have the land on their right
 * as seen from outside the globe).
 */
function landRing(ring, M, v, x, y, R, lake) {
  const n = ring.length / 3; if (ringBuf.length < n * 3) ringBuf = new Float32Array(n * 3);
  const b = ringBuf; let vis = 0;
  for (let k = 0; k < n; k++) { const i = lake ? n - 1 - k : k; rot(M, ring[i * 3], ring[i * 3 + 1], ring[i * 3 + 2], Q); project(v, Q[0], Q[1], Q[2], P); b[k * 3] = P[0]; b[k * 3 + 1] = P[1]; b[k * 3 + 2] = P[2]; if (P[2] >= 0) vis++; }
  if (!vis) return;
  ctx.beginPath();
  if (vis === n) { for (let i = 0; i < n; i++) i ? ctx.lineTo(x + b[i * 3] * R, y - b[i * 3 + 1] * R) : ctx.moveTo(x + b[i * 3] * R, y - b[i * 3 + 1] * R); ctx.fill(); return; }
  const cross = (i, j) => { const t = b[i * 3 + 2] / (b[i * 3 + 2] - b[j * 3 + 2]); return Math.atan2(b[i * 3 + 1] + (b[j * 3 + 1] - b[i * 3 + 1]) * t, b[i * 3] + (b[j * 3] - b[i * 3]) * t); };
  // Visible runs, each from where the outline comes into view to where it leaves.
  let first = 0; for (let i = 0; i < n; i++) if (b[i * 3 + 2] >= 0 && b[((i - 1 + n) % n) * 3 + 2] < 0) { first = i; break; }
  const runs = []; let cur = null;
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n, p = (i - 1 + n) % n;
    if (b[i * 3 + 2] >= 0) { if (b[p * 3 + 2] < 0) runs.push(cur = { a: cross(p, i), from: i, to: i }); cur.to = i; }
    else if (b[p * 3 + 2] >= 0) cur.b = cross(p, i);
  }
  const used = new Uint8Array(runs.length), TAU = Math.PI * 2;
  for (let s0 = 0; s0 < runs.length; s0++) {
    if (used[s0]) continue;
    let j = s0, start = true;
    while (!used[j]) {
      used[j] = 1; const r = runs[j];
      if (start) { ctx.moveTo(x + Math.cos(r.a) * R, y - Math.sin(r.a) * R); start = false; }
      for (let i = r.from; ; i = (i + 1) % n) { ctx.lineTo(x + b[i * 3] * R, y - b[i * 3 + 1] * R); if (i === r.to) break; }
      // Along the limb, clockwise on the sky (angle decreasing), to the next place the outline comes back.
      let best = j, bd = TAU + 1;
      for (let q = 0; q < runs.length; q++) { const d = (((r.b - runs[q].a) % TAU) + TAU) % TAU; if (d < bd) { bd = d; best = q; } }
      ctx.arc(x, y, R, -r.b, -(r.b - bd), false);
      j = best;
    }
    ctx.closePath();
  }
  ctx.fill();
}

/** Earth-fixed latitude and longitude (degrees) under a point of the globe's disc (px right, py up, unit radius). */
function discLatLon(v, M, px, py, out) {
  const pz = Math.sqrt(Math.max(0, 1 - px * px - py * py)), y1 = px, x1 = -py * v.sp + pz * v.cp, z = py * v.cp + pz * v.sp; // undo the view rotation
  const ex = x1 * v.cl - y1 * v.sl, ey = x1 * v.sl + y1 * v.cl;
  const fx = M[0][0] * ex + M[0][1] * ey + M[0][2] * z, fy = M[1][0] * ex + M[1][1] * ey + M[1][2] * z, fz = M[2][0] * ex + M[2][1] * ey + M[2][2] * z; // ecliptic -> Earth-fixed
  out[0] = Math.asin(Math.max(-1, Math.min(1, fz))) / D2R; out[1] = Math.atan2(fy, fx) / D2R; return out;
}

/**
 * Light from the surface into S.glow (two N x N tiles side by side): the Sun's glint on the sea,
 * where the surface faces halfway between the Sun and the viewer (sea from the ETOPO1 heights below
 * zero), and city lights on the night side when the Black Marble file is there, dimmed under cloud.
 */
function surfaceLight(v, s, N) {
  const M = F.fixedToEcl.rot, key = `${N},${s.map((a) => a.toFixed(3))},${v.cl.toFixed(4)},${v.sl.toFixed(4)},${v.sp.toFixed(4)},${M[0][0].toFixed(4)},${M[0][1].toFixed(4)},${!!S.lights},${!!S.shape.relief},${S.layers['clouds-total']}`;
  if (key === S.glowKey) return; S.glowKey = key;
  if (S.glow.width !== 2 * N || S.glow.height !== N) { S.glow.width = 2 * N; S.glow.height = N; }
  const g = S.glow.getContext('2d'), img = g.createImageData(2 * N, N), d = img.data, ll = [0, 0], relief = S.shape.relief, lights = S.lights;
  const hl = Math.hypot(s[0], s[1], s[2] + 1) || 1, h = [s[0] / hl, s[1] / hl, (s[2] + 1) / hl]; // halfway between the Sun and the viewer
  const step = S.wx.meta ? S.wx.stepAt(F.ms) : null, cloud = lights && step && S.layers['clouds-total'] ? S.wx.field(step, 'clouds-total') : null, wc = [0, 0, 0, 0];
  for (let j = 0; j < N; j++) {
    const py = 1 - (2 * (j + 0.5)) / N;
    for (let i = 0; i < N; i++) {
      const px = (2 * (i + 0.5)) / N - 1, r2 = px * px + py * py; if (r2 > 1) continue;
      const pz = Math.sqrt(1 - r2), c = px * s[0] + py * s[1] + pz * s[2], nh = px * h[0] + py * h[1] + pz * h[2];
      const glint = relief && c > 0 && nh > 0 ? (1.3 * nh ** 320 + 0.05 * nh ** 18) * smooth(0, 0.12, c) : 0, night = lights ? 1 - smooth(-0.1, 0.03, c) : 0;
      if (glint < 0.0003 && night < 0.01) continue;
      discLatLon(v, M, px, py, ll);
      if (glint >= 0.0003) {
        const sea = smooth(30, -30, sampleGrid(relief, ll[0], ll[1])), I = glint * sea, q = (j * 2 * N + i) * 4;
        if (I > 0.0002) { d[q] = toneByte(I * 1.0); d[q + 1] = toneByte(I * 0.94); d[q + 2] = toneByte(I * 0.82); d[q + 3] = 255; }
      }
      if (night >= 0.01) {
        let L = sampleCells(lights, ll[0], ll[1]);
        if (L > 0.02) {
          if (cloud) { weatherColour('clouds-total', bilinear(cloud, ll[0], ll[1]), 0, wc); L *= 1 - 0.7 * (wc[3] / 255); }
          const I = L ** 1.3 * 1.8 * night, q = (j * 2 * N + N + i) * 4;
          d[q] = toneByte(I); d[q + 1] = toneByte(I * 0.68); d[q + 2] = toneByte(I * 0.34); d[q + 3] = 255;
        }
      }
    }
  }
  g.putImageData(img, 0, 0);
}


/**
 * The atmosphere's glow into S.atmo, spanning a little more than the disc: blue haze that thickens
 * towards the limb on the day side, and a thin rim beyond the limb, brightest towards the Sun and a
 * ring all round when the Sun is behind the Earth. Returns the image's half-width in Earth radii.
 */
function drawSphereRim(s, N) {
  const ext = 1.07, key = `${N},${s.map((a) => a.toFixed(3))}`;
  S.atmo ||= document.createElement('canvas');
  if (key === S.atmoKey) return ext; S.atmoKey = key;
  const M = Math.round(N * ext); S.atmo.width = S.atmo.height = M;
  const g = S.atmo.getContext('2d'), img = g.createImageData(M, M), d = img.data, sl = Math.hypot(s[0], s[1]) || 1, back = Math.max(0, -s[2]);
  for (let j = 0; j < M; j++) {
    const py = (1 - (2 * (j + 0.5)) / M) * ext;
    for (let i = 0; i < M; i++) {
      const px = ((2 * (i + 0.5)) / M - 1) * ext, rho = Math.hypot(px, py), q = (j * M + i) * 4;
      if (rho > ext) continue;
      let I;
      if (rho <= 1) { const z = Math.sqrt(1 - rho * rho), c = px * s[0] + py * s[1] + z * s[2]; I = 0.32 * (1 - z) ** 2.8 * smooth(-0.15, 0.35, c); }
      else {
        const toward = ((px * s[0] + py * s[1]) / (rho * sl)) * Math.min(1, sl * 1.4), lit = smooth(-0.4, 0.5, toward) * Math.min(1, sl + Math.max(0, s[2])) + back * (0.6 + 0.4 * smooth(-0.5, 0.5, toward));
        I = 0.5 * Math.exp(-(rho - 1) / 0.014) * lit;
      }
      if (I < 0.002) continue;
      d[q] = toneByte(I * 0.32); d[q + 1] = toneByte(I * 0.58); d[q + 2] = toneByte(I * 1.0); d[q + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0); return ext;
}

/**
 * Draws the Earth's surface into S.shape.img by tracing each pixel back to the surface.
 * ext is the half-width of the image in Earth radii; lit means the image carries its own day and night.
 * The surface is the WGS84 ellipsoid plus the geoid and land height, scaled by the shape mode.
 */
function surfaceRaster(v, R, ext, lit) {
  const sh = S.shape, mode = SHAPES[sh.mode], N = Math.min(lit ? 300 : 260, Math.round(R * ext * 1.3)), cv = sh.img; cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data, M = F.fixedToEcl.rot, c = [0, 0, 0], c2 = [0, 0, 0];
  const sE = F.sunDir, sun = [0, 1, 2].map((i) => M[i][0] * sE[0] + M[i][1] * sE[1] + M[i][2] * sE[2]); // Sun direction, Earth-fixed
  const showRelief = sh.relief && (S.layers.relief || (lit && sh.mode === 'relief')), showGeoid = sh.geoid && (S.layers.geoid || (lit && sh.mode === 'geoid'));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const px = ((2 * (i + 0.5)) / N - 1) * ext, py = (1 - (2 * (j + 0.5)) / N) * ext, r2 = px * px + py * py; if (r2 > ext * ext) continue;
    let r = lit ? ext : 1, lat = 0, lon = 0, ok = true;
    for (let k = 0; k < (lit ? 6 : 1); k++) { // settle on the surface radius under this pixel
      if (r * r <= r2) { ok = false; break; }
      const pz = Math.sqrt(r * r - r2) / r, qx = px / r, qy = py / r;
      const y1 = qx, x1 = -qy * v.sp + pz * v.cp, z = qy * v.cp + pz * v.sp, ex = x1 * v.cl - y1 * v.sl, ey = x1 * v.sl + y1 * v.cl;
      const fx = M[0][0] * ex + M[0][1] * ey + M[0][2] * z, fy = M[1][0] * ex + M[1][1] * ey + M[1][2] * z, fz = M[2][0] * ex + M[2][1] * ey + M[2][2] * z;
      lat = Math.asin(Math.max(-1, Math.min(1, fz))) / D2R; lon = Math.atan2(fy, fx) / D2R;
      if (!lit) break; r = surfaceRadius(lat, lon, mode, sh.geoid, sh.relief);
    }
    if (!ok || (!lit && r2 > 1)) continue;
    const q = (j * N + i) * 4, cl = Math.cos(lat * D2R), sl = Math.sin(lat * D2R), co = Math.cos(lon * D2R), so = Math.sin(lon * D2R);
    const up = [cl * co, cl * so, sl], sUp = up[0] * sun[0] + up[1] * sun[1] + up[2] * sun[2];
    let a = 255, light = 1;
    if (showRelief) {
      const h = sampleGrid(sh.relief, lat, lon); hypsoColour(h, c);
      const [ge, gn] = slope(sh.relief, lat, lon), k = 12; // shaded-relief convention: slopes drawn 12 times steeper
      const sEast = -so * sun[0] + co * sun[1], sNorth = -sl * co * sun[0] - sl * so * sun[1] + cl * sun[2];
      const nx = -ge * k, ny = -gn * k, nl = Math.hypot(nx, ny, 1), dot = (nx * sEast + ny * sNorth + sUp) / nl;
      light = lit ? 0.06 + 0.94 * Math.max(0, dot) : Math.max(0.55, Math.min(1.35, 1 + (dot - sUp) * 2.2));
    } else if (lit) { c[0] = 40; c[1] = 64; c[2] = 100; light = 0.06 + 0.94 * Math.max(0, sUp); } else a = 0;
    if (showGeoid) { geoidColour(sampleGrid(sh.geoid, lat, lon), c2); const t = a ? 0.55 : 1; c[0] = a ? c[0] * (1 - t) + c2[0] * t : c2[0]; c[1] = a ? c[1] * (1 - t) + c2[1] * t : c2[1]; c[2] = a ? c[2] * (1 - t) + c2[2] * t : c2[2]; a = lit || a ? 255 : 150; }
    d[q] = Math.min(255, c[0] * light); d[q + 1] = Math.min(255, c[1] * light); d[q + 2] = Math.min(255, c[2] * light); d[q + 3] = a;
  }
  g.putImageData(img, 0, 0); ctx.imageSmoothingEnabled = true;
}

/** The Earth drawn with an exaggerated shape: the raster carries its own outline, light and colour. */
function drawShaped(v, x, y, R, care) {
  const mode = SHAPES[S.shape.mode], ext = 1 + (mode.geoid ? 110 * mode.geoid : 0) / 6378137 + (mode.relief ? 8900 * mode.relief : 0) / 6378137;
  if (care) { const g = ctx.createRadialGradient(x, y, R * 0.98, x, y, R * ext * 1.1); g.addColorStop(0, CARE[care] + 'aa'); g.addColorStop(1, CARE[care] + '00'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * ext * 1.1, 0, Math.PI * 2); ctx.fill(); }
  surfaceRaster(v, R, ext, true); ctx.drawImage(S.shape.img, x - R * ext, y - R * ext, R * 2 * ext, R * 2 * ext);
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); // the true-size sphere for comparison
}

/** Weather layers drawn onto the globe by mapping each pixel back to latitude and longitude. */
function drawWeather(v, x, y, R) {
  const on = WEATHER_LAYERS.map(([k]) => k).filter((k) => S.layers[k]); if (!on.length || !S.wx.meta) return;
  const step = S.wx.stepAt(F.ms); if (!step) return;
  const fields = on.map((k) => [k, k === 'wind' ? S.wx.field(step, 'wind-u') : S.wx.field(step, k), k === 'wind' ? S.wx.field(step, 'wind-v') : null]).filter(([, a]) => a);
  if (!fields.length) return;
  const N = Math.min(G.tier === 'low' ? 150 : 240, Math.round(R * 1.3 * DPR)), cv = S.wxImg; cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data, M = F.fixedToEcl.rot, c = [0, 0, 0, 0];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const px = (2 * (i + 0.5)) / N - 1, py = 1 - (2 * (j + 0.5)) / N, r2 = px * px + py * py; if (r2 > 1) continue;
    const pz = Math.sqrt(1 - r2), y1 = px, x1 = -py * v.sp + pz * v.cp, z = py * v.cp + pz * v.sp; // undo the view rotation
    const ex = x1 * v.cl - y1 * v.sl, ey = x1 * v.sl + y1 * v.cl, ez = z;
    const fx = M[0][0] * ex + M[0][1] * ey + M[0][2] * ez, fy = M[1][0] * ex + M[1][1] * ey + M[1][2] * ez, fz = M[2][0] * ex + M[2][1] * ey + M[2][2] * ez; // ecliptic -> Earth-fixed
    const lat = Math.asin(Math.max(-1, Math.min(1, fz))) / D2R, lon = Math.atan2(fy, fx) / D2R, q = (j * N + i) * 4;
    let r = 0, gg = 0, b = 0, a = 0;
    for (const [k, arr, arr2] of fields) {
      weatherColour(k, bilinear(arr, lat, lon), arr2 ? bilinear(arr2, lat, lon) : 0, c); const al = c[3] / 255;
      r = r * (1 - al) + c[0] * al; gg = gg * (1 - al) + c[1] * al; b = b * (1 - al) + c[2] * al; a = a + al * (1 - a);
    }
    if (a > 0) { d[q] = r / a; d[q + 1] = gg / a; d[q + 2] = b / a; d[q + 3] = a * 255; }
  }
  g.putImageData(img, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(cv, x - R, y - R, R * 2, R * 2);
}

/**
 * Day and night over the globe: the day side dims towards the terminator as the Sun gets lower, a
 * soft twilight band with a warm tint where the Sun is just below the horizon (sunlight reaches the
 * ground until about 6 degrees below it), and night beyond.
 */
function shadeMask(s, N) {
  const key = `${N},${s.map((a) => a.toFixed(3)).join()}`; if (key === S.shadeKey) return; S.shadeKey = key;
  if (S.shade.width !== N) S.shade.width = S.shade.height = N;
  const c2 = S.shade.getContext('2d'), img = c2.createImageData(N, N), d = img.data;
  for (let j = 0; j < N; j++) { const yy = 1 - (2 * (j + 0.5)) / N; for (let i = 0; i < N; i++) {
    const xx = (2 * (i + 0.5)) / N - 1, r2 = xx * xx + yy * yy; if (r2 > 1) continue;
    const c = xx * s[0] + yy * s[1] + Math.sqrt(1 - r2) * s[2], day = smooth(-0.11, 0.07, c), lam = Math.max(0, c) ** 0.6;
    const a = (0.6 * (1 - lam)) * day + 0.84 * (1 - day), warm = Math.exp(-(((c + 0.01) / 0.06) ** 2)) * 0.4, q = (j * N + i) * 4;
    d[q] = 2 + 150 * warm; d[q + 1] = 6 + 52 * warm; d[q + 2] = 18 + 6 * warm; d[q + 3] = a * 255;
  } }
  c2.putImageData(img, 0, 0);
}

function drawRoutesOnGlobe(v, x, y, R) {
  ctx.lineWidth = 2; ctx.strokeStyle = '#f2c46d';
  for (const { record } of S.packs.routes) {
    ctx.beginPath(); let on = false;
    for (const [lat, lon] of record.waypoints) {
      const u = lonLatToVec(lon, lat); rot(F.fixedToEcl.rot, u[0], u[1], u[2], Q); project(v, Q[0], Q[1], Q[2], P);
      if (P[2] < 0) { on = false; continue; }
      on ? ctx.lineTo(x + P[0] * R, y - P[1] * R) : ctx.moveTo(x + P[0] * R, y - P[1] * R); on = true;
    }
    ctx.stroke();
  }
}

function drawSatellites(v, E, R, side) {
  if (!F.satOn || R < 12) return;
  const M = F.fixedToEcl.rot;
  for (const sg of S.sats.values()) {
    if (!S.layers[sg.key]) continue;
    const sl = sg.key === 'starlink', big = sg.key === 'stations', sz = sl ? 1.3 : big ? 3.6 : 2.6;
    const dot = dotSprite(SAT_GROUPS[sg.key]); ctx.globalAlpha = (sl ? 0.6 : 1) * (side < 0 ? 0.5 : 1);
    for (let i = 0; i < sg.recs.length; i++) {
      if (!sg.ok[i]) continue;
      rot(M, sg.pos[i * 3] / EARTH_KM, sg.pos[i * 3 + 1] / EARTH_KM, sg.pos[i * 3 + 2] / EARTH_KM, Q); project(v, Q[0], Q[1], Q[2], P);
      if ((P[2] >= 0) !== (side > 0) || (side < 0 && hidden(P))) continue;
      const sx = E[0] + P[0] * R, sy = E[1] - P[1] * R; ctx.drawImage(dot, sx - sz / 2, sy - sz / 2, sz, sz);
      if (!sl) pick(sx, sy, 3, { kind: 'sat', g: sg, i });
      if (big && side > 0) label(CRAFT[sg.recs[i].id]?.[1] || sg.recs[i].name, sx, sy, '#e8ecf8');
    }
  }
  ctx.globalAlpha = 1;
}

/** Earthquakes of the past day (USGS) on the globe's surface, sized by magnitude and coloured by age. */
function drawQuakes(v, E, R) {
  if (!S.layers.quakes) return;
  LIVE.quakeOn = true;
  const t = clock.t, now = Date.now();
  if (Math.abs(t - now) > 864e5) { F.hints.push('Earthquakes show for the past day only; press Now to see them.'); return; }
  const d = LIVE.quakes.data; if (!d || R < 12) return;
  const M = F.fixedToEcl.rot, sel = S.selected?.kind === 'quake' ? S.selected.id : null;
  ctx.lineWidth = 1;
  for (const q of d.list) {
    if (q.time > t || t - q.time > 864e5) continue;
    const u = lonLatToVec(q.lon, q.lat); rot(M, u[0], u[1], u[2], Q); project(v, Q[0], Q[1], Q[2], P);
    if (P[2] < 0) continue;
    const sx = E[0] + P[0] * R, sy = E[1] - P[1] * R, r = quakeRadius(q.mag), col = quakeColour(q, t), key = q.id || String(q.time);
    ctx.globalAlpha = smooth(0, 0.12, P[2]);
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fillStyle = `${col}66`; ctx.fill(); ctx.strokeStyle = col; ctx.stroke();
    if (key === sel) { ctx.strokeStyle = '#e8ecf8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, r + 4, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
    if (q.mag >= 5 || key === sel) label(`M${q.mag.toFixed(1)}`, sx + r * 0.7, sy, col);
    pick(sx, sy, r, { kind: 'quake', id: key });
  }
  ctx.globalAlpha = 1;
}

const planes = new Map();
/** The airliner outline from js/live.js, filled in a band colour with a dark edge, cached per colour. */
function planeSprite(colour) {
  const key = `${colour},${DPR}`; let c = planes.get(key); if (c) return c;
  const n = Math.round(34 * Math.max(1, DPR)); c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), k = n / 34; g.setTransform(k, 0, 0, k, k, k);
  g.beginPath(); planeOutline().forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
  g.lineJoin = 'round'; g.lineWidth = 2.6; g.strokeStyle = 'rgba(5,8,20,.85)'; g.stroke(); g.fillStyle = colour; g.fill();
  planes.set(key, c); return c;
}

/** The area of the next aircraft request: kept until the view centre moves a third of the radius away. */
function airRequest(lat, lon) {
  const c = LIVE.airCentre, nm = ADSB.maxNm;
  if (c && distanceKm(lat, lon, c.lat, c.lon) < nmKm(nm) / 3) return c.url;
  LIVE.airCentre = { lat, lon, url: adsbUrl(lat, lon, nm) }; return LIVE.airCentre.url;
}

/**
 * Live aircraft (adsb.lol) within 250 nm of the point under the view centre, once the Earth fills the view and
 * the clock is live: an airliner outline turned to its track, at its altitude, coloured by altitude band.
 */
function drawAircraft(v, E, R) {
  if (!S.layers.aircraft || S.mode !== 'space') return;
  if (S.space.logS > AIR_LOGS) { F.hints.push('Aircraft show when you zoom in until the Earth fills the view.'); return; }
  if (!clock.live) { F.hints.push('Aircraft show at the live time; press Now.'); return; }
  const { w, h } = size(), M = F.fixedToEcl.rot, c = discLatLon(v, M, (w / 2 - E[0]) / R, (E[1] - h / 2) / R, [0, 0]);
  LIVE.airWant = airRequest(c[0], c[1]);
  if (LIVE.air.state === 'limit') F.hints.push('Aircraft are paused for today: the free adsb.lol limit for this browser is nearly used.');
  // The area of the data on screen: a dashed circle 250 nm around the point it was asked for.
  const m = LIVE.air.url?.match(/point\/(-?[\d.]+)\/(-?[\d.]+)\/(\d+)$/);
  if (m) {
    ctx.beginPath(); let on = false;
    for (let b = 0; b <= 360; b += 4) {
      const [la, lo] = travel(+m[1], +m[2], b, nmKm(+m[3])), u = lonLatToVec(lo, la); rot(M, u[0], u[1], u[2], Q); project(v, Q[0], Q[1], Q[2], P);
      if (P[2] < 0) { on = false; continue; }
      on ? ctx.lineTo(E[0] + P[0] * R, E[1] - P[1] * R) : ctx.moveTo(E[0] + P[0] * R, E[1] - P[1] * R); on = true;
    }
    ctx.strokeStyle = 'rgba(232,236,248,.28)'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
  }
  const d = LIVE.air.data; if (!d) return;
  const dt = (Date.now() - LIVE.airAt) / 1000, sel = S.selected?.kind === 'aircraft' ? S.selected.hex : null, few = d.list.length <= 40, T = [0, 0, 0];
  for (const a of d.list) {
    const [la, lo] = deadReckon(a, dt), r = 1 + (a.alt > 0 ? (a.alt * 0.3048) / 1000 / EARTH_KM : 0);
    const u = lonLatToVec(lo, la); rot(M, u[0] * r, u[1] * r, u[2] * r, Q); project(v, Q[0], Q[1], Q[2], P);
    if (P[2] < 0) continue;
    const sx = E[0] + P[0] * R, sy = E[1] - P[1] * R; if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
    const col = ALT_BANDS[altBand(a)][1];
    if (a.track == null) { const s = a.ground ? 4 : 5; ctx.drawImage(dotSprite(col), sx - s / 2, sy - s / 2, s, s); }
    else {
      const [la2, lo2] = travel(la, lo, a.track, 5), u2 = lonLatToVec(lo2, la2); rot(M, u2[0] * r, u2[1] * r, u2[2] * r, Q); project(v, Q[0], Q[1], Q[2], T);
      const s = a.ground ? 10 : 16;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(Math.atan2(-(T[1] - P[1]), T[0] - P[0]) + Math.PI / 2); ctx.drawImage(planeSprite(col), -s / 2, -s / 2, s, s); ctx.restore();
    }
    if (a.hex === sel) { ctx.strokeStyle = '#e8ecf8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, 12, 0, Math.PI * 2); ctx.stroke(); }
    if (few || a.hex === sel) label(a.flight || a.reg || a.hex.toUpperCase(), sx, sy, '#e8ecf8');
    pick(sx, sy, 8, { kind: 'aircraft', hex: a.hex });
  }
}

// ---------- sky view ----------
const horVec = (az, alt) => { const a = az * D2R, b = alt * D2R; return [Math.cos(b) * Math.cos(a), -Math.cos(b) * Math.sin(a), Math.sin(b)]; };
function skyBasis() {
  const f = horVec(S.sky.az, S.sky.alt), r = horVec(S.sky.az + 90, 0);
  return { f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] };
}

function drawSky() {
  const { w, h } = size(), cx = w / 2, cy = h / 2, B = skyBasis(), scale = Math.min(w, h) / 2 / (2 * Math.tan((S.sky.fov * D2R) / 4));
  const proj = (x, y, z) => {
    const X = x * B.r[0] + y * B.r[1] + z * B.r[2], Y = x * B.u[0] + y * B.u[1] + z * B.u[2], Z = x * B.f[0] + y * B.f[1] + z * B.f[2];
    if (Z < -0.6) return null; const q = 2 / (1 + Z); return [cx + X * q * scale, cy - Y * q * scale];
  };
  const sunAlt = F.sunHor.alt, dark = S.layers.daylight && ATMOSPHERES[S.obsBody] ? Math.max(0, Math.min(1, -sunAlt / 12)) : 1;
  skyBackground(B, w, h, scale, sunAlt); F.skyDark = dark;
  const air = ATMOSPHERES[S.obsBody] && !ATMOSPHERES[S.obsBody].overcast;
  if (dark > 0.05) {
    const r = F.toHor.rot, st = S.stars;
    if (S.layers.milkyway) drawGalacticBand((x, y, z) => { rot(r, x, y, z, Q); return Q[2] < 0 ? null : proj(Q[0], Q[1], Q[2]); }, dark * 1.3, scale * D2R);
    // Twinkling: the air bends starlight, more near the horizon where the path through it is longer. Off with reduced motion and where there is no air.
    const tw = twinkleOn() ? performance.now() / 1000 : 0;
    if (st && S.layers.stars) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < st.mag.length; i++) {
        rot(r, st.v[i * 3], st.v[i * 3 + 1], st.v[i * 3 + 2], Q); if (Q[2] < 0) continue;
        const p = proj(Q[0], Q[1], Q[2]); if (!p || p[0] < -20 || p[1] < -20 || p[0] > w + 20 || p[1] > h + 20) continue;
        const m = st.mag[i], ext = air ? 0.25 / Math.max(0.06, Q[2]) - 0.25 : 0; // extinction in magnitudes, about 0.25 per air mass
        let k = dark;
        if (tw) { const amp = 0.12 + 0.4 * (1 - Q[2]) ** 3, ph = i * 2.399; k *= 1 + amp * (0.6 * Math.sin(tw * (7 + (i % 7)) + ph) + 0.4 * Math.sin(tw * (13.3 + (i % 5)) + ph * 1.7)); }
        if (!stars.draw(ctx, p[0], p[1], m + ext, st.col[i], k)) continue;
        const hip = st.rows[i][0], pn = S.layers.packStars ? S.packs.starNames.get(hip) : null;
        const nm = pn ? pn.record.name_ar : m < 1.6 && st.names[hip] ? st.names[hip][0] : null;
        if (nm) { ctx.globalAlpha = dark; label(nm, p[0], p[1], pn ? '#f2c46d' : '#9aa3c7'); }
        if (m < 4.5 || pn) pick(p[0], p[1], Math.max(1, 3.2 - m * 0.45), { kind: 'star', i });
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  if (F.satOn && F.onEarth) {
    const [, lat, lon] = S.obs || PLACES[S.place], gd = { latitude: lat * D2R, longitude: lon * D2R, height: 0 };
    for (const sg of S.sats.values()) {
      if (!S.layers[sg.key]) continue; const dot = dotSprite(SAT_GROUPS[sg.key]);
      for (let i = 0; i < sg.recs.length; i++) {
        if (!sg.ok[i]) continue;
        const la = ecfToLookAngles(gd, { x: sg.pos[i * 3], y: sg.pos[i * 3 + 1], z: sg.pos[i * 3 + 2] }); if (la.elevation < 0) continue;
        const p = proj(...horVec(la.azimuth / D2R, la.elevation / D2R)); if (!p) continue;
        ctx.drawImage(dot, p[0] - 1.6, p[1] - 1.6, 3.2, 3.2); if (sg.key !== 'starlink') pick(p[0], p[1], 3, { kind: 'sat', g: sg, i });
        if (sg.key === 'stations') label(CRAFT[sg.recs[i].id]?.[1] || sg.recs[i].name, p[0], p[1], '#e8ecf8');
      }
    }
  }
  for (const b of ['Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Moon']) {
    if (b === 'Mercury') applyBloom(); // after the stars and the Sun, before the lit bodies
    if (b === S.obsBody) continue;
    if ((b === 'Moon' && !S.layers.moon) || (b !== 'Moon' && b !== 'Sun' && !S.layers.planets)) continue;
    const hz = b === 'Sun' ? F.sunHor : horOf(b); if (hz.alt < -1) continue;
    const p = proj(...horVec(hz.az, hz.alt)); if (!p) continue;
    // Direction to the Sun as light on a disc: towards the Sun's place on screen, tilted by the phase angle.
    let lr = 0; // label offset for bodies drawn as discs
    const sunLight = () => { const sp = proj(...horVec(F.sunHor.az, F.sunHor.alt)) || [p[0] + 1, p[1]], an = Math.atan2(sp[1] - p[1], sp[0] - p[0]), ph = phaseAngle(b) * D2R; return [Math.cos(an) * Math.sin(ph), -Math.sin(an) * Math.sin(ph), Math.cos(ph)]; };
    if (b === 'Sun') drawSun(ctx, p[0], p[1], Math.max(2.5, (0.2666 / Math.max(0.3, A.HelioVector(S.obsBody, F.t).Length())) * D2R * scale * 2), 1.4, air ? 0.3 + 0.7 * dark : 1); // 0.2666 deg: the Sun's angular radius at 1 AU
    else if (b === 'Moon') {
      const r = Math.max(6, (F.onEarth ? 0.26 : 0.05) * D2R * scale * 2), lit = (1 + Math.cos(phaseAngle(b) * D2R)) / 2; lr = r;
      if (air && F.onEarth) glowDot(p[0], p[1], r * 0.9, [0.75, 0.8, 0.95], (0.08 + 0.3 * lit) * dark); // moonlight scattered by the air around the Moon
      // The Moon hides the stars behind it, but in a bright sky the air in front shows over its dark side, so its light is added to the sky.
      ctx.save(); ctx.globalAlpha = air ? dark : 1; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(p[0], p[1], r * 0.97, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'lighter'; drawSphere(ctx, 'Moon', p[0], p[1], r, sunLight(), DPR, F.onEarth ? earthshine() : null, 1.5); ctx.restore();
    } else if (b === 'Earth' && S.obsBody === 'Moon') {
      lr = Math.max(8, 0.95 * D2R * scale * 2); drawSphere(ctx, 'Earth', p[0], p[1], lr, sunLight(), DPR);
    } else drawPlanet(b, p[0], p[1], 2.6, [0, 0, 1], b === 'Saturn' ? skySaturnPole(proj, p, hz) : null);
    pick(p[0], p[1], b === 'Moon' ? Math.max(10, lr) : 4, { kind: 'body', name: b }); label(b, p[0] + lr * 0.75, p[1] - lr * 0.75, '#e6e9f7');
  }
  ctx.beginPath(); let hz = false;
  for (let az = 0; az <= 360; az += 1) { const p = proj(...horVec(az, 0)); if (!p) { hz = false; continue; } hz ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); hz = true; }
  ctx.strokeStyle = 'rgba(160,170,200,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.globalAlpha = 1;
  for (const [n, az] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) { const p = proj(...horVec(az, 0)); if (p) label(n, p[0], p[1], '#f2c46d', '600 13px Inter, system-ui, sans-serif', -4, 18); }
}
let bloomed = false;
/** The bloom pass on High, once per frame, over what has been drawn so far (stars, glows, the Sun). */
function applyBloom() { if (bloomed) return; bloomed = true; if (G.set.bloom) bloom.apply(ctx, canvas, S.mode === 'sky' ? 0.5 * (0.3 + 0.7 * (F.skyDark ?? 1)) : 0.65, S.mode === 'sky' ? 3 : 2); }
const twinkleOn = () => !reduced && S.mode === 'sky' && ATMOSPHERES[S.obsBody] && !ATMOSPHERES[S.obsBody].overcast;

/** Saturn's ring plane as seen in the sky: its pole carried into the horizon frame and onto the screen around the planet. */
function skySaturnPole(proj, p, hz) {
  const pole = rot(F.toHor.rot, ...SATURN_POLE, [0, 0, 0]), d = horVec(hz.az, hz.alt), k = pole[0] * d[0] + pole[1] * d[1] + pole[2] * d[2];
  const off = [d[0] + 0.002 * (pole[0] - k * d[0]), d[1] + 0.002 * (pole[1] - k * d[1]), d[2] + 0.002 * (pole[2] - k * d[2])], q = proj(...off);
  if (!q) return null;
  const sx = q[0] - p[0], sy = -(q[1] - p[1]), sl = Math.hypot(sx, sy) || 1, inPlane = Math.sqrt(Math.max(0, 1 - k * k));
  const toSun = directionTo(A, 'Saturn', 'Sun', F.t), toObs = directionTo(A, 'Saturn', S.obsBody, F.t), pe = SATURN_POLE;
  const sunSide = Math.sign(pe[0] * toSun[0] + pe[1] * toSun[1] + pe[2] * toSun[2]) === Math.sign(pe[0] * toObs[0] + pe[1] * toObs[1] + pe[2] * toObs[2]);
  return { pole: [(sx / sl) * inPlane, (sy / sl) * inPlane, -k], sunSide };
}

/** Phase angle (degrees) of a body seen from the current observer body. */
function phaseAngle(b) {
  const toSun = directionTo(A, b, 'Sun', F.t), toObs = directionTo(A, b, S.obsBody, F.t);
  const c = (toSun[0] * toObs[0] + toSun[1] * toObs[1] + toSun[2] * toObs[2]) / (Math.hypot(...toSun) * Math.hypot(...toObs));
  return Math.acos(Math.max(-1, Math.min(1, c))) / D2R;
}

function skyBackground(B, w, h, scale, sunAlt) {
  const atm = ATMOSPHERES[S.obsBody], key = `${S.obsBody},${w}x${h},${S.sky.az.toFixed(1)},${S.sky.alt.toFixed(1)},${S.sky.fov.toFixed(1)},${sunAlt.toFixed(1)},${F.sunHor.az.toFixed(0)},${S.layers.daylight}`;
  if (key !== S.bgKey) {
    S.bgKey = key;
    const sv = horVec(F.sunHor.az, sunAlt), sl = [sv[0], -sv[1], sv[2]], useAtm = atm && S.layers.daylight;
    const dir = (gw, gh, i, j) => {
      const sx = (((i + 0.5) / gw) * w - w / 2) / scale, sy = -(((j + 0.5) / gh) * h - h / 2) / scale, r2 = sx * sx + sy * sy;
      const Z = (4 - r2) / (4 + r2), X = (sx * (1 + Z)) / 2, Y = (sy * (1 + Z)) / 2;
      return [X * B.r[0] + Y * B.u[0] + Z * B.f[0], X * B.r[1] + Y * B.u[1] + Z * B.f[1], X * B.r[2] + Y * B.u[2] + Z * B.f[2]];
    };
    // Sky colour at low resolution (the scattering model is smooth), ground mask at a finer one.
    const gw = 128, gh = Math.max(8, Math.round((gw * h) / w)); S.bg.width = gw; S.bg.height = gh;
    const c2 = S.bg.getContext('2d'), img = c2.createImageData(gw, gh), d = img.data, rad = [0, 0, 0];
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const v = dir(gw, gh, i, j), q = (j * gw + i) * 4; d[q + 3] = 255;
      if (useAtm) { skyRadiance(atm, [v[0], -v[1], Math.max(0.002, v[2])], sl, rad); d[q] = Math.max(4, tone(rad[0])); d[q + 1] = Math.max(6, tone(rad[1])); d[q + 2] = Math.max(16, tone(rad[2])); }
      else { d[q] = 4; d[q + 1] = 6; d[q + 2] = 16; }
    }
    c2.putImageData(img, 0, 0);
    S.ground ||= document.createElement('canvas');
    const mw = Math.min(640, Math.round(w / 2)), mh = Math.max(8, Math.round((mw * h) / w)); S.ground.width = mw; S.ground.height = mh;
    const g2 = S.ground.getContext('2d'), gi = g2.createImageData(mw, mh), gd = gi.data, lit = S.layers.daylight ? Math.max(0, Math.min(1, (sunAlt + 6) / 16)) : 0;
    const gc = S.obsBody === 'Mars' ? [70, 40, 26] : S.obsBody === 'Moon' || S.obsBody === 'Mercury' ? [52, 52, 54] : S.obsBody === 'Venus' ? [60, 40, 18] : !['Earth'].includes(S.obsBody) ? [30, 30, 40] : [18, 30, 20];
    for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
      const v = dir(mw, mh, i, j); if (v[2] >= 0) continue;
      const q = (j * mw + i) * 4, k = 0.35 + 0.65 * lit; gd[q] = gc[0] * k; gd[q + 1] = gc[1] * k; gd[q + 2] = gc[2] * k; gd[q + 3] = 255;
    }
    g2.putImageData(gi, 0, 0);
  }
  ctx.imageSmoothingEnabled = true; ctx.drawImage(S.bg, 0, 0, w, h); ctx.drawImage(S.ground, 0, 0, w, h);
}

// ---------- Earth care ----------
function careValue(ind, year) {
  const m = sample(ind.measured, year); if (m != null) return { v: m, measured: true };
  const last = ind.measured[ind.measured.length - 1];
  if (ind.projections && year > last[0]) {
    const pts = [last, ...ind.projections.scenarios[S.scenario]], end = pts[pts.length - 1][0];
    return { v: sample(pts, Math.min(year, end)), measured: false, projection: S.scenario, clamped: year > end };
  }
  return null;
}
function careNow() {
  const t = S.impact?.indicators.find((i) => i.id === 'temperature'); if (!t) return null;
  const c = careValue(t, F.year ?? yearOf(clock.t)); return c ? careBand(c.v, t.scale) : null;
}
function a(href, text, cls) { const el = document.createElement('a'); el.href = href; el.textContent = text; el.target = '_blank'; el.rel = 'noopener'; if (cls) el.className = cls; return el; }
function renderCare() {
  const box = $('care-list'); if (!S.impact || !box) return;
  const y = yearOf(clock.t); box.textContent = '';
  for (const ind of S.impact.indicators) {
    const c = careValue(ind, y), li = document.createElement('li'), band = ind.scale && c ? careBand(c.v, ind.scale) : null;
    const n = document.createElement('span'); n.className = 'ci-name'; n.textContent = ind.name;
    const v = document.createElement('span'); v.className = 'ci-val'; v.textContent = c ? `${c.v.toFixed(ind.digits)} ${ind.unit}` : 'No data for this year';
    if (band) v.dataset.band = band;
    const kd = document.createElement('span'); kd.className = 'ci-kind'; kd.textContent = c ? (c.measured ? 'Measured' : `Projection, ${c.projection}${c.clamped ? ', 2081–2100 average' : ''}`) : '';
    li.append(n, v, kd, a(ind.url, ind.source, 'ci-src'));
    if (ind.scale) li.append(a(ind.scale.url, `Green below ${ind.scale.green} ${ind.unit}, red above ${ind.scale.red} ${ind.unit}: ${ind.scale.source}`, 'ci-src'));
    if (c && !c.measured) li.append(a(ind.projections.url, ind.projections.source, 'ci-src'));
    box.append(li);
  }
}

// ---------- timeline ----------
function syncTimeline() {
  const y = yearOf(clock.t), sl = $('year');
  if (document.activeElement !== sl) sl.value = String(Math.max(TL_MIN, Math.min(TL_MAX, y)));
  $('year-out').textContent = String(Math.floor(y));
  const lastMeasured = S.impact ? Math.max(...S.impact.indicators.map((i) => i.measured[i.measured.length - 1][0])) : 2025;
  $('year-kind').textContent = y > new Date().getUTCFullYear() + 1 ? 'Projections' : `Data to ${lastMeasured}`;
}
function renderEvents() {
  const box = $('events'); box.textContent = '';
  for (const { record } of S.layers.packEvents ? S.packs.events : []) {
    const y = record.when.year; if (y < TL_MIN || y > TL_MAX) continue;
    const b = document.createElement('button'); b.type = 'button'; b.className = `ev ev-${record.kind}`; b.style.left = `${((y - TL_MIN) / (TL_MAX - TL_MIN)) * 100}%`;
    b.title = `${record.title} (${record.when.approx ? 'about ' : ''}${y})`; b.setAttribute('aria-label', b.title);
    b.addEventListener('click', () => { clock.toYear(y); select({ kind: 'event', record }); S.dirty = true; });
    box.append(b);
  }
}

// ---------- info card ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rows = (list) => list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
const srcLink = (s) => (s ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : '');
const fmtKm = (km) => (km > 1e7 ? `${(km / AU_KM).toFixed(3)} AU` : `${Math.round(km).toLocaleString('en')} km`);
function select(obj) { S.selected = obj; renderInfo(); S.dirty = true; }

function renderInfo() {
  const box = $('info'), o = S.selected;
  if (!o) { placeModel(box, null); box.hidden = true; return; }
  let title = '', live = [], fixed = [], src = [], objId = null, extra = '';
  const t = A.MakeTime(new Date(clock.t));
  if (o.kind === 'body') {
    const b = o.name; title = b; objId = b.toLowerCase(); fixed = BODIES[b].facts; src = [BODIES[b].source, SOURCES.ephemeris];
    if (b !== 'Earth') {
      const gv = A.GeoVector(b, t, true), eq = A.EquatorFromVector(gv);
      live.push(['Distance from Earth', fmtKm(gv.Length() * AU_KM)], ['Constellation', A.Constellation(eq.ra, eq.dec).name]);
      if (b !== 'Sun') { const il = A.Illumination(b, t); live.push(['Lit', `${Math.round(il.phase_fraction * 100)}%`], ['Brightness', `magnitude ${il.mag.toFixed(1)}`]); }
      if (S.mode === 'sky') {
        const hz = horOf(b, t); live.push(['Altitude', `${hz.alt.toFixed(1)}°`], ['Azimuth', `${hz.az.toFixed(1)}°`]);
        const rise = A.SearchRiseSet(b, F.observer, +1, t, 1.1), set = A.SearchRiseSet(b, F.observer, -1, t, 1.1);
        if (rise) live.push(['Next rise', stamp(rise.date, tz)]); if (set) live.push(['Next set', stamp(set.date, tz)]);
      }
    } else live.push(['Distance from the Sun', fmtKm(Math.hypot(...F.helio.Earth) * AU_KM)]);
  } else if (o.kind === 'star') {
    const [hip, ra, dec, mag] = S.stars.rows[o.i], nm = S.stars.names[hip];
    title = nm ? nm[0] : `HIP ${hip}`; objId = `hip:${hip}`;
    live = [['Catalogue', `HIP ${hip}`], ['Magnitude', mag.toFixed(2)], ['Constellation', A.Constellation(ra / 15, dec).name]]; src = [SOURCES.hipparcos];
    const st = item(`/v1/star/${hip}`, renderInfo);
    if (st?.data?.arabic) { const a = st.data.arabic; extra = `<section class="pk"><p class="ar" lang="ar" dir="rtl">${esc(a.script)}</p><p>${esc(a.transliteration)}${a.meaning ? `: ${esc(a.meaning)}` : ''}</p><p class="cite">${esc(st.data.sources.join(', '))}</p>${supportHtml(st.data.support, `star:${hip}`)}${noticeHtml(st)}</section>`; }
  } else if (o.kind === 'near') {
    const [x, y, z, am, , hip, name] = S.near.rows[o.i], d = Math.hypot(x, y, z);
    title = name || `HIP ${hip}`; objId = hip ? `hip:${hip}` : null;
    live = [['Distance', `${(d * 3.26156).toFixed(1)} light years (${d.toFixed(2)} pc)`], ['Absolute magnitude', am.toFixed(2)]];
    if (hip) live.push(['Catalogue', `HIP ${hip}`]);
    src = [SOURCES.hyg];
  } else if (o.kind === 'sat') {
    const s = o.g.recs[o.i], p = o.g.pos; title = CRAFT[s.id]?.[0] || s.name; objId = `norad:${s.id}`;
    live = [['Group', o.g.name], ['Height', `${Math.round(Math.hypot(p[o.i * 3], p[o.i * 3 + 1], p[o.i * 3 + 2]) - EARTH_KM).toLocaleString('en')} km`], ['Orbit', `${(1440 / s.mm).toFixed(1)} minutes`], ['Orbital data', `${s.epoch.slice(0, 16).replace('T', ' ')} UTC`]];
    if (CRAFT[s.id]) live.push(['Catalogue', `${s.name}, NORAD ${s.id}`]);
    src = [SOURCES.celestrak];
  } else if (o.kind === 'aircraft') {
    const ac = LIVE.air.data?.list.find((x) => x.hex === o.hex);
    title = ac ? ac.flight || ac.reg || o.hex.toUpperCase() : o.hex.toUpperCase();
    live = ac ? [
      ...(ac.flight ? [['Callsign', ac.flight]] : []), ...(ac.reg ? [['Registration', ac.reg]] : []), ...(ac.type ? [['Type', ac.type]] : []),
      ...(CATEGORY[ac.category] ? [['Category', CATEGORY[ac.category]]] : []), ['Altitude', altText(ac)], ['Ground speed', speedText(ac)],
      ...(ac.track != null ? [['Track', `${Math.round(ac.track)}°`]] : []), ['ICAO address', ac.hex.toUpperCase()],
      ['Last position', `${Math.round((Date.now() - LIVE.airAt) / 1000 + ac.seen)} s ago`],
    ] : [['Status', 'Not in the latest aircraft data']];
    src = [SOURCES.adsblol];
  } else if (o.kind === 'quake') {
    const q = LIVE.quakes.data?.list.find((x) => (x.id || String(x.time)) === o.id), ago = q ? (Date.now() - q.time) / 60000 : 0;
    title = q ? `Magnitude ${q.mag.toFixed(1)} earthquake` : 'Earthquake';
    live = q ? [
      ['Place', q.place || 'Not given'], ['Magnitude', `${q.mag.toFixed(1)}${q.magType ? ` (${q.magType})` : ''}`], ['Depth', q.depth != null ? `${q.depth.toFixed(1)} km` : 'Not given'],
      ['Time', `${stamp(new Date(q.time), tz)}, ${ago < 90 ? `${Math.max(0, Math.round(ago))} minutes` : `${Math.round(ago / 60)} hours`} ago`],
      ...(q.tsunami ? [['Tsunami flag', 'Set by the USGS for a large event at sea; it does not mean that a tsunami happened']] : []),
    ] : [['Status', 'Not in the latest earthquake data']];
    src = [q?.url ? { title: 'USGS event page', url: q.url } : null, SOURCES.usgs];
  } else if (o.kind === 'galactic-centre') { title = 'Galactic centre'; objId = 'galactic-centre'; fixed = GALACTIC_CENTRE.facts; src = [GALACTIC_CENTRE.source]; }
  else if (o.kind === 'event') { const r = o.record; title = r.title; live = [['When', `${r.when.approx ? 'about ' : ''}${r.when.year}${r.when.end ? `–${r.when.end}` : ''}`], ['Kind', r.kind]]; }
  const items = o.kind === 'event' ? [{ record: o.record, type: 'timeline' }] : S.packs.byObject.get(objId) || [];
  const tb = o.kind === 'body' && TERRAIN_SOURCE[o.name] ? o.name : null, tg = tb ? terrainOf(tb) : null;
  const mini = tg ? `<figure class="mini"><canvas width="440" height="440" aria-label="${esc(tb)} as seen from Earth now"></canvas><figcaption>As seen from Earth now, north up. Shaded relief from ${TERRAIN_SOURCE[tb]}.</figcaption></figure>` : '';
  const mid = modelOf(o);
  box.innerHTML = `<button type="button" class="x" aria-label="Close">×</button><h2>${esc(title)}</h2>${mini}${mid ? '<div class="model-slot"></div>' : ''}<dl>${rows(live)}${rows(fixed)}</dl>${extra}${items.map(packHtml).join('')}<p class="src">${src.filter(Boolean).map(srcLink).join(' · ')}</p>`;
  box.querySelector('.x').addEventListener('click', () => select(null));
  if (tg) drawBodyGlobe(box.querySelector('.mini canvas'), tb, tg, t);
  placeModel(box, mid);
  box.hidden = false;
}

// ---------- spacecraft models (js/model-view.js, three.js and the models load when one is first shown) ----------
let modelView = null;
const view3d = () => (modelView ||= import('./model-view.js'));
/** Aircraft types (ICAO designators) with a model in assets/models/. */
const AIRCRAFT_MODEL = { GLHK: 'global-hawk' };
const modelOf = (o) => (o?.kind === 'sat' ? (CRAFT[o.g.recs[o.i].id] ? CRAFT[o.g.recs[o.i].id][2] : GROUP_MODEL[o.g.key]) || null
  : o?.kind === 'aircraft' ? AIRCRAFT_MODEL[LIVE.air.data?.list.find((x) => x.hex === o.hex)?.type] || null : null);
const modelCredit = (e) => (e.author === 'NASA' ? 'Model: NASA 3D Resources, public domain' : 'Drawn for Falakun');
const modelCaption = (e) => `${e.illustrative ? 'Illustration, not this spacecraft' : esc(e.title)}${e.size ? `, ${esc(e.size)}` : ''}. ${modelCredit(e)}.`;
const KIND = { station: 'Space station', telescope: 'Space telescope', satellite: 'Satellite', capsule: 'Crewed capsule', rocket: 'Rocket', lander: 'Lander', rover: 'Rover', astronaut: 'Astronaut', aircraft: 'Aircraft' };
const noGl = 'This browser has 3D drawing (WebGL) switched off, so the model is not shown.';
/**
 * A model view as a figure: a stage that the view draws into and a caption. The figure is kept across the
 * card's once-a-second redraw, so the model keeps turning; it is freed when the card shows something else.
 */
function modelFigure(id, opts) {
  const fig = document.createElement('figure'); fig.className = 'model'; fig.dataset.model = id;
  fig.innerHTML = '<div class="model-stage"></div><figcaption>Loading the 3D model…</figcaption>';
  const cap = fig.lastElementChild;
  fig.ready = view3d().then(async (m) => {
    const e = await m.model(id); if (!e) throw new Error(`no model ${id}`);
    if (!fig.isConnected) return e; // replaced before three.js arrived
    try { fig.view = m.mount(fig.firstElementChild, e, opts); } catch { fig.classList.add('no-gl'); cap.textContent = noGl; return e; }
    await fig.view.ready; cap.innerHTML = opts.caption ? opts.caption(e) : modelCaption(e); return e;
  }).catch((err) => { console.warn('[models]', err); fig.classList.add('no-gl'); cap.textContent = 'The 3D model could not be loaded.'; });
  return fig;
}
const card3d = { id: null, fig: null };
function placeModel(box, id) {
  if (card3d.id !== id) {
    card3d.fig?.view?.dispose(); card3d.fig?.remove(); card3d.fig = null; card3d.id = id;
    if (id) {
      card3d.fig = modelFigure(id, { spin: true, active: () => !S.flightOpen, caption: (e) => `${modelCaption(e)} <button type="button" class="link" data-models="${esc(e.id)}">All 3D models</button>` });
      card3d.fig.addEventListener('click', (ev) => { const b = ev.target.closest('[data-models]'); if (b) openModels(b.dataset.models); });
    }
  }
  const slot = box.querySelector('.model-slot');
  if (slot && card3d.fig) slot.replaceWith(card3d.fig);
}

// The Spacecraft models sheet: every model in assets/models/, one shown at a time, turned by drag or arrow keys.
const gallery = { fig: null, id: null };
async function openModels(id) {
  const dlg = $('models'), list = $('models-list');
  if (!dlg.open) dlg.showModal();
  let all = [];
  try { all = (await (await view3d()).models()).models; } catch (err) { console.warn('[models]', err); list.innerHTML = '<li>The model list could not be loaded.</li>'; return; }
  if (!list.childElementCount) {
    list.innerHTML = all.map((e) => `<li><button type="button" data-id="${esc(e.id)}" aria-pressed="false"><b>${esc(e.title)}</b><span>${esc(KIND[e.kind] || e.kind)}${e.size ? ` · ${esc(e.size)}` : ''} · ${Number(e.triangles).toLocaleString('en')} triangles · ${Math.round(e.bytes / 1024)} KB</span></button></li>`).join('');
  }
  showModel(all.some((e) => e.id === id) ? id : all[0]?.id);
}
function showModel(id) {
  if (!id || gallery.id === id) return;
  gallery.fig?.view?.dispose(); gallery.fig?.remove(); gallery.id = id;
  for (const b of $('models-list').querySelectorAll('button[data-id]')) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  gallery.fig = modelFigure(id, { spin: true, drag: true, caption: (e) => `<b>${esc(e.title)}</b>. ${e.note ? esc(e.note) : ''} ${modelCredit(e)}: ${e.source.page ? `<a href="${esc(e.source.page)}" target="_blank" rel="noopener">${esc(e.source.name)}</a>` : esc(e.source.name)}. Drag or use the arrow keys to turn it.` });
  $('models-stage').replaceChildren(gallery.fig);
}
function closeModels() { gallery.fig?.view?.dispose(); gallery.fig?.remove(); gallery.fig = null; gallery.id = null; }

// ---------- items from the Falakun data service ----------
const remote = new Map();
/** One item from the data service, fetched once per visit; re-renders when it arrives. */
function item(path, redraw) {
  if (!DATA.enabled()) return null;
  if (!remote.has(path)) { remote.set(path, 'loading'); DATA.get(path).then((j) => { remote.set(path, j); redraw(); }); }
  const v = remote.get(path); return v === 'loading' ? null : v;
}
const noticeHtml = (j) => `<p class="notice">${esc(j.notice)}</p>`;

// ---------- Moon and Mars terrain ----------
const TERRAIN_SOURCE = { Moon: 'NASA LRO LOLA', Mars: 'NASA MGS MOLA' };
function terrainOf(b) {
  if (S.terrain[b] === undefined) {
    S.terrain[b] = null;
    getPixels(`data/relief/${b.toLowerCase()}.png`).then(({ rgba, w, h }) => { S.terrain[b] = reliefGrid(rgba, w, h); if (S.selected?.name === b) renderInfo(); }).catch(() => {});
  }
  return S.terrain[b];
}
/**
 * Draws a body as seen from Earth: north up, east to the left, lit by the Sun, with relief shading.
 * Orientation from the IAU WGCCRE rotation elements; positions from Astronomy Engine.
 */
function drawBodyGlobe(cv, body, grid, t) {
  const N = cv.width, g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data;
  const gv = A.GeoVector(body, t, true), dist = gv.Length(), zs = [-gv.x / dist, -gv.y / dist, -gv.z / dist]; // from the body towards Earth
  const up0 = [0, 0, 1], k0 = up0[0] * zs[0] + up0[1] * zs[1] + up0[2] * zs[2], upR = [up0[0] - k0 * zs[0], up0[1] - k0 * zs[1], up0[2] - k0 * zs[2]];
  const ul = Math.hypot(...upR), up = upR.map((x) => x / ul), right = [up[1] * zs[2] - up[2] * zs[1], up[2] * zs[0] - up[0] * zs[2], up[0] * zs[1] - up[1] * zs[0]];
  const hv = A.HelioVector(body, t), hl = hv.Length(), sun = [-hv.x / hl, -hv.y / hl, -hv.z / hl];
  const ax = A.RotationAxis(body, t), P = [ax.north.x, ax.north.y, ax.north.z], Wr = ax.spin * D2R;
  const nn = [-P[1], P[0], 0], nl = Math.hypot(nn[0], nn[1]) || 1, n = nn.map((x) => x / nl), q = [P[1] * n[2] - P[2] * n[1], P[2] * n[0] - P[0] * n[2], P[0] * n[1] - P[1] * n[0]];
  const Mx = n.map((x, i) => x * Math.cos(Wr) + q[i] * Math.sin(Wr)), E90 = [P[1] * Mx[2] - P[2] * Mx[1], P[2] * Mx[0] - P[0] * Mx[2], P[0] * Mx[1] - P[1] * Mx[0]];
  const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sB = [dt(sun, Mx), dt(sun, E90), dt(sun, P)]; // Sun in body-fixed axes
  const tint = body === 'Mars' ? [196, 118, 78] : [168, 166, 160], span = body === 'Mars' ? 12000 : 9000;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const px = (2 * (i + 0.5)) / N - 1, py = 1 - (2 * (j + 0.5)) / N, r2 = px * px + py * py; if (r2 > 1) continue;
    const pz = Math.sqrt(1 - r2), sv = [px * right[0] + py * up[0] + pz * zs[0], px * right[1] + py * up[1] + pz * zs[1], px * right[2] + py * up[2] + pz * zs[2]];
    const bx = dt(sv, Mx), by = dt(sv, E90), bz = dt(sv, P), lat = Math.asin(Math.max(-1, Math.min(1, bz))) / D2R, lon = Math.atan2(by, bx) / D2R;
    const h = sampleGrid(grid, lat, lon), [ge, gn] = slope(grid, lat, lon, body === 'Mars' ? 3389500 : 1737400), kx = 4;
    const cl = Math.cos(lat * D2R), sl = Math.sin(lat * D2R), co = Math.cos(lon * D2R), so = Math.sin(lon * D2R);
    const sUp = cl * co * sB[0] + cl * so * sB[1] + sl * sB[2], sE = -so * sB[0] + co * sB[1], sN = -sl * co * sB[0] - sl * so * sB[1] + cl * sB[2];
    const nx = -ge * kx, ny = -gn * kx, len = Math.hypot(nx, ny, 1), lam = Math.max(0, (nx * sE + ny * sN + sUp) / len) * (sUp > -0.02 ? 1 : 0);
    const shade = 0.035 + 1.05 * lam, alb = 0.78 + 0.32 * Math.max(-1, Math.min(1, h / span)), q4 = (j * N + i) * 4;
    d[q4] = Math.min(255, tint[0] * alb * shade); d[q4 + 1] = Math.min(255, tint[1] * alb * shade); d[q4 + 2] = Math.min(255, tint[2] * alb * shade); d[q4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
function packHtml({ record: r, type }) {
  let body = '';
  if (type === 'verses' || type === 'hadith') body = `<p class="ar" lang="ar" dir="rtl">${esc(r.arabic)}</p>${r.translation ? `<p>${esc(r.translation.text)}</p><p class="by">${esc(r.translation.translator)}, ${esc(r.translation.licence)}</p>` : ''}`;
  else if (type === 'star-names') body = `<p class="ar" lang="ar" dir="rtl">${esc(r.name_ar)}</p>${r.transliteration ? `<p>${esc(r.transliteration)}${r.meaning ? `: ${esc(r.meaning)}` : ''}</p>` : ''}`;
  else if (type === 'navigation') body = `<p>${esc(r.name)}${r.method ? `: ${esc(r.method)}` : ''}</p>`;
  else if (r.note) body = `<p>${esc(r.note)}</p>`;
  const s = r.source; return `<section class="pk">${body}<p class="cite">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.citation)}</a>` : esc(s.citation)}</p></section>`;
}

// ---------- layers and credits ----------
const LAYER_GROUPS = () => [
  ['Space', [['milkyway', 'Milky Way', '#aab4e6'], ['stars', 'Stars', '#e8ecf8', S.stars?.rows.length], ['near', 'Nearby stars in 3D', '#cfd8ff', S.near?.rows.length], ['planets', 'Sun and planets', '#ffd27a', 8], ['moon', 'Moon', '#d9dbe4']]],
  ['Satellites', Object.entries(SAT_GROUPS).map(([k, c]) => [k, S.sats.get(k)?.name || SAT_GROUP_NAME[k] || k.toUpperCase(), c, S.sats.get(k)?.recs.length ?? (k === 'stations' && S.satFetched ? 0 : undefined)])],
  ['Weather', WEATHER_LAYERS.map(([k, n, c]) => [k, n, c, null])],
  ['Live data', [['aircraft', 'Aircraft (live)', ALT_BANDS[4][1], liveNote('aircraft')], ['quakes', 'Earthquakes, past day', '#ff9a5a', liveNote('quakes')]]],
  ['True shape', [['relief', 'Relief and sea floor', '#86704c', S.shape.relief ? null : 0], ['geoid', 'Geoid height', '#ec9670', S.shape.geoid ? null : 0]]],
  ['Earth care', [['care', 'Caretaking colour on Earth', '#3ccf8e']]],
  ['Data packs', [['packStars', 'Star names', '#f2c46d', S.packs.starNames.size], ['packRoutes', 'Navigation routes', '#f2c46d', S.packs.routes.length], ['packEvents', 'Timeline events', '#f2c46d', S.packs.events.length]]],
];
const openGroups = new Set(['Space', 'Satellites']);
function renderLayers() {
  const box = $('layers'); box.textContent = '';
  { // Graphics: Auto follows the device and the frame rate; the choice is kept on this device.
    const sec = document.createElement('section'), head = document.createElement('div'), row = document.createElement('label'), note = document.createElement('p');
    head.className = 'lg-head lg-fixed'; head.textContent = 'Graphics';
    row.className = 'lr sc'; row.innerHTML = `<span>Quality</span><select id="graphics" aria-label="Graphics quality">${PRESETS.map((k) => `<option value="${k}"${k === G.preset ? ' selected' : ''}>${PRESET_LABEL[k]}</option>`).join('')}</select>`;
    row.querySelector('select').addEventListener('change', (e) => setPreset(e.target.value));
    note.className = 'lg-note'; note.innerHTML = 'Auto picks from this device and steps down when frames run slow. High adds glow and many more stars; Low keeps phones smooth. <span id="graphics-now"></span>';
    const list = document.createElement('div'); list.className = 'lg-list'; list.append(row, note); sec.append(head, list); box.append(sec);
  }
  for (const [group, items] of LAYER_GROUPS()) {
    const sec = document.createElement('section'), head = document.createElement('button'), list = document.createElement('div');
    head.type = 'button'; head.className = 'lg-head'; head.textContent = group; head.setAttribute('aria-expanded', String(openGroups.has(group)));
    list.className = 'lg-list'; list.hidden = !openGroups.has(group);
    head.addEventListener('click', () => { const o = list.hidden; list.hidden = !o; head.setAttribute('aria-expanded', String(o)); o ? openGroups.add(group) : openGroups.delete(group); });
    for (const [k, name, color, count] of items) {
      const id = `l-${k}`, row = document.createElement('label'); row.className = 'lr'; row.htmlFor = id;
      const empty = (group === 'Data packs' || group === 'True shape' || group === 'Satellites') && count === 0 || (group === 'Data packs' && !count), why = group === 'Data packs' ? 'Not connected' : 'Not loaded';
      const note = empty ? why : typeof count === 'string' ? count : count != null ? Number(count).toLocaleString('en') : '';
      row.innerHTML = `<input type="checkbox" role="switch" id="${id}"${S.layers[k] ? ' checked' : ''}${empty ? ' disabled' : ''}><i style="background:${color}"></i><span>${esc(name)}</span><b${group === 'Live data' ? ` id="lc-${k}"` : ''}>${esc(note)}</b>`;
      row.firstChild.addEventListener('change', (e) => {
        S.layers[k] = e.target.checked; S.satT = 0; if (k === 'starlink' && e.target.checked) loadStarlink(); if (k === 'packEvents') renderEvents();
        if (!e.target.checked && S.selected?.kind === { aircraft: 'aircraft', quakes: 'quake' }[k]) select(null);
        S.dirty = true;
      });
      list.append(row);
    }
    if (group === 'True shape') {
      const sc = document.createElement('label'); sc.className = 'lr sc'; sc.innerHTML = `<span>Shape</span><select id="shape-mode" aria-label="Shape">${Object.entries(SHAPES).map(([k, m]) => `<option value="${k}"${k === S.shape.mode ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>`;
      sc.querySelector('select').addEventListener('change', (e) => { S.shape.mode = e.target.value; S.dirty = true; });
      const note = document.createElement('p'); note.className = 'lg-note'; note.textContent = 'WGS84 ellipsoid with the EGM96 geoid. Exaggerated shapes show the true-size sphere as a dashed line.';
      list.append(sc, note);
    }
    if (group === 'Live data') {
      const note = document.createElement('p'); note.className = 'lg-note';
      note.textContent = 'Off until you turn them on. Your browser then asks adsb.lol (aircraft, at most every 30 seconds, once the Earth fills the view and the clock is live) and the USGS (earthquakes of magnitude 2.5 and above, every 5 minutes) directly, and stops when the layer is off or this tab is hidden. Military, privacy-listed and anonymous aircraft are left out.';
      list.append(note);
    }
    if (group === 'Earth care') { const ul = document.createElement('ul'); ul.id = 'care-list'; ul.className = 'care-list'; const sc = document.createElement('label'); sc.className = 'lr sc'; sc.innerHTML = '<span>Projection scenario</span>'; sc.append($('scenario')); list.append(sc, ul); }
    sec.append(head, list); box.append(sec);
  }
  renderCare(); syncGraphics();
}
function renderCredits() {
  const p = $('pack-state');
  p.textContent = S.packCount ? `${S.packCount} data pack${S.packCount > 1 ? 's' : ''} connected.` : 'No data packs connected yet.';
  if (S.packProblems.length) { p.textContent += ` ${S.packProblems.length} pack problem${S.packProblems.length > 1 ? 's' : ''} logged to the browser console.`; for (const m of S.packProblems) console.warn('[packs]', m); }
  if (S.satFetched) $('sat-credit').textContent = ` Fetched ${stamp(new Date(S.satFetched), tz)}.`;
  if (S.wx.meta) $('wx-credit').textContent = ` Model run ${stamp(new Date(S.wx.meta.cycle), 'UTC')}.`;
}

// ---------- input ----------
let drag = null; const pointers = new Map();
const pinchDist = () => { const [p1, p2] = [...pointers.values()]; return Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1; };
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]);
  drag = { x: e.clientX, y: e.clientY, moved: pointers.size > 1, sp: { ...S.space }, sk: { ...S.sky }, pinch: pointers.size === 2 ? pinchDist() : 0, last: 0 };
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return; pointers.set(e.pointerId, [e.clientX, e.clientY]); if (!drag) return;
  if (pointers.size === 2 && drag.pinch) { const l = Math.log(drag.pinch / pinchDist()); zoomBy(l - drag.last); drag.last = l; return; }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 4) drag.moved = true;
  const m = Math.min(canvas.clientWidth, canvas.clientHeight);
  if (S.mode === 'space') { S.space.yaw = drag.sp.yaw - (dx / m) * 180; S.space.pitch = Math.max(-89, Math.min(89, drag.sp.pitch + (dy / m) * 180)); }
  else { const q = S.sky.fov / m; S.sky.az = (drag.sk.az - dx * q + 360) % 360; S.sky.alt = Math.max(-10, Math.min(90, drag.sk.alt + dy * q)); }
  S.dirty = true;
});
canvas.addEventListener('pointerup', (e) => {
  pointers.delete(e.pointerId);
  if (drag && !drag.moved) {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, bd = 1e9;
    // Small marks first (aircraft, satellites, stars); a large disc such as a close Earth only when none is under the pointer.
    for (const big of [false, true]) { if (best) break; for (const p of S.picks) { if ((p.r > 40) !== big) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < p.r + 6 && d < bd) { bd = d; best = p.obj; } } }
    select(best);
  }
  if (!pointers.size) drag = null;
});
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); if (!pointers.size) drag = null; });
function zoomBy(d) {
  anim = null;
  if (S.mode === 'space') S.space.logS = Math.max(MIN_LOGS, Math.min(9.6, S.space.logS + d * 1.2));
  else S.sky.fov = Math.max(10, Math.min(150, S.sky.fov * Math.exp(d)));
  syncZoom(); S.dirty = true;
}
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY * 0.0015); }, { passive: false });
addEventListener('keydown', (e) => {
  if (S.flightOpen || e.target.closest?.('input, select, button, a, dialog')) return;
  const st = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
  if (st) {
    if (S.mode === 'space') { S.space.yaw += st[0]; S.space.pitch = Math.max(-89, Math.min(89, S.space.pitch + st[1])); }
    else { S.sky.az = (S.sky.az + st[0] + 360) % 360; S.sky.alt = Math.max(-10, Math.min(90, S.sky.alt + st[1])); }
    S.dirty = true; e.preventDefault();
  }
  if (e.key === '+' || e.key === '=') zoomBy(-0.25); if (e.key === '-') zoomBy(0.25);
});

function syncZoom() { for (const b of document.querySelectorAll('#zoom button')) b.setAttribute('aria-pressed', String(S.mode === 'space' && Math.abs(STOPS[b.dataset.z] - S.space.logS) < 0.05)); }
let anim = null;
const flyTo = (to) => { if (reduced) { S.space.logS = to; syncZoom(); S.dirty = true; return; } anim = { from: S.space.logS, to, t0: performance.now(), d: 1400 }; };
$('zoom').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-z]'); if (!b) return; if (S.mode !== 'space') setMode('space');
  const z = b.dataset.z;
  if (z === 'earth' || z === 'moon') { updateAstro(clock.t); const [x, y] = F.helio.Earth; S.space.yaw = Math.atan2(-y, -x) / D2R + 35; S.space.pitch = 18; } // day side, terminator in view
  else if (z === 'galaxy') { S.space.yaw = 180.02; S.space.pitch = 29.81; }
  else if (z === 'planets') { S.space.pitch = Math.max(S.space.pitch, 35); }
  flyTo(STOPS[z]);
});
function setMode(m) {
  S.mode = m; document.body.dataset.mode = m;
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-pressed', String(b.dataset.m === m));
  S.bgKey = ''; select(null); syncZoom(); S.dirty = true;
}
$('mode').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) setMode(b.dataset.m); });
$('place').addEventListener('change', (e) => {
  const v = e.target.value;
  if (v === 'here') { navigator.geolocation?.getCurrentPosition((p) => { S.obs = ['Your location', p.coords.latitude, p.coords.longitude]; S.bgKey = ''; S.dirty = true; }, () => { e.target.value = S.place; }); return; }
  S.place = v; S.obs = null; S.bgKey = ''; S.dirty = true; renderLight();
});
$('daylight').addEventListener('change', (e) => { S.layers.daylight = e.target.checked; S.bgKey = ''; S.dirty = true; });

function syncRate() {
  $('rate').textContent = clock.paused ? 'Paused' : RATE_LABEL[clock.rate];
  $('play').textContent = clock.paused ? 'Play' : 'Pause'; $('play').setAttribute('aria-pressed', String(clock.paused)); $('now').disabled = clock.live;
}
$('slower').addEventListener('click', () => { clock.setRate(RATES[Math.max(0, RATES.indexOf(clock.rate) - 1)]); syncRate(); });
$('faster').addEventListener('click', () => { clock.setRate(RATES[Math.min(RATES.length - 1, RATES.indexOf(clock.rate) + 1)]); syncRate(); });
$('play').addEventListener('click', () => { clock.pause(!clock.paused); syncRate(); S.dirty = true; });
$('now').addEventListener('click', () => { clock.toNow(); syncRate(); renderCare(); S.dirty = true; });
$('year').addEventListener('input', (e) => { clock.toYear(+e.target.value); renderCare(); syncRate(); S.dirty = true; });
$('scenario').addEventListener('change', (e) => { S.scenario = e.target.value; renderCare(); S.dirty = true; });
$('layers-toggle').addEventListener('click', (e) => { const p = $('layer-panel'); p.hidden = !p.hidden; e.currentTarget.setAttribute('aria-expanded', String(!p.hidden)); });
$('layers-close').addEventListener('click', () => { $('layer-panel').hidden = true; $('layers-toggle').setAttribute('aria-expanded', 'false'); });
$('credits-btn').addEventListener('click', () => $('credits').showModal());
$('models-btn').addEventListener('click', () => openModels());
$('models').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === e.currentTarget) $('models').close(); const b = e.target.closest('button[data-id]'); if (b) showModel(b.dataset.id); });
$('models').addEventListener('close', closeModels);
$('credits').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === e.currentTarget) $('credits').close(); });

// ---------- light planner ----------
const fmtIn = (d, zone) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const fmtDay = (d, zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const lstText = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
let lightDay = null;
function placeInfo() {
  if (S.obsBody !== 'Earth') return { name: `${S.obsBody} ${S.bodyLat.toFixed(1)}°, ${S.bodyLon.toFixed(1)}°E`, lat: S.bodyLat, lon: S.bodyLon, zone: 'UTC' };
  if (S.obs) return { name: 'Your location', lat: S.obs[1], lon: S.obs[2], zone: tz };
  const [name, lat, lon, zone] = PLACES[S.place]; return { name, lat, lon, zone };
}
function renderLight() {
  const box = $('light-body'); if ($('light-panel').hidden) return;
  const t = A.MakeTime(new Date(clock.t)), pl = placeInfo(), rows = [];
  const row = (k, v) => rows.push(`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`);
  let html = `<p class="lp-place">${esc(pl.name)}${S.obsBody === 'Earth' ? ` · times in ${esc(pl.zone)}` : ' · times in UTC and local solar time'}</p>`;
  if (S.obsBody === 'Earth') {
    const obs = new A.Observer(pl.lat, pl.lon, 0);
    // Start the day at local midnight of the simulated date in the place's time zone.
    const ymd = fmtDay(new Date(clock.t), pl.zone), guess = Date.parse(`${ymd}T00:00:00Z`);
    const off = (() => { const p = new Intl.DateTimeFormat('en-US', { timeZone: pl.zone, timeZoneName: 'longOffset' }).formatToParts(new Date(guess)).find((x) => x.type === 'timeZoneName').value.match(/([+-])(\d\d):?(\d\d)?/); return p ? (p[1] === '-' ? -1 : 1) * (+p[2] * 60 + +(p[3] || 0)) : 0; })();
    const day = earthDay(A, obs, A.MakeTime(new Date(guess - off * 60000)));
    lightDay = { day, place: pl.name };
    const sun = horOfAt('Sun', t, obs), moon = horOfAt('Moon', t, obs), mf = moonFacts(A, t, obs), ml = moonlightOnEarth(A, t, obs);
    html += `<h3>${esc(ymd)}</h3><ul class="lp-bands">${day.bands.map((b) => `<li class="b-${b.kind}"><span>${esc(b.label)}</span><b>${fmtIn(b.from, pl.zone)}–${fmtIn(b.to, pl.zone)}</b></li>`).join('')}</ul>`;
    const sunriseEv = day.events.find((e) => e.label === 'Sunrise'), sunsetEv = day.events.find((e) => e.label === 'Sunset');
    const outlook = (ev) => { if (!ev) return null; const st = S.wx.stepAt(ev.t.getTime()); if (!st) return null; const val = (k) => S.wx.value(st, k, pl.lat, pl.lon); return colourOutlook(val('clouds-low'), val('clouds-mid'), val('clouds-high'), val('rh')); };
    const oR = outlook(sunriseEv), oS = outlook(sunsetEv);
    if (oR || oS) html += `<p class="lp-outlook">Colour outlook (estimate): sunrise ${oR ? esc(oR.label.toLowerCase()) : 'not available'}, sunset ${oS ? esc(oS.label.toLowerCase()) : 'not available'}.</p>`;
    for (const e of day.events) row(e.label, fmtIn(e.t, pl.zone));
    html += `<dl>${rows.splice(0).join('')}</dl><h3>Now</h3>`;
    row('Sun', `${sun.alt.toFixed(1)}° up, azimuth ${sun.az.toFixed(1)}°`); row('Moon', `${moon.alt.toFixed(1)}° up, azimuth ${moon.az.toFixed(1)}°`);
    row('Moon phase', `${mf.phase}, ${Math.round(mf.lit * 100)}% lit`); row('Moonlight', ml.lux > 0 ? `${ml.lux.toFixed(3)} lux on the ground` : 'Moon below the horizon');
    row('Moon distance', `${Math.round(mf.distKm).toLocaleString('en')} km`); row('Libration', `${mf.libLat.toFixed(1)}° latitude, ${mf.libLon.toFixed(1)}° longitude`);
    row('Next perigee', `${stamp(mf.perigee.t, pl.zone)}, ${Math.round(mf.perigee.km).toLocaleString('en')} km`); row('Next apogee', `${stamp(mf.apogee.t, pl.zone)}, ${Math.round(mf.apogee.km).toLocaleString('en')} km`);
    row('Next lunar eclipse', `${mf.lunarEclipse.kind}, ${stamp(mf.lunarEclipse.t, pl.zone)}`); row('Next solar eclipse', `${mf.solarEclipse.kind}, ${stamp(mf.solarEclipse.t, 'UTC')}`);
    if (mf.localSolarEclipse) row('Next solar eclipse here', `${mf.localSolarEclipse.kind}, ${stamp(mf.localSolarEclipse.t, pl.zone)}`);
    const dd = item(`/v1/day?lat=${pl.lat.toFixed(3)}&lon=${pl.lon.toFixed(3)}&t=${new Date(Math.floor(clock.t / 3.6e6) * 3.6e6).toISOString()}`, renderLight);
    if (dd?.data) {
      const hj = dd.data.hijri, pt = dd.data.prayer.times, q = dd.data.qibla;
      rows.push(`<div><dt>Hijri date</dt><dd>${hj.day} ${esc(hj.monthLatin)} ${hj.year} <span lang="ar" dir="rtl">${esc(hj.monthArabic)}</span></dd></div>`);
      for (const [k, label] of [['fajr', 'Fajr'], ['sunrise', 'Sunrise'], ['zuhr', 'Ẓuhr'], ['asr', 'ʿAṣr'], ['maghrib', 'Maghrib'], ['isha', 'ʿIshāʾ']]) if (pt[k]) row(label, fmtIn(new Date(pt[k]), pl.zone));
      if (q.bearing != null && q.km >= 1) row('Qibla', `${q.bearing.toFixed(1)}° from true north, ${Math.round(q.km).toLocaleString('en')} km`);
    }
    html += `<dl>${rows.join('')}</dl>${dd?.data ? `<p class="lp-note">${esc(dd.warnings.join(' '))} Prayer times: ${esc(dd.data.prayer.method)}.</p>${supportHtml(dd.data.support, 'day')}${noticeHtml(dd)}` : ''}<p class="lp-actions"><button type="button" class="link" id="exp-csv">Download CSV</button> <button type="button" class="link" id="exp-ics">Add to calendar (.ics)</button></p>`;
    html += '<p class="lp-note">Colour outlook: a rule of thumb from NOAA GFS low, middle and high cloud and humidity, not a forecast of colour. Golden hour: Sun between −4° and +6°. Blue hour: between −6° and −4°. Sunrise and sunset use the upper limb with standard refraction. Moonlight is estimated from the Moon\'s magnitude.</p>';
  } else {
    lightDay = null;
    const bd = bodyDay(A, S.obsBody, t, S.bodyLat, S.bodyLon), dl = bd.day;
    row('Solar day', dl > 2 ? `${dl.toFixed(2)} Earth days` : `${(dl * 24).toFixed(2)} Earth hours`);
    row('Local solar time', lstText(bd.lst));
    if (bd.rise) row('Sunrise', `${stamp(bd.rise, 'UTC')}`); if (bd.noon) row('Solar noon', `${stamp(bd.noon, 'UTC')}`); if (bd.set) row('Sunset', `${stamp(bd.set, 'UTC')}`);
    if (!bd.rise && !bd.set) row('Sun', bd.sun.alt > 0 ? 'Above the horizon all day' : 'Below the horizon all day');
    row('Sun now', `${bd.sun.alt.toFixed(1)}° up, azimuth ${bd.sun.az.toFixed(1)}°`);
    for (const r of bd.refl) row(`Light from ${r.name}`, `${r.lux < 0.001 ? r.lux.toExponential(1) : r.lux.toFixed(3)} lux, ${Math.round(r.phase)}° phase${r.alt != null ? `, ${r.alt.toFixed(0)}° up` : ''}`);
    if (bd.notModelled) row('Not modelled', bd.notModelled);
    const atm = ATMOSPHERES[S.obsBody];
    html += `<dl>${rows.join('')}</dl><p class="lp-note">Sky: ${esc(atm ? atm.model : 'no atmosphere, black sky')}. Sunrise and sunset are for the Sun's centre without refraction. Light from moons is a Lambert-sphere estimate from NASA albedos and radii, as seen from the body's centre. Rotation: IAU WGCCRE 2015 elements via Astronomy Engine.</p>`;
  }
  box.innerHTML = html;
  $('exp-csv')?.addEventListener('click', () => download(`light-${Date.now()}.csv`, 'text/csv', toCsv(lightDay.day, lightDay.place)));
  $('exp-ics')?.addEventListener('click', () => download(`light-${Date.now()}.ics`, 'text/calendar', toIcs(lightDay.day, lightDay.place)));
}
function horOfAt(body, t, obs) { const eq = A.Equator(body, t, obs, true, true), h = A.Horizon(t, obs, eq.ra, eq.dec, 'normal'); return { az: h.azimuth, alt: h.altitude }; }
function download(name, type, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
$('light-toggle').addEventListener('click', (e) => { const p = $('light-panel'); p.hidden = !p.hidden; e.currentTarget.setAttribute('aria-expanded', String(!p.hidden)); renderLight(); });
$('light-close').addEventListener('click', () => { $('light-panel').hidden = true; $('light-toggle').setAttribute('aria-expanded', 'false'); });
watchSupport($('info')); watchSupport($('light-body'));
$('body').addEventListener('change', (e) => {
  S.obsBody = e.target.value; document.body.dataset.body = S.obsBody; S.bgKey = '';
  if (S.mode !== 'sky') setMode('sky'); renderLight(); S.dirty = true;
});
for (const id of ['blat', 'blon']) $(id).addEventListener('change', () => { S.bodyLat = Math.max(-90, Math.min(90, +$('blat').value || 0)); S.bodyLon = ((+$('blon').value || 0) % 360 + 540) % 360 - 180; S.bgKey = ''; renderLight(); S.dirty = true; });

// ---------- flight (loaded when the Fly button is pressed) ----------
$('fly-toggle').addEventListener('click', async (e) => {
  const btn = e.currentTarget; btn.disabled = true;
  try {
    const m = await import('./flight/index.js');
    S.flightOpen = true;
    await m.open({ A, sat: { propagate, gstime }, sats: S.sats, loadStarlink, place: S.obsBody === 'Earth' ? placeInfo() : null, startMs: clock.t,
      onClose: () => { S.flightOpen = false; S.dirty = true; card3d.fig?.view?.wake(); btn.focus({ preventScroll: true }); } });
  } catch (err) { S.flightOpen = false; console.error(err); } finally { btn.disabled = false; }
});

// ---------- loop ----------
setPreset(G.preset);
new ResizeObserver(resize).observe(canvas);
let lastCare = 0, lastInfo = 0, lastDraw = 0, lastRaf = 0, drewLast = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || S.flightOpen) { drewLast = false; return; }
  const gap = now - lastRaf; lastRaf = now;
  if (!S.gated) { const t = Date.now(); LIVE.air.tick(t, S.layers.aircraft ? LIVE.airWant : null); LIVE.quakes.tick(t, S.layers.quakes && LIVE.quakeOn ? USGS.url : null); }
  if (anim) { const p = Math.max(0, Math.min(1, (now - anim.t0) / anim.d)), q = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2; S.space.logS = anim.from + (anim.to - anim.from) * q; if (p >= 1) { anim = null; syncZoom(); } S.dirty = true; }
  const due = (!clock.paused && (clock.rate !== 1 ? now - lastDraw > 33 : now - lastDraw > 1000)) || (twinkleOn() && now - lastDraw > G.set.twinkleMs);
  if (!S.dirty && !due) { drewLast = false; return; }
  const t0 = performance.now(), continuous = drewLast && S.dirty; bloomed = false;
  lastDraw = now; updateAstro(clock.t); S.picks = []; F.hints = []; LIVE.airWant = null; LIVE.quakeOn = false;
  const { w, h } = size(); ctx.clearRect(0, 0, w, h);
  if (S.mode === 'space') drawSpace(); else drawSky();
  applyBloom();
  if (!S.gated) {
    const text = stamp(new Date(clock.t), tz) + (clock.live ? '' : ' · simulated');
    hctx.font = '600 11px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    const tw = hctx.measureText(text).width; ctx.globalAlpha = 1;
    labelBox(w - tw - 22, h - 30, tw + 14, 20);
    label(text, w - tw - 15, h - 16, '#e8ecf8', hctx.font, 0, 0);
    if (!F.satOn && S.sats.size) F.hints.unshift(`Satellites show within ${SAT_DAYS} days of their orbital data.`);
    F.hints.forEach((hint, i) => label(hint, 16, h - 16 - i * 18, '#9aa3c7', '500 12px Inter, system-ui, sans-serif', 0, 0));
  }
  flushLabels();
  // Frame cost for the governor: the drawing time, or the time between frames when drawing every frame and frames are being dropped.
  const cost = performance.now() - t0;
  if (G.gov) { const t = G.gov.sample(continuous && gap > 25 ? Math.max(cost, gap) : cost, now); if (t) setTier(t); }
  drewLast = true;
  if (S.gated) return;
  S.dirty = false; syncTimeline(); syncRate();
  if (now - lastCare > 1000) { lastCare = now; renderCare(); }
  if (now - lastInfo > 1000) { lastInfo = now; if (S.selected) renderInfo(); renderLight(); }
}
renderLayers(); syncRate(); setMode('space');
requestAnimationFrame(frame);
loadAll();

// ---------- landing ----------
{
  const gate = $('gate'), enter = $('enter');
  S.gated = true; S.space.logS = STOPS.galaxy + 0.7; syncZoom(); S.dirty = true; // start just beyond the galaxy, then come in
  enter.focus({ preventScroll: true });
  enter.addEventListener('click', () => {
    S.gated = false; document.body.removeAttribute('data-gate'); gate.classList.add('out');
    flyTo(STOPS.galaxy); setTimeout(() => gate.remove(), 1000);
  }, { once: true });
}

// Tap the copyright line to show its citation on touch screens.
{ const legal = document.querySelector('.legal'), chip = legal?.querySelector('.legal-line');
  const setOpen = (on) => { legal.classList.toggle('open', on); chip.setAttribute('aria-expanded', String(on)); };
  chip?.addEventListener('click', () => setOpen(!legal.classList.contains('open')));
  addEventListener('pointerdown', (e) => { if (legal && !legal.contains(e.target)) setOpen(false); }); }
