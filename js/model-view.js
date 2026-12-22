// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Spacecraft models in 3D: loaded only when one is first shown (an info card, the Spacecraft models sheet or
// the Fly start sheet), never with the page. three.js, its glTF loader and the meshopt decoder come in with
// this module; the models and their sources are listed in assets/models/index.json.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/addons/GLTFLoader.min.js';
import { MeshoptDecoder } from '../vendor/three/addons/meshopt_decoder.min.js';

const BASE = new URL('../assets/models/', import.meta.url);
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let manifest = null, loader = null;
const cache = new Map(); // id -> Promise<gltf scene>

/** The model manifest, fetched once. */
export function models() {
  manifest ||= fetch(new URL('index.json', BASE)).then((r) => { if (!r.ok) throw new Error(`models: ${r.status}`); return r.json(); });
  return manifest;
}
export async function model(id) { return (await models()).models.find((m) => m.id === id) || null; }

/** Whether this browser can draw WebGL at all; checked once on a throwaway canvas. */
let gl = null;
export function webglOk() {
  if (gl === null) {
    try { const c = document.createElement('canvas'); const x = c.getContext('webgl2') || c.getContext('webgl'); gl = !!x; x?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { gl = false; }
  }
  return gl;
}

function load(entry) {
  if (!cache.has(entry.id)) {
    loader ||= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    cache.set(entry.id, loader.loadAsync(new URL(entry.file, BASE).href).then((g) => {
      // The NASA sources are faceted and ship without normals; three.js shades them per face.
      if (entry.shading === 'flat') g.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) { m.flatShading = true; m.needsUpdate = true; } });
      return g.scene;
    }).catch((e) => { cache.delete(entry.id); throw e; }));
  }
  return cache.get(entry.id);
}

/** A soft studio light for metal surfaces: light above, dark below, prefiltered once per renderer. */
function environment(renderer) {
  const g = new THREE.SphereGeometry(10, 32, 16), col = [], p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 10, k = 0.08 + 0.92 * Math.max(0, y) ** 0.8; col.push(k, k, k * 1.04); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const room = new THREE.Scene(); room.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(room, 0.04).texture;
  pm.dispose(); g.dispose(); return tex;
}

/**
 * Shows a model in el (an empty element that sets its own size). Options: spin (turn slowly unless the
 * visitor asks for reduced motion), drag (turn by pointer and arrow keys), label (accessible name), active
 * (drawing stops while it returns false; call wake() after it turns true again). The view frees its WebGL
 * context by itself once el leaves the page. Returns { ready: Promise, wake(), dispose() }. Throws when WebGL
 * is not available, so the caller can show text instead.
 */
export function mount(el, entry, { spin = true, drag = false, label = '', active = () => true } = {}) {
  if (!webglOk()) throw new Error('WebGL is not available');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', label || `3D model: ${entry.title}`);
  el.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(), env = environment(renderer); scene.environment = env;
  const sun = new THREE.DirectionalLight(0xfff4e6, 2.6); sun.position.set(-3, 4, 5); scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xdde4ff, 0x20242e, 0.6));
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100), pivot = new THREE.Group(); scene.add(pivot);
  const st = { yaw: -0.6, pitch: 0.32, last: 0, raf: 0, alive: true, visible: true, dirty: true, drag: null };

  // The model is scaled to a unit sphere and turns about its vertical axis: rh is its reach from that axis, rv
  // half its height. The camera stands back far enough for both, in the narrower field of view, at the tilt.
  const ext = { rh: 1, rv: 1 };
  const fit = () => {
    const v = (camera.fov * Math.PI) / 360, h = Math.atan(Math.tan(v) * camera.aspect), p = Math.abs(st.pitch);
    const up = ext.rv * Math.cos(p) + ext.rh * Math.sin(p);
    camera.position.set(0, 0, Math.max(up / Math.tan(v), ext.rh / Math.tan(h)) * 1.06 + ext.rh); camera.lookAt(0, 0, 0);
  };
  fit();
  const size = () => {
    const w = el.clientWidth || 1, h = el.clientHeight || 1, dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); fit(); }
  };
  const turning = () => spin && !reduce.matches && !st.drag;
  const frame = (now) => {
    st.raf = 0; if (!st.alive) return;
    const dt = st.last ? Math.min(0.1, (now - st.last) / 1000) : 0; st.last = now;
    if (turning()) { st.yaw += dt * 0.22; st.dirty = true; }
    if (st.dirty && el.isConnected) { size(); fit(); pivot.rotation.set(st.pitch, st.yaw, 0, 'XYZ'); renderer.render(scene, camera); st.dirty = false; }
    if (st.visible && !document.hidden && active() && (turning() || st.dirty)) st.raf = requestAnimationFrame(frame);
  };
  const wake = () => { if (st.alive && !st.raf) { st.last = 0; st.raf = requestAnimationFrame(frame); } };
  const io = new IntersectionObserver(([e]) => { st.visible = e.isIntersecting; if (st.visible) { st.dirty = true; wake(); } });
  io.observe(el);
  const ro = new ResizeObserver(() => { st.dirty = true; wake(); }); ro.observe(el);
  const onVis = () => { if (!document.hidden) { st.dirty = true; wake(); } };
  document.addEventListener('visibilitychange', onVis);
  const gone = new MutationObserver(() => { if (!el.isConnected) view.dispose(); });
  gone.observe(document.body, { childList: true, subtree: true });
  reduce.addEventListener?.('change', wake);

  if (drag) {
    canvas.tabIndex = 0; canvas.style.touchAction = 'none'; canvas.style.cursor = 'grab';
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); st.drag = { x: e.clientX, y: e.clientY, yaw: st.yaw, pitch: st.pitch }; canvas.style.cursor = 'grabbing'; });
    canvas.addEventListener('pointermove', (e) => {
      if (!st.drag) return; const m = Math.min(el.clientWidth, el.clientHeight) || 1;
      st.yaw = st.drag.yaw + ((e.clientX - st.drag.x) / m) * Math.PI; st.pitch = Math.max(-1.4, Math.min(1.4, st.drag.pitch + ((e.clientY - st.drag.y) / m) * Math.PI));
      st.dirty = true; wake();
    });
    const up = () => { st.drag = null; canvas.style.cursor = 'grab'; wake(); };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key]; if (!k) return;
      st.yaw += k[0]; st.pitch = Math.max(-1.4, Math.min(1.4, st.pitch + k[1])); st.dirty = true; wake(); e.preventDefault();
    });
  }

  let shown = null;
  const ready = load(entry).then((src) => {
    if (!st.alive) return;
    shown = src.clone(true);
    const box = new THREE.Box3().setFromObject(shown), c = box.getCenter(new THREE.Vector3()), r = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
    const sz = box.getSize(new THREE.Vector3()).divideScalar(r);
    ext.rh = Math.hypot(sz.x, sz.z) / 2; ext.rv = sz.y / 2;
    shown.position.copy(c).multiplyScalar(-1 / r); shown.scale.setScalar(1 / r); pivot.add(shown);
    st.dirty = true; wake();
  });

  const view = {
    ready, entry,
    wake() { st.dirty = true; wake(); },
    dispose() {
      if (!st.alive) return;
      st.alive = false; if (st.raf) cancelAnimationFrame(st.raf);
      io.disconnect(); ro.disconnect(); gone.disconnect(); document.removeEventListener('visibilitychange', onVis); reduce.removeEventListener?.('change', wake);
      // The loaded model stays cached; its clone shares geometry and materials, so only the renderer's own resources go.
      env.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
  return view;
}
