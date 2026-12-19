// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Fetches navigation and Starlink orbital elements from CelesTrak and writes
// compact files under data/. Usage: node tools/fetch-sats.js [outDir]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pack, MIN_AGE_MS } from '../js/sats-format.js';

const OUT = process.argv[2] || 'data';
const BASE = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=json&GROUP=';
const FILES = {
  'sats-nav.json': { gps: ['GPS', 'gps-ops'], glonass: ['GLONASS', 'glo-ops'], galileo: ['Galileo', 'galileo'], beidou: ['BeiDou', 'beidou'] },
  'sats-starlink.json': { starlink: ['Starlink', 'starlink'] },
};

async function group(slug) {
  const res = await fetch(BASE + slug, { headers: { 'user-agent': 'ilm-studio-front-page' } });
  const body = await res.text();
  if (!res.ok || body[0] !== '[') throw new Error(`${slug}: HTTP ${res.status} ${body.slice(0, 80)}`);
  return JSON.parse(body);
}

let failed = 0;
for (const [file, groups] of Object.entries(FILES)) {
  const path = join(OUT, file);
  if (existsSync(path)) {
    const age = Date.now() - Date.parse(JSON.parse(readFileSync(path, 'utf8')).fetched);
    if (age < MIN_AGE_MS) { console.log(`${file}: fetched ${Math.round(age / 60000)} min ago, kept`); continue; }
  }
  const out = {};
  try {
    for (const [key, [name, slug]] of Object.entries(groups)) out[key] = { name, rows: (await group(slug)).map(pack) };
  } catch (e) { console.error(`${file}: ${e.message}; kept previous file`); failed++; continue; }
  writeFileSync(path, JSON.stringify({ fetched: new Date().toISOString(), source: 'CelesTrak', groups: out }));
  console.log(`${file}: ${Object.values(out).map(g => `${g.name} ${g.rows.length}`).join(', ')}`);
}
process.exitCode = failed ? 1 : 0;
