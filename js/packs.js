// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Data packs: format checks shared by the page and tools/validate-pack.js, and the loader.
// The format is documented in docs/PACKS.md.

export const FORMAT = 'ilm-pack';
export const INDEX_FORMAT = 'ilm-pack-index';
export const VERSION = 1;
export const TYPES = ['verses', 'hadith', 'star-names', 'navigation', 'timeline'];
export const EVENT_KINDS = ['measured', 'historical', 'scriptural', 'projection'];
/** Objects a record can attach to in the live view. */
export const OBJECT_RE = /^(sun|moon|mercury|venus|earth|mars|jupiter|saturn|uranus|neptune|galactic-centre|hip:\d+|norad:\d+)$/;

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v) => Number.isInteger(v);
const isUrl = (v) => isStr(v) && /^https:\/\/[^\s]+$/.test(v);

function checkSource(s, at, err) {
  if (!s || typeof s !== 'object') return err(`${at}.source: required object`);
  if (!isStr(s.title)) err(`${at}.source.title: required text`);
  if (s.url !== undefined && !isUrl(s.url)) err(`${at}.source.url: must be an https URL`);
  if (!isStr(s.citation)) err(`${at}.source.citation: required text, shown as the record's citation`);
}

function checkLinks(links, at, err) {
  if (links === undefined) return;
  if (!Array.isArray(links)) return err(`${at}.links: must be a list`);
  links.forEach((l, i) => { if (!isStr(l) || !(OBJECT_RE.test(l) || l.startsWith('event:'))) err(`${at}.links[${i}]: "${l}" is not an object id or event:<id>`); });
}

function checkText(t, at, err, { needTranslator } = {}) {
  if (t === undefined) return;
  if (!t || typeof t !== 'object' || !isStr(t.text) || !isStr(t.lang)) return err(`${at}: needs text and lang`);
  if (needTranslator && !isStr(t.translator)) err(`${at}.translator: required`);
  if (needTranslator && !isStr(t.licence)) err(`${at}.licence: required`);
}

const RECORD = {
  verses(r, at, err) {
    const ref = r.ref || {};
    if (!isInt(ref.surah) || ref.surah < 1 || ref.surah > 114) err(`${at}.ref.surah: 1 to 114`);
    if (!isInt(ref.ayah) || ref.ayah < 1) err(`${at}.ref.ayah: whole number from 1`);
    if (ref.to !== undefined && (!isInt(ref.to) || ref.to < ref.ayah)) err(`${at}.ref.to: whole number not below ayah`);
    if (!isStr(r.arabic)) err(`${at}.arabic: required text`);
    checkText(r.translation, `${at}.translation`, err, { needTranslator: true });
  },
  hadith(r, at, err) {
    if (!isStr(r.collection)) err(`${at}.collection: required text`);
    if (!isStr(r.number)) err(`${at}.number: required text (the collection's numbering)`);
    if (r.grading !== undefined && (!r.grading || !isStr(r.grading.grade) || !isStr(r.grading.by))) err(`${at}.grading: needs grade and by`);
    if (!isStr(r.arabic)) err(`${at}.arabic: required text`);
    checkText(r.translation, `${at}.translation`, err, { needTranslator: true });
  },
  'star-names'(r, at, err) {
    const c = r.catalogue || {};
    if (!isInt(c.hip) && !isStr(c.gaia)) err(`${at}.catalogue: needs hip (number) or gaia (text)`);
    if (!isStr(r.name_ar)) err(`${at}.name_ar: required text`);
    if (r.transliteration !== undefined && !isStr(r.transliteration)) err(`${at}.transliteration: text`);
    if (r.meaning !== undefined && !isStr(r.meaning)) err(`${at}.meaning: text`);
  },
  navigation(r, at, err) {
    if (!isStr(r.name)) err(`${at}.name: required text`);
    if (!Array.isArray(r.waypoints) || r.waypoints.length < 2) err(`${at}.waypoints: at least two [lat, lon] points`);
    else r.waypoints.forEach((p, i) => { if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1]) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) err(`${at}.waypoints[${i}]: [lat, lon] in degrees`); });
    if (r.stars !== undefined && (!Array.isArray(r.stars) || !r.stars.every(isInt))) err(`${at}.stars: list of HIP numbers`);
    if (r.method !== undefined && !isStr(r.method)) err(`${at}.method: text`);
  },
  timeline(r, at, err) {
    if (!isStr(r.title)) err(`${at}.title: required text`);
    if (!EVENT_KINDS.includes(r.kind)) err(`${at}.kind: one of ${EVENT_KINDS.join(', ')}`);
    const w = r.when || {};
    if (!isNum(w.year)) err(`${at}.when.year: number (astronomical year; 0 is 1 BCE, negative before)`);
    if (w.approx !== undefined && typeof w.approx !== 'boolean') err(`${at}.when.approx: true or false`);
    if (w.end !== undefined && (!isNum(w.end) || w.end < w.year)) err(`${at}.when.end: number not before year`);
  },
};

/** Validates a pack. Returns a list of problems; an empty list means the pack is valid. */
export function validatePack(p) {
  const out = [];
  const err = (m) => { if (out.length < 200) out.push(m); };
  if (!p || typeof p !== 'object') return ['pack: not a JSON object'];
  if (p.format !== FORMAT) err(`format: must be "${FORMAT}"`);
  if (p.version !== VERSION) err(`version: must be ${VERSION}`);
  if (!TYPES.includes(p.type)) err(`type: one of ${TYPES.join(', ')}`);
  if (!isStr(p.id) || !/^[a-z0-9][a-z0-9.-]*$/.test(p.id)) err('id: lower-case letters, digits, dots and dashes');
  if (!isStr(p.title)) err('title: required text');
  if (!isStr(p.licence)) err('licence: required text');
  if (!Array.isArray(p.records)) { err('records: required list'); return out; }
  const ids = new Set();
  const check = RECORD[p.type];
  p.records.forEach((r, i) => {
    const at = `records[${i}]`;
    if (!r || typeof r !== 'object') return err(`${at}: not an object`);
    if (!isStr(r.id)) err(`${at}.id: required text`);
    else if (ids.has(r.id)) err(`${at}.id: "${r.id}" repeats`);
    else ids.add(r.id);
    checkSource(r.source, at, err);
    checkLinks(r.links, at, err);
    if (check) check(r, at, err);
  });
  return out;
}

/** Validates a pack index. */
export function validateIndex(x) {
  const out = [];
  if (!x || x.format !== INDEX_FORMAT) out.push(`format: must be "${INDEX_FORMAT}"`);
  if (!x || x.version !== VERSION) out.push(`version: must be ${VERSION}`);
  if (!x || !Array.isArray(x.packs)) out.push('packs: required list of URLs');
  else x.packs.forEach((u, i) => { if (!isStr(u)) out.push(`packs[${i}]: URL text`); });
  return out;
}

/**
 * Loads every valid pack listed in an index. Relative pack URLs resolve against the index.
 * Returns { packs, problems }; invalid packs are left out and listed in problems.
 */
export async function loadPacks(indexUrl, fetchFn = fetch) {
  const problems = [];
  let index;
  try {
    const r = await fetchFn(indexUrl, { cache: 'no-cache' });
    if (!r.ok) return { packs: [], problems: [`${indexUrl}: HTTP ${r.status}`] };
    index = await r.json();
  } catch (e) { return { packs: [], problems: [`${indexUrl}: ${e.message}`] }; }
  const ip = validateIndex(index);
  if (ip.length) return { packs: [], problems: ip.map((m) => `${indexUrl}: ${m}`) };
  const packs = [];
  await Promise.all(index.packs.map(async (u) => {
    const url = new URL(u, new URL(indexUrl, globalThis.location?.href || 'https://example.invalid/')).href;
    try {
      const r = await fetchFn(url, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const p = await r.json();
      const pp = validatePack(p);
      if (pp.length) problems.push(...pp.slice(0, 5).map((m) => `${url}: ${m}`));
      else packs.push(p);
    } catch (e) { problems.push(`${url}: ${e.message}`); }
  }));
  return { packs, problems };
}

/** Groups records from loaded packs for the live view. */
export function indexRecords(packs) {
  const byObject = new Map(); const starNames = new Map(); const routes = []; const events = [];
  const add = (k, v) => { if (!byObject.has(k)) byObject.set(k, []); byObject.get(k).push(v); };
  for (const p of packs) for (const r of p.records) {
    const item = { pack: p, record: r, type: p.type };
    if (p.type === 'star-names') { if (Number.isInteger(r.catalogue?.hip)) { starNames.set(r.catalogue.hip, item); add(`hip:${r.catalogue.hip}`, item); } }
    else if (p.type === 'navigation') routes.push(item);
    else if (p.type === 'timeline') events.push(item);
    for (const l of r.links || []) add(l, item);
  }
  events.sort((a, b) => a.record.when.year - b.record.when.year);
  return { byObject, starNames, routes, events };
}
