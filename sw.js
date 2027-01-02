// Offline support.
// - App code (html, js, css) is fetched fresh when online, so updates show up on the next open,
//   and the saved copy is used when offline.
// - Big model files are saved once and reused; they are copied from the previous version's
//   storage when unchanged, so updates don't re-download them.
const V = 'wardrobe-v83';
// All app code is bundled into wardrobe.js, so an update is index.html, wardrobe.js, app.css and sw.js.
const CODE = ['./', 'index.html', 'app.css', 'wardrobe.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const BIG = ['pose.js', 'pose_landmark_full.tflite', 'pose_solution_packed_assets.data', 'pose_solution_packed_assets_loader.js', 'pose_solution_simd_wasm_bin.js', 'pose_solution_simd_wasm_bin.wasm', 'pose_web.binarypb',
  'ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'pdf.min.mjs', 'pdf.worker.min.mjs', 'u2netp.onnx', 'mobilenetv2.onnx'];
const isCode = url => { const p = new URL(url).pathname; return p.endsWith('/') || /\.(html|js|css|webmanifest)$/.test(p) && !BIG.some(b => p.endsWith('/' + b)); };

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    for (const f of CODE) { try { const r = await fetch(new Request(f, { cache: 'reload' })); if (r.ok) await c.put(f, r); } catch {} }
    for (const f of BIG) {
      const old = await caches.match(f, { ignoreSearch: true });
      if (old) { await c.put(f, old.clone()); continue; }
      try { const r = await fetch(new Request(f, { cache: 'reload' })); if (r.ok) await c.put(f, r); } catch {}
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'share-inbox').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  // A photo shared from another app (Chrome, Photos, screenshots): keep it on the phone and open the check.
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      let to = './?share=link';
      try {
        const f = await req.formData(), img = f.getAll('image').find(x => x && x.size);
        if (img) { const c = await caches.open('share-inbox'); await c.put('shared-image', new Response(img, { headers: { 'Content-Type': img.type || 'image/jpeg' } })); to = './?share=1'; }
      } catch {}
      return Response.redirect(to, 303);
    })());
    return;
  }
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (isCode(req.url)) {
    // network first, saved copy when offline
    e.respondWith((async () => {
      try {
        const r = await fetch(req, { cache: 'no-cache' });
        if (r.ok) { const c = await caches.open(V); c.put(req, r.clone()); }
        return r;
      } catch { return (await caches.match(req, { ignoreSearch: true })) || Response.error(); }
    })());
  } else {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req).then(res => { if (res.ok) caches.open(V).then(c => c.put(req, res.clone())); return res; })));
  }
});
