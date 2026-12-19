// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// View math for an orthographic globe in Earth radii (Earth-fixed frame: x to 0°E on the
// equator, y to 90°E, z to the North Pole).

export const EARTH_KM = 6371.0;
const D2R = Math.PI / 180;

/** Unit vector for a longitude and latitude in degrees. */
export function lonLatToVec(lon, lat) {
  const cl = Math.cos(lat * D2R);
  return [cl * Math.cos(lon * D2R), cl * Math.sin(lon * D2R), Math.sin(lat * D2R)];
}

/** Rotation for a view centred on lon0/lat0 (degrees). */
export function viewOf(lon0, lat0) {
  const l = lon0 * D2R, p = lat0 * D2R;
  return { cl: Math.cos(l), sl: Math.sin(l), cp: Math.cos(p), sp: Math.sin(p) };
}

/**
 * Projects an Earth-fixed point into view space: out[0] right, out[1] up, out[2] depth
 * toward the viewer (positive is in front of the Earth's centre).
 */
export function project(v, x, y, z, out) {
  const x1 = x * v.cl + y * v.sl;
  const y1 = -x * v.sl + y * v.cl;
  out[0] = y1;
  out[1] = -x1 * v.sp + z * v.cp;
  out[2] = x1 * v.cp + z * v.sp;
  return out;
}

/** True when a projected point is hidden behind the Earth. */
export const hidden = (p) => p[2] < 0 && p[0] * p[0] + p[1] * p[1] < 1;

/** Date and time stamp "YYYY-MM-DD HH:MM TZ" in the viewer's time zone. */
export function stamp(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.timeZoneName}`;
}
