// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Graphics quality: the tiers and what each turns on, the automatic tier from device hints, a
// frame-time governor that steps the tier down when frames run slow and back up when there is
// headroom, and the saved choice. Pure apart from deviceHints and the storage helpers, which read
// the browser only when it is there.

export const TIERS = Object.freeze(['low', 'medium', 'high']);
/** Choices offered to the viewer; auto follows the device and the governor. */
export const PRESETS = Object.freeze(['auto', 'high', 'low']);
export const PRESET_LABEL = Object.freeze({ auto: 'Auto', high: 'High', low: 'Low' });

/**
 * What each tier draws. pixelRatio caps the scene canvas (labels always use the device ratio, up
 * to 3); galaxy is the size of the baked face-on disk and stars the number of stars in it; bloom
 * is the screen-space glow pass; halo scales the faint outer glow of star sprites; globeN is the
 * size of the per-pixel globe rasters; twinkleMs the redraw interval for twinkling stars.
 */
export const TIER_SETTINGS = Object.freeze({
  low: Object.freeze({ pixelRatio: 1.5, galaxy: 640, stars: 26000, bloom: false, halo: 0.55, globeN: 120, twinkleMs: 120, bandStep: 2 }),
  medium: Object.freeze({ pixelRatio: 2, galaxy: 1024, stars: 80000, bloom: false, halo: 0.8, globeN: 180, twinkleMs: 80, bandStep: 1 }),
  high: Object.freeze({ pixelRatio: 3, galaxy: 1536, stars: 200000, bloom: true, halo: 1, globeN: 240, twinkleMs: 50, bandStep: 1 }),
});

export const isTier = (t) => TIERS.includes(t);
export const isPreset = (p) => PRESETS.includes(p);

/** Pixel ratio of the scene canvas for a tier on a device with pixel ratio dpr. */
export function pixelRatioFor(tier, dpr = 1) {
  const s = TIER_SETTINGS[tier] || TIER_SETTINGS.medium, d = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.min(d, s.pixelRatio);
}

/**
 * Tier from device hints {cores, memory (GB), coarse (touch-first pointer), screenW, screenH,
 * dpr, saveData, reducedMotion}. Missing hints count as neutral. Data saver always gives low.
 */
export function tierFromHints(h = {}) {
  if (h.saveData) return 'low';
  let score = 0;
  const cores = Number(h.cores);
  if (Number.isFinite(cores) && cores > 0) score += cores >= 12 ? 2 : cores >= 8 ? 1 : cores <= 2 ? -2 : cores <= 4 ? -1 : 0;
  const mem = Number(h.memory);
  if (Number.isFinite(mem) && mem > 0) score += mem >= 8 ? 1 : mem <= 2 ? -1 : 0;
  if (h.coarse) score -= 2;
  const w = Number(h.screenW) || 0, ht = Number(h.screenH) || 0, d = Number(h.dpr) || 1;
  if (w && ht && Math.min(w, ht) < 480) score -= 1; // a small screen: a phone
  if (w * ht * d * d > 12e6) score -= 1; // very many pixels to fill
  if (h.reducedMotion) score -= 1; // a calmer page: fewer effects that need redrawing
  if (score >= 1) return 'high';
  if (score <= -3) return 'low';
  return 'medium';
}

/** Reads device hints from the browser; returns {} outside one. */
export function deviceHints(g = globalThis) {
  const nav = g.navigator;
  if (!nav) return {};
  const mm = (q) => (typeof g.matchMedia === 'function' ? Boolean(g.matchMedia(q).matches) : false);
  return {
    cores: nav.hardwareConcurrency,
    memory: nav.deviceMemory,
    coarse: mm('(pointer: coarse)'),
    screenW: g.screen?.width,
    screenH: g.screen?.height,
    dpr: g.devicePixelRatio,
    saveData: Boolean(nav.connection?.saveData) || mm('(prefers-reduced-data: reduce)'),
    reducedMotion: mm('(prefers-reduced-motion: reduce)'),
  };
}

/**
 * Frame-time governor. Feed it the cost of each drawn frame in ms. When the smoothed cost stays
 * above downMs for downAfter ms it steps one tier down; when it stays below upMs for upAfter ms
 * it steps one tier up, never above its ceiling. Each change starts a cooldown, and stepping down
 * soon after stepping up doubles the wait before the next step up, so it does not flip back and forth.
 */
export class Governor {
  constructor(opt = {}) {
    this.ceiling = isTier(opt.ceiling) ? opt.ceiling : 'high';
    this.floor = isTier(opt.floor) ? opt.floor : 'low';
    this.tier = isTier(opt.tier) ? opt.tier : this.ceiling;
    if (TIERS.indexOf(this.tier) > TIERS.indexOf(this.ceiling)) this.tier = this.ceiling;
    this.downMs = opt.downMs ?? 22;
    this.upMs = opt.upMs ?? 9;
    this.downAfter = opt.downAfter ?? 1200;
    this.upAfterBase = opt.upAfter ?? 6000;
    this.maxUpAfter = opt.maxUpAfter ?? 60000;
    this.cooldown = opt.cooldown ?? 2000;
    this.maxGapMs = opt.maxGapMs ?? 1000; // a sample this long is a stall (a tab switch, a bake), not a slow frame
    this.alpha = opt.alpha ?? 0.2;
    this.upAfter = this.upAfterBase;
    this.reset();
  }

  reset() { this.ema = null; this.slowSince = null; this.fastSince = null; this.lastChange = -Infinity; this.lastUp = -Infinity; }

  /** @param {number} ms cost of one frame @param {number} now time in ms @returns {string|null} the new tier, or null */
  sample(ms, now) {
    if (!(ms >= 0) || ms > this.maxGapMs) return null;
    this.ema = this.ema == null ? ms : this.ema + (ms - this.ema) * this.alpha;
    if (this.ema > this.downMs) { this.slowSince ??= now; this.fastSince = null; }
    else if (this.ema < this.upMs) { this.fastSince ??= now; this.slowSince = null; }
    else { this.slowSince = null; this.fastSince = null; }
    if (now - this.lastChange < this.cooldown) return null;
    const i = TIERS.indexOf(this.tier);
    if (this.slowSince != null && now - this.slowSince >= this.downAfter && i > TIERS.indexOf(this.floor)) {
      if (now - this.lastUp < this.upAfter * 2) this.upAfter = Math.min(this.maxUpAfter, this.upAfter * 2);
      return this.change(TIERS[i - 1], now);
    }
    if (this.fastSince != null && now - this.fastSince >= this.upAfter && i < TIERS.indexOf(this.ceiling)) {
      this.lastUp = now;
      return this.change(TIERS[i + 1], now);
    }
    return null;
  }

  change(tier, now) { this.tier = tier; this.lastChange = now; this.slowSince = null; this.fastSince = null; this.ema = null; return tier; }
}

const KEY = 'falakun.graphics';
/** The saved graphics choice, or auto. */
export function readPreset(store = globalThis.localStorage) {
  try { const v = store?.getItem(KEY); return isPreset(v) ? v : 'auto'; } catch { return 'auto'; }
}
export function writePreset(p, store = globalThis.localStorage) {
  try { if (isPreset(p)) store?.setItem(KEY, p); } catch { /* storage off: the choice lasts for this visit */ }
}
