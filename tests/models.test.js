// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// The spacecraft models: the manifest, the files it lists and the build that makes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root));
const text = (p) => readFileSync(new URL(p, root), 'utf8');
const manifest = JSON.parse(text('assets/models/index.json'));
const BUDGET = 300 * 1024;

/** The JSON chunk of a binary glTF. */
function glbJson(buf) {
  assert.equal(buf.toString('latin1', 0, 4), 'glTF', 'magic');
  assert.equal(buf.readUInt32LE(4), 2, 'glTF 2.0');
  assert.equal(buf.readUInt32LE(8), buf.length, 'length in the header');
  const n = buf.readUInt32LE(12);
  assert.equal(buf.toString('latin1', 16, 20), 'JSON');
  return JSON.parse(buf.toString('utf8', 20, 20 + n));
}

test('model manifest: every file exists, matches its size and sha256, and stays within the budget', () => {
  assert.equal(manifest.format, 'falakun-models'); assert.equal(manifest.version, 1); assert.equal(manifest.budget, BUDGET);
  const ids = new Set();
  for (const m of manifest.models) {
    assert.match(m.id, /^[a-z0-9-]+$/); assert.ok(!ids.has(m.id), `unique id ${m.id}`); ids.add(m.id);
    assert.equal(m.file, `${m.id}.glb`);
    const buf = read(`assets/models/${m.file}`);
    assert.equal(buf.length, m.bytes, `${m.file} size`);
    assert.ok(m.bytes <= BUDGET, `${m.file} is ${m.bytes} bytes`);
    assert.equal(createHash('sha256').update(buf).digest('hex'), m.sha256, `${m.file} sha256`);
    assert.ok(Number.isInteger(m.triangles) && m.triangles > 0);
    assert.ok(m.title && m.kind && ['flat', 'smooth'].includes(m.shading));
  }
  const onDisk = readdirSync(new URL('assets/models/', root)).filter((f) => f.endsWith('.glb')).sort();
  assert.deepEqual(onDisk, manifest.models.map((m) => m.file).sort(), 'no model file is left out of the manifest');
  const total = manifest.models.reduce((a, m) => a + m.bytes, 0);
  assert.ok(total < 1.2 * 1024 * 1024, `all models together ${total} bytes`);
});

test('model manifest: each model names its author, licence and source, and NASA models their exact files', () => {
  for (const m of manifest.models) {
    assert.ok(m.author && m.licence && m.source?.name, `${m.id}: author, licence, source`);
    if (m.author !== 'NASA') { assert.match(m.licence, /Falakun/); continue; }
    assert.equal(m.licence, 'Public domain (NASA)');
    assert.equal(m.source.page, 'https://github.com/nasa/NASA-3D-Resources');
    assert.match(m.source.commit, /^[0-9a-f]{40}$/);
    assert.ok(m.source.files.length >= 1);
    for (const f of m.source.files) {
      assert.match(f.sha256, /^[0-9a-f]{64}$/);
      assert.ok(f.download.startsWith(`https://raw.githubusercontent.com/nasa/NASA-3D-Resources/${m.source.commit}/3D%20Models/`), f.download);
      assert.ok(f.path.endsWith('.glb'));
    }
    assert.match(m.usage, /insignia/); assert.match(m.usage, /endorsement/);
  }
  assert.match(manifest.models.find((m) => m.id === 'astronaut').note, /insignia/, 'the astronaut notes what was painted out');
  for (const id of ['navsat', 'flatsat']) assert.equal(manifest.models.find((m) => m.id === id).illustrative, true, `${id} is marked as an illustration`);
});

test('model files: meshopt-compressed glTF 2.0 with WebP textures and the triangle counts in the manifest', () => {
  for (const m of manifest.models) {
    const j = glbJson(read(`assets/models/${m.file}`));
    assert.ok(j.extensionsRequired.includes('EXT_meshopt_compression'), `${m.id} meshopt`);
    assert.ok(!(j.extensionsUsed || []).includes('KHR_draco_mesh_compression'), `${m.id} has no Draco`);
    for (const img of j.images || []) assert.equal(img.mimeType, 'image/webp', `${m.id} image`);
    assert.ok(!(j.animations || []).length, `${m.id} has no animations`);
    let tris = 0;
    for (const mesh of j.meshes) for (const p of mesh.primitives) if ((p.mode ?? 4) === 4) tris += j.accessors[p.indices ?? p.attributes.POSITION].count / 3;
    assert.equal(tris, m.triangles, `${m.id} triangles`);
    if (m.shading === 'flat') for (const mesh of j.meshes) for (const p of mesh.primitives) assert.equal(p.attributes.NORMAL, undefined, `${m.id}: flat models carry no normals`);
  }
});

test('the model build is Node only and its sources are checked by sha256', () => {
  const pkg = JSON.parse(text('tools/models/package.json')), src = text('tools/models/build-models.js');
  assert.equal(pkg.type, 'module'); assert.ok(pkg.dependencies['@gltf-transform/core'] && pkg.dependencies.meshoptimizer);
  assert.match(src, /sha256 \$\{got\}, expected/);
  for (const m of manifest.models) if (m.source.files) for (const f of m.source.files) assert.ok(src.includes(f.sha256), `${m.id}: source sha256 recorded in the build`);
  assert.ok(statSync(new URL('tools/models/package-lock.json', root)).size > 0);
});

test('the Global Hawk is in the model set as an aircraft, with its insignia painted out', () => {
  const gh = manifest.models.find((m) => m.id === 'global-hawk');
  assert.equal(gh.kind, 'aircraft'); assert.equal(gh.author, 'NASA'); assert.match(gh.note, /insignia/);
  assert.equal(gh.source.files[0].path, '3D Models/Global Hawk/Global Hawk.glb');
  assert.match(text('js/app.js'), /aircraft: 'Aircraft' \}/, 'the model sheet names the kind');
  assert.match(text('THIRD_PARTY_NOTICES.md'), /`global-hawk\.glb`/);
});
