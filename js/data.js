// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Client for the Falakun data Worker. Nothing is fetched until the page is configured (data/api.json) and the visitor
// passes Cloudflare Turnstile. The session lives in memory only; each request asks for one item.

let cfg = null, session = null, sessionExp = 0, pending = null;

export async function configure(url = 'data/api.json') {
  try { const r = await fetch(url, { cache: 'no-cache' }); cfg = r.ok ? await r.json() : null; } catch { cfg = null; }
  return enabled();
}
export const enabled = () => Boolean(cfg?.url && cfg?.sitekey);

function turnstileToken() {
  return new Promise((resolve, reject) => {
    const run = () => {
      const box = document.createElement('div'); box.className = 'ts-box'; document.body.append(box);
      window.turnstile.render(box, { sitekey: cfg.sitekey, appearance: 'interaction-only', callback: (t) => { resolve(t); setTimeout(() => box.remove(), 500); }, 'error-callback': () => { box.remove(); reject(new Error('check failed')); } });
    };
    if (window.turnstile) return run();
    const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = run; s.onerror = () => reject(new Error('check unavailable'));
    document.head.append(s);
  });
}

async function ensureSession() {
  if (session && Date.now() < sessionExp - 30000) return session;
  pending ??= (async () => {
    const r = await fetch(`${cfg.url}/v1/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turnstile: await turnstileToken() }) });
    if (!r.ok) throw new Error(`session ${r.status}`);
    const { data } = await r.json(); session = data.token; sessionExp = Date.parse(data.expires); return session;
  })().finally(() => { pending = null; });
  return pending;
}

/** One item from the Worker, or null when the service is not configured or refuses. */
export async function get(path) {
  if (!enabled()) return null;
  try {
    let r = await fetch(cfg.url + path, { headers: { 'x-falakun-session': await ensureSession() } });
    if (r.status === 401) { session = null; r = await fetch(cfg.url + path, { headers: { 'x-falakun-session': await ensureSession() } }); }
    return r.ok ? r.json() : null;
  } catch { return null; }
}
