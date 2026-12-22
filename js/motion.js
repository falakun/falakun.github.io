// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Sheet motion. One spring is sampled once; the sheet (clip-path on its own ::before) and the
// stage (transform on the element) play the same keyframes with the same startTime. Content
// opacity and the surface opacity read the same progress variable --sheet, so nothing fades separately.
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const MS = 640, N = 48, K = 260, C = 26;

// Damped spring from 0 to 1, integrated in small steps and sampled at N+1 evenly spaced times.
const samples = (() => {
  const out = [0]; let x = 0, v = 0; const dt = 1 / 1000, steps = MS;
  for (let i = 1; i <= steps; i++) { v += (-K * (x - 1) - C * v) * dt; x += v * dt; if (i % (steps / N) === 0) out.push(x); }
  out[N] = 1; return out;
})();

function enter(el, origin) {
  if (reduce.matches || !el.animate) return;
  const clamp = (p) => Math.min(1, Math.max(0, p));
  const stage = samples.map((p, i) => ({ offset: i / N, easing: 'linear', transform: `translate3d(0, ${(1 - p) * -14}px, 0) scale(${0.96 + 0.04 * p})`, '--sheet': clamp(p) }));
  const sheet = samples.map((p, i) => ({ offset: i / N, easing: 'linear', clipPath: `inset(-48px -48px calc(-48px + ${(1 - clamp(p)) * 100}%) -48px)` }));
  el.style.transformOrigin = origin;
  const opts = { duration: MS, fill: 'backwards' };
  const a = el.animate(stage, opts), b = el.animate(sheet, { ...opts, pseudoElement: '::before' });
  const t = document.timeline.currentTime; a.startTime = t; b.startTime = t;
}

const watch = (el, attr, opening, origin) => new MutationObserver(() => { if (opening(el)) enter(el, origin); }).observe(el, { attributes: true, attributeFilter: [attr] });
for (const id of ['light-panel', 'layer-panel']) { const el = document.getElementById(id); if (el) watch(el, 'hidden', (e) => !e.hidden, '100% 0'); }
for (const id of ['credits', 'models']) { const el = document.getElementById(id); if (el) watch(el, 'open', (e) => e.open, '50% 0'); }
