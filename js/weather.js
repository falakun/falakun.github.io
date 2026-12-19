// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// NOAA GFS grids (written by tools/fetch-gfs.py): loading, sampling and colours.

export const WEATHER_LAYERS = [
  ['clouds-total', 'Clouds', '#e8ecf8'], ['precip', 'Rain and snow', '#5aa7ff'], ['temp', 'Temperature at 2 m', '#ff9a5a'], ['wind', 'Wind at 10 m', '#7de3c8'],
];

export class Weather {
  constructor(base = 'data/weather/') { this.base = base; this.meta = null; this.cache = new Map(); }
  async load() { const r = await fetch(`${this.base}meta.json`, { cache: 'no-cache' }); if (!r.ok) throw new Error('no weather'); this.meta = await r.json(); return this.meta; }
  /** Forecast step nearest a time in ms, or null when the time is more than six hours outside the run. */
  stepAt(ms) {
    if (!this.meta) return null;
    let best = null, bd = Infinity;
    for (const h of this.meta.hours) { const d = Math.abs(Date.parse(h.valid) - ms); if (d < bd) { bd = d; best = h; } }
    return bd <= 6 * 3600e3 ? best : null;
  }
  /** Decoded field (Uint8Array, 360 x 181) for a step, loaded on first use; null until it has loaded. */
  field(step, name) {
    const fn = step?.files[name]; if (!fn) return null;
    if (this.cache.has(fn)) return this.cache.get(fn);
    this.cache.set(fn, null);
    const img = new Image(); img.decoding = 'async';
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height); for (let i = 0; i < a.length; i++) a[i] = d[i * 4];
      this.cache.set(fn, a); this.onload?.();
    };
    img.src = this.base + fn; return null;
  }
  /** Physical value of a field at a latitude and longitude (bilinear), or null. */
  value(step, name, lat, lon) {
    const a = this.field(step, name); if (!a) return null;
    return decodeValue(this.meta.fields[name], bilinear(a, lat, lon));
  }
}

export function bilinear(a, lat, lon) {
  const x = (((lon % 360) + 360) % 360), y = Math.max(0, Math.min(180, 90 - lat)), x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const x1 = (x0 + 1) % 360, y1 = Math.min(180, y0 + 1), at = (i, j) => a[j * 360 + (i % 360)];
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

export function decodeValue(enc, byte) {
  const u = byte / 255;
  return enc.log ? 10 ** (Math.log10(enc.lo) + u * (Math.log10(enc.hi) - Math.log10(enc.lo))) : enc.lo + u * (enc.hi - enc.lo);
}

/** RGBA for a layer from raw bytes (and the v component for wind). */
export function weatherColour(name, b, b2, out) {
  if (name === 'clouds-total') { const k = Math.max(0, (b - 25) / 230); out[0] = out[1] = out[2] = 240; out[3] = 200 * k ** 1.3; return out; }
  if (name === 'precip') { const k = Math.max(0, (b - 40) / 215); out[0] = 70; out[1] = 150; out[2] = 255; out[3] = k > 0 ? 60 + k * 190 : 0; return out; }
  if (name === 'temp') { // 200..330 K: blue below -20 °C to red above 40 °C
    const c = 200 + (b / 255) * 130 - 273.15, t = Math.max(0, Math.min(1, (c + 30) / 75));
    out[0] = 255 * Math.min(1, Math.max(0, 1.6 * t - 0.4)); out[1] = 255 * Math.max(0, 1 - Math.abs(t - 0.5) * 1.8); out[2] = 255 * Math.min(1, Math.max(0, 1.2 - 1.8 * t)); out[3] = 150; return out;
  }
  if (name === 'wind') { const u = (b / 255) * 100 - 50, v = (b2 / 255) * 100 - 50, s = Math.min(1, Math.hypot(u, v) / 25); out[0] = 60 + 190 * s; out[1] = 230 - 60 * s; out[2] = 200 - 150 * s; out[3] = 40 + 170 * s; return out; }
  out[3] = 0; return out;
}

/**
 * Sunrise or sunset colour outlook from GFS cloud layers and humidity at a place: a rule of thumb, not a forecast of colour.
 * High and middle cloud give the colour something to light up; thick low cloud blocks the light near the horizon; humid air mutes it.
 */
export function colourOutlook(low, mid, high, rh) {
  if ([low, mid, high, rh].some((x) => x == null)) return null;
  const canvas = Math.max(high, mid * 0.8) / 100;
  const cs = canvas < 0.2 ? 0.35 + (canvas / 0.2) * 0.4 : canvas <= 0.7 ? 1 : Math.max(0.1, 1 - (canvas - 0.7) / 0.3);
  const score = cs * (1 - Math.min(1, low / 100) * 0.9) * (rh > 85 ? 0.7 : 1);
  return { score, label: score < 0.3 ? 'Muted' : score < 0.6 ? 'Some colour' : 'Vivid colour likely' };
}
