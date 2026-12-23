// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
/**
 * Builds data/relief/earth.png and meta.json from NOAA NCEI's ETOPO 2022 Global Relief Model
 * (60 arc-second ice-surface GeoTIFF), averaged by area onto the page's 0.25-degree grid.
 *
 * Usage: node build-relief.js <out-dir> [--from <local .tif>]
 * Without --from, the GeoTIFF (about half a gigabyte) is downloaded from NCEI to a temporary file first.
 * Needs: npm ci in tools/relief (geotiff).
 *
 * Output: earth.png, 1441 x 721 (0.25 degree), row 0 at 90N, column 0 at 180W, last column repeating the first.
 * Each pixel holds elevation in metres plus 11000 as a 16-bit number: red is the high byte, green the low byte.
 * This is the format js/shape.js reads, so the page needs no change when the file is rebuilt.
 */
import { createWriteStream, mkdirSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fromFile } from 'geotiff';
import { averager, encodeHeights, OUT_W, OUT_H, STEP, OFFSET } from './grid.js';
import { encodePng } from './png.js';

export const SOURCE = {
  name: 'NOAA NCEI ETOPO 2022 Global Relief Model, 60 arc-second ice surface (ETOPO_2022_v1_60s_N90W180_surface.tif)',
  url: process.env.ETOPO_URL || 'https://www.ngdc.noaa.gov/thredds/fileServer/global/ETOPO2022/60s/60s_surface_elev_gtif/ETOPO_2022_v1_60s_N90W180_surface.tif',
  doi: '10.25921/fd45-gt74',
  citation: 'NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. NOAA National Centers for Environmental Information. https://doi.org/10.25921/fd45-gt74',
  licence: 'Public domain (US Government work, NOAA NCEI)',
};

async function download(url, file) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'falakun-front-page relief builder' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await pipeline(Readable.fromWeb(r.body), createWriteStream(file));
      return statSync(file).size;
    } catch (e) {
      console.error(`download attempt ${attempt} failed: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 15000 * attempt));
    }
  }
  throw new Error(`could not download ${url}`);
}

/** Reads the GeoTIFF in bands of rows and averages it onto the output grid. */
export async function buildFromTiff(path) {
  const tiff = await fromFile(path), image = await tiff.getImage();
  const srcW = image.getWidth(), srcH = image.getHeight(), [ox, oy] = image.getOrigin(), [dLon, dLat] = image.getResolution();
  const point = image.getGeoKeys()?.GTRasterTypeGeoKey === 2; // PixelIsPoint: the origin is the first cell's centre
  const lon0 = point ? ox - dLon / 2 : ox, lat0 = point ? oy - dLat / 2 : oy;
  if (!(Math.abs(srcW * dLon - 360) < 1e-6 && Math.abs(srcH * -dLat - 180) < 1e-6 && Math.abs(lon0 + 180) < 1e-6 && Math.abs(lat0 - 90) < 1e-6)) {
    throw new Error(`unexpected grid: ${srcW} x ${srcH}, origin ${lon0}, ${lat0}, step ${dLon}, ${dLat}`);
  }
  const nd = image.getGDALNoData(), acc = averager({ srcW, srcH, lon0, lat0, dLon, dLat, nodata: nd == null ? null : Number(nd) });
  const band = 360;
  for (let r0 = 0; r0 < srcH; r0 += band) {
    const r1 = Math.min(srcH, r0 + band), [data] = await image.readRasters({ window: [0, r0, srcW, r1], samples: [0] });
    for (let r = r0; r < r1; r++) acc.add(r, data.subarray((r - r0) * srcW, (r - r0 + 1) * srcW));
    if ((r0 / band) % 5 === 0) console.error(`rows ${r0}-${r1} of ${srcH}`);
  }
  return { ...acc.finish(), srcW, srcH, dLon, point };
}

/** Writes earth.png and meta.json into `out`. */
export function writeRelief(out, built, source = SOURCE) {
  const { heights, min, max, srcW, srcH, dLon } = built;
  let gmin = Infinity, gmax = -Infinity; for (const v of heights) { if (v < gmin) gmin = v; if (v > gmax) gmax = v; }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'earth.png'), encodePng(encodeHeights(heights), OUT_W, OUT_H));
  const meta = {
    source: source.name, url: source.url, doi: source.doi, citation: source.citation, licence: source.licence,
    width: OUT_W, height: OUT_H, step_deg: STEP, origin: '90N, 180W',
    method: `area-weighted mean of the ${srcW} x ${srcH} source cells (${Math.round(dLon * 3600)} arc-seconds) under each 0.25-degree window centred on the grid point`,
    encoding: `(red * 256 + green) - ${OFFSET} = metres`,
    min_m: Math.round(gmin), max_m: Math.round(gmax), source_min_m: Math.round(min), source_max_m: Math.round(max),
  };
  writeFileSync(join(out, 'meta.json'), `${JSON.stringify(meta, null, 1)}\n`);
  return meta;
}

async function main() {
  const args = process.argv.slice(2), out = args.find((a) => !a.startsWith('--')) || '../../data/relief', fi = args.indexOf('--from');
  let path = fi >= 0 ? args[fi + 1] : null, temp = null;
  if (!path) { temp = path = join(tmpdir(), `etopo2022-${process.pid}.tif`); console.error(`downloading ${SOURCE.url}`); console.error(`${(await download(SOURCE.url, path) / 1e6).toFixed(0)} MB`); }
  try {
    const built = await buildFromTiff(path);
    console.log(JSON.stringify(writeRelief(out, built)));
  } finally { if (temp) rmSync(temp, { force: true }); }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
