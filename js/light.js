// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Light planner: twilight, blue and golden hour, Moon, eclipses and night-sky light for a place and day.
import { sunEvents, sunAzAlt, localSolarTime, solarDay, reflectedLight, NOT_MODELLED, directionTo, localFrame, azAlt } from './bodies.js';

/** Sun elevation bands, degrees. Golden hour from -4° to +6°, blue hour from -6° to -4° (common photographic definitions). */
export const BANDS = { astro: -18, nautical: -12, civil: -6, blueEnd: -4, goldenEnd: 6 };

/** Apparent magnitude to illuminance in lux on a surface facing the source: E = 10^(-0.4 (m + 14.18)). */
export const magToLux = (m) => 10 ** (-0.4 * (m + 14.18));

const PHASES = ['New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full Moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
export const phaseName = (deg) => PHASES[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

/**
 * One day of light at a place on Earth, from `dayStart` (an Astronomy Engine time) for 24 hours.
 * Returns { events: [{ t: Date, kind, label }], bands: [{ kind, label, from: Date, to: Date }] }.
 */
export function earthDay(A, observer, dayStart) {
  const altAt = (dir, deg) => A.SearchAltitude('Sun', observer, dir, dayStart, 1, deg)?.date ?? null;
  const T = {
    astroDawn: altAt(+1, BANDS.astro), nautDawn: altAt(+1, BANDS.nautical), civilDawn: altAt(+1, BANDS.civil), m4: altAt(+1, BANDS.blueEnd),
    rise: A.SearchRiseSet('Sun', observer, +1, dayStart, 1)?.date ?? null, m6: altAt(+1, BANDS.goldenEnd),
    noon: A.SearchHourAngle('Sun', observer, 0, dayStart, +1)?.time.date ?? null,
    e6: altAt(-1, BANDS.goldenEnd), set: A.SearchRiseSet('Sun', observer, -1, dayStart, 1)?.date ?? null, e4: altAt(-1, BANDS.blueEnd),
    civilDusk: altAt(-1, BANDS.civil), nautDusk: altAt(-1, BANDS.nautical), astroDusk: altAt(-1, BANDS.astro),
    moonrise: A.SearchRiseSet('Moon', observer, +1, dayStart, 1)?.date ?? null, moonset: A.SearchRiseSet('Moon', observer, -1, dayStart, 1)?.date ?? null,
  };
  const L = [['astroDawn', 'Astronomical dawn', 'twilight'], ['nautDawn', 'Nautical dawn', 'twilight'], ['civilDawn', 'Civil dawn', 'twilight'], ['rise', 'Sunrise', 'sun'], ['noon', 'Solar noon', 'sun'],
    ['set', 'Sunset', 'sun'], ['civilDusk', 'Civil dusk', 'twilight'], ['nautDusk', 'Nautical dusk', 'twilight'], ['astroDusk', 'Astronomical dusk', 'twilight'], ['moonrise', 'Moonrise', 'moon'], ['moonset', 'Moonset', 'moon']];
  const events = L.filter(([k]) => T[k]).map(([k, label, kind]) => ({ t: T[k], label, kind })).sort((a, b) => a.t - b.t);
  const band = (kind, label, from, to) => (from && to && to > from ? { kind, label, from, to } : null);
  const bands = [band('blue', 'Blue hour', T.civilDawn, T.m4), band('golden', 'Golden hour', T.m4, T.m6), band('golden', 'Golden hour', T.e6, T.e4), band('blue', 'Blue hour', T.e4, T.civilDusk)].filter(Boolean);
  return { events, bands };
}

/** Moon facts at time t: phase, illumination, distance, libration, next apsides and eclipses. */
export function moonFacts(A, t, observer) {
  const ph = A.MoonPhase(t), il = A.Illumination('Moon', t), lib = A.Libration(t);
  const ap1 = A.SearchLunarApsis(t), ap2 = A.NextLunarApsis(ap1);
  const peri = ap1.kind === 0 ? ap1 : ap2, apo = ap1.kind === 1 ? ap1 : ap2;
  const le = A.SearchLunarEclipse(t), se = A.SearchGlobalSolarEclipse(t);
  const local = observer ? A.SearchLocalSolarEclipse(t, observer) : null;
  return {
    phase: phaseName(ph), lit: il.phase_fraction, mag: il.mag, distKm: lib.dist_km, libLat: lib.elat, libLon: lib.elon,
    perigee: { t: peri.time.date, km: peri.dist_km }, apogee: { t: apo.time.date, km: apo.dist_km },
    lunarEclipse: { t: le.peak.date, kind: le.kind }, solarEclipse: { t: se.peak.date, kind: se.kind, lat: se.latitude, lon: se.longitude },
    localSolarEclipse: local ? { t: local.peak.time.date, kind: local.kind } : null,
  };
}

/** Light from the Moon on a horizontal surface at a place on Earth now, in lux (0 when the Moon is down). */
export function moonlightOnEarth(A, t, observer) {
  const eq = A.Equator('Moon', t, observer, true, true), h = A.Horizon(t, observer, eq.ra, eq.dec, 'normal');
  if (h.altitude <= 0) return { lux: 0, alt: h.altitude, az: h.azimuth };
  return { lux: magToLux(A.Illumination('Moon', t).mag) * Math.sin((h.altitude * Math.PI) / 180), alt: h.altitude, az: h.azimuth };
}

/** Summary for any body: day length, sunrise and sunset, local solar time, Sun position, light from moons. */
export function bodyDay(A, body, t, lat, lon) {
  const ev = sunEvents(A, body, t, lat, lon), sun = sunAzAlt(A, body, t, lat, lon);
  const refl = reflectedLight(A, body, t).map((r) => {
    const dir = directionTo(A, body, r.name === 'Earth' ? 'Earth' : r.name === 'Moon' ? 'Moon' : body, t);
    let up = null;
    if (r.name === 'Earth' || r.name === 'Moon') { const f = localFrame(A, body, t, lat, lon); up = azAlt(f, dir).alt; }
    return { ...r, alt: up };
  });
  return { day: solarDay(A, body, t), rise: ev.rise?.date, set: ev.set?.date, noon: ev.noon?.date, lst: localSolarTime(A, body, t, lat, lon), sun, refl, notModelled: NOT_MODELLED[body] || null };
}

/** CSV text: one row per event and per light band. */
export function toCsv(day, place) {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const rows = [...day.events.map((e) => [e.label, e.t, '']), ...day.bands.map((b) => [b.label, b.from, b.to])].sort((x, y) => x[1] - y[1]);
  return ['# Cite as: Abdul, Hashim. (2026). Falakun: An interactive world-and-beyond simulator [Computer software]. https://falakun.github.io/', '# Copyright (c) 2026 Hashim Abdul. All rights reserved.', 'place,event,start_utc,end_utc', ...rows.map(([l, a, b]) => [q(place), q(l), a.toISOString(), b ? b.toISOString() : ''].join(','))].join('\r\n');
}

/** iCalendar text with one event per golden and blue hour. */
export function toIcs(day, place) {
  const fmt = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z'), now = fmt(new Date());
  const ev = day.bands.map((b, i) => ['BEGIN:VEVENT', `UID:${fmt(b.from)}-${i}@falakun.github.io`, `DTSTAMP:${now}`, `DTSTART:${fmt(b.from)}`, `DTEND:${fmt(b.to)}`, `SUMMARY:${b.label} (${place.replace(/[,;\\]/g, ' ')})`, 'DESCRIPTION:Cite as: Abdul\\, Hashim. (2026). Falakun: An interactive world-and-beyond simulator [Computer software]. https://falakun.github.io/', 'END:VEVENT'].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Falakun//Light planner//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
}
