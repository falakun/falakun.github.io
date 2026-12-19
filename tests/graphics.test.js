// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filmic, bvToRgb, bvToTemperature, encode, bvBin } from '../js/hdr.js';
import { TIERS, TIER_SETTINGS, tierFromHints, Governor, pixelRatioFor, readPreset, writePreset } from '../js/quality.js';
import { armOffset, armWidth, sampleArmStar, rng, GALAXY, bakeGalaxy } from '../js/galaxy.js';
import '../js/sprites.js'; // imports without a DOM

test('star colours follow temperature: Sun-like near white and warm, hot stars blue, cool stars orange-red', () => {
  const sun = bvToRgb(0.65), hot = bvToRgb(-0.3), cool = bvToRgb(1.5);
  assert.ok(Math.abs(bvToTemperature(0.65) - 5778) < 60, 'B-V 0.65 is about the Sun\'s 5,780 K');
  assert.ok(sun[0] >= sun[1] && sun[1] >= sun[2], `warm order ${sun}`);
  assert.ok(sun[2] > 215 && sun[0] - sun[2] < 40, `near white ${sun}`);
  assert.ok(hot[2] > hot[1] && hot[1] > hot[0] && hot[2] - hot[0] > 50, `blue ${hot}`);
  assert.ok(cool[0] > cool[1] && cool[1] > cool[2] && cool[2] < 0.65 * cool[0], `orange-red ${cool}`);
  assert.equal(bvBin(-1), 0); assert.equal(bvBin(9), 24); assert.equal(bvBin(0.6), 10);
});

test('filmic tone curve: 0 to 0, monotonic, rolls off below 1', () => {
  assert.equal(filmic(0), 0); assert.equal(filmic(-1), 0);
  let prev = 0;
  for (let x = 0.001; x < 1000; x *= 1.07) { const y = filmic(x); assert.ok(y > prev, `rises at ${x}`); assert.ok(y < 1, `below 1 at ${x}`); prev = y; }
  assert.ok(filmic(1e3) > 0.99 && filmic(1e3) < 1);
  assert.ok(filmic(1) < 0.85, 'bright light is compressed'); assert.ok(filmic(0.05) > 0.02, 'faint light still shows');
  assert.equal(encode(0), 0); assert.equal(encode(1), 255);
});

test('tier from device hints: a small low-memory phone gets low, an 8-core desktop high', () => {
  assert.equal(tierFromHints({ cores: 4, memory: 2, coarse: true, screenW: 360, screenH: 740, dpr: 3 }), 'low');
  assert.equal(tierFromHints({ cores: 8, memory: 8, coarse: false, screenW: 1920, screenH: 1080, dpr: 1 }), 'high');
  assert.equal(tierFromHints({ cores: 8, coarse: false, screenW: 1440, screenH: 900, dpr: 2 }), 'high', 'missing memory counts as neutral');
  assert.equal(tierFromHints({ cores: 16, memory: 8, saveData: true }), 'low', 'data saver');
  assert.equal(tierFromHints({}), 'medium');
  for (const t of TIERS) assert.ok(TIER_SETTINGS[t]);
  assert.ok(TIER_SETTINGS.high.bloom && !TIER_SETTINGS.low.bloom && TIER_SETTINGS.high.stars > TIER_SETTINGS.low.stars);
  assert.equal(pixelRatioFor('low', 3), 1.5); assert.equal(pixelRatioFor('high', 2), 2);
});

test('governor: steps down after slow frames, back up after fast ones, never above its ceiling', () => {
  const g = new Governor({ tier: 'high', ceiling: 'high', downAfter: 1000, upAfter: 3000, cooldown: 500 });
  let now = 0, change = null;
  for (; now < 3000 && !change; now += 16) change = g.sample(40, now);
  assert.equal(change, 'medium'); assert.equal(g.tier, 'medium');
  for (change = null; now < 8000 && !change; now += 16) change = g.sample(40, now);
  assert.equal(change, 'low');
  for (change = null; now < 60000 && g.tier !== 'high'; now += 16) { const c = g.sample(4, now); if (c) change = c; }
  assert.equal(g.tier, 'high');
  for (let end = now + 60000; now < end; now += 16) g.sample(2, now);
  assert.equal(g.tier, 'high', 'stays at the ceiling');
  const capped = new Governor({ tier: 'low', ceiling: 'medium', upAfter: 1000, cooldown: 0 });
  for (now = 0; now < 30000; now += 16) capped.sample(1, now);
  assert.equal(capped.tier, 'medium');
  assert.equal(g.sample(5000, now), null, 'a stall is not a slow frame');
});

test('graphics choice is kept and falls back to auto', () => {
  const store = new Map(), s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(readPreset(s), 'auto');
  writePreset('low', s); assert.equal(readPreset(s), 'low');
  writePreset('bogus', s); assert.equal(readPreset(s), 'low');
  assert.equal(readPreset({ getItem() { throw new Error('blocked'); } }), 'auto');
});

test('spiral arms: young stars cluster near the arm centre lines', () => {
  const rnd = rng(3), o = {};
  let near = 0, n = 4000;
  for (let i = 0; i < n; i++) { const p = sampleArmStar(rnd); armOffset(p.x, p.y, o); if (Math.abs(o.d) < o.w) near++; }
  let nearU = 0, m = 0;
  while (m < n) { const x = rnd() * 2 - 1, y = rnd() * 2 - 1, r = Math.hypot(x, y); if (r < 0.25 || r > 0.9) continue; m++; armOffset(x, y, o); if (Math.abs(o.d) < o.w) nearU++; }
  assert.ok(near / n > 0.75, `arm stars near arms: ${near / n}`);
  assert.ok(nearU / n < 0.5, `random points near arms: ${nearU / n}`);
  // The Sun sits between the Sagittarius-Carina and Perseus arms.
  armOffset(GALAXY.rSun, 0, o); assert.ok(Math.abs(o.d) > o.w, 'the Sun is between arms');
  assert.ok(armWidth(0.8) > armWidth(0.2));
});

test('the face-on disk bakes to an opaque image with a bright centre and a dark edge', () => {
  const { rgba, n } = bakeGalaxy(96, 3000);
  assert.equal(rgba.length, n * n * 4);
  const px = (x, y) => { const q = (y * n + x) * 4; return rgba[q] + rgba[q + 1] + rgba[q + 2]; };
  assert.ok(px(48, 48) > 400, 'bright centre'); assert.ok(px(1, 1) < 20, 'dark corner');
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) assert.fail('opaque');
});
