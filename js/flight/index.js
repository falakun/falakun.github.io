// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Flight mode: opened from the planetarium's Fly button, loaded on demand. Builds the overlay, runs the loop and
// the missions, and hands the page back when closed.
import { EARTH, MOON, cross, unit, scale, add, sub, norm, dot } from './physics.js';
import { VEHICLE, RCS, BUDGET_TOTAL, Craft, stageDv, totalDv, attitude, HOLD_KEYS } from './craft.js';
import { Flight, SITES, HEADINGS, WARPS, enu } from './flight.js';
import { forecast, idealCircularise, hohmann, planeChange, idealLanding, idealTransfer, vCirc, targetCandidates, pickTarget, satState, elements } from './orbit.js';
import { MISSIONS, MissionRun, Session } from './missions.js';
import { Controls } from './input.js';
import { View, Attitude, fmtDist, fmtDur } from './view.js';
import { Hud, HELP_HTML, infoHtml, esc, num } from './hud.js';

/** How to lift off on this device: the throttle slider on a touch screen, Z on a keyboard. */
const LIFTOFF_HINT = () => (matchMedia('(pointer: coarse)').matches ? 'Push the throttle slider to the top to lift off.' : 'Press Z for full throttle to lift off.');
import { reliefGrid } from '../shape.js';

let current = null;

const getPixels = (u) => new Promise((ok, no) => {
  const img = new Image(); img.decoding = 'async';
  img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); ok(g.getImageData(0, 0, c.width, c.height)); };
  img.onerror = () => no(new Error(u)); img.src = u;
});
function bv(c) { const t = Math.max(-0.4, Math.min(2, c)); const r = t < 0.4 ? 170 + t * 150 : 255, g = t < 0.4 ? 200 + t * 80 : 255 - (t - 0.4) * 70, b = t < 0.4 ? 255 : 255 - (t - 0.4) * 130; return `rgb(${r | 0},${g | 0},${b | 0})`; }
async function loadAssets(assets) {
  const relief = async (k, u) => { try { const d = await getPixels(u); assets[k] = reliefGrid(d.data, d.width, d.height); } catch { /* drawn plain */ } };
  const stars = async () => {
    try {
      const s = await (await fetch('data/stars.json')).json(), rows = s.rows.filter((r) => r[3] < 5.2), n = rows.length, v = new Float32Array(n * 3), mag = new Float32Array(n), col = [];
      rows.forEach(([, ra, dec, m, c], i) => { const R = Math.PI / 180, cd = Math.cos(dec * R); v[i * 3] = cd * Math.cos(ra * R); v[i * 3 + 1] = cd * Math.sin(ra * R); v[i * 3 + 2] = Math.sin(dec * R); mag[i] = m; col.push(bv(c)); });
      assets.stars = { n, v, mag, col };
    } catch { /* no stars */ }
  };
  await Promise.allSettled([relief('earth', 'data/relief/earth.png'), relief('moon', 'data/relief/moon.png'), stars()]);
}
/**
 * Saturn V in 3D beside the start text. js/model-view.js and three.js load the first time the sheet shows;
 * without WebGL the caption stays and the stage is hidden. The view frees itself when the sheet changes.
 */
async function hangarModel(fig) {
  if (!fig) return;
  try {
    const m = await import('../model-view.js'), e = await m.model('saturn-v');
    if (!e || !fig.isConnected) return;
    await m.mount(fig.firstElementChild, e, { spin: true, drag: true, label: '3D model of the Saturn V rocket. Drag to turn it.' }).ready;
  } catch { fig.classList.add('no-gl'); }
}
function ensureCss() {
  if (document.getElementById('flight-css')) return Promise.resolve();
  return new Promise((ok) => { const l = document.createElement('link'); l.id = 'flight-css'; l.rel = 'stylesheet'; l.href = 'css/flight.css'; l.onload = ok; l.onerror = ok; document.head.appendChild(l); });
}
function download(name, type, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

/**
 * Opens flight mode. opts: { A, sat: { propagate, gstime }, sats (Map of satellite groups), loadStarlink,
 * place: { name, lat, lon } or null, startMs, onClose }.
 */
export async function open(opts) {
  if (current) return current;
  await ensureCss();
  const root = document.createElement('div'); root.id = 'flight'; root.className = 'fl'; root.dataset.view = 'chase';
  document.body.appendChild(root); document.body.classList.add('flying');
  const assets = {}; loadAssets(assets);
  const sites = [...SITES]; if (opts.place) sites.push({ id: 'place', name: `${opts.place.name} (the place chosen in the planetarium)`, lat: opts.place.lat, lon: opts.place.lon });
  const storage = (() => { try { return localStorage; } catch { return null; } })();
  const st = { siteId: 'canaveral', heading: 90, gravity: 'nbody' };
  const x = { view: 'chase', forecast: null, fcAt: 0, moonOrbit: null, moonAt: NaN, game: { idx: -1, run: null, snap: null, how: null }, session: new Session(storage), attRead: null };
  const site = () => sites.find((s) => s.id === st.siteId) || sites[0];
  const newFlight = () => new Flight({ A: opts.A, sat: opts.sat, epochMs: opts.startMs, site: site(), heading: st.heading, gravity: st.gravity, isWater: (la, lo) => !!assets.earth && sampleHeight(assets.earth, la, lo) < 0 });
  let fl = newFlight(); fl.paused = true; let started = false;
  const ctl = new Controls(window);
  const hud = new Hud(root, {
    action: (a, b) => act(a, b), touch: ctl.touch, rcsMode: () => fl.craft.rcsMode,
    throttle: (v) => fl.setThrottle(v),
  });
  const view = new View(hud.canvas, assets), att = new Attitude(hud.att);
  // ---------- view interaction ----------
  const ptr = new Map(); let pinch = 0;
  hud.canvas.addEventListener('pointerdown', (e) => { hud.canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); });
  hud.canvas.addEventListener('pointermove', (e) => {
    const p = ptr.get(e.pointerId); if (!p) return;
    if (ptr.size === 2) {
      const [a, b] = [...ptr.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); ptr.set(e.pointerId, [e.clientX, e.clientY]);
      const [c, d] = [...ptr.values()], d1 = Math.hypot(c[0] - d[0], c[1] - d[1]); if (d0 > 0) zoom(d0 / d1); pinch = 1; return;
    }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (x.view === 'map') { view.map.yaw += dx * 0.006; view.map.pitch = Math.max(-1.5, Math.min(1.5, view.map.pitch + dy * 0.006)); }
    else { view.cam.az += dx * 0.008; view.cam.el = Math.max(-1.2, Math.min(1.3, view.cam.el + dy * 0.006)); }
  });
  const up = (e) => { ptr.delete(e.pointerId); if (!ptr.size) pinch = 0; };
  hud.canvas.addEventListener('pointerup', up); hud.canvas.addEventListener('pointercancel', up);
  hud.canvas.addEventListener('dblclick', () => { if (x.view === 'map') { view.map.yaw = view.map.pitch = 0; view.map.zoom = 1; view.map.reset = true; } else { Object.assign(view.cam, view.cam.mode === 'level' ? { az: 1.15, el: 0.2 } : { az: 0.5, el: 0.25 }); view.cam.zoom = 1; } });
  hud.canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  function zoom(k) { if (x.view === 'map') view.map.zoom = Math.max(0.05, Math.min(400, view.map.zoom / k)); else view.cam.zoom = Math.max(0.3, Math.min(30, view.cam.zoom * k)); }
  void pinch;

  // ---------- missions ----------
  const dvs = stageDv(VEHICLE), total = totalDv(VEHICLE);
  function missionCtx(i) {
    const n = fl.computeNav(), el = n.el, s = site();
    const c = { lat: (s.lat * Math.PI) / 180, heading: (st.heading * Math.PI) / 180 };
    if (i === 1) c.idealCirc = n.body === 'Earth' && el.e < 1 ? idealCircularise(EARTH.mu, el.rp, el.ra, EARTH.R + 200e3, EARTH.R + 600e3, 0.01) : 120;
    if (i === 2 && fl.target && fl.target.state) {
      const ts = fl.target.state, te = elements(ts.r, ts.v, EARTH.mu, EARTH.R), r1 = n.body === 'Earth' && el.e < 1 ? el.a : EARTH.R + 300e3;
      const di = Math.acos(Math.max(-1, Math.min(1, dot(unit(te.h), unit(cross(fl.r, fl.v))))));
      c.idealRdv = hohmann(EARTH.mu, r1, te.a) + planeChange(vCirc(EARTH.mu, Math.max(r1, te.a)), di);
    } else c.idealRdv = 60;
    if (i === 3) c.idealTli = n.body === 'Earth' && el.e < 1 ? Math.max(0, idealTransfer(el.a) - Math.max(0, n.vOrb - vCirc(EARTH.mu, norm(fl.r)))) : 0;
    if (i === 4) c.idealLand = n.body === 'Moon' ? (el.e < 1 ? idealLanding(MOON.mu, MOON.R, el.rp, el.ra) : Math.sqrt(2 * el.energy + (2 * MOON.mu) / MOON.R)) : idealTransfer(EARTH.R + 250e3) + 850 + idealLanding(MOON.mu, MOON.R, MOON.R + 100e3, MOON.R + 100e3);
    return c;
  }
  async function ensureTarget(forPlane) {
    const groups = () => [...opts.sats.values()];
    let cands = targetCandidates(groups(), opts.startMs);
    if (!cands || cands.group !== 'starlink') { fl.say('Loading the Starlink orbital data…'); try { await opts.loadStarlink(); } catch { /* keep what we have */ } cands = targetCandidates(groups(), opts.startMs) || cands; }
    if (!cands) return false;
    const date = fl.date(), normalOf = (rec) => { const s = satState({ rec: rec.s, propagate: opts.sat.propagate, gstime: opts.sat.gstime }, opts.A, date); return s ? unit(cross(s.r, s.v)) : null; };
    const rec = pickTarget(cands, normalOf, forPlane ? unit(cross(fl.r, fl.v)) : null);
    if (!rec) return false;
    fl.setTarget({ name: rec.name, id: rec.id, rec, group: cands.group });
    fl.log(`Target: ${rec.name} (catalogue number ${rec.id}), from CelesTrak elements of ${String(rec.epoch).slice(0, 16).replace('T', ' ')} UTC`);
    return !!fl.target.state;
  }
  /** Quick-load: the state at the start of a mission, so later missions need no replay. */
  async function quickState(i) {
    fl = newFlight(); const s = site(), w = fl.world; w.at(0);
    const upS = unit(w.fromFixed(0, [Math.cos((s.lat * Math.PI) / 180) * Math.cos((s.lon * Math.PI) / 180), Math.cos((s.lat * Math.PI) / 180) * Math.sin((s.lon * Math.PI) / 180), Math.sin((s.lat * Math.PI) / 180)]));
    const { east, north } = enu(upS, w.pole), hh = (st.heading * Math.PI) / 180, dir = add(scale(north, Math.cos(hh)), scale(east, Math.sin(hh)));
    if (i === 0) return true;
    if (i === 1) { fl.placeOrbit('Earth', EARTH.R + 145e3, EARTH.R + 420e3, upS, unit(cross(upS, dir)), new Craft({ stage: 1, props: [14000, 4000] })); }
    if (i === 2) {
      fl.placeOrbit('Earth', EARTH.R + 300e3, EARTH.R + 300e3, upS, unit(cross(upS, dir)), new Craft({ stage: 1, props: [13000, 4000] }));
      if (!(await ensureTarget(false))) return false;
      const ts = fl.target.state, hn = unit(cross(ts.r, ts.v)), rr = norm(ts.r) - 20e3, a = -1.2 * Math.PI / 180;
      const u = unit(ts.r), along = cross(hn, u), pos = add(scale(u, Math.cos(a)), scale(along, Math.sin(a)));
      fl.placeOrbit('Earth', rr, rr, pos, hn, new Craft({ stage: 1, props: [13000, 4000] }));
      fl.updateTarget();
    }
    if (i === 3) {
      const { b, n } = tliPoint(fl), a = -100 * Math.PI / 180, pos = add(scale(b, Math.cos(a)), scale(cross(n, b), Math.sin(a)));
      w.at(0); fl.placeOrbit('Earth', EARTH.R + 250e3, EARTH.R + 250e3, pos, n, new Craft({ stage: 1, props: [13500, 4000] }));
    }
    if (i === 4) {
      const n = unit(cross(w.rm, w.vm)), u = unit(sub(scale(w.rm, -1), scale(n, dot(scale(w.rm, -1), n))));
      fl.placeOrbit('Moon', MOON.R + 100e3, MOON.R + 100e3, u, n, new Craft({ stage: 2, props: [2600] }));
      fl.craft.q = attitudeRetro(fl);
    }
    fl.log(`Quick start: mission ${i + 1}`);
    return true;
  }
  /** Where a prograde burn from a low orbit in the Moon's plane reaches the Moon about three days later. */
  function tliPoint(f) {
    const w = f.world; w.at(f.t + 3 * 86400); const n = unit(cross(w.rm, w.vm)), b0 = scale(unit(sub(w.rm, scale(n, dot(w.rm, n)))), -1), a = 7 * Math.PI / 180;
    const b = add(scale(b0, Math.cos(a)), scale(cross(n, b0), Math.sin(a))); w.at(f.t); return { b, n };
  }
  function attitudeRetro(f) { const n = f.computeNav(); const v = scale(unit(n.rel.v), -1); return attitude(v, n.up); }
  async function startMission(i, how) {
    if (i < 0) { // free flight from the pad
      fl = newFlight(); x.game = { idx: -1, run: null, snap: fl.snapshot(), how: 'pad' }; begin(); fl.say(`Free flight. ${LIFTOFF_HINT()}`); return;
    }
    if (how === 'pad') fl = newFlight();
    else if (how === 'quick') { if (!(await quickState(i))) { fl.say('No low satellite is loaded, so this mission cannot start here.', 'warn'); openStart(); return; } }
    else if (how === 'continue' && i === 2 && !(fl.target && fl.target.state)) { if (!(await ensureTarget(true))) { fl.say('No low satellite is loaded.', 'warn'); return; } }
    fl.gravityMode = st.gravity;
    const ctx = missionCtx(i), m = MISSIONS[i], ideal = Math.max(1, m.ideal(ctx));
    x.game = { idx: i, run: new MissionRun(m, { startT: fl.t, startDv: fl.dvUsed, ideal }), snap: fl.snapshot(), how, target: fl.target };
    x.forecast = null; x.fcAt = 0; x.tli = i === 3 ? tliPoint(fl) : null;
    begin();
    fl.say(`Mission ${i + 1}: ${m.title}.${i === 0 ? ` ${LIFTOFF_HINT()}` : ''}`);
    if (fl.target && i === 2) fl.say(`Target: ${fl.target.name}, catalogue number ${fl.target.id}.`);
  }
  function begin() { started = true; fl.paused = false; hud.close(); }
  function restart() {
    const g = x.game; if (!g.snap) return;
    fl.restore(g.snap); fl.paused = false; if (g.target) fl.setTarget(g.target);
    if (g.run) g.run = new MissionRun(g.run.mission, { startT: fl.t, startDv: fl.dvUsed, ideal: g.run.ideal });
    x.forecast = null; hud.close(); fl.say('Restarted from the start of the mission.');
  }

  // ---------- sheets ----------
  function openStart() {
    fl.paused = true;
    const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
    const canGo = started && fl.status !== 'crashed' && fl.status !== 'splashed';
    const list = MISSIONS.map((m, i) => `<li><div><b>${i + 1}. ${esc(m.title)}</b><p>${esc(m.brief)}</p><p class="fl-note">Ideal Δv: ${esc(m.idealText)}</p></div><div class="fl-row">`
      + (i === 0 ? '<button type="button" class="primary" data-act="m" data-i="0" data-how="pad" data-focus>Launch</button>' : `<button type="button" data-act="m" data-i="${i}" data-how="quick">Quick start</button>${canGo ? `<button type="button" data-act="m" data-i="${i}" data-how="continue">From here</button>` : ''}`)
      + '</div></li>').join('');
    hud.open('start', `<h2>Fly</h2>
      <div class="fl-hangar"><p>Fly a three-part rocket from a real launch site, under the same Sun and Moon as the planetarium, on ${esc(new Date(opts.startMs).toUTCString().slice(5, 22))} UTC. Five missions, each scored for fuel, accuracy and time.</p>
      <figure class="model"><div class="model-stage"></div><figcaption>For comparison: Saturn V, a real three-stage Moon rocket. The rocket you fly is a generic design of this page's own.</figcaption></figure></div>
      <div class="fl-form">
        <label>Launch site<select data-k="siteId">${sites.map((s) => opt(s.id, `${s.name} (${Math.abs(s.lat).toFixed(1)}°${s.lat >= 0 ? 'N' : 'S'}, ${Math.abs(s.lon).toFixed(1)}°${s.lon >= 0 ? 'E' : 'W'})`, s.id === st.siteId)).join('')}</select></label>
        <label>Heading<select data-k="heading">${HEADINGS.map((h) => opt(h.deg, `${h.name} (${h.deg}°)`, h.deg === st.heading)).join('')}</select></label>
        <label>Gravity<select data-k="gravity">${opt('nbody', 'Earth with J2, Moon and Sun', st.gravity === 'nbody')}${opt('patched', 'Patched conics (one body at a time)', st.gravity === 'patched')}</select></label>
      </div>
      <ol class="fl-missions">${list}</ol>
      <div class="fl-row"><button type="button" data-act="sandbox">Free flight from the pad</button>${canGo ? '<button type="button" data-act="resume">Back to the flight</button>' : ''}<button type="button" data-act="summary">Session summary</button></div>
      <p class="fl-note">Best session total on this device: ${num(x.session.best)} points. Quick start puts you at the start of a mission (in orbit, or around the Moon) so later missions need no replay.</p>`);
    hangarModel(root.querySelector('.fl-hangar .model'));
    for (const s of root.querySelectorAll('.fl-form select')) s.addEventListener('change', () => { st[s.dataset.k] = s.dataset.k === 'heading' ? +s.value : s.value; if (!started) { fl = newFlight(); fl.paused = true; } });
  }
  function openPause() {
    fl.paused = true; const g = x.game;
    hud.open('pause', `<h2>Paused</h2><div class="fl-col">
      <button type="button" class="primary" data-act="resume" data-focus>Resume</button>
      ${g.snap ? `<button type="button" data-act="restart">Restart ${g.run ? 'the mission' : 'the flight'}</button>` : ''}
      ${g.run && g.idx > 0 ? '<button type="button" data-act="quick">Quick start: beginning of this mission</button>' : ''}
      <button type="button" data-act="missions">Missions and launch site</button>
      <button type="button" data-act="summary">Session summary</button>
      <button type="button" data-act="csv">Download the flight record (CSV)</button>
      <button type="button" data-act="close">Back to the planetarium</button></div>
      <p class="fl-note">Esc again goes back to the planetarium.</p>`);
  }
  function openResult(res) {
    fl.paused = true; const g = x.game, m = g.run.mission, r = g.run.result, s = r.score;
    const next = g.idx + 1 < MISSIONS.length;
    hud.open('result', `<h2>${r.ok ? 'Mission complete' : 'Mission failed'}: ${esc(m.title)}</h2>
      ${r.ok ? `<p class="fl-big">${s.total} <small>of 1,000 points</small></p>
      <dl class="fl-dl"><div><dt>Fuel efficiency</dt><dd>${s.fuel} / 400</dd></div><div><dt>Accuracy</dt><dd>${s.accuracy} / 400</dd></div><div><dt>Time</dt><dd>${s.time} / 200</dd></div>
      <div><dt>Δv used</dt><dd>${num(r.used)} m/s (ideal ${num(r.ideal)} m/s)</dd></div><div><dt>Time taken</dt><dd>${fmtDur(r.elapsed)} (full marks within ${fmtDur(m.tRef)})</dd></div></dl>` : `<p>${esc(r.why)}</p>`}
      <div class="fl-row">${r.ok && next ? `<button type="button" class="primary" data-act="next" data-focus>Next: ${esc(MISSIONS[g.idx + 1].title)}</button>` : ''}
      <button type="button" data-act="restart"${r.ok ? '' : ' class="primary" data-focus'}>Try again</button>
      ${!r.ok && g.idx > 0 ? '<button type="button" data-act="quick">Quick start</button>' : ''}
      <button type="button" data-act="summary">Session summary</button><button type="button" data-act="free">Keep flying</button></div>`);
    void res;
  }
  function openSummary() {
    fl.paused = true; const R = x.session.results;
    const rows = MISSIONS.map((m, i) => { const r = R[m.id]; return `<tr><th>${i + 1}. ${esc(m.title)}</th><td>${r ? (r.ok ? 'Complete' : 'Failed') : 'Not flown'}</td><td>${r && r.ok ? r.score.total : '—'}</td><td>${r ? `${num(r.used)} m/s` : '—'}</td><td>${r ? fmtDur(r.elapsed) : '—'}</td></tr>`; }).join('');
    hud.open('summary', `<h2>Session summary</h2><div class="fl-scroll"><table class="fl-tab"><thead><tr><th>Mission</th><th>Result</th><th>Score</th><th>Δv used</th><th>Time</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="fl-big">${num(x.session.total)} <small>points this session · best ${num(x.session.best)}</small></p>
      <div class="fl-row"><button type="button" class="primary" data-act="resume" data-focus>Back to the flight</button><button type="button" data-act="missions">Missions</button><button type="button" data-act="csv">Download the flight record (CSV)</button></div>`);
  }
  // ---------- actions ----------
  function act(a, b) {
    const n = fl.nav;
    switch (a) {
      case 'stage': if (!hud.isOpen()) fl.stage(); break;
      case 'full': if (!hud.isOpen()) fl.setThrottle(1); break;
      case 'cut': if (!hud.isOpen()) fl.setThrottle(0); break;
      case 'rcs': if (!hud.isOpen()) fl.toggleRcs(); break;
      case 'hold': if (!hud.isOpen()) fl.cycleHold(); break;
      case 'map': x.view = x.view === 'map' ? 'chase' : 'map'; root.dataset.view = x.view; if (x.view === 'map') view.map.reset = true; break;
      case 'camera': view.cam.mode = view.cam.mode === 'locked' ? 'level' : 'locked'; Object.assign(view.cam, view.cam.mode === 'level' ? { az: 1.15, el: 0.2 } : { az: 0.5, el: 0.25 }); fl.say(view.cam.mode === 'locked' ? 'Camera locked to the craft.' : 'Camera level with the horizon.'); break;
      case 'warpUp': if (!hud.isOpen()) fl.warpUp(); break;
      case 'warpDown': if (!hud.isOpen()) fl.warpDown(); break;
      case 'pause': if (hud.sheet === 'pause') { hud.close(); fl.paused = false; } else if (!hud.isOpen()) openPause(); break;
      case 'escape': if (hud.sheet === 'pause') close(); else if (hud.isOpen() && hud.sheet !== 'start' && hud.sheet !== 'result') { hud.close(); fl.paused = false; } else if (hud.sheet === 'start' && !started) close(); else if (!hud.isOpen()) openPause(); break;
      case 'help': if (hud.sheet === 'help') { hud.close(); fl.paused = !started; } else { fl.paused = true; hud.open('help', HELP_HTML); } break;
      case 'info': fl.paused = true; hud.open('info', infoHtml(VEHICLE, RCS, dvs, total, BUDGET_TOTAL)); break;
      case 'resume': case 'sheet-close':
        if (hud.sheet === 'start' && !started) { close(); break; }
        if (hud.sheet === 'result') x.game.run = null;
        hud.close(); fl.paused = !started; break;
      case 'objectives': root.querySelector('.fl-mission').classList.toggle('open'); break;
      case 'm': startMission(+b.dataset.i, b.dataset.how); break;
      case 'sandbox': startMission(-1, 'pad'); break;
      case 'restart': restart(); break;
      case 'quick': if (x.game.idx > 0) startMission(x.game.idx, 'quick'); break;
      case 'next': startMission(x.game.idx + 1, 'continue'); break;
      case 'free': x.game.run = null; hud.close(); fl.paused = false; break;
      case 'missions': openStart(); break;
      case 'summary': openSummary(); break;
      case 'csv': download(`flight-${new Date(opts.startMs).toISOString().slice(0, 16).replace(/[:T]/g, '')}.csv`, 'text/csv', fl.recorder.csv(opts.startMs)); break;
      case 'close': close(); break;
      default: if (a.startsWith('hold:') && !hud.isOpen()) { const h = HOLD_KEYS[a.slice(5)]; if (h === 'target' && !fl.target) fl.say('No target in this mission.'); else fl.setHold(h); } break;
    }
    void n;
  }

  // ---------- loop ----------
  let alive = true, raf = 0, lastNow = performance.now();
  function frame(now) {
    if (!alive) return; raf = requestAnimationFrame(frame);
    if (document.hidden) { lastNow = now; return; }
    const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
    const { controls, actions } = ctl.poll(fl.craft.rcsMode);
    for (const a of actions) act(a);
    if (!alive) return;
    if (!hud.isOpen()) {
      const i = fl.input; i.roll = controls.roll; i.pitch = controls.pitch; i.yaw = controls.yaw; i.fore = controls.fore; i.right = controls.right; i.up = controls.up;
      if (controls.throttleRate) fl.setThrottle(fl.craft.throttle + controls.throttleRate * dt);
    } else Object.assign(fl.input, { roll: 0, pitch: 0, yaw: 0, fore: 0, right: 0, up: 0 });
    fl.update(dt); fl.updateTarget(); fl.computeNav();
    const g = x.game;
    if (g.run && !g.run.result) {
      const res = g.run.update(fl.nav);
      if (res) { x.session.add(g.run.mission.id, g.run.result); fl.log(`${g.run.mission.title}: ${res === 'success' ? `complete, ${g.run.result.score.total} points` : 'failed'}`); openResult(res); }
    } else if (!g.run && (fl.status === 'crashed' || fl.status === 'splashed') && !hud.isOpen() && !x.endShown) { x.endShown = true; openPause(); }
    if (fl.status === 'flying') x.endShown = false;
    scheduleForecast(now);
    if (x.view === 'map') view.drawMap(fl, x); else view.drawChase(fl, now);
    att.draw(fl); x.attRead = att.read;
    hud.update(fl, x, now);
  }
  function scheduleForecast(now) {
    const n = fl.nav; if (!n) return;
    const far = n.body !== 'Earth' || n.el.e >= 1 || n.el.ra > EARTH.R + 60000e3;
    if (!far) { x.forecast = null; return; }
    if (now - x.fcAt < (fl.burning() ? 400 : 1200)) return;
    x.fcAt = now;
    const f = forecast(fl.world, fl.t, fl.r, fl.v, { days: 6, maxSteps: 2200 });
    f.pathMoonRel = f.path.map((p) => { const e = fl.world.at(p[3]); return [p[0] - e.rm[0], p[1] - e.rm[1], p[2] - e.rm[2]]; });
    fl.world.at(fl.t);
    x.forecast = f;
    if (!(Math.abs(fl.t - x.moonAt) < 86400) || !x.moonOrbit) {
      x.moonAt = fl.t; const pts = [];
      for (let k = 0; k <= 120; k++) { const e = fl.world.at(fl.t + (k / 120) * 27.32 * 86400); pts.push([...e.rm]); }
      fl.world.at(fl.t); x.moonOrbit = pts;
    }
  }
  // the Moon's orbit for the map from the start
  { const pts = []; for (let k = 0; k <= 120; k++) { const e = fl.world.at((k / 120) * 27.32 * 86400); pts.push([...e.rm]); } fl.world.at(0); x.moonOrbit = pts; x.moonAt = 0; }
  raf = requestAnimationFrame(frame);
  openStart();

  function close() {
    if (!alive) return; alive = false; cancelAnimationFrame(raf); ctl.destroy();
    root.remove(); document.body.classList.remove('flying'); current = null;
    opts.onClose?.();
  }
  current = { close, get flight() { return fl; }, act, x, start: startMission, view };
  return current;
}

function sampleHeight(grid, lat, lon) {
  const xg = ((((lon - grid.lon0) % 360) + 360) % 360) / grid.dLon, y = Math.max(0, Math.min(grid.h - 1, Math.round((90 - lat) / grid.dLat)));
  return grid.values[y * grid.w + (Math.round(xg) % grid.cols)];
}
export { WARPS, fmtDist };
/** The open flight, if any. */
export const active = () => current;
