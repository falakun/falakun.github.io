// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Fetches navigation, Starlink and a few named spacecraft's orbital elements from CelesTrak and writes
// compact files under data/. Usage: node tools/fetch-sats.js [outDir]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pack, MIN_AGE_MS } from '../js/sats-format.js';

const OUT = process.argv[2] || 'data';
const BASE = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=json&';
/** A group is a CelesTrak group name, or a list of catalogue numbers fetched one at a time. */
export const FILES = {
  'sats-nav.json': { gps: ['GPS', 'gps-ops'], glonass: ['GLONASS', 'glo-ops'], galileo: ['Galileo', 'galileo'], beidou: ['BeiDou', 'beidou'],
    stations: ['Stations and telescopes', [25544, 48274, 20580]] }, // ISS, Tiangong (Tianhe), Hubble
  'sats-starlink.json': { starlink: ['Starlink', 'starlink'] },
};

async function query(q) {
  const res = await fetch(BASE + q, { headers: { 'user-agent': 'falakun-front-page' } });
  const body = await res.text();
  if (!res.ok || body[0] !== '[') throw new Error(`${q}: HTTP ${res.status} ${body.slice(0, 80)}`);
  return JSON.parse(body);
}
async function group(slug) {
  if (!Array.isArray(slug)) return query(`GROUP=${slug}`);
  const out = []; for (const n of slug) out.push(...await query(`CATNR=${n}`)); return out;
}

async function main() {
  let failed = 0;
  for (const [file, groups] of Object.entries(FILES)) {
    const path = join(OUT, file), prev = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
    if (prev) {
      const age = Date.now() - Date.parse(prev.fetched);
      if (age < MIN_AGE_MS) { console.log(`${file}: fetched ${Math.round(age / 60000)} min ago, kept`); continue; }
    }
    const out = {};
    try {
      for (const [key, [name, slug]] of Object.entries(groups)) {
        try { out[key] = { name, rows: (await group(slug)).map(pack) }; } catch (e) {
          // A few named spacecraft are extras: when they cannot be fetched, the last rows are kept and the rest still updates.
          if (!Array.isArray(slug)) throw e;
          console.error(`${file}: ${name}: ${e.message}; kept previous rows`);
          if (prev?.groups?.[key]) out[key] = prev.groups[key];
        }
      }
    } catch (e) { console.error(`${file}: ${e.message}; kept previous file`); failed++; continue; }
    writeFileSync(path, JSON.stringify({ fetched: new Date().toISOString(), source: 'CelesTrak', groups: out }));
    console.log(`${file}: ${Object.values(out).map((g) => `${g.name} ${g.rows.length}`).join(', ')}`);
  }
  process.exitCode = failed ? 1 : 0;
}

// Run when called as a script; tests import FILES without fetching anything.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
