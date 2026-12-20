// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { supportHtml, supportBody } from '../js/support.js';

const hadith = {
  kind: 'hadith', ref: 'abudawud 1', summary: 'Graded by 2 scholars, as the source lists them. Their grades differ.',
  facts: [['Graded by Al-Albani', 'Hasan Sahih'], ['Graded by Zubair Ali Zai', 'Isnaad Hasan']], sources: ['sunnah.com, through the fawazahmed0 hadith-api'],
  warnings: ['A hadith is cited with its grade. Grades are as the source gives them.'], terms: [{ term: 'Ḥasan', meaning: 'Good.' }],
};

test('the line is closed until the visitor opens it', () => {
  const h = supportHtml(hadith);
  assert.match(h, /^<details class="sure" data-sure="hadith:abudawud 1"><summary>How sure is this\?<\/summary>/);
  assert.ok(!/ open[ >]/.test(h.split('<div')[0]));
});

test('the panel shows grade and grader, sources and warnings in plain words', () => {
  const b = supportBody(hadith);
  for (const s of ['Graded by Al-Albani', 'Hasan Sahih', 'Isnaad Hasan', 'Their grades differ', 'sunnah.com', 'Keep in mind', 'Ḥasan means']) assert.ok(b.includes(s), s);
});

test('nothing is shown when the service sends no support record, and nothing is made up for missing parts', () => {
  assert.equal(supportHtml(null), ''); assert.equal(supportHtml(undefined), '');
  const b = supportBody({ kind: 'event', ref: 'x', facts: [['Confidence', null], ['Status', 'Past']] });
  assert.ok(b.includes('Status')); assert.ok(!b.includes('Confidence')); assert.ok(!b.includes('Sources')); assert.ok(!b.includes('Keep in mind'));
});

test('text from the service is escaped', () => {
  const b = supportBody({ summary: '<img src=x onerror=alert(1)>', facts: [['<b>', '"&"']], sources: ['<script>'], warnings: ["'"] });
  assert.ok(!/<img|<script|<b>/.test(b)); assert.ok(b.includes('&lt;img')); assert.ok(b.includes('&quot;&amp;&quot;'));
  assert.ok(!supportHtml({ kind: '"><x', ref: 1 }).includes('"><x'));
});

test('the page keeps no scripture or book text of its own for this: it all comes from the service', () => {
  const src = readFileSync(new URL('../js/support.js', import.meta.url), 'utf8');
  assert.ok(!/[\u0600-\u06FF]/.test(src));
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.equal((app.match(/supportHtml\(/g) || []).length, 2);
  assert.ok(/supportHtml\(st\.data\.support/.test(app) && /supportHtml\(dd\.data\.support/.test(app));
});
