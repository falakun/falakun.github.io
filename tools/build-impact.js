// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Builds data/impact.json from clones of the github.com/datasets repositories
// global-temp, co2-ppm, glacier-mass-balance and sea-level-rise.
// Usage: node tools/build-impact.js <datasets-dir> [out]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const out = process.argv[3] || 'data/impact.json';
const csv = (p) => readFileSync(join(dir, p), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
const r = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

// Global temperature: NASA GISTEMP v4 annual means (1951-1980 base), re-based to 1880-1900.
const gis = csv('global-temp/data/annual.csv').filter((c) => c[0] === 'GISTEMP').map((c) => [+c[1], +c[2]]).sort((a, b) => a[0] - b[0]);
const base = gis.filter(([y]) => y >= 1880 && y <= 1900);
const off = base.reduce((s, [, v]) => s + v, 0) / base.length;
const temperature = gis.map(([y, v]) => [y, r(v - off, 3)]);

const co2 = csv('co2-ppm/data/co2-annmean-mlo.csv').map((c) => [+c[0], +c[1]]);
const glacier = csv('glacier-mass-balance/data/glaciers.csv').map((c) => [+c[0], +c[1]]);
const sea = csv('sea-level-rise/data/satellite-gmsl-annual.csv').map((c) => [+c[0], +c[1]]);

const doc = {
  built: new Date().toISOString(),
  indicators: [
    {
      id: 'temperature', name: 'Global temperature', unit: '°C', digits: 2,
      note: 'Change from the 1880–1900 average, the earliest GISTEMP years.',
      measured: temperature, baseline: r(off, 3),
      // Paris Agreement, Article 2.1(a): well below 2 °C, pursuing 1.5 °C above pre-industrial levels.
      scale: { green: 1.5, red: 2.0, source: 'Paris Agreement, Article 2.1(a)', url: 'https://unfccc.int/sites/default/files/english_paris_agreement.pdf' },
      // IPCC AR6 WGI SPM Table SPM.1: best estimates, relative to 1850–1900, mid-points of each period.
      projections: {
        source: 'IPCC AR6 WGI, Summary for Policymakers, Table SPM.1', url: 'https://www.ipcc.ch/report/ar6/wg1/chapter/summary-for-policymakers/',
        scenarios: {
          'SSP1-1.9': [[2030, 1.5], [2050, 1.6], [2090, 1.4]],
          'SSP1-2.6': [[2030, 1.5], [2050, 1.7], [2090, 1.8]],
          'SSP2-4.5': [[2030, 1.5], [2050, 2.0], [2090, 2.7]],
          'SSP3-7.0': [[2030, 1.5], [2050, 2.1], [2090, 3.6]],
          'SSP5-8.5': [[2030, 1.6], [2050, 2.4], [2090, 4.4]],
        },
      },
      source: 'NASA GISS Surface Temperature Analysis (GISTEMP v4)', url: 'https://data.giss.nasa.gov/gistemp/', licence: 'US Government work, public domain',
    },
    {
      id: 'co2', name: 'Carbon dioxide in the air', unit: 'ppm', digits: 1, note: 'Annual mean at Mauna Loa Observatory.', measured: co2,
      source: 'NOAA Global Monitoring Laboratory, Trends in Atmospheric Carbon Dioxide', url: 'https://gml.noaa.gov/ccgg/trends/', licence: 'US Government work, public domain',
    },
    {
      id: 'glacier', name: 'Glacier ice lost', unit: 'm water equivalent', digits: 1, note: 'Cumulative mass balance of the WGMS reference glaciers since 1956.', measured: glacier,
      source: 'WGMS (2026): Fluctuations of Glaciers Database, doi:10.5904/wgms-fog-2026-02-10', url: 'https://doi.org/10.5904/wgms-fog-2026-02-10', licence: 'Open access with citation',
    },
    {
      id: 'sea', name: 'Global mean sea level', unit: 'mm', digits: 0, note: 'Satellite altimetry, all missions, seasonal signals removed.', measured: sea,
      source: 'NOAA Laboratory for Satellite Altimetry', url: 'https://www.star.nesdis.noaa.gov/socd/lsa/SeaLevelRise/', licence: 'US Government work, public domain',
    },
  ],
};
writeFileSync(out, JSON.stringify(doc));
console.log(doc.indicators.map((i) => `${i.id} ${i.measured[0][0]}-${i.measured.at(-1)[0]}`).join(', '));
