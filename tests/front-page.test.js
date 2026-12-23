// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { json2satrec, propagate, gstime, eciToEcf } from '../vendor/satellite.min.js';
import { pack, unpack, MIN_AGE_MS } from '../js/sats-format.js';
import { FILES } from '../tools/fetch-sats.js';
import { EARTH_KM, lonLatToVec, viewOf, project, hidden, stamp } from '../js/globe.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/sats-nav.json', import.meta.url)));

test('rows round-trip to the OMM fields json2satrec reads', () => {
  const omm = { NORAD_CAT_ID: 1, OBJECT_NAME: 'X', EPOCH: '2026-12-19T00:00:00.000000', MEAN_MOTION: 2.0056, ECCENTRICITY: 0.0001,
    INCLINATION: 55, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 20, BSTAR: 0, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0, EXTRA: 'dropped' };
  const back = unpack(pack(omm));
  assert.equal(back.EXTRA, undefined);
  for (const k of Object.keys(back)) assert.equal(back[k], omm[k]);
});

test('a navigation-orbit record propagates to about 20,200 km altitude', () => {
  const s = json2satrec(unpack(fixture.groups.gps.rows[0]));
  const t = new Date('2026-12-19T06:00:00Z');
  const p = propagate(s, t).position;
  const f = eciToEcf(p, gstime(t));
  const alt = Math.hypot(f.x, f.y, f.z) - EARTH_KM;
  assert.ok(alt > 19800 && alt < 20600, `altitude ${alt}`);
});

test('the view centre faces the viewer and the far side is hidden', () => {
  const v = viewOf(40, 20), out = [0, 0, 0];
  const c = lonLatToVec(40, 20);
  project(v, ...c, out);
  assert.ok(Math.abs(out[0]) < 1e-9 && Math.abs(out[1]) < 1e-9 && Math.abs(out[2] - 1) < 1e-9);
  project(v, ...lonLatToVec(220, -20).map((x) => x * 1.01), out);
  assert.ok(hidden(out));
  project(v, ...lonLatToVec(220, -20).map((x) => x * 4), out);
  assert.equal(hidden(out), Math.hypot(out[0], out[1]) < 1);
});

test('north is up at the view centre', () => {
  const v = viewOf(0, 0), out = [0, 0, 0];
  project(v, ...lonLatToVec(0, 10), out);
  assert.ok(out[1] > 0 && Math.abs(out[0]) < 1e-9);
  project(v, ...lonLatToVec(10, 0), out);
  assert.ok(out[0] > 0, 'east is to the right');
});

test('stamp reads YYYY-MM-DD HH:MM and the zone name', () => {
  assert.match(stamp(new Date('2026-12-19T17:05:00Z'), 'UTC'), /^2026-12-19 17:05 UTC$/);
  assert.match(stamp(new Date('2026-12-19T17:05:00Z'), 'America/Detroit'), /^2026-12-19 12:05 EST$/);
});

test('CelesTrak groups are fetched no more often than every two hours', () => {
  assert.equal(MIN_AGE_MS, 7200000);
});

test('the ISS, Tiangong and Hubble are fetched by catalogue number with the navigation groups, and the page names them', () => {
  const [name, ids] = FILES['sats-nav.json'].stations;
  assert.equal(name, 'Stations and telescopes'); assert.deepEqual(ids, [25544, 48274, 20580]);
  for (const g of ['gps', 'glonass', 'galileo', 'beidou']) assert.equal(typeof FILES['sats-nav.json'][g][1], 'string', `${g} is a CelesTrak group`);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  for (const n of ids) assert.match(app, new RegExp(`${n}: \\['`), `app.js names ${n}`);
  assert.match(app, /stations: '#/, 'stations is a layer with its own colour');
});

test('crawler files and the proprietary notice are in place', () => {
  const root = new URL('../', import.meta.url);
  for (const f of ['robots.txt', 'ai.txt', 'LICENSE']) assert.ok(existsSync(new URL(f, root)), f);
  assert.match(readFileSync(new URL('LICENSE', root), 'utf8'), /LicenseRef-Proprietary/);
  assert.match(readFileSync(new URL('index.html', root), 'utf8'), /All rights reserved/);
  assert.match(readFileSync(new URL('index.html', root), 'utf8'), /noai/);
});

test('landing shows one button that opens the experience', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<body[^>]*data-gate="on"/);
  assert.match(html, /id="enter"[^>]*>.*Kun fayakūn/s);
});

test('protected items come only from the Falakun data Worker, and nothing protected ships in the page', () => {
  const cfg = JSON.parse(readFileSync(new URL('../data/api.json', import.meta.url), 'utf8'));
  assert.match(cfg.url, /^https:\/\/falakun-data\.[\w-]+\.workers\.dev$/); assert.match(cfg.sitekey, /^0x[\w-]+$/);
  for (const f of ['js/app.js', 'js/data.js', 'index.html']) assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /hadith_|uthmani\.json|translation-/);
});
