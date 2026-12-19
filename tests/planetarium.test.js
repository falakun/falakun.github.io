// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as A from '../vendor/astronomy.min.js';
import { Clock, yearOf, rot, sample, careBand, fixedToEcliptic } from '../js/sim.js';
import { galToEq, GALACTIC_CENTRE, RADIUS_KM, BODIES } from '../js/facts.js';
import { lonLatToVec } from '../js/globe.js';
import { validatePack, validateIndex, indexRecords } from '../js/packs.js';

const deg = (r) => (r * 180) / Math.PI;
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));

test('galactic frame: centre and north pole land on their IAU J2000 directions', () => {
  const c = galToEq([1, 0, 0]), n = galToEq([0, 0, 1]);
  assert.ok(Math.abs(((deg(Math.atan2(c[1], c[0])) + 360) % 360) - GALACTIC_CENTRE.ra) < 0.01);
  assert.ok(Math.abs(deg(Math.asin(c[2])) - GALACTIC_CENTRE.dec) < 0.01);
  assert.ok(Math.abs(((deg(Math.atan2(n[1], n[0])) + 360) % 360) - 192.85948) < 0.01);
});

test('Earth-fixed frame: the subsolar point faces the Sun', () => {
  const t = A.MakeTime(new Date('2026-12-19T17:36:00Z'));
  const eq = A.Equator('Sun', t, new A.Observer(0, 0, 0), true, false);
  const lon = eq.ra * 15 - A.SiderealTime(t) * 15, lat = eq.dec;
  const u = lonLatToVec(lon, lat), m = fixedToEcliptic(A, t), p = rot(m.rot, u[0], u[1], u[2], [0, 0, 0]);
  const e = A.HelioVector('Earth', t), toEcl = A.Rotation_EQJ_ECL(), h = rot(toEcl.rot, e.x, e.y, e.z, [0, 0, 0]), r = Math.hypot(...h);
  const cos = -(p[0] * h[0] + p[1] * h[1] + p[2] * h[2]) / r;
  assert.ok(cos > 0.9999, `cos ${cos}`);
  assert.ok(lon < -70 && lon > -100, `subsolar longitude ${lon}`); // afternoon over South America
});

test('clock: rates, pause, jump to a year and back to now', () => {
  let now = 1_000_000;
  const c = new Clock(() => now);
  assert.ok(c.live);
  c.setRate(3600); now += 1000; assert.equal(c.t, 1_000_000 + 3_600_000);
  c.pause(true); now += 5000; assert.equal(c.t, 1_000_000 + 3_600_000); assert.equal(c.live, false);
  c.toYear(1990); assert.equal(new Date(c.t).getUTCFullYear(), 1990);
  c.toNow(); assert.ok(c.live);
  assert.ok(Math.abs(yearOf(Date.UTC(2026, 6, 2, 12)) - 2026.5) < 0.01);
});

test('series sampling and the caretaking scale', () => {
  assert.equal(sample([[2000, 1], [2010, 2]], 2005), 1.5);
  assert.equal(sample([[2000, 1], [2010, 2]], 1999), null);
  const scale = { green: 1.5, red: 2.0 };
  assert.equal(careBand(1.2, scale), 'green'); assert.equal(careBand(1.7, scale), 'band'); assert.equal(careBand(2.4, scale), 'red');
});

test('impact data: each indicator is sourced, sorted and complete', () => {
  const d = read('../data/impact.json');
  for (const i of d.indicators) {
    assert.ok(i.source && i.url.startsWith('https://') && i.licence, i.id);
    assert.ok(i.measured.length > 20, i.id);
    for (let k = 1; k < i.measured.length; k++) assert.ok(i.measured[k][0] > i.measured[k - 1][0], `${i.id} sorted`);
  }
  const t = d.indicators.find((i) => i.id === 'temperature');
  assert.ok(t.measured[0][0] === 1880 && Math.abs(t.measured.filter(([y]) => y <= 1900).reduce((s, [, v]) => s + v, 0)) < 0.1, 'rebased to 1880-1900');
  for (const s of Object.values(t.projections.scenarios)) assert.deepEqual(s.map(([y]) => y), [2030, 2050, 2090]);
});

test('stars: Hipparcos rows and 3D neighbours are in range', () => {
  const s = read('../data/stars.json'), n = read('../data/near-stars.json');
  assert.ok(s.rows.length > 5000 && s.rows.every(([, ra, dec, m]) => ra >= 0 && ra < 360 && Math.abs(dec) <= 90 && m <= 6.5));
  const sirius = n.rows.find((r) => r[6] === 'Sirius');
  assert.ok(sirius && Math.abs(Math.hypot(sirius[0], sirius[1], sirius[2]) - 2.64) < 0.05, 'Sirius at 2.64 pc');
  assert.ok(n.licence === 'CC BY-SA 4.0');
});

test('facts: radii match the drawn sizes', () => {
  for (const b of Object.keys(RADIUS_KM)) {
    const shown = BODIES[b].facts[0][1].replace(/[^\d.]/g, '');
    assert.equal(Number(shown), RADIUS_KM[b], b);
  }
});

const goodPack = {
  format: 'ilm-pack', version: 1, type: 'star-names', id: 'test.stars', title: 'Test star names', licence: 'Test only',
  records: [{ id: 's1', catalogue: { hip: 32349 }, name_ar: 'TEST', source: { title: 'Test source', citation: 'Test citation' }, links: ['hip:32349'] }],
};

test('packs: a valid pack passes and is indexed by object', () => {
  assert.deepEqual(validatePack(goodPack), []);
  const idx = indexRecords([goodPack]);
  assert.equal(idx.starNames.get(32349).record.name_ar, 'TEST');
  assert.equal(idx.byObject.get('hip:32349').length, 2); // star name record and its own link
});

test('packs: problems are reported with their place', () => {
  const bad = structuredClone(goodPack);
  bad.version = 2; bad.records[0].source = { title: 'x' }; bad.records.push({ id: 's1', catalogue: {}, source: { title: 't', citation: 'c', url: 'http://x' }, links: ['pluto'] });
  const p = validatePack(bad);
  for (const m of ['version', 'records[0].source.citation', 'records[1].id: "s1" repeats', 'records[1].catalogue', 'records[1].source.url', 'records[1].links[0]', 'records[1].name_ar']) assert.ok(p.some((x) => x.includes(m)), m);
  const tl = { ...goodPack, type: 'timeline', records: [{ id: 'e', title: 'T', kind: 'story', when: { year: 'x' }, source: { title: 't', citation: 'c' } }] };
  const q = validatePack(tl); assert.ok(q.some((x) => x.includes('kind')) && q.some((x) => x.includes('when.year')));
  const v = { ...goodPack, type: 'verses', records: [{ id: 'v', ref: { surah: 115, ayah: 0 }, arabic: '', translation: { text: 't', lang: 'en' }, source: { title: 't', citation: 'c' } }] };
  const r = validatePack(v); for (const m of ['ref.surah', 'ref.ayah', 'arabic', 'translator', 'licence']) assert.ok(r.some((x) => x.includes(m)), m);
});

test('packs: the shipped index is valid and empty', () => {
  const i = read('../packs/index.json');
  assert.deepEqual(validateIndex(i), []); assert.equal(i.packs.length, 0);
});

test('packs: the test fixtures validate', () => {
  for (const f of ['stars', 'events', 'routes']) assert.deepEqual(validatePack(read(`./fixtures/packs/${f}.json`)), [], f);
  assert.deepEqual(validateIndex(read('./fixtures/packs/index.json')), []);
});

test('light planner: Makkah on 20 December 2026 has dawn, sunrise, golden and blue hours in order', async () => {
  const { earthDay } = await import('../js/light.js');
  const d = earthDay(A, new A.Observer(21.4225, 39.8262, 0), A.MakeTime(new Date('2026-12-19T21:00:00Z')));
  const t = (l) => d.events.find((e) => e.label === l).t.getTime();
  assert.ok(t('Astronomical dawn') < t('Civil dawn') && t('Civil dawn') < t('Sunrise') && t('Sunrise') < t('Solar noon') && t('Solar noon') < t('Sunset'));
  assert.equal(d.bands.length, 4);
  assert.ok(Math.abs(t('Sunrise') - Date.parse('2026-12-20T03:53:17Z')) < 120000);
});

test('bodies: the Sun stands at the same height from the IAU frame as from the precise Earth model', async () => {
  const { sunAzAlt, solarDay } = await import('../js/bodies.js');
  const t = A.MakeTime(new Date('2026-12-19T09:00:00Z')), o = new A.Observer(21.4225, 39.8262, 0);
  const eq = A.Equator('Sun', t, o, true, true), h = A.Horizon(t, o, eq.ra, eq.dec, null), m = sunAzAlt(A, 'Earth', t, 21.4225, 39.8262);
  assert.ok(Math.abs(h.altitude - m.alt) < 0.6 && Math.abs(h.azimuth - m.az) < 1); // the IAU Earth model omits nutation
  assert.ok(Math.abs(solarDay(A, 'Mars', t) - 1.0275) < 0.001); // NASA: 24.6597 h
  assert.ok(Math.abs(solarDay(A, 'Moon', t) - 29.53) < 0.05);
  assert.ok(Math.abs(solarDay(A, 'Mercury', t) - 175.94) < 0.5);
});

test('weather: decoding and the colour outlook', async () => {
  const { decodeValue, colourOutlook, bilinear } = await import('../js/weather.js');
  assert.equal(decodeValue({ lo: 0, hi: 100, log: false }, 255), 100);
  assert.ok(Math.abs(decodeValue({ lo: 1e-6, hi: 1e-2, log: true }, 0) - 1e-6) < 1e-12);
  const a = new Uint8Array(360 * 181).fill(10); a[90 * 360 + 0] = 250;
  assert.equal(bilinear(a, 0, 0), 250); assert.equal(bilinear(a, 0, 360), 250);
  assert.equal(colourOutlook(5, 40, 50, 50).label, 'Vivid colour likely');
  assert.equal(colourOutlook(95, 40, 50, 50).label, 'Muted');
});

test('true shape: ellipsoid radius, geoid grid and sampling', async () => {
  const { ellipsoidRadius, WGS84, geoidGrid, reliefGrid, sampleGrid, surfaceRadius, SHAPES } = await import('../js/shape.js');
  assert.equal(ellipsoidRadius(0), 1);
  assert.ok(Math.abs(ellipsoidRadius(90) - (1 - WGS84.f)) < 1e-12); // polar radius b = a(1 - f)
  // Geoid PNG: 360 x 181, metres + 128. Known values from EGM96: about +85 m near New Guinea, about -106 m south of India.
  const png = readGreyPng(readFileSync(new URL('../data/geoid.png', import.meta.url)));
  const g = geoidGrid(png.data, png.width, png.height);
  assert.ok(sampleGrid(g, -4, 145) > 60); assert.ok(sampleGrid(g, 5, 78) < -90);
  assert.ok(surfaceRadius(5, 78, SHAPES.geoid, g, null) < 1 - 0.1); // a dent of over a tenth at 10,000 times
  // Relief grid with a repeated last column: west of 180 and east of -180 sample the same values.
  const w = 5, h = 3, rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const m = (i % w === 4 ? 0 : (i % w) * 100) + 11000; rgba[i * 4] = m >> 8; rgba[i * 4 + 1] = m & 255; }
  const r = reliefGrid(rgba, w, h);
  assert.equal(sampleGrid(r, 0, -180), 0); assert.equal(sampleGrid(r, 0, -90), 100); assert.ok(Math.abs(sampleGrid(r, 0, 179.999)) < 1);
});

/** Minimal reader for an 8-bit greyscale, non-interlaced PNG; returns RGBA so it matches what a canvas gives. */
function readGreyPng(buf) {
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20), parts = [];
  assert.equal(buf[24], 8); assert.equal(buf[25], 0); // 8-bit greyscale
  for (let o = 8; o < buf.length;) { const n = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8); if (type === 'IDAT') parts.push(buf.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts)), out = new Uint8Array(width * height), prev = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (width + 1)], row = raw.subarray(y * (width + 1) + 1, (y + 1) * (width + 1)), cur = new Uint8Array(width);
    for (let x = 0; x < width; x++) {
      const a = x ? cur[x - 1] : 0, b = prev[x], c = x ? prev[x - 1] : 0, p = a + b - c;
      const pr = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      cur[x] = (row[x] + [0, a, b, (a + b) >> 1, pr][f]) & 255;
    }
    out.set(cur, y * width); prev.set(cur);
  }
  const data = new Uint8Array(width * height * 4); for (let i = 0; i < out.length; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = out[i]; data[i * 4 + 3] = 255; }
  return { width, height, data };
}

test('relief files: Earth, Moon and Mars heights in known ranges', () => {
  for (const [file, lo, hi] of [['earth', -11000, -9000], ['moon', -9200, -8000], ['mars', -8300, -7000]]) {
    const meta = file === 'earth' ? JSON.parse(readFileSync(new URL('../data/relief/meta.json', import.meta.url))) : JSON.parse(readFileSync(new URL('../data/relief/bodies.json', import.meta.url)))[file];
    assert.ok(meta.min_m > lo && meta.min_m < hi, `${file} lowest point ${meta.min_m}`);
    assert.equal(meta.width, 1441); assert.equal(meta.height, 721);
  }
  const b = JSON.parse(readFileSync(new URL('../data/relief/bodies.json', import.meta.url)));
  assert.ok(b.mars.max_m > 20000, 'Olympus Mons'); assert.ok(b.moon.max_m > 9000 && b.moon.max_m < 11000, 'Selenean summit');
});
