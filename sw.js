// Offline cache: every file the app needs, models included, is stored on first load.
const V = 'wardrobe-v12';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'db.js', 'ml.js', 'color.js', 'outfits.js', 'learn.js', 'gaps.js', 'board.js', 'analysis.js', 'pose.js', 'pose_landmark_full.tflite', 'pose_solution_packed_assets.data', 'pose_solution_packed_assets_loader.js', 'pose_solution_simd_wasm_bin.js', 'pose_solution_simd_wasm_bin.wasm', 'pose_web.binarypb', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'pdf.min.mjs', 'pdf.worker.min.mjs', 'u2netp.onnx', 'mobilenetv2.onnx'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
