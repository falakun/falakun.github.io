// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Compact row format for CelesTrak OMM JSON records, shared by the fetch tool and the page.

/** CelesTrak asks that a group not be downloaded more than once every two hours. */
export const MIN_AGE_MS = 2 * 3600 * 1000;

const KEYS = ['NORAD_CAT_ID', 'OBJECT_NAME', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION',
  'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'];

/** OMM record -> [id, name, epoch, n, e, i, raan, argp, M, bstar, ndot, nddot]. */
export const pack = (o) => KEYS.map((k) => o[k]);

/** Row -> OMM record with the fields json2satrec reads. */
export function unpack(r) {
  const o = {};
  for (let i = 0; i < KEYS.length; i++) o[KEYS[i]] = r[i];
  return o;
}
