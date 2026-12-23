// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Live layers (js/live.js): the adsb.lol and USGS parsers and the aircraft privacy filter on small fixtures, the
// polling rules, and the page wiring (off by default, credited). Nothing here touches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ADSB, USGS, adsbUrl, hiddenAircraft, parseAircraft, parseAdsb, altBand, ALT_BANDS, travel, distanceKm, deadReckon, altText, speedText,
  planeOutline, parseQuakes, quakeRadius, quakeColour, LiveFeed, dayCounter, CATEGORY,
} from '../js/live.js';

const root = new URL('../', import.meta.url);
const text = (p) => readFileSync(new URL(p, root), 'utf8');
const fixture = (p) => JSON.parse(text(`tests/fixtures/${p}`));

test('adsb.lol request: point to two decimals, radius kept within 250 nm, longitude wrapped', () => {
  assert.equal(adsbUrl(21.4225, 39.8262, 250), 'https://api.adsb.lol/v2/point/21.42/39.83/250');
  assert.equal(adsbUrl(10, 20, 900), 'https://api.adsb.lol/v2/point/10.00/20.00/250');
  assert.equal(adsbUrl(10, 20, 0), 'https://api.adsb.lol/v2/point/10.00/20.00/1');
  assert.equal(adsbUrl(95, 190, 100), 'https://api.adsb.lol/v2/point/90.00/-170.00/100');
  assert.equal(ADSB.maxNm, 250); assert.ok(ADSB.everyMs >= 30_000); assert.ok(ADSB.perDay < 500);
});

test('privacy filter: military, PIA and LADD flags, non-ICAO addresses and the US military block are dropped', () => {
  const ok = (hex, extra = {}) => !hiddenAircraft({ hex, ...extra });
  assert.ok(ok('710105')); assert.ok(ok('a1b2c3', { dbFlags: 2 }), 'interesting (2) alone is kept');
  for (const f of [1, 4, 8, 3, 6, 10, 15]) assert.ok(!ok('710105', { dbFlags: f }), `dbFlags ${f}`);
  assert.ok(!ok('~2a1b3c'), 'non-ICAO address'); assert.ok(!ok('xyz'), 'not a hex address'); assert.ok(!ok(''));
  assert.ok(hiddenAircraft(null)); assert.ok(hiddenAircraft({}));
  assert.ok(ok('adf7c7'), 'just below the block'); assert.ok(!ok('adf7c8')); assert.ok(!ok('ADF7C8'), 'case does not matter');
  assert.ok(!ok('ae1234')); assert.ok(!ok('afffff')); assert.ok(ok('b00000'), 'just above the block');
});

test('adsb.lol response: readsb records parsed, filtered and trimmed', () => {
  const { now, list } = parseAdsb(fixture('adsb-point.json'));
  assert.equal(now, 1766471400000);
  assert.deepEqual(list.map((a) => a.hex).sort(), ['06a1e2', '710105', '7101a9', 'a1b2c3', 'adf7c7', 'b00000']);
  const sv = list.find((a) => a.hex === '710105');
  assert.deepEqual([sv.flight, sv.reg, sv.type, sv.alt, sv.ground, sv.gs, sv.track, sv.category], ['SVA1234', 'HZ-AK12', 'B77W', 37000, false, 482.3, 291.6, 'A5']);
  const qt = list.find((a) => a.hex === '06a1e2');
  assert.equal(qt.ground, true); assert.equal(qt.alt, 0); assert.equal(qt.seen, 2.1);
  assert.equal(list.find((a) => a.hex === '7101a9').track, null, 'no track reported');
  assert.deepEqual(parseAdsb(null), { now: null, list: [] }); assert.deepEqual(parseAdsb({ ac: 'x' }).list, []);
  assert.equal(parseAircraft({ hex: '710105', lat: 95, lon: 0 }), null, 'impossible latitude');
  assert.equal(parseAircraft({ hex: '710105', lat: 1, lon: 1, alt_geom: 5000 }).alt, 5000, 'geometric altitude when there is no barometric one');
  assert.equal(CATEGORY.A7, 'Helicopter');
});

test('altitude bands and the metric text', () => {
  assert.equal(altBand({ ground: true, alt: 0 }), 0);
  assert.equal(altBand({ ground: false, alt: null }), 1);
  assert.equal(altBand({ ground: false, alt: 3500 }), 1);
  assert.equal(altBand({ ground: false, alt: 15000 }), 2);
  assert.equal(altBand({ ground: false, alt: 37000 }), 4);
  assert.equal(altBand({ ground: false, alt: 45000 }), ALT_BANDS.length - 1);
  assert.equal(new Set(ALT_BANDS.map((b) => b[1])).size, ALT_BANDS.length, 'each band has its own colour');
  assert.equal(altText({ ground: false, alt: 37000 }), '11,278 m (37,000 ft)');
  assert.equal(altText({ ground: true, alt: 0 }), 'On the ground');
  assert.equal(speedText({ gs: 482.3 }), '893 km/h (482 kn)');
});

test('positions move along the track at the ground speed, for 90 s at most', () => {
  const a = { lat: 0, lon: 0, gs: 450, track: 90, ground: false, seen: 0 };
  const [la, lo] = deadReckon(a, 60), km = (450 * 1.852) / 60;
  assert.ok(Math.abs(la) < 1e-9); assert.ok(Math.abs(distanceKm(0, 0, la, lo) - km) < 1e-6 && lo > 0, `east by ${km} km`);
  const far = deadReckon(a, 600); assert.ok(Math.abs(distanceKm(0, 0, ...far) - (450 * 1.852 * 90) / 3600) < 1e-6, 'capped at 90 s');
  assert.deepEqual(deadReckon({ ...a, ground: true }, 60), [0, 0]); assert.deepEqual(deadReckon({ ...a, track: null }, 60), [0, 0]);
  const [nla, nlo] = travel(21.4, 39.8, 0, 111.195); assert.ok(Math.abs(nla - 22.4) < 1e-3 && Math.abs(nlo - 39.8) < 1e-9, 'one degree north');
  const [, wlo] = travel(0, 179.9, 90, 50); assert.ok(wlo < -179, 'wraps across the date line');
});

test('the airliner outline is our own, closed, symmetric and inside its box', () => {
  const o = planeOutline();
  assert.ok(o.length > 12);
  for (const [x, y] of o) assert.ok(x >= 0 && x <= 32 && y >= 0 && y <= 32);
  const xs = o.map(([x]) => x - 16), ys = o.map(([, y]) => y);
  assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs)) < 1e-9, 'symmetric about the centre line');
  assert.equal(Math.min(...ys), 1, 'nose at the top');
  assert.match(text('js/live.js'), /drawn for Falakun/);
});

test('USGS feed: earthquakes parsed, largest first, with links only to the USGS event page', () => {
  const { generated, list } = parseQuakes(fixture('usgs-2.5_day.geojson'));
  assert.equal(generated, 1766471400000);
  assert.deepEqual(list.map((q) => q.id), ['us7000efgh', 'us7000abcd', 'ci40012345'], 'blasts, missing magnitudes and missing positions are left out');
  const big = list[0];
  assert.deepEqual([big.lat, big.lon, big.depth, big.mag, big.magType, big.tsunami], [38.3, 142.1, 24, 6.8, 'mww', true]);
  assert.equal(big.url, 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000efgh');
  assert.equal(list[2].url, `${USGS.event}ci40012345`, 'a link elsewhere is replaced by the USGS event page');
  assert.equal(list[1].place, '120 km SSW of Example, Indonesia');
  assert.deepEqual(parseQuakes({}).list, []);
  assert.equal(USGS.url, 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');
});

test('earthquake marks grow with magnitude and colour by age', () => {
  assert.equal(quakeRadius(2.5), 2); assert.ok(quakeRadius(5) > quakeRadius(4)); assert.equal(quakeRadius(9.5), 18);
  const t = 1766471400000;
  assert.equal(quakeColour({ time: t - 60e3 }, t), '#ff5a4f');
  assert.equal(quakeColour({ time: t - 3 * 3600e3 }, t), '#ff9a5a');
  assert.equal(quakeColour({ time: t - 20 * 3600e3 }, t), '#f2c46d');
});

/** A fetch that records its calls and answers from a queue. */
function fakeFetch(answers) {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url, opts }); const a = answers.shift() ?? { ok: true, body: { ac: [] } }; return { ok: a.ok, status: a.ok ? 200 : 429, json: async () => a.body }; };
  f.calls = calls; return f;
}

test('polling: nothing while off, the first request at once, then no sooner than the gap and the refresh time', async () => {
  const f = fakeFetch([]), feed = new LiveFeed({ parse: parseAdsb, every: 30_000, fetch: f });
  assert.equal(feed.tick(0, null), null, 'off or out of view: no request');
  await feed.tick(1000, 'u1'); assert.equal(f.calls.length, 1); assert.equal(feed.state, 'ok');
  const o = f.calls[0].opts;
  assert.equal(o.credentials, 'omit'); assert.equal(o.referrerPolicy, 'no-referrer'); assert.equal(o.mode, 'cors');
  assert.equal(feed.tick(20_000, 'u1'), null, 'fresh data is kept');
  assert.equal(feed.tick(20_000, 'u2'), null, 'a moved view still waits for the gap');
  await feed.tick(31_000, 'u2'); assert.equal(f.calls.length, 2, 'moved view after the gap');
  assert.equal(feed.tick(50_000, 'u2'), null);
  await feed.tick(61_000, 'u2'); assert.equal(f.calls.length, 3, 'refresh after 30 s');
});

test('polling: one request at a time, failures back off, the daily limit stops the feed', async () => {
  const f = fakeFetch([{ ok: false }, { ok: false }, { ok: true, body: { ac: [] } }]), feed = new LiveFeed({ parse: parseAdsb, every: 30_000, fetch: f });
  const p = feed.tick(0, 'u'); assert.equal(feed.tick(0, 'u'), null, 'busy'); await p;
  assert.equal(feed.state, 'error');
  assert.equal(feed.tick(45_000, 'u'), null, 'backs off to 60 s after one failure'); await feed.tick(60_000, 'u');
  assert.equal(feed.tick(150_000, 'u'), null, 'then 120 s'); await feed.tick(180_000, 'u');
  assert.equal(feed.state, 'ok'); assert.equal(f.calls.length, 3);

  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const counter = dayCounter('t', storage), g = fakeFetch([]), capped = new LiveFeed({ parse: parseAdsb, every: 30_000, perDay: 2, counter, fetch: g });
  await capped.tick(0, 'a'); await capped.tick(40_000, 'a');
  assert.equal(capped.tick(80_000, 'a'), null); assert.equal(capped.state, 'limit'); assert.equal(g.calls.length, 2); assert.equal(counter.count, 2);
  store.set('t', JSON.stringify({ day: '2000-01-01', n: 400 })); assert.equal(counter.count, 0, 'a new day starts again');
});

test('page wiring: data layers off by default with their own toggles, weather as before, sources credited', () => {
  const app = text('js/app.js'), html = text('index.html'), notices = text('THIRD_PARTY_NOTICES.md');
  const layers = app.match(/ layers: \{([^}]*)\}/)[1];
  assert.match(layers, /aircraft: false/); assert.match(layers, /quakes: false/); assert.match(layers, /'clouds-total': true/);
  assert.match(app, /\['Live data', \[\['aircraft', 'Aircraft \(live\)'/); assert.match(app, /\['quakes', 'Earthquakes, past day'/);
  assert.match(app, /Object\.entries\(SAT_GROUPS\)/, 'satellite groups keep their own toggles');
  assert.match(html, /Aircraft positions: <a href="https:\/\/adsb\.lol\/">adsb\.lol<\/a> contributors, <a [^>]*>ODbL 1\.0<\/a>/);
  assert.match(html, /Earthquakes: <a href="https:\/\/earthquake\.usgs\.gov\/[^"]*">USGS<\/a>/);
  assert.match(text('js/facts.js'), /Aircraft positions: adsb\.lol contributors, ODbL/); assert.match(text('js/facts.js'), /Earthquakes: USGS/);
  assert.match(notices, /Aircraft positions: adsb\.lol contributors, ODbL/); assert.match(notices, /Earthquakes: USGS/); assert.match(notices, /Open Database License \(ODbL\) 1\.0/);
  // live.js talks to the two sources only, and the page polls only from its frame loop, which stops while the tab is hidden.
  const hosts = new Set([...text('js/live.js').matchAll(/https:\/\/([\w.-]+)\//g)].map((m) => m[1]));
  assert.deepEqual([...hosts].sort(), ['api.adsb.lol', 'earthquake.usgs.gov']);
  assert.match(app, /if \(document\.hidden \|\| S\.flightOpen\) \{ drewLast = false; return; \}[\s\S]{0,120}LIVE\.air\.tick/);
});
