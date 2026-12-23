// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Builds the small 3D models under assets/models/ from NASA 3D Resources, and writes their manifest.
//
// Usage (Node only; run from this folder after `npm ci`):
//   node build-models.js <NASA-3D-Resources checkout> [outDir]
// The checkout is github.com/nasa/NASA-3D-Resources at the commit in NASA.commit; a sparse checkout of the
// folders named below is enough. The source files are read as data and checked against the sha256 recorded
// here before anything is built, so a changed upstream file stops the build instead of slipping in.
//
// Each model is cleaned (unused data pruned, duplicates merged, meshes joined), reduced where it is heavy,
// textures shrunk to WebP at 512 px or less, NASA insignia painted out of textures, and compressed with
// meshoptimizer (EXT_meshopt_compression with KHR_mesh_quantization). The flat-panel satellite is drawn here
// from boxes, so it has no third-party source.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, Document, Accessor, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRDracoMeshCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, prune, flatten, join as joinMeshes, weld, simplify, center, textureCompress, reorder, quantize, normals, mergeDocuments, unpartition } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = process.argv[2];
const OUT = resolve(process.argv[3] || join(here, '../../assets/models'));
if (!SRC) { console.error('Usage: node build-models.js <NASA-3D-Resources checkout> [outDir]'); process.exit(2); }

/** Every model must stay under this many bytes; tests/models.test.js checks the same budget. */
const BUDGET = 300 * 1024;

const NASA = {
  name: 'NASA 3D Resources',
  page: 'https://github.com/nasa/NASA-3D-Resources',
  commit: '11ebb4ee043715aefbba6aeec8a61746fad67fa7',
  licence: 'Public domain (NASA)',
  note: 'NASA 3D Resources describes its models as "free and without copyright"; the repository metadata names the NASA Open Source Agreement 1.3. NASA\'s media guidelines apply: NASA insignia and logos may not be used, so none is kept, and nothing here implies NASA endorsement.',
};
const nasa = (path, sha256) => ({ path: `3D Models/${path}`, sha256 });
const raw = (p) => `https://raw.githubusercontent.com/nasa/NASA-3D-Resources/${NASA.commit}/${p.split('/').map(encodeURIComponent).join('/')}`;

/**
 * The models. from: source files (merged at their shared origin when there are several). ratio: share of
 * triangles kept by the simplifier (1 keeps all). paint: [texture name, x0, y0, x1, y1] boxes filled with the
 * colour around them, used to remove NASA insignia. smooth: keep the normals; every other model
 * drops them, so faces that only differed by normal weld together, and is drawn with flat shading (the NASA
 * sources are faceted).
 */
const MODELS = [
  { id: 'iss', title: 'International Space Station', kind: 'station', size: 'about 109 m across the solar arrays',
    from: [nasa('International Space Station (ISS) (A)/International Space Station (ISS) (A).glb', '70d0619a69312a45cbf740ba9a491fad854e10226dc5936c213fb1f93f063678')], ratio: 1 },
  { id: 'hubble', title: 'Hubble Space Telescope', kind: 'telescope', size: '13.2 m long',
    from: [nasa('Hubble Space Telescope (A)/Hubble Space Telescope (A).glb', 'e5ba4de15c7d359ac8fa1ab7e286aff42dec09c0fadae3db99252587f39fa384')], ratio: 1 },
  { id: 'jwst', title: 'James Webb Space Telescope', kind: 'telescope', size: 'sunshield about 21 m by 14 m',
    from: [nasa('James Webb Space Telescope (B)/James Webb Space Telescope (B).glb', '4958e61e5a564f2efcc32cd516b9d36ea0b9bc644f64dbcfe182ce8a422ae526')], ratio: 0.3 },
  { id: 'navsat', title: 'Generic navigation satellite', kind: 'satellite', illustrative: true,
    note: 'Assembled from three parts of NASA\'s Satellite Kit (body 2, wings 2, radio 1). Shown for GPS, GLONASS, Galileo and BeiDou as a generic layout, not any one spacecraft.',
    from: [nasa('Satellite Kit/Satellite Kit body 2.glb', '175936434483f7b4d83d47fb36f8a2f900bea68b5ec231aa9ca84967432475b7'),
      nasa('Satellite Kit/Satellite Kit wings 2.glb', 'b4b6d84ad0356a83dcbe640fda5a1c603c024e84591a65f650f662d3ef34bed1'),
      nasa('Satellite Kit/Satellite Kit radio 1.glb', '9b09e045fa455de38338748d66d12bee6a5d604427f33144cc39e8ff212b73d9')], ratio: 1 },
  { id: 'tdrs', title: 'Tracking and Data Relay Satellite', kind: 'satellite',
    from: [nasa('Tracking and Data Relay Satellites (TDRS) (A)/Tracking and Data Relay Satellites (TDRS) (A).glb', '036819499929c39143b3417393f9edbc33620991890f1450000adb8ed058bed2')], ratio: 1 },
  { id: 'flatsat', title: 'Flat-panel broadband satellite', kind: 'satellite', illustrative: true, made: true,
    note: 'Drawn for Falakun from boxes: a flat chassis and one long solar array, the layout of the Starlink satellites. Not a model of any one spacecraft.' },
  { id: 'gemini', title: 'Gemini spacecraft', kind: 'capsule', size: '5.8 m long',
    from: [nasa('Gemini/Gemini.glb', 'e580e90ac2eb13d029e262e9d638c32980d7f8a48a6830d272ce080576110758')], ratio: 0.5 },
  { id: 'saturn-v', title: 'Saturn V', kind: 'rocket', size: '111 m tall',
    from: [nasa('Saturn V/Saturn V.glb', '6c44497bce54ee0b09d0edb8e33a6f484762a320dab1c54b383e434f5bba06b5')], ratio: 0.5 },
  { id: 'apollo-lm', title: 'Apollo Lunar Module', kind: 'lander', size: 'about 7 m tall',
    from: [nasa('Apollo Lunar Module/Apollo Lunar Module.glb', '379101dfcee399267addf771709107c35e826b0b9e5233272f123e4c8a585c4e')], ratio: 0.25 },
  { id: 'opportunity', title: 'Opportunity rover', kind: 'rover', size: '1.6 m long',
    from: [nasa('Mars Exploration Rover - Opportunity (MER-B)/Mars Exploration Rover - Opportunity (MER-B).glb', '95c852efb385b55bea3104a0fca2730cd2ef25353af4d38273d3f0bda5c68c31')], ratio: 1 },
  { id: 'astronaut', title: 'Astronaut in a spacesuit', kind: 'astronaut',
    note: 'The NASA insignia and the EVA emblem on the suit were painted out of the texture.',
    paint: [['astnt1_1', 894, 183, 947, 237], ['astnt1_1', 788, 386, 850, 432]],
    from: [nasa('Astronaut/Astronaut.glb', 'd18c141410542b935113d1c25a9271d90c40d44015a64295b7b68a30f0ce2820')], ratio: 1 },
  { id: 'global-hawk', title: 'Global Hawk', kind: 'aircraft', size: '35.4 m wingspan',
    note: 'One of the two unpiloted Global Hawks NASA flew from Armstrong Flight Research Center for high-altitude Earth science. The NASA insignia on the fuselage and tail were painted out of the texture.',
    paint: [['uvreverse7', 267, 975, 325, 1038], ['uvreverse7', 277, 829, 331, 900], ['uvreverse7', 594, 1679, 648, 1750]],
    from: [nasa('Global Hawk/Global Hawk.glb', '75b62cc2fa101fc517b8be4ebe79a7cc5206bcce38efbf104dde7414c810b667')], ratio: 0.5 },
];

await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const logger = new Logger(Logger.Verbosity.WARN); io.setLogger(logger);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

async function readSource(src) {
  const buf = readFileSync(join(SRC, src.path)), got = sha(buf);
  if (got !== src.sha256) throw new Error(`${src.path}: sha256 ${got}, expected ${src.sha256}`);
  return io.readBinary(new Uint8Array(buf));
}

/** Several kit parts share one origin, so their scenes are merged as they are. */
async function load(from) {
  const doc = await readSource(from[0]), scene = doc.getRoot().listScenes()[0];
  for (const src of from.slice(1)) {
    mergeDocuments(doc, await readSource(src));
    for (const s of doc.getRoot().listScenes()) if (s !== scene) { for (const n of s.listChildren()) scene.addChild(n); s.dispose(); }
  }
  doc.getRoot().setDefaultScene(scene);
  return doc;
}

/** Fills each box with the median colour of its border, in every texture of that name. */
async function paintOut(doc, boxes) {
  for (const tex of doc.getRoot().listTextures()) {
    const mine = boxes.filter(([name]) => name === tex.getName()); if (!mine.length) continue;
    const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height;
    for (const [, x0, y0, x1, y1] of mine) {
      const ring = [];
      for (let x = x0; x <= x1; x++) for (const y of [y0, y1]) ring.push((y * W + x) * 4);
      for (let y = y0; y <= y1; y++) for (const x of [x0, x1]) ring.push((y * W + x) * 4);
      const med = [0, 1, 2].map((c) => ring.map((i) => data[i + c]).sort((a, b) => a - b)[ring.length >> 1]);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * W + x) * 4; data[i] = med[0]; data[i + 1] = med[1]; data[i + 2] = med[2]; }
    }
    const png = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
    tex.setImage(new Uint8Array(png)).setMimeType('image/png');
  }
}

/** The flat-panel satellite: boxes only. Metres, y up. */
function flatSat() {
  const doc = new Document().setLogger(logger), buf = doc.createBuffer(), scene = doc.createScene('flatsat'), root = doc.createNode('flatsat');
  scene.addChild(root);
  const mat = (name, rgb, metal, rough) => doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setMetallicFactor(metal).setRoughnessFactor(rough);
  const chassis = mat('chassis', [0.62, 0.63, 0.66], 0.7, 0.4), cells = mat('solar cells', [0.035, 0.05, 0.12], 0.3, 0.3);
  const frame = mat('array frame', [0.7, 0.7, 0.72], 0.6, 0.5), dark = mat('antenna', [0.18, 0.18, 0.2], 0.2, 0.7);
  const box = (name, [sx, sy, sz], [cx, cy, cz], material) => {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, P = [], N = [], I = [];
    const faces = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    for (const [n, u, v] of faces) {
      const b = P.length / 3;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 1, 2].map((k) => n[k] * [hx, hy, hz][k] + a * u[k] * [hx, hy, hz][k] + c * v[k] * [hx, hy, hz][k]);
        P.push(p[0] + cx, p[1] + cy, p[2] + cz); N.push(...n);
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const prim = doc.createPrimitive().setMaterial(material)
      .setAttribute('POSITION', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(P)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(N)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(new Uint16Array(I)).setBuffer(buf));
    root.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  };
  box('chassis', [2.8, 0.18, 1.4], [0, 0, 0], chassis);
  box('antenna panel', [2.4, 0.03, 1.1], [0, -0.105, 0], dark);
  box('mast', [0.5, 0.08, 0.08], [1.65, 0.16, 0], frame);
  const L = 9, W = 2.6, x0 = 1.9;
  box('solar array', [L, 0.03, W], [x0 + L / 2, 0.22, 0], cells);
  for (let k = 0; k <= 6; k++) box(`array rib ${k}`, [0.05, 0.04, W + 0.04], [x0 + (k * L) / 6, 0.225, 0], frame);
  for (const z of [-W / 2, W / 2]) box('array rail', [L, 0.04, 0.04], [x0 + L / 2, 0.225, z], frame);
  return doc;
}

/** Puts the scene's nodes under one root node, so join() can merge siblings that share a material. */
const gather = (name) => (doc) => {
  for (const scene of doc.getRoot().listScenes()) {
    const g = doc.createNode(name);
    for (const n of scene.listChildren()) g.addChild(n);
    scene.addChild(g);
  }
};

function counts(doc) {
  let tris = 0, verts = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    verts += p.getAttribute('POSITION').getCount();
    if (p.getMode() === 4) tris += (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
  }
  return { tris, verts };
}

mkdirSync(OUT, { recursive: true });
const manifest = { format: 'falakun-models', version: 1, budget: BUDGET, decoder: 'meshopt', models: [] };
for (const m of MODELS) {
  const doc = m.made ? flatSat() : await load(m.from);
  const before = counts(doc);
  // Drop the PNG fallbacks of EXT_texture_webp and the Draco extension; textures are re-encoded below.
  for (const e of doc.getRoot().listExtensionsUsed()) if (e instanceof KHRDracoMeshCompression || e instanceof EXTTextureWebP) e.dispose();
  // Some sources carry one exporter animation per node; they hold nothing to play and stop meshes joining.
  for (const a of doc.getRoot().listAnimations()) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
  if (m.paint) await paintOut(doc, m.paint);
  // Texture coordinates nothing reads are dropped, and normals unless the model is smooth.
  const textured = new Set(), graph = doc.getGraph();
  for (const tex of doc.getRoot().listTextures()) for (const a of graph.listParents(tex)) for (const b of [a, ...graph.listParents(a)]) if (b.propertyType === 'Material') textured.add(b);
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const tx = textured.has(p.getMaterial());
    for (const sem of p.listSemantics()) if ((sem.startsWith('TEXCOORD_') && !tx) || (!m.smooth && sem === 'NORMAL')) p.setAttribute(sem, null);
  }
  await doc.transform(
    dedup(), prune(), flatten(), gather(m.id), weld(), joinMeshes(), weld(),
    ...(m.ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio: m.ratio, error: 0.004 })] : []),
    ...(m.smooth ? [normals({ overwrite: false })] : []), center({ pivot: 'center' }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }),
    prune(), reorder({ encoder: MeshoptEncoder }), quantize(), unpartition(),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  for (const s of doc.getRoot().listScenes()) s.setName(m.id);
  doc.getRoot().getAsset().generator = 'Falakun tools/models/build-models.js (glTF-Transform)';
  const bin = await io.writeBinary(doc), file = `${m.id}.glb`;
  writeFileSync(join(OUT, file), bin);
  const after = counts(doc);
  const entry = {
    id: m.id, file, title: m.title, kind: m.kind, bytes: statSync(join(OUT, file)).size, sha256: sha(bin), triangles: after.tris,
    ...(m.size ? { size: m.size } : {}), shading: m.smooth ? 'smooth' : 'flat', ...(m.illustrative ? { illustrative: true } : {}),
    ...(m.made
      ? { author: 'Falakun', licence: 'Part of Falakun (see LICENSE)', source: { name: 'Made in tools/models/build-models.js from boxes' } }
      : { author: 'NASA', licence: NASA.licence, source: { name: NASA.name, page: NASA.page, commit: NASA.commit, files: m.from.map((s) => ({ path: s.path, download: raw(s.path), sha256: s.sha256 })) } }),
    ...(m.note ? { note: m.note } : {}), ...(m.made ? {} : { usage: NASA.note }),
  };
  if (entry.bytes > BUDGET) throw new Error(`${file}: ${entry.bytes} bytes is over the ${BUDGET}-byte budget`);
  manifest.models.push(entry);
  console.log(`${file.padEnd(16)} ${String(Math.round(entry.bytes / 1024)).padStart(4)} KB  ${String(before.tris).padStart(6)} -> ${String(after.tris).padStart(6)} triangles`);
}
writeFileSync(join(OUT, 'index.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`index.json: ${manifest.models.length} models`);
