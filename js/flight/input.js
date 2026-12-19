// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Flight controls on the same scheme as Rushdun's driving: its keys, its pad buttons, its dead zones and its
// keyboard levels, mapped onto flight. Pure functions plus a small browser poller. No DOM needed to import.

/** Dead zones as in Rushdun: sticks 0.08 (radial, rescaled), triggers 0.02. */
export const DEAD = Object.freeze({ stick: 0.08, trigger: 0.02 });
/** Rushdun's keyboard levels: throttle key 0.55, brake key 0.65, steering 0.45. Here: throttle change per second and turn rate fractions. */
export const KEY_LEVEL = Object.freeze({ up: 0.55, down: 0.65, turn: 0.45 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Radial stick dead zone, rescaled so full travel is still reached. */
export function stickDead(x, y, dz = DEAD.stick) {
  const m = Math.hypot(x, y);
  if (m <= dz) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [clamp(x * k, -1, 1), clamp(y * k, -1, 1)];
}
export const triggerDead = (v, dz = DEAD.trigger) => (v <= dz ? 0 : clamp((v - dz) / (1 - dz), 0, 1));

/** Standard-mapping indices (W3C Gamepad "standard" layout, as Rushdun reads it). */
export const STD = Object.freeze({ a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 });
export const emptyPad = () => ({ lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0, a: false, b: false, x: false, y: false, lb: false, rb: false, start: false, back: false });

/** Reads a browser Gamepad (standard mapping; others in the legacy axis order) into a snapshot with dead zones applied. */
export function readPad(gp) {
  const s = emptyPad(), ax = (i) => (i < gp.axes.length ? clamp(gp.axes[i] || 0, -1, 1) : 0);
  const bt = (i) => gp.buttons[i], pr = (i) => { const b = bt(i); return !!b && (b.pressed || b.value > 0.5); };
  const std = gp.mapping === 'standard';
  [s.lx, s.ly] = stickDead(ax(0), ax(1));
  [s.rx, s.ry] = stickDead(ax(std ? 2 : 3), ax(std ? 3 : 4));
  s.lt = triggerDead(std ? (bt(STD.lt) ? bt(STD.lt).value : 0) : (ax(2) + 1) / 2);
  s.rt = triggerDead(std ? (bt(STD.rt) ? bt(STD.rt).value : 0) : (ax(5) + 1) / 2);
  const map = std ? STD : { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, back: 6, start: 7 };
  for (const k of ['a', 'b', 'x', 'y', 'lb', 'rb', 'start', 'back']) s[k] = pr(map[k]);
  return s;
}

/** True while the pad is being used; like Rushdun, an idle pad leaves the keys in charge. */
export function padActive(s) {
  return s.rt > DEAD.trigger || s.lt > DEAD.trigger || Math.abs(s.lx) > 0.05 || Math.abs(s.ly) > 0.05 || Math.abs(s.rx) > 0.05
    || s.a || s.b || s.x || s.y || s.lb || s.rb || s.start || s.back;
}

/**
 * Continuous controls: { throttleRate (per second, + raises), roll, pitch (+ nose toward the top side), yaw (+ right),
 * fore, right, up (RCS translation) }, all -1..1 except throttleRate.
 */
export const neutral = () => ({ throttleRate: 0, roll: 0, pitch: 0, yaw: 0, fore: 0, right: 0, up: 0 });

/** Keyboard (a Set of lower-case KeyboardEvent.key values) to continuous controls. rcs: translation mode. */
export function keyControls(keys, rcs = false) {
  const h = (k) => keys.has(k), o = neutral(), pair = (a, b) => (a === b ? 0 : a ? 1 : -1);
  if (rcs) {
    o.fore = pair(h('w'), h('s')); o.right = pair(h('d'), h('a')); o.up = pair(h('q'), h('e'));
    o.pitch = pair(h('k') || h('arrowdown'), h('i') || h('arrowup')) * KEY_LEVEL.turn;
    o.yaw = pair(h('arrowright'), h('arrowleft')) * KEY_LEVEL.turn;
    return o;
  }
  const up = h('w') || h('arrowup'), down = h('s') || h('arrowdown');
  o.throttleRate = (up ? KEY_LEVEL.up : 0) - (down ? KEY_LEVEL.down : 0);
  o.yaw = pair(h('d') || h('arrowright'), h('a') || h('arrowleft')) * KEY_LEVEL.turn;
  o.pitch = pair(h('k'), h('i')) * KEY_LEVEL.turn; // I pushes the nose down, K pulls it up, as on a flight stick
  o.roll = pair(h('e'), h('q')) * KEY_LEVEL.turn;
  return o;
}

/** Keys that act once per press, to flight actions. */
export const KEY_ACTIONS = Object.freeze({
  ' ': 'stage', z: 'full', x: 'cut', r: 'rcs', t: 'hold', m: 'map', ',': 'warpDown', '<': 'warpDown', '.': 'warpUp', '>': 'warpUp', p: 'pause', escape: 'pause', h: 'help', '?': 'help', v: 'camera',
});
export const keyAction = (key) => KEY_ACTIONS[String(key).toLowerCase()] || (/^[0-9]$/.test(String(key)) ? `hold:${key}` : null);

/** Pad continuous controls, or null while the pad is idle. RT raises the throttle, LT lowers it (Rushdun's throttle and brake). */
export function padControls(s, rcs = false) {
  if (!padActive(s)) return null;
  const o = neutral();
  if (rcs) { o.fore = s.rt - s.lt; o.right = s.lx; o.up = -s.ly; o.roll = s.rx; return o; }
  o.throttleRate = s.rt - s.lt;
  o.yaw = s.lx; o.pitch = s.ly; // stick forward (negative y) pushes the nose down
  o.roll = s.rx;
  return o;
}
/** Pad buttons that act once per press, to flight actions. */
export const PAD_ACTIONS = Object.freeze({ b: 'stage', a: 'rcs', y: 'map', x: 'hold', lb: 'warpDown', rb: 'warpUp', start: 'pause' });
/** Buttons newly pressed since the last snapshot, as actions. */
export function padEdges(prev, s) {
  const out = [];
  for (const [k, act] of Object.entries(PAD_ACTIONS)) if (s[k] && !(prev && prev[k])) out.push(act);
  return out;
}

/** Combines key, pad and touch controls: the pad takes over only while used; touch adds when touched. */
export function combine(keys, pad, touch) {
  const base = pad || keys, o = { ...base };
  if (touch) for (const k of Object.keys(o)) if (touch[k]) o[k] = touch[k];
  return o;
}

/** Browser poller: keyboard state, gamepads and touch controls. Call poll() once per frame. */
export class Controls {
  constructor(target = globalThis) {
    this.keys = new Set(); this.queue = []; this.prevPad = null; this.touch = neutral(); this.padName = '';
    this.onKey = (e) => {
      const k = String(e.key).toLowerCase();
      if (e.target?.closest?.('input, select, textarea') && k !== 'escape') return;
      if (e.target?.closest?.('button') && (k === ' ' || k === 'enter')) return;
      if (e.type === 'keydown') {
        if (!e.repeat) { const a = keyAction(k); if (a) this.queue.push(k === 'escape' ? 'escape' : a); }
        this.keys.add(k);
        if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) || keyAction(k)) e.preventDefault();
        e.stopPropagation();
      } else this.keys.delete(k);
    };
    this.onBlur = () => this.keys.clear();
    this.target = target;
    target.addEventListener('keydown', this.onKey, true); target.addEventListener('keyup', this.onKey, true); target.addEventListener('blur', this.onBlur);
  }
  destroy() { const t = this.target; t.removeEventListener('keydown', this.onKey, true); t.removeEventListener('keyup', this.onKey, true); t.removeEventListener('blur', this.onBlur); }
  /** Returns { controls, actions, pad: boolean }. */
  poll(rcs) {
    let pad = null, actions = this.queue.splice(0);
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if (pads.length) {
      const s = readPad(pads[0]); this.padName = pads[0].id;
      actions = actions.concat(padEdges(this.prevPad, s)); this.prevPad = s;
      pad = padControls(s, rcs);
    }
    const touchUsed = Object.values(this.touch).some((x) => x);
    return { controls: combine(keyControls(this.keys, rcs), pad, touchUsed ? this.touch : null), actions, pad: !!pad };
  }
}
