// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Fixed physical facts shown beside the live values, each with its source.

const NASA_PLANETS = { title: 'NASA Planetary Fact Sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/' };
const NASA_MOON = { title: 'NASA Moon Fact Sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html' };
const IAU_B3 = { title: 'IAU 2015 Resolution B3, nominal solar radius', url: 'https://www.iau.org/static/resolutions/IAU2015_English.pdf' };
const GRAVITY = { title: 'GRAVITY Collaboration (2019), A&A 625, L10', url: 'https://doi.org/10.1051/0004-6361/201935656' };

const planet = (radius, period, color) => ({ facts: [['Mean radius', `${radius.toLocaleString('en')} km`], ['Orbital period', `${period.toLocaleString('en')} days`]], source: NASA_PLANETS, color });

export const BODIES = {
  Sun: { facts: [['Radius', '695,700 km']], source: IAU_B3, color: '#ffd27a' },
  Moon: { facts: [['Mean radius', '1,737.4 km'], ['Orbital period', '27.3217 days']], source: NASA_MOON, color: '#d9dbe4' },
  Mercury: planet(2439.7, 87.969, '#b8b2a7'),
  Venus: planet(6051.8, 224.701, '#f1dfb0'),
  Earth: planet(6371.0, 365.256, '#6fb6ff'),
  Mars: planet(3389.5, 686.98, '#e0805a'),
  Jupiter: planet(69911, 4332.589, '#e8c79c'),
  Saturn: planet(58232, 10759.22, '#e9d59b'),
  Uranus: planet(25362, 30685.4, '#a8e0e6'),
  Neptune: planet(24622, 60189, '#7d9cf2'),
};
export const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
/** Mean radius (km) and sidereal orbital period (days), as in the facts above. */
export const RADIUS_KM = { Sun: 695700, Moon: 1737.4, Mercury: 2439.7, Venus: 6051.8, Earth: 6371.0, Mars: 3389.5, Jupiter: 69911, Saturn: 58232, Uranus: 25362, Neptune: 24622 };
export const PERIOD_DAYS = { Mercury: 87.969, Venus: 224.701, Earth: 365.256, Mars: 686.98, Jupiter: 4332.589, Saturn: 10759.22, Uranus: 30685.4, Neptune: 60189 };

/** Galactic centre (Sagittarius A*): J2000 direction (IAU) and distance (GRAVITY 2019). */
export const GALACTIC_CENTRE = { ra: 266.405, dec: -28.936, ly: 26670, facts: [['Distance', '26,670 light years (8.178 kpc)']], source: GRAVITY };

export const SOURCES = {
  hipparcos: { title: 'Hipparcos catalogue (ESA, 1997)', url: 'https://www.cosmos.esa.int/web/hipparcos' },
  celestrak: { title: 'CelesTrak GP orbital elements', url: 'https://celestrak.org/' },
  hyg: { title: 'HYG Database v4.1 (Astronexus), CC BY-SA 4.0', url: 'https://github.com/astronexus/HYG-Database' },
  ephemeris: { title: 'Astronomy Engine (VSOP87 and ELP based ephemeris)', url: 'https://github.com/cosinekitty/astronomy' },
  adsblol: { title: 'Aircraft positions: adsb.lol contributors, ODbL', url: 'https://adsb.lol/' },
  usgs: { title: 'Earthquakes: USGS', url: 'https://earthquake.usgs.gov/earthquakes/feed/' },
};

/** Galactic -> ICRS/J2000 equatorial matrix A_G, r_eq = A_G r_gal (Hipparcos catalogue, ESA 1997, vol. 1, sec. 1.5.3). */
export const GAL_TO_EQ = [[-0.0548755604, 0.4941094279, -0.8676661490], [-0.8734370902, -0.4448296300, -0.1980763734], [-0.4838350155, 0.7469822445, 0.4559837762]];
export const galToEq = (g) => GAL_TO_EQ.map((row) => row[0] * g[0] + row[1] * g[1] + row[2] * g[2]);
