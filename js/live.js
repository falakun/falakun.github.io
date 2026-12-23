// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Live data fetched by the visitor's browser straight from its source, with no proxy and no keys: aircraft
// positions from adsb.lol (ODbL 1.0) and the past day's earthquakes from the USGS (public domain). Parsers and
// filters are pure, so tests/live.test.js checks them on small fixtures; LiveFeed does the polling.

const D2R = Math.PI / 180, EARTH_KM = 6371.0, NM_KM = 1.852, FT_M = 0.3048, KT_KMH = 1.852;

// ---------- aircraft (adsb.lol, readsb records) ----------
export const ADSB = Object.freeze({
  base: 'https://api.adsb.lol/v2/point/',
  maxNm: 250, // the API's largest radius
  everyMs: 30_000, // refresh at most every 30 s
  perDay: 450, // the keyless limit is about 500 requests a day per client; stop a little short of it
});

/** URL for aircraft within nm nautical miles of a point; the radius is kept to 1..250 nm and the point to 2 decimals. */
export function adsbUrl(lat, lon, nm) {
  const r = Math.max(1, Math.min(ADSB.maxNm, Math.ceil(nm)));
  const la = Math.max(-90, Math.min(90, lat)), lo = ((((lon + 180) % 360) + 360) % 360) - 180;
  return `${ADSB.base}${la.toFixed(2)}/${lo.toFixed(2)}/${r}`;
}

/** readsb dbFlags bits: 1 military, 2 interesting, 4 privacy (PIA), 8 LADD (owner asked to be left out). */
const HIDE_FLAGS = 1 | 4 | 8;
/** US military ICAO address block. */
const US_MIL = [0xadf7c8, 0xafffff];

/**
 * True when a record must not be shown: flagged military, PIA or LADD, a non-ICAO address (readsb marks those
 * with a leading '~', as for TIS-B tracks), or an address in the US military block.
 */
export function hiddenAircraft(a) {
  if (!a || typeof a.hex !== 'string') return true;
  const hex = a.hex.trim().toLowerCase();
  if (hex.startsWith('~') || !/^[0-9a-f]{6}$/.test(hex)) return true;
  if ((Number(a.dbFlags) || 0) & HIDE_FLAGS) return true;
  const n = parseInt(hex, 16);
  return n >= US_MIL[0] && n <= US_MIL[1];
}

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x, n = 12) => (typeof x === 'string' ? x.trim().slice(0, n) : '');

/**
 * One aircraft from a readsb record, or null when it has no position or is hidden by the privacy filter.
 * Altitude in feet (null when unknown), ground true when alt_baro reads "ground"; gs in knots, track in degrees.
 */
export function parseAircraft(a) {
  if (hiddenAircraft(a)) return null;
  const lat = num(a.lat), lon = num(a.lon);
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const ground = a.alt_baro === 'ground';
  const alt = ground ? 0 : num(a.alt_baro) ?? num(a.alt_geom);
  return {
    hex: a.hex.trim().toLowerCase(), flight: str(a.flight, 8), reg: str(a.r), type: str(a.t, 4), category: str(a.category, 2),
    lat, lon, alt, ground, gs: num(a.gs), track: num(a.track) ?? num(a.true_heading), seen: Math.max(0, num(a.seen_pos) ?? num(a.seen) ?? 0),
  };
}

/** The aircraft of a /v2/point response: { now (ms, the source's clock), list }. Hidden and position-less records are dropped. */
export function parseAdsb(json) {
  const list = [];
  for (const a of Array.isArray(json?.ac) ? json.ac : []) { const p = parseAircraft(a); if (p) list.push(p); }
  return { now: num(json?.now) ?? null, list };
}

/** Altitude bands for the aircraft colours: up to (feet), colour, label. */
export const ALT_BANDS = Object.freeze([
  [0, '#9aa3c7', 'On the ground'],
  [10000, '#7de3c8', 'Below 3,000 m'],
  [20000, '#6fb6ff', '3,000 to 6,100 m'],
  [30000, '#b991ff', '6,100 to 9,100 m'],
  [40000, '#f2c46d', '9,100 to 12,200 m'],
  [Infinity, '#ff7a6b', 'Above 12,200 m'],
]);
/** Index into ALT_BANDS for an aircraft. */
export function altBand(a) {
  if (a.ground) return 0;
  const ft = a.alt ?? 0; // airborne with no altitude reported: the lowest airborne band
  for (let i = 1; i < ALT_BANDS.length; i++) if (ft < ALT_BANDS[i][0]) return i;
  return ALT_BANDS.length - 1;
}

/**
 * An airliner seen from above, nose up, drawn for Falakun: the right half of the outline in a 32 x 32 box
 * (x from the centre line, y down from the nose). planeOutline() mirrors it into the whole outline.
 */
const PLANE_HALF = [[0, 1], [1.5, 3], [1.7, 11.5], [14.5, 18.5], [14.5, 20.6], [1.7, 16.6], [1.3, 25], [6, 28.4], [6, 30], [0.9, 29.2], [0, 31]];
export function planeOutline() {
  const right = PLANE_HALF.map(([x, y]) => [16 + x, y]), left = PLANE_HALF.slice(1, -1).reverse().map(([x, y]) => [16 - x, y]);
  return [...right, ...left];
}

/** Point reached from lat/lon (degrees) after km along a bearing (degrees from north), on a sphere. */
export function travel(lat, lon, bearing, km) {
  const d = km / EARTH_KM, b = bearing * D2R, p1 = lat * D2R, l1 = lon * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / D2R, ((((l2 / D2R) + 540) % 360) - 180)];
}

/** Great-circle distance in km. */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const a = Math.sin(((lat2 - lat1) * D2R) / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(((lon2 - lon1) * D2R) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Where an aircraft is likely to be dt seconds after the response: moved along its track at its ground speed,
 * from the age of its last position, for no more than 90 s. Aircraft on the ground or without speed stay put.
 */
export function deadReckon(a, dt) {
  const s = Math.min(90, Math.max(0, dt + a.seen));
  if (a.ground || a.gs == null || a.track == null || a.gs < 30 || s === 0) return [a.lat, a.lon];
  return travel(a.lat, a.lon, a.track, (a.gs * KT_KMH * s) / 3600);
}

/** Altitude in metres and feet, the site's metric units first. */
export function altText(a) {
  if (a.ground) return 'On the ground';
  if (a.alt == null) return 'Unknown';
  return `${Math.round(a.alt * FT_M).toLocaleString('en')} m (${Math.round(a.alt).toLocaleString('en')} ft)`;
}
/** Ground speed in km/h and knots. */
export const speedText = (a) => (a.gs == null ? 'Unknown' : `${Math.round(a.gs * KT_KMH).toLocaleString('en')} km/h (${Math.round(a.gs)} kn)`);
/** Emitter categories (ADS-B, DO-260B) as plain words. */
export const CATEGORY = Object.freeze({
  A1: 'Light aircraft', A2: 'Small aircraft', A3: 'Large aircraft', A4: 'Large aircraft (Boeing 757 class)', A5: 'Heavy aircraft',
  A6: 'High-performance aircraft', A7: 'Helicopter', B1: 'Glider', B2: 'Balloon or airship', B3: 'Parachutist', B4: 'Ultralight', B6: 'Uncrewed aircraft', B7: 'Space vehicle',
});
/** Kilometres in nm nautical miles. */
export const nmKm = (nm) => nm * NM_KM;

// ---------- earthquakes (USGS GeoJSON summary feed) ----------
export const USGS = Object.freeze({
  url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
  everyMs: 5 * 60_000, // the feed is regenerated every minute; five minutes is plenty for a globe
  event: 'https://earthquake.usgs.gov/earthquakes/eventpage/',
});

/** One earthquake from a GeoJSON feature, or null when it lacks a place on the map or a magnitude. */
export function parseQuake(f) {
  const c = f?.geometry?.coordinates, p = f?.properties || {};
  if (!Array.isArray(c) || c.length < 2) return null;
  const lon = num(c[0]), lat = num(c[1]), mag = num(p.mag), time = num(p.time);
  if (lon == null || lat == null || mag == null || time == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (p.type && p.type !== 'earthquake') return null;
  const id = typeof f.id === 'string' && /^[\w-]{1,40}$/.test(f.id) ? f.id : null;
  // Only a link to the USGS event page is kept, so nothing in the feed can point the card elsewhere.
  const url = typeof p.url === 'string' && p.url.startsWith(USGS.event) && /^[\w:/.-]+$/.test(p.url) ? p.url : id ? USGS.event + id : null;
  return { id, lat, lon, depth: num(c[2]), mag, magType: str(p.magType, 6), place: str(p.place, 120) || str(p.title, 120), time, url, tsunami: p.tsunami === 1 };
}

/** The earthquakes of a feed, largest first, so the small ones are drawn over the big ones. */
export function parseQuakes(json) {
  const list = [];
  for (const f of Array.isArray(json?.features) ? json.features : []) { const q = parseQuake(f); if (q) list.push(q); }
  list.sort((a, b) => b.mag - a.mag);
  return { generated: num(json?.metadata?.generated) ?? null, list };
}

/** Marker radius in pixels: grows with magnitude, the way the USGS maps draw them. */
export const quakeRadius = (mag) => Math.max(2, Math.min(18, 2 + (mag - 2.5) * 2.4));
/** Marker colour by age at time t: the past hour, the past six hours, the rest of the day. */
export const quakeColour = (q, t) => (t - q.time < 3600e3 ? '#ff5a4f' : t - q.time < 6 * 3600e3 ? '#ff9a5a' : '#f2c46d');

// ---------- polling ----------
/** Today's request count for a feed, kept on this device so the daily limit holds across reloads. */
export function dayCounter(key, storage = globalThis.localStorage) {
  const day = () => new Date().toISOString().slice(0, 10);
  const read = () => { try { const v = JSON.parse(storage?.getItem(key) || 'null'); return v && v.day === day() ? v.n : 0; } catch { return 0; } };
  return {
    get count() { return read(); },
    add() { const n = read() + 1; try { storage?.setItem(key, JSON.stringify({ day: day(), n })); } catch { /* private mode */ } return n; },
  };
}

/**
 * Polls one source while it is wanted. tick(now, url) is called from the page's frame loop, which does not run
 * while the tab is hidden; url is null while the layer is off or out of view, so nothing is fetched then. A new
 * request starts when the data is older than every, or the url changed, and never sooner than minGap after
 * the last one; failures back off up to five minutes. perDay, when given, stops the feed for the day.
 */
export class LiveFeed {
  constructor({ parse, every, minGap = every, perDay = 0, counter = null, fetch: f = (...a) => globalThis.fetch(...a), onData = () => {} }) {
    Object.assign(this, { parse, every, minGap, perDay, counter, fetchFn: f, onData });
    this.data = null; this.url = null; this.state = 'idle'; this.last = -Infinity; this.got = -Infinity; this.fails = 0; this.busy = false;
  }
  /** Whether a request would start now for this url. */
  due(now, url) {
    if (!url || this.busy) return false;
    if (this.perDay && this.counter && this.counter.count >= this.perDay) { this.state = 'limit'; return false; }
    const gap = this.fails ? Math.min(300_000, this.minGap * 2 ** this.fails) : this.minGap;
    if (now - this.last < gap) return false;
    return url !== this.url || now - this.got >= this.every;
  }
  tick(now, url) {
    if (!this.due(now, url)) return null;
    this.busy = true; this.last = now; this.state = 'loading'; this.counter?.add();
    const ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = ctl && setTimeout(() => ctl.abort(), 15_000);
    return Promise.resolve()
      .then(() => this.fetchFn(url, { credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors', cache: 'no-store', signal: ctl?.signal }))
      .then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); })
      .then((j) => { this.data = this.parse(j); this.url = url; this.got = now; this.fails = 0; this.state = 'ok'; this.onData(this.data); })
      .catch(() => { this.fails++; this.state = 'error'; })
      .finally(() => { this.busy = false; if (timer) clearTimeout(timer); });
  }
}
