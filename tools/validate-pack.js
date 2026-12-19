// SPDX-License-Identifier: LicenseRef-Proprietary
// Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Checks data packs and pack indexes against the format in docs/PACKS.md.
// Usage: node tools/validate-pack.js <file.json> [more files...]
// Exits with 1 when any file has a problem.
import { readFileSync } from 'node:fs';
import { validatePack, validateIndex, INDEX_FORMAT } from '../js/packs.js';

const files = process.argv.slice(2);
if (!files.length) { console.error('Usage: node tools/validate-pack.js <file.json> [more files...]'); process.exit(2); }
let bad = 0;
for (const f of files) {
  let doc;
  try { doc = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { console.log(`✗ ${f}: not readable JSON (${e.message})`); bad++; continue; }
  const problems = doc && doc.format === INDEX_FORMAT ? validateIndex(doc) : validatePack(doc);
  if (problems.length) { bad++; console.log(`✗ ${f}`); for (const p of problems) console.log(`    ${p}`); }
  else console.log(`✓ ${f}${doc.records ? ` (${doc.type}, ${doc.records.length} records)` : ` (index, ${doc.packs.length} packs)`}`);
}
process.exitCode = bad ? 1 : 0;
