// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// The 3D viewer: three.js and the models stay off the first page load, the vendored files carry their licences, and
// under Node the viewer fetches the manifest once and, without WebGL, throws before touching the page so the card
// and the sheets can show text instead. The bare "three" is mapped as the page's import map does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const text = (p) => readFileSync(new URL(p, root), 'utf8');
const manifest = JSON.parse(text('assets/models/index.json'));

const three = new URL('../vendor/three/three.module.min.js', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) { return s === 'three' ? { url: ${JSON.stringify(three)}, shortCircuit: true } : next(s, c); }`)}`, import.meta.url);

/** Modules that a file imports statically, followed through js/. */
function staticGraph(start) {
  const seen = new Set(), out = [];
  const walk = (url) => {
    if (seen.has(url.href)) return; seen.add(url.href);
    const src = readFileSync(url, 'utf8');
    for (const [, spec] of src.matchAll(/^\s*import\s+(?:[^'"()]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) {
      out.push(spec);
      if (spec.startsWith('.')) walk(new URL(spec, url));
    }
  };
  walk(new URL(start, root));
  return out;
}

test('three.js and the models load only when a model is shown, never with the page', () => {
  const html = text('index.html');
  for (const [, src] of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)) assert.doesNotMatch(src, /three|model-view|assets\/models/, `the page itself loads ${src}`);
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.equal(map.imports.three, './vendor/three/three.module.min.js');
  assert.ok(existsSync(new URL('vendor/three/three.module.min.js', root)));
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"') && html.indexOf('type="importmap"') < html.indexOf('modulepreload'), 'the import map comes before any module');
  for (const entry of ['js/app.js', 'js/motion.js']) {
    const specs = staticGraph(entry);
    if (entry === 'js/app.js') assert.ok(specs.length > 5, 'the walk finds app.js imports');
    for (const s of specs) assert.doesNotMatch(s, /three|model-view|GLTFLoader|meshopt/, `${entry} imports ${s} on load`);
  }
  const app = text('js/app.js');
  assert.match(app, /import\('\.\/model-view\.js'\)/, 'app.js loads the viewer on demand');
  assert.match(text('js/flight/index.js'), /import\('\.\.\/model-view\.js'\)/, 'Fly loads the viewer on demand');
  // The viewer itself brings three.js, the loader and the decoder.
  assert.deepEqual(staticGraph('js/model-view.js').sort(), ['../vendor/three/addons/GLTFLoader.min.js', '../vendor/three/addons/meshopt_decoder.min.js', 'three'].sort());
  const view = text('js/model-view.js');
  assert.match(view, /prefers-reduced-motion/, 'no spin when reduced motion is asked for');
  assert.match(view, /WebGL is not available/, 'throws so the page can show text instead');
});

test('vendored three.js r187, its glTF loader and the meshopt decoder carry their MIT licences', () => {
  assert.match(text('vendor/three/three.module.min.js').slice(0, 40), /"187"/);
  assert.match(text('vendor/three/addons/GLTFLoader.min.js').slice(0, 200), /^import\{/);
  assert.match(text('vendor/three/addons/meshopt_decoder.min.js'), /export\{\w+ as MeshoptDecoder\}/);
  assert.match(text('vendor/three.LICENSE.md'), /MIT License[\s\S]*three\.js authors/);
  assert.match(text('vendor/meshoptimizer.LICENSE.md'), /MIT License[\s\S]*Arseny Kapoulkine/);
  const notices = text('THIRD_PARTY_NOTICES.md');
  for (const s of ['three.js', 'meshoptimizer', 'NASA 3D Resources', 'assets/models/index.json']) assert.ok(notices.includes(s), `notices name ${s}`);
});

test('every model the page names is in the manifest', () => {
  const app = text('js/app.js'), have = new Set(manifest.models.map((m) => m.id));
  const named = [...app.match(/const CRAFT = \{[^\n]*\};/)[0].matchAll(/'([a-z0-9-]+)'\]/g), ...app.match(/const GROUP_MODEL = \{[^\n]*\};/)[0].matchAll(/: '([a-z0-9-]+)'/g)].map((m) => m[1]);
  assert.ok(named.includes('iss') && named.includes('hubble') && named.includes('navsat'));
  for (const id of [...named, 'saturn-v']) assert.ok(have.has(id), `model ${id} is in the manifest`);
  assert.match(text('js/flight/index.js'), /model\('saturn-v'\)/);
});

let fetches = 0;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.fetch = async (u) => { fetches++; assert.match(String(u), /assets\/models\/index\.json$/); return { ok: true, json: async () => JSON.parse(readFileSync(new URL('../assets/models/index.json', import.meta.url), 'utf8')) }; };
globalThis.document = { createElement: () => ({ getContext: () => null }) }; // a canvas with no WebGL

const view = await import('../js/model-view.js');

test('the manifest is fetched once and models are found by id', async () => {
  const a = await view.models(), b = await view.models();
  assert.equal(a, b); assert.equal(fetches, 1);
  assert.equal((await view.model('iss')).file, 'iss.glb');
  assert.equal(await view.model('no-such-model'), null);
});

test('without WebGL the viewer throws and adds nothing to the page', async () => {
  assert.equal(view.webglOk(), false);
  const el = { children: 0, append() { this.children++; } };
  const hubble = await view.model('hubble');
  assert.throws(() => view.mount(el, hubble), /WebGL is not available/);
  assert.equal(el.children, 0);
});
