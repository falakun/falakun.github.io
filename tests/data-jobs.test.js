// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// The data jobs and what they publish: the satellite row format and groups, the ETOPO 2022 relief builder's
// averaging and PNG writer on small synthetic rasters, the files Falakun reads from data/, and the forward pages.
// Falakun's own tests are in rushdun-studio (falakun/tests). Nothing here touches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { pack, unpack, MIN_AGE_MS } from '../js/sats-format.js';
import { FILES } from '../tools/fetch-sats.js';
import { columnWeights, rowWeights, averager, encodeHeights, OUT_W, OUT_H, OFFSET } from '../tools/relief/grid.js';
import { encodePng } from '../tools/relief/png.js';

const root = new URL('../', import.meta.url);
const text = (p) => readFileSync(new URL(p, root), 'utf8');
const json = (p) => JSON.parse(text(p));

test('satellite rows round-trip to the OMM fields json2satrec reads', () => {
  const omm = { NORAD_CAT_ID: 1, OBJECT_NAME: 'X', EPOCH: '2026-12-19T00:00:00.000000', MEAN_MOTION: 2.0056, ECCENTRICITY: 0.0001,
    INCLINATION: 55, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 20, BSTAR: 0, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0, EXTRA: 'dropped' };
  const back = unpack(pack(omm));
  assert.equal(back.EXTRA, undefined);
  for (const k of Object.keys(back)) assert.equal(back[k], omm[k]);
  const row = json('tests/fixtures/sats-nav.json').groups.gps.rows[0], o = unpack(row);
  assert.ok(Number.isInteger(o.NORAD_CAT_ID) && o.MEAN_MOTION > 1.9 && o.MEAN_MOTION < 2.1, 'a navigation orbit: about two turns a day');
});

test('CelesTrak groups are fetched no more often than every two hours, with the ISS, Tiangong and Hubble by catalogue number', () => {
  assert.equal(MIN_AGE_MS, 7200000);
  const [name, ids] = FILES['sats-nav.json'].stations;
  assert.equal(name, 'Stations and telescopes'); assert.deepEqual(ids, [25544, 48274, 20580]);
  for (const g of ['gps', 'glonass', 'galileo', 'beidou']) assert.equal(typeof FILES['sats-nav.json'][g][1], 'string', `${g} is a CelesTrak group`);
});

/** A source raster of `n` cells per degree, cell-registered from 90N and 180W, filled by f(lat, lon) at cell centres. */
function build(n, f) {
  const srcW = 360 * n, srcH = 180 * n, d = 1 / n, acc = averager({ srcW, srcH, lon0: -180, lat0: 90, dLon: d, dLat: -d, nodata: -99999 });
  const row = new Float32Array(srcW);
  for (let r = 0; r < srcH; r++) { const lat = 90 - (r + 0.5) * d; for (let c = 0; c < srcW; c++) row[c] = f(lat, -180 + (c + 0.5) * d); acc.add(r, row); }
  return acc.finish();
}

test('relief weights: each 0.25° window is covered once, with wrap at 180° and clipping at the poles', () => {
  const cw = columnWeights(360 * 6, -180, 1 / 6), per = new Float64Array(OUT_W - 1);
  for (const list of cw) for (const [i, w] of list) per[i] += w;
  for (const w of per) assert.ok(Math.abs(w - 0.25) < 1e-9, `column window ${w}`);
  assert.ok(cw[cw.length - 1].some(([i]) => i === 0), 'the last source column feeds the 180° meridian');
  const rw = rowWeights(180 * 6, 90, -1 / 6), perRow = new Float64Array(OUT_H);
  for (const list of rw) for (const [j, w] of list) perRow[j] += w;
  assert.ok(Math.abs(perRow[0] - 0.125) < 1e-9 && Math.abs(perRow[OUT_H - 1] - 0.125) < 1e-9, 'poles take half a window');
  assert.ok(Math.abs(perRow[360] - 0.25) < 1e-9);
});

test('relief averaging: a constant stays constant, a north-south ramp keeps its value at each grid line, gaps are skipped', () => {
  const flat = build(6, () => 1234);
  assert.ok(flat.heights.every((v) => Math.abs(v - 1234) < 1e-3));
  const ramp = build(6, (lat, lon) => (lon > 0 && lon < 0.1 && lat > 0 && lat < 0.1 ? -99999 : lat * 10)); // one cell of nodata by 0°, 0°
  for (const j of [40, 200, 360, 500, 680]) assert.ok(Math.abs(ramp.heights[j * OUT_W + 100] - (90 - j * 0.25) * 10) < 0.05, `row ${j}`);
  assert.ok(Math.abs(ramp.heights[360 * OUT_W + 720]) < 0.5 && Math.abs(ramp.heights[356 * OUT_W + 720] - 10) < 0.05, 'gap filled from its neighbours');
  for (let j = 0; j < OUT_H; j++) assert.equal(ramp.heights[j * OUT_W + OUT_W - 1], ramp.heights[j * OUT_W], 'last column repeats the first');
  assert.ok(Math.abs(ramp.min - (-900 + 10 / 12)) < 1e-3 && Math.abs(ramp.max - (900 - 10 / 12)) < 1e-3, 'extremes of the source');
});

/** Heights from a relief PNG as Falakun reads them: R * 256 + G - OFFSET, row by row from 90N. */
function readRelief(png) {
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), parts = [];
  for (let o = 8; o < png.length;) { const n = png.readUInt32BE(o); if (png.toString('ascii', o + 4, o + 8) === 'IDAT') parts.push(png.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts)), st = w * 3, out = new Float32Array(w * h), prev = new Uint8Array(st);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], cur = new Uint8Array(st);
    for (let x = 0; x < st; x++) cur[x] = (raw[y * (st + 1) + 1 + x] + (f === 2 ? prev[x] : 0)) & 255;
    for (let x = 0; x < w; x++) out[y * w + x] = cur[x * 3] * 256 + cur[x * 3 + 1] - OFFSET;
    prev.set(cur);
  }
  return { w, h, values: out };
}

test('relief PNG: what the builder writes is what Falakun reads', () => {
  const heights = new Float32Array(OUT_W * OUT_H);
  for (let j = 0; j < OUT_H; j++) for (let i = 0; i < OUT_W; i++) heights[j * OUT_W + i] = Math.round(Math.sin(i / 40) * 5000 + (j - 360) * 8);
  for (let j = 0; j < OUT_H; j++) heights[j * OUT_W + OUT_W - 1] = heights[j * OUT_W];
  heights[0] = -10994; heights[1] = 8848;
  const png = encodePng(encodeHeights(heights), OUT_W, OUT_H);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png[25], 2, 'RGB');
  const g = readRelief(png);
  assert.equal(g.w, OUT_W); assert.equal(g.h, OUT_H);
  assert.equal(g.values[0], -10994); assert.equal(g.values[1], 8848);
  assert.equal(g.values[360 * OUT_W + 720], heights[360 * OUT_W + 720]);
  assert.equal(OFFSET, 11000);
});

test('the files Falakun reads are in data/ and parse', () => {
  for (const f of ['land.json', 'stars.json', 'near-stars.json', 'impact.json', 'sats-nav.json', 'sats-starlink.json', 'api.json', 'weather/meta.json', 'relief/meta.json', 'relief/bodies.json']) assert.doesNotThrow(() => json(`data/${f}`), f);
  for (const f of ['geoid.png', 'relief/earth.png', 'relief/moon.png', 'relief/mars.png']) assert.deepEqual([...readFileSync(new URL(`data/${f}`, root)).subarray(0, 4)], [137, 80, 78, 71], f);
  const nav = json('data/sats-nav.json');
  for (const g of ['gps', 'glonass', 'galileo', 'beidou', 'stations']) assert.ok(nav.groups[g]?.rows?.length > 0, `${g} has satellites`);
  const impact = json('data/impact.json');
  assert.deepEqual(impact.indicators.map((i) => i.id).slice(0, 4), ['temperature', 'co2', 'glacier', 'sea']);
  const cfg = json('data/api.json');
  assert.match(cfg.url, /^https:\/\/falakun-data\.[\w-]+\.workers\.dev$/); assert.match(cfg.sitekey, /^0x[\w-]+$/);
  for (const f of readdirSync(new URL('data/weather/', root))) assert.match(f, /^(meta\.json|[a-z-]+-f\d{3}\.png)$/, `weather/${f}`);
});

test('every old link forwards to the same path, query and hash under rushdun.pages.dev/falakun, and nothing deploys it elsewhere', () => {
  for (const f of ['index.html', '404.html']) {
    const html = text(f);
    assert.match(html, /<meta name="robots" content="noindex">/, f);
    assert.match(html, /<link rel="canonical" href="https:\/\/rushdun\.pages\.dev\/falakun\/">/, f);
    assert.match(html, /<meta http-equiv="refresh" content="0; url=https:\/\/rushdun\.pages\.dev\/falakun\/">/, f);
    const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const go = (pathname, search = '', hash = '') => { let to = null; new Function('location', code)({ pathname, search, hash, replace: (u) => { to = u; } }); return to; };
    assert.equal(go('/'), 'https://rushdun.pages.dev/falakun/');
    assert.equal(go('/', '?packs=packs/index.json', '#sky'), 'https://rushdun.pages.dev/falakun/?packs=packs/index.json#sky');
    assert.equal(go('/js/app.js'), 'https://rushdun.pages.dev/falakun/js/app.js');
    assert.ok(html.indexOf('<script>') < html.indexOf('http-equiv="refresh"'), `${f}: the script runs before the refresh`);
  }
  const flows = readdirSync(new URL('.github/workflows/', root)).sort();
  assert.deepEqual(flows, ['earth-data.yml', 'night-lights.yml', 'orbital-data.yml', 'relief.yml', 'weather.yml']);
  for (const f of flows) assert.doesNotMatch(text(`.github/workflows/${f}`), /wrangler|pages deploy|cloudflare/i, `${f} deploys nothing`);
  // every module the jobs run resolves
  for (const f of ['tools/fetch-sats.js', 'tools/build-impact.js', 'tools/relief/build-relief.js']) {
    for (const [, spec] of text(f).matchAll(/^import [^'"]*['"](\.[^'"]+)['"]/gm)) assert.ok(existsSync(new URL(spec, new URL(f, root))), `${f}: ${spec}`);
  }
});
