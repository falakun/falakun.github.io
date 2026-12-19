// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// The flight overlay: read-outs, objectives, messages, touch controls and the sheets (start, pause, result,
// summary, help, sources).
import { HOLD_LABEL } from './craft.js';
import { fmtDist, fmtDur } from './view.js';
import { SOURCES } from './missions.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const svg = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" aria-hidden="true">${d}</svg>`;
export const ICONS = {
  map: svg('<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="9.5" ry="5" fill="none" stroke="currentColor" stroke-width="1.6" transform="rotate(-20 12 12)"/>'),
  chase: svg('<path d="M12 3c2.2 2.2 3.2 5 3.2 8.4V17H8.8v-5.6C8.8 8 9.8 5.2 12 3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.8 14 6.5 17.5h2.3M15.2 14l2.3 3.5h-2.3M10.5 19.5 12 22l1.5-2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
  help: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.4 9.3a2.7 2.7 0 1 1 3.6 2.5c-.7.3-1 .8-1 1.6v.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.1" fill="currentColor"/>'),
  info: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 10.5v6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="7.3" r="1.2" fill="currentColor"/>'),
  menu: svg('<path d="M9 6v12M15 6v12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
};

export class Hud {
  constructor(root, on) {
    this.root = root; this.on = on; this.last = 0; this.sheet = null; this.touchOn = false;
    root.innerHTML = `
      <canvas class="fl-canvas" aria-label="Flight view"></canvas>
      <div class="fl-top">
        <section class="fl-card fl-mission" aria-live="polite"><button type="button" class="fl-mtitle" data-act="objectives"></button><ol class="fl-obj"></ol></section>
        <div class="fl-btns">
          <button type="button" class="icon-btn" data-act="map" title="Map (M)">${ICONS.map}<span class="visually-hidden">Map</span></button>
          <button type="button" class="icon-btn" data-act="help" title="Controls (H)">${ICONS.help}<span class="visually-hidden">Controls</span></button>
          <button type="button" class="icon-btn" data-act="info" title="Vehicle and sources">${ICONS.info}<span class="visually-hidden">Vehicle and sources</span></button>
          <button type="button" class="icon-btn" data-act="pause" title="Pause (P)">${ICONS.menu}<span class="visually-hidden">Pause</span></button>
          <button type="button" class="icon-btn" data-act="close" title="Back to the planetarium">${ICONS.close}<span class="visually-hidden">Back to the planetarium</span></button>
        </div>
      </div>
      <div class="fl-msgs" aria-live="polite"></div>
      <dl class="fl-card fl-tele"></dl>
      <dl class="fl-card fl-orbit"></dl>
      <div class="fl-bottom">
        <div class="fl-card fl-gauges"><div class="fl-thr"><i></i><b></b></div><div class="fl-props"></div></div>
        <div class="fl-attwrap"><canvas class="fl-att" aria-label="Attitude indicator"></canvas><div class="fl-hdg"></div></div>
        <dl class="fl-card fl-modes"></dl>
      </div>
      <div class="fl-touch" aria-hidden="true">
        <div class="fl-pad"><i></i></div>
        <div class="fl-tbtns">
          <button type="button" data-act="stage" class="fl-stage">Stage</button>
          <button type="button" data-act="rcs">RCS</button><button type="button" data-act="hold">Hold</button>
          <button type="button" data-act="warpDown" aria-label="Slower">«</button><button type="button" data-act="warpUp" aria-label="Faster">»</button>
        </div>
        <div class="fl-roll"><button type="button" data-hold="-1" aria-label="Roll left">⟲</button><button type="button" data-hold="1" aria-label="Roll right">⟳</button></div>
        <div class="fl-slider" role="slider" aria-label="Throttle" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i><b>0%</b></div>
      </div>
      <div class="fl-sheet" hidden><div class="fl-sheet-in" role="dialog" aria-modal="true"></div></div>`;
    this.$ = (s) => root.querySelector(s);
    this.canvas = this.$('.fl-canvas'); this.att = this.$('.fl-att');
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { e.preventDefault(); on.action(b.dataset.act, b); b.blur?.(); } });
    this.initTouch();
  }
  initTouch() {
    const pad = this.$('.fl-pad'), knob = pad.firstElementChild, t = this.on.touch;
    const setPad = (e) => {
      const r = pad.getBoundingClientRect(), x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      knob.style.transform = `translate(${x * r.width * 0.35}px, ${y * r.height * 0.35}px)`;
      const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
      if (this.on.rcsMode()) { t.right = dz(x); t.up = -dz(y); t.yaw = t.pitch = 0; } else { t.yaw = dz(x); t.pitch = dz(y); t.right = t.up = 0; }
    };
    const endPad = () => { knob.style.transform = ''; t.yaw = t.pitch = t.right = t.up = 0; };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); setPad(e); this.touchOn = true; });
    pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) setPad(e); });
    pad.addEventListener('pointerup', endPad); pad.addEventListener('pointercancel', endPad);
    for (const b of this.root.querySelectorAll('[data-hold]')) {
      const v = +b.dataset.hold, set = (x) => { if (this.on.rcsMode()) t.fore = -x; else t.roll = x; };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); set(v); });
      const off = () => { t.roll = 0; t.fore = 0; }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
    }
    const sl = this.$('.fl-slider'), setT = (e) => { const r = sl.getBoundingClientRect(); this.on.throttle(Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 8) / (r.height - 16)))); };
    sl.addEventListener('pointerdown', (e) => { sl.setPointerCapture(e.pointerId); setT(e); });
    sl.addEventListener('pointermove', (e) => { if (sl.hasPointerCapture(e.pointerId)) setT(e); });
    this.slider = sl;
  }
  /** Numbers and gauges, about eight times a second. */
  update(fl, x, now) {
    if (now - this.last < 120) return; this.last = now;
    const n = fl.nav; if (!n) return;
    const el = n.el, body = n.body, dl = (rows) => rows.map(([k, v, cls]) => `<div${cls ? ` class="${cls}"` : ''}><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const vs = n.vVert, sign = vs > 0.05 ? '+' : vs < -0.05 ? '−' : '';
    this.$('.fl-tele').innerHTML = dl([
      ['MET', n.met > 0 ? fmtDur(n.met) : 'T−0', 'k'], ['UTC', fl.date().toISOString().slice(5, 19).replace('T', ' '), 'w'],
      [`Altitude (${n.surfaceBody})`, fmtDist(n.alt), 'k'], ['Vertical speed', `${sign}${num(Math.abs(vs), 1)} m/s`, 'k'],
      ['Surface speed', `${num(n.vSurf, 1)} m/s`, 'k'], ['Orbital speed', `${num(n.vOrb, 1)} m/s`, 'k'],
      ['Dynamic pressure', `${num(n.q / 1000, 1)} kPa`, n.q > 30e3 ? 'warn' : ''], ['Max. so far', `${num(n.maxQ / 1000, 1)} kPa`, 'w'],
    ]);
    const soi = x.forecast && x.forecast.soi[0], tgt = n.target;
    const rows = [
      [`Orbit about`, body, 'k'], ['Apoapsis', el.e < 1 ? fmtDist(el.apAlt) : 'Escaping', 'k'], ['Periapsis', fmtDist(el.peAlt), el.peAlt < 0 ? 'warn k' : 'k'],
      ['Eccentricity', num(el.e, el.e < 0.1 ? 4 : 3), ''], [body === 'Moon' ? 'Inclination (to its orbit)' : 'Inclination', `${num((el.inc * 180) / Math.PI, 2)}°`, ''],
      ['Period', el.e < 1 ? fmtDur(el.period) : '—', 'w'], ['Time to apoapsis', el.e < 1 ? fmtDur(el.tAp) : '—', ''], ['Time to periapsis', fmtDur(el.tPe), ''],
      ['Sphere of influence', soi ? `${soi.to} in ${fmtDur(soi.t - fl.t)}` : 'No change ahead', 'w'],
    ];
    if (x.forecast && x.forecast.moon && x.forecast.moon.d < 2 * 66e6 && n.body === 'Earth') rows.push(['Moon encounter', x.forecast.moon.d <= 1737.4e3 ? 'Impact course' : `${fmtDist(x.forecast.moon.d - 1737.4e3)} up`, x.forecast.moon.d <= 1737.4e3 ? 'warn k' : 'k']);
    if (tgt) rows.push(['Target', `${esc(tgt.name)} (${tgt.id})`, 'w'], ['Distance', fmtDist(tgt.dist), 'k'], ['Relative speed', `${num(tgt.relSpeed, 1)} m/s`, 'k']);
    this.$('.fl-orbit').innerHTML = dl(rows);
    // throttle and propellant
    const thr = this.$('.fl-thr'); thr.firstElementChild.style.height = `${n.throttle * 100}%`; thr.lastElementChild.textContent = `${Math.round(n.throttle * 100)}%`;
    this.slider.firstElementChild.style.height = `${n.throttle * 100}%`; this.slider.lastElementChild.textContent = `${Math.round(n.throttle * 100)}%`; this.slider.setAttribute('aria-valuenow', String(Math.round(n.throttle * 100)));
    this.$('.fl-props').innerHTML = n.stages.map((s, i) => `<div class="fl-prop${i === 0 ? ' on' : ''}"><span>${esc(s.name)}</span><i style="--p:${(s.left / s.prop) * 100}%"></i><b>${num(s.left / 1000, 1)} t</b></div>`).join('')
      + `<div class="fl-prop rcs"><span>RCS</span><i style="--p:${(n.rcs / 80) * 100}%"></i><b>${num(n.rcs, 0)} kg</b></div>`;
    const warp = n.warp, paused = fl.paused;
    this.$('.fl-modes').innerHTML = dl([
      ['Δv left', `${num(n.dvLeft, 0)} m/s`, 'k'], ['Thrust / weight', num(n.twr, 2), ''], ['Mass', `${num(n.mass / 1000, 2)} t`, ''],
      ['Warp', paused ? 'Paused' : `${warp.toLocaleString('en')}×`, 'k'], ['Hold', HOLD_LABEL[n.hold], 'k'], ['RCS translation', n.rcsMode ? 'On' : 'Off', n.rcsMode ? 'on' : ''],
      ['Gravity', fl.gravityMode === 'nbody' ? 'n-body, J2' : 'Patched conics', 'w'],
    ]);
    const r = x.attRead; this.$('.fl-hdg').textContent = r ? `HDG ${Number.isFinite(r.heading) ? Math.round(r.heading).toString().padStart(3, '0') : '—'}° · PIT ${r.pitch >= 0 ? '+' : '−'}${Math.abs(Math.round(r.pitch))}°` : '';
    // mission
    const g = x.game, mt = this.$('.fl-mtitle'), ol = this.$('.fl-obj');
    if (g.run) {
      mt.innerHTML = `<b>${g.idx + 1}. ${esc(g.run.mission.title)}</b><span>${fmtDur(n.t - g.run.startT)} · Δv ${num(n.dvUsed - g.run.startDv, 0)} m/s</span>`;
      const html = g.run.mission.objectives.map((o, i) => `<li class="${g.run.done[i] ? 'ok' : ''}">${esc(o.text)}</li>`).join('');
      if (ol.innerHTML !== html) ol.innerHTML = html;
    } else { mt.innerHTML = '<b>Free flight</b><span>No objectives</span>'; ol.innerHTML = ''; }
    // messages
    const msgs = fl.messages.filter((m) => Date.now() - m.real < 5000).slice(-3);
    const mh = msgs.map((m) => `<p class="${m.kind}">${esc(m.text)}</p>`).join('');
    if (this.$('.fl-msgs').innerHTML !== mh) this.$('.fl-msgs').innerHTML = mh;
    this.root.dataset.rcs = n.rcsMode ? 'on' : 'off';
  }
  isOpen() { return !this.$('.fl-sheet').hidden; }
  open(kind, html) {
    const sh = this.$('.fl-sheet'), inn = sh.firstElementChild;
    inn.innerHTML = `<button type="button" class="x" data-act="sheet-close" aria-label="Close">×</button>${html}`;
    inn.dataset.kind = kind; sh.hidden = false; this.sheet = kind;
    (inn.querySelector('[data-focus]') || inn.querySelector('button.primary') || inn).focus?.({ preventScroll: true });
  }
  close() { this.$('.fl-sheet').hidden = true; this.sheet = null; this.canvas.focus?.({ preventScroll: true }); }
}

/** Plain-English control help, for keys, pads and touch. */
export const HELP_HTML = `
  <h2>Controls</h2>
  <div class="fl-help">
    <section><h3>Keyboard</h3><dl>
      <div><dt>W or ↑ / S or ↓</dt><dd>Throttle up / down</dd></div><div><dt>Z / X</dt><dd>Full throttle / cut</dd></div>
      <div><dt>A or ← / D or →</dt><dd>Yaw left / right</dd></div><div><dt>I / K</dt><dd>Pitch nose down / up</dd></div>
      <div><dt>Q / E</dt><dd>Roll left / right</dd></div><div><dt>Space</dt><dd>Stage</dd></div>
      <div><dt>T</dt><dd>Next attitude hold</dd></div><div><dt>1 to 0</dt><dd>Hold: off, prograde, retrograde, surface prograde, surface retrograde, normal, anti-normal, radial out, radial in, target</dd></div><div><dt>R</dt><dd>RCS translation: then W/S fore and aft, A/D left and right, Q/E up and down; arrows turn</dd></div>
      <div><dt>M</dt><dd>Map view</dd></div><div><dt>, / .</dt><dd>Time warp down / up</dd></div>
      <div><dt>V</dt><dd>Camera: locked to the craft or level with the horizon</dd></div>
      <div><dt>P or Esc</dt><dd>Pause (Esc again: back to the planetarium)</dd></div>
    </dl></section>
    <section><h3>Gamepad</h3><dl>
      <div><dt>RT / LT</dt><dd>Throttle up / down</dd></div><div><dt>Left stick</dt><dd>Yaw (x) and pitch (y)</dd></div>
      <div><dt>Right stick x</dt><dd>Roll</dd></div><div><dt>B</dt><dd>Stage</dd></div><div><dt>A</dt><dd>RCS translation on or off</dd></div>
      <div><dt>X</dt><dd>Next attitude hold</dd></div><div><dt>Y</dt><dd>Map view</dd></div><div><dt>LB / RB</dt><dd>Time warp down / up</dd></div><div><dt>Start</dt><dd>Pause</dd></div>
    </dl><p class="fl-note">The pad takes over only while you use it, so the keys keep working. With RCS on: RT/LT fore and aft, left stick sideways and up and down.</p></section>
    <section><h3>Touch</h3><p class="fl-note">Left pad: pitch and yaw (with RCS on: move sideways and up and down). Slider: throttle. ⟲ ⟳: roll (with RCS on: aft and fore). Buttons: stage, RCS, hold, time warp; map and pause at the top. Drag the view to look around, pinch to zoom.</p></section>
  </div>`;

/** Vehicle figures and sources. */
export function infoHtml(vehicle, rcs, dvs, total, budget) {
  const rows = vehicle.map((s, i) => `<tr><th>${esc(s.name)}</th><td>${num(s.dry / 1000, 1)} t</td><td>${num(s.prop / 1000, 1)} t</td><td>${num(s.thrustVac / 1000, 0)} kN</td><td>${s.ispSL} / ${s.ispVac} s</td><td>${num(dvs[i].dv, 0)} m/s</td></tr>`).join('');
  return `<h2>Vehicle and sources</h2>
    <p>A generic three-part vehicle of this page's own design. Thrust is in vacuum; at sea level it falls with Isp, as the mass flow is fixed by the throttle.</p>
    <div class="fl-scroll"><table class="fl-tab"><thead><tr><th></th><th>Dry</th><th>Propellant</th><th>Thrust</th><th>Isp sea level / vacuum</th><th>Δv (vacuum)</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p>Total ${num(total, 0)} m/s, against about ${num(budget, 0)} m/s for orbit (with losses), the transfer to the Moon, capture and landing. RCS: ${rcs.prop} kg reserve, ${rcs.thrust} N per axis, Isp ${rcs.isp} s.</p>
    <h3>Model</h3>
    <p>Frame: geocentric J2000 equator (EQJ), SI units. Gravity: the Earth with J2, the Moon and the Sun (or patched conics, switchable at the start). Integrator: RK4 with steps sized to the orbit (energy kept to about 1e-11 per orbit in coast). The Sun and Moon follow Astronomy Engine's ephemeris. Air: US Standard Atmosphere 1976, turning with the ground. The satellite is propagated with SGP4 and turned from TEME to J2000 through the true equator of date; the mismatch left (polar motion and the older sidereal and nutation models) is under 100 m.</p>
    <h3>Sources</h3><ul>${SOURCES.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
}
export { esc, num };
