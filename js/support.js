// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// "How sure is this?": a quiet line under any text that comes from the data service. It opens a short panel with
// the item's support record as the service sends it (grades and who gave them, source tiers and confidence,
// readings, sources, warnings). Nothing is shown until the visitor opens it, and nothing is kept in this page.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const opened = new Set(); // which panels the visitor has open, so a re-render keeps them open

const list = (cls, title, items) => (items.length ? `<p class="sure-h">${esc(title)}</p><ul class="${cls}">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');

/** The panel's inside, from one support record. Unknown fields are ignored; nothing is invented when one is missing. */
export function supportBody(s) {
  const facts = (s.facts || []).filter(([k, v]) => k && v != null && v !== '');
  for (const t of s.terms || []) facts.push([`${t.term} means`, t.meaning]);
  return `${s.summary ? `<p class="sure-sum">${esc(s.summary)}</p>` : ''}`
    + (facts.length ? `<dl class="sure-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '')
    + list('sure-src', 'Sources', s.sources || [])
    + list('sure-warn', 'Keep in mind', s.warnings || []);
}

/** The quiet line and its closed panel, or nothing when the service sent no support record. */
export function supportHtml(s, key) {
  if (!s || typeof s !== 'object') return '';
  const k = key || `${s.kind}:${s.ref}`;
  return `<details class="sure" data-sure="${esc(k)}"${opened.has(k) ? ' open' : ''}><summary>How sure is this?</summary><div class="sure-body">${supportBody(s)}</div></details>`;
}

/** Remembers which panels are open inside a box whose content is redrawn. */
export function watchSupport(box) {
  box.addEventListener('toggle', (e) => {
    const k = e.target?.dataset?.sure; if (!k) return;
    if (e.target.open) opened.add(k); else opened.delete(k);
  }, true);
}
