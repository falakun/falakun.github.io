// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Live globe: land, day and night, and navigation and Starlink satellites propagated
// from CelesTrak orbital elements with SGP4 in the browser.
import { json2satrec, propagate, gstime, eciToEcf, sunPos } from '../vendor/satellite.min.js';
import { unpack } from './sats-format.js';
import { EARTH_KM, lonLatToVec, viewOf, project, hidden, stamp } from './globe.js';

const canvas = document.getElementById('globe');
const ctx = canvas.getContext('2d');
const legend = document.getElementById('legend');
const dataLine = document.getElementById('data-line');
const tip = document.getElementById('tip');
const zoomCtl = document.getElementById('zoom');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

const GROUPS = {
  gps: { color: '#f2c46d', size: 2.6 },
  glonass: { color: '#ff7a6b', size: 2.6 },
  galileo: { color: '#6fb6ff', size: 2.6 },
  beidou: { color: '#b991ff', size: 2.6 },
  starlink: { color: '#cfe3f2', size: 1.3, alpha: 0.6 },
};
/** Orbit-scale views: how many Earth radii fit in half the canvas. */
const ZOOM = { leo: 1.3, nav: 4.4, geo: 7.0 };

const state = {
  lon: 20, lat: 18, scale: ZOOM.nav, groups: new Map(), land: [], sun: [1, 0, 0],
  shade: document.createElement('canvas'), shadeKey: '', dirty: true, visible: true, drag: null, fetched: null,
};
state.shade.width = state.shade.height = 180;

// ---------- data ----------
async function loadJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

function addGroups(file) {
  state.fetched = state.fetched && state.fetched > file.fetched ? state.fetched : file.fetched;
  for (const [key, g] of Object.entries(file.groups)) {
    const recs = [];
    for (const row of g.rows) {
      try { const o = unpack(row); recs.push({ s: json2satrec(o), name: o.OBJECT_NAME }); } catch { /* skip bad record */ }
    }
    state.groups.set(key, { key, name: g.name, recs, pos: new Float32Array(recs.length * 3), ok: new Uint8Array(recs.length), on: true, n: 0 });
  }
  updatePositions();
  renderLegend();
}

function updatePositions() {
  const now = new Date();
  const gmst = gstime(now);
  for (const g of state.groups.values()) {
    let n = 0;
    for (let i = 0; i < g.recs.length; i++) {
      const pv = propagate(g.recs[i].s, now);
      const p = pv && pv.position;
      if (!p || Number.isNaN(p.x)) { g.ok[i] = 0; continue; }
      const f = eciToEcf(p, gmst);
      g.pos[i * 3] = f.x / EARTH_KM; g.pos[i * 3 + 1] = f.y / EARTH_KM; g.pos[i * 3 + 2] = f.z / EARTH_KM;
      g.ok[i] = 1; n++;
    }
    g.n = n;
  }
  // Sun direction in the Earth-fixed frame.
  const jd = now.getTime() / 86400000 + 2440587.5;
  const f = eciToEcf(sunPos(jd).rsun, gmst);
  const m = Math.hypot(f.x, f.y, f.z);
  state.sun = [f.x / m, f.y / m, f.z / m];
  state.dirty = true;
}

// ---------- legend ----------
function renderLegend() {
  legend.textContent = '';
  for (const g of state.groups.values()) {
    const id = `sat-${g.key}`;
    const label = document.createElement('label');
    label.className = 'sat';
    label.htmlFor = id;
    label.innerHTML = `<input type="checkbox" id="${id}"${g.on ? ' checked' : ''}><i style="background:${GROUPS[g.key].color}"></i><span>${g.name}</span><b>${g.n.toLocaleString()}</b>`;
    label.firstChild.addEventListener('change', (e) => { g.on = e.target.checked; state.dirty = true; });
    legend.append(label);
  }
  if (state.fetched) {
    const d = new Date(state.fetched);
    dataLine.textContent = `Orbital elements from CelesTrak, fetched ${stamp(d, tz)}. Positions are computed in your browser every second.`;
  }
}

// ---------- drawing ----------
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  state.dirty = true;
}

const tmp = [0, 0, 0];

/** Night side as a low-resolution alpha mask, rebuilt when the view or the sun moves. */
function buildShade(v) {
  const key = `${state.lon.toFixed(1)},${state.lat.toFixed(1)},${state.sun.map((x) => x.toFixed(3))}`;
  if (key === state.shadeKey) return;
  state.shadeKey = key;
  const N = state.shade.width, sctx = state.shade.getContext('2d');
  const img = sctx.createImageData(N, N), d = img.data;
  // Sun in view space.
  const s = project(v, state.sun[0], state.sun[1], state.sun[2], [0, 0, 0]);
  for (let j = 0; j < N; j++) {
    const y = 1 - (2 * (j + 0.5)) / N;
    for (let i = 0; i < N; i++) {
      const x = (2 * (i + 0.5)) / N - 1, r2 = x * x + y * y;
      if (r2 > 1) continue;
      const z = Math.sqrt(1 - r2);
      const c = x * s[0] + y * s[1] + z * s[2]; // cosine of the sun's angle at this point
      const a = c > 0.08 ? 0 : c < -0.08 ? 1 : (0.08 - c) / 0.16;
      const k = (j * N + i) * 4;
      d[k] = 2; d[k + 1] = 6; d[k + 2] = 18; d[k + 3] = Math.round(a * 150);
    }
  }
  sctx.putImageData(img, 0, 0);
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight, cx = w / 2, cy = h / 2;
  const R = (Math.min(w, h) / 2) / state.scale;
  const v = viewOf(state.lon, state.lat);
  const css = getComputedStyle(canvas);
  ctx.clearRect(0, 0, w, h);

  // Satellites behind the Earth first, hidden ones skipped.
  const front = [];
  for (const g of state.groups.values()) {
    if (!g.on) continue;
    const st = GROUPS[g.key];
    ctx.fillStyle = st.color;
    ctx.globalAlpha = (st.alpha || 1) * 0.5;
    for (let i = 0; i < g.recs.length; i++) {
      if (!g.ok[i]) continue;
      project(v, g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], tmp);
      if (tmp[2] >= 0) { front.push(g, i); continue; }
      if (hidden(tmp)) continue;
      ctx.fillRect(cx + tmp[0] * R - st.size / 2, cy - tmp[1] * R - st.size / 2, st.size, st.size);
    }
  }
  ctx.globalAlpha = 1;

  // Earth.
  const ocean = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
  ocean.addColorStop(0, css.getPropertyValue('--ocean-hi')); ocean.addColorStop(1, css.getPropertyValue('--ocean'));
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = ocean; ctx.fill();

  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = css.getPropertyValue('--land');
  for (const ring of state.land) {
    ctx.beginPath();
    let any = false;
    for (let k = 0; k < ring.length; k += 3) {
      project(v, ring[k], ring[k + 1], ring[k + 2], tmp);
      let x = tmp[0], y = tmp[1];
      if (tmp[2] < 0) { const m = Math.hypot(x, y) || 1; x /= m; y /= m; } else any = true;
      k ? ctx.lineTo(cx + x * R, cy - y * R) : ctx.moveTo(cx + x * R, cy - y * R);
    }
    if (any) ctx.fill();
  }
  buildShade(v);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(state.shade, cx - R, cy - R, R * 2, R * 2);
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.strokeStyle = css.getPropertyValue('--rim'); ctx.lineWidth = 1; ctx.stroke();

  // Satellites in front.
  for (let q = 0; q < front.length; q += 2) {
    const g = front[q], i = front[q + 1], st = GROUPS[g.key];
    project(v, g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], tmp);
    ctx.fillStyle = st.color;
    ctx.globalAlpha = st.alpha || 1;
    ctx.fillRect(cx + tmp[0] * R - st.size / 2, cy - tmp[1] * R - st.size / 2, st.size, st.size);
  }

  ctx.globalAlpha = 1;

  // Date and time stamp, bottom right.
  const text = stamp(new Date(), tz);
  ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(5, 8, 20, .62)';
  ctx.fillRect(w - tw - 22, h - 30, tw + 14, 20);
  ctx.fillStyle = '#e8ecf8';
  ctx.fillText(text, w - tw - 15, h - 16);
  state.dirty = false;
}

// ---------- interaction ----------
function pick(px, py) {
  const w = canvas.clientWidth, h = canvas.clientHeight, cx = w / 2, cy = h / 2;
  const R = (Math.min(w, h) / 2) / state.scale, v = viewOf(state.lon, state.lat);
  let best = null, bd = 100; // squared pixels
  for (const g of state.groups.values()) {
    if (!g.on) continue;
    for (let i = 0; i < g.recs.length; i++) {
      if (!g.ok[i]) continue;
      project(v, g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], tmp);
      if (hidden(tmp)) continue;
      const dx = cx + tmp[0] * R - px, dy = cy - tmp[1] * R - py, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { g, i }; }
    }
  }
  return best;
}

function showTip(e) {
  const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const hit = pick(x, y);
  if (!hit) { tip.hidden = true; return; }
  const { g, i } = hit, p = g.pos;
  const alt = (Math.hypot(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) - 1) * EARTH_KM;
  tip.textContent = `${g.recs[i].name} · ${g.name} · ${Math.round(alt).toLocaleString()} km up`;
  tip.style.left = `${Math.min(x + 12, r.width - 220)}px`; tip.style.top = `${y + 12}px`;
  tip.hidden = false;
}

canvas.addEventListener('pointerdown', (e) => {
  state.drag = { x: e.clientX, y: e.clientY, lon: state.lon, lat: state.lat };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!state.drag) { if (e.pointerType === 'mouse') showTip(e); return; }
  const k = (state.scale * 180) / Math.min(canvas.clientWidth, canvas.clientHeight);
  state.lon = state.drag.lon - (e.clientX - state.drag.x) * k;
  state.lat = Math.max(-85, Math.min(85, state.drag.lat + (e.clientY - state.drag.y) * k));
  state.dirty = true;
});
canvas.addEventListener('pointerup', (e) => {
  const moved = state.drag && Math.hypot(e.clientX - state.drag.x, e.clientY - state.drag.y) > 4;
  state.drag = null;
  if (!moved) showTip(e);
});
canvas.addEventListener('pointerleave', () => { if (!state.drag) tip.hidden = true; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.scale = Math.max(1.15, Math.min(8, state.scale * Math.exp(e.deltaY * 0.0012)));
  for (const b of zoomCtl.querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
  state.dirty = true;
}, { passive: false });
zoomCtl.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-zoom]');
  if (!b) return;
  state.scale = ZOOM[b.dataset.zoom];
  for (const x of zoomCtl.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
  state.dirty = true;
});

// ---------- loop ----------
new ResizeObserver(resize).observe(canvas);
new IntersectionObserver(([en]) => { state.visible = en.isIntersecting; }).observe(canvas);
let lastTick = 0, lastFrame = 0;
function frame(t) {
  requestAnimationFrame(frame);
  if (!state.visible) return;
  if (t - lastTick > 1000) { lastTick = t; updatePositions(); }
  if (!reduced && !state.drag && t - lastFrame > 33) { state.lon += (t - lastFrame) * 0.0025; state.dirty = true; }
  if (state.dirty) { lastFrame = t; draw(); }
}

(async () => {
  try {
    const land = await loadJSON('data/land.json');
    state.land = land.rings.map((r) => {
      const out = new Float32Array((r.length / 2) * 3);
      for (let k = 0, o = 0; k < r.length; k += 2, o += 3) out.set(lonLatToVec(r[k] / 10, r[k + 1] / 10), o);
      return out;
    });
  } catch { /* globe without land */ }
  resize();
  requestAnimationFrame(frame);
  try { addGroups(await loadJSON('data/sats-nav.json')); } catch { dataLine.textContent = 'Satellite positions appear here once the first orbital data has been fetched.'; }
  try { addGroups(await loadJSON('data/sats-starlink.json')); } catch { /* navigation satellites only */ }
})();
