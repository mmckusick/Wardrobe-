// On-device models. Both run in the browser through ONNX Runtime (WebAssembly), from files bundled with the app.
//  - U2-Net-p (4.6 MB): finds the main object in a photo and makes a cutout mask.
//  - MobileNetV2 (14 MB): a general image classifier (1000 everyday object classes). Its clothing-related
//    classes are mapped to the app's item types to make a first guess.
import { rgbToLab, mainColours, labToHex, deltaE00 } from './color.js';

let ortP = null, segP = null, clsP = null;
const base = new URL('./', import.meta.url).href;

function ort() {
  if (!ortP) ortP = import('./ort.wasm.min.mjs').then(o => {
    o.env.wasm.wasmPaths = base;
    o.env.wasm.numThreads = 1;
    o.env.wasm.proxy = false;
    return o;
  });
  return ortP;
}
async function session(file) {
  const o = await ort();
  return o.InferenceSession.create(base + file, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}
export function warmUp() { segP ||= session('u2netp.onnx'); clsP ||= session('mobilenetv2.onnx'); return Promise.all([segP, clsP]); }

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// Load a File/Blob into a canvas, honouring EXIF rotation, max side `max`.
export async function loadImage(file, max = 1024) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * s), Math.round(bmp.height * s));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

// Returns Float32Array mask (0..1) at the image's size.
export async function removeBackground(img) {
  segP ||= session('u2netp.onnx');
  const [o, sess] = await Promise.all([ort(), segP]);
  const S = 320, c = canvas(S, S), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, S, S);
  const d = x.getImageData(0, 0, S, S).data;
  let mx = 1; for (let i = 0; i < d.length; i += 4) mx = Math.max(mx, d[i], d[i + 1], d[i + 2]);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const t = new Float32Array(3 * S * S);
  for (let p = 0; p < S * S; p++) for (let k = 0; k < 3; k++) t[k * S * S + p] = (d[p * 4 + k] / mx - mean[k]) / std[k];
  const inName = sess.inputNames[0];
  const res = await sess.run({ [inName]: new o.Tensor('float32', t, [1, 3, S, S]) });
  const out = res[sess.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity; for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  // Upscale the 320x320 mask to the image size with smooth interpolation via canvas.
  const m = canvas(S, S), mx2 = m.getContext('2d'), md = mx2.createImageData(S, S);
  for (let p = 0; p < S * S; p++) { const v = Math.round((out[p] - lo) / (hi - lo || 1) * 255); md.data[p * 4] = md.data[p * 4 + 1] = md.data[p * 4 + 2] = v; md.data[p * 4 + 3] = 255; }
  mx2.putImageData(md, 0, 0);
  const W = img.width, H = img.height, big = canvas(W, H), bx = big.getContext('2d', { willReadFrequently: true });
  bx.imageSmoothingQuality = 'high'; bx.drawImage(m, 0, 0, W, H);
  const bd = bx.getImageData(0, 0, W, H).data, mask = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) { const v = bd[p * 4] / 255; mask[p] = Math.max(0, Math.min(1, (v - 0.15) / 0.55)); }
  return mask;
}

// Draw the cutout (image * mask) into a new canvas of the image size.
export function renderCutout(img, mask) {
  const W = img.width, H = img.height, c = canvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, W, H);
  for (let p = 0; p < W * H; p++) id.data[p * 4 + 3] = Math.round(id.data[p * 4 + 3] * mask[p]);
  x.putImageData(id, 0, 0);
  return c;
}

export function bbox(mask, W, H, thr = 0.5) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { x: 0, y: 0, w: W, h: H };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Trim a cutout canvas to its mask box (+pad), optionally scaled to max side.
export function trimmed(cut, mask, max = 800, pad = 0.04) {
  const b = bbox(mask, cut.width, cut.height);
  const p = Math.round(Math.max(b.w, b.h) * pad);
  const sx = Math.max(0, b.x - p), sy = Math.max(0, b.y - p), sw = Math.min(cut.width - sx, b.w + 2 * p), sh = Math.min(cut.height - sy, b.h + 2 * p);
  const s = Math.min(1, max / Math.max(sw, sh));
  const c = canvas(Math.max(1, Math.round(sw * s)), Math.max(1, Math.round(sh * s)));
  c.getContext('2d').drawImage(cut, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

// Main colours from the cutout: only pixels the mask is sure about.
export function coloursFromCutout(img, mask) {
  const W = img.width, H = img.height;
  const d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  // Stay away from the edges, where background and halo creep in.
  const r = Math.max(2, Math.round(Math.min(W, H) * 0.015)), inside = p => mask[p] > 0.85;
  const idx = [];
  for (let y = r; y < H - r; y++) for (let x = r; x < W - r; x++) { const p = y * W + x; if (inside(p) && inside(p - r) && inside(p + r) && inside(p - r * W) && inside(p + r * W)) idx.push(p); }
  if (idx.length < 200) for (let p = 0; p < W * H; p++) if (mask[p] > 0.85) idx.push(p);
  const step = Math.max(1, Math.floor(idx.length / 8000));
  const pts = []; for (let i = 0; i < idx.length; i += step) { const p = idx[i] * 4; pts.push(...rgbToLab(d[p], d[p + 1], d[p + 2])); }
  return fabricColours(new Float32Array(pts));
}
// Fabric colours: folds and shadow make one colour look like many darker, greyer ones.
// Cluster mostly on hue (lightness counts less), then describe each cluster by its well-lit part.
export function fabricColours(pts) {
  const n = pts.length / 3; if (!n) return [];
  const f = new Float32Array(n * 3); for (let i = 0; i < n; i++) { f[i * 3] = pts[i * 3] * 0.45; f[i * 3 + 1] = pts[i * 3 + 1]; f[i * 3 + 2] = pts[i * 3 + 2]; }
  const assign = kmeansAssign(f, 6, 14);
  const groups = [];
  for (let c = 0; c < assign.k; c++) {
    const mem = []; for (let i = 0; i < n; i++) if (assign.lab[i] === c) mem.push(i);
    if (mem.length < n * 0.03) continue;
    const Ls = mem.map(i => pts[i * 3]).sort((a, b) => a - b), q = t => Ls[Math.min(Ls.length - 1, Math.floor(t * Ls.length))];
    // Lightness from the well-lit part; hue and colourfulness from the mid-tones, since
    // highlights wash out and shadows grey out (pale denim loses its blue in both).
    const lo = q(0.7), hi = q(0.97), mlo = q(0.3), mhi = q(0.85); let sL = 0, m = 0, sa = 0, sb = 0, k = 0;
    for (const i of mem) { const L = pts[i * 3]; if (L >= lo && L <= hi) { sL += L; m++; } if (L >= mlo && L <= mhi) { sa += pts[i * 3 + 1]; sb += pts[i * 3 + 2]; k++; } }
    if (!m || !k) continue;
    groups.push({ lab: [sL / m, sa / k, sb / k], share: mem.length / n });
  }
  // Merge shades of the same colour.
  const C = l => Math.hypot(l[1], l[2]), Hh = l => (Math.atan2(l[2], l[1]) * 180 / Math.PI + 360) % 360;
  const sameColour = (A, B) => { if (deltaE00(A, B) < 9) return true; const ca = C(A), cb = C(B); if (ca < 8 && cb < 8) return Math.abs(A[0] - B[0]) < 24;
    if (ca < 8 || cb < 8) return false; let dh = Math.abs(Hh(A) - Hh(B)); dh = Math.min(dh, 360 - dh); return dh < 16 && Math.max(ca, cb) / Math.min(ca, cb) < 1.6 && Math.abs(A[0] - B[0]) < 22; };
  groups.sort((a, b) => b.share - a.share);
  const out = [];
  for (const g of groups) { const m = out.find(o => sameColour(o.lab, g.lab)); if (m) { if (g.lab[0] > m.lab[0] && g.share > m.share * 0.5) m.lab = m.lab.map((v, i) => (v * m.share + g.lab[i] * g.share) / (m.share + g.share)); m.share += g.share; } else out.push({ ...g }); }
  out.sort((a, b) => b.share - a.share);
  const kept = out.filter(o => o.share >= 0.07).slice(0, 3), tot = kept.reduce((s, o) => s + o.share, 0) || 1;
  return kept.map(o => ({ hex: labToHex(o.lab), share: Math.round(o.share / tot * 100) / 100 }));
}
function kmeansAssign(f, k, iters) {
  const n = f.length / 3; k = Math.min(k, n);
  const cent = [], d2 = new Float32Array(n).fill(Infinity); let idx = Math.floor(n / 2);
  for (let c = 0; c < k; c++) {
    cent.push([f[idx * 3], f[idx * 3 + 1], f[idx * 3 + 2]]); let sum = 0;
    for (let i = 0; i < n; i++) { const dd = (f[i * 3] - cent[c][0]) ** 2 + (f[i * 3 + 1] - cent[c][1]) ** 2 + (f[i * 3 + 2] - cent[c][2]) ** 2; if (dd < d2[i]) d2[i] = dd; sum += d2[i]; }
    let t = sum * ((c * 0.618 + 0.37) % 1); idx = 0; for (let i = 0; i < n; i++) { t -= d2[i]; if (t <= 0) { idx = i; break; } }
  }
  const lab = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) { let best = 0, bd = Infinity; for (let c = 0; c < k; c++) { const dd = (f[i * 3] - cent[c][0]) ** 2 + (f[i * 3 + 1] - cent[c][1]) ** 2 + (f[i * 3 + 2] - cent[c][2]) ** 2; if (dd < bd) { bd = dd; best = c; } } lab[i] = best; }
    const s = cent.map(() => [0, 0, 0, 0]); for (let i = 0; i < n; i++) { const S = s[lab[i]]; S[0] += f[i * 3]; S[1] += f[i * 3 + 1]; S[2] += f[i * 3 + 2]; S[3]++; }
    s.forEach((S, c) => { if (S[3]) cent[c] = [S[0] / S[3], S[1] / S[3], S[2] / S[3]]; });
  }
  return { lab, k };
}

// Lighting correction: indoor lamps make whites grey or yellow and everything darker.
// Uses the brightest part of the background (usually a wall, sheet or door) as white.
// Returns per-channel gains, or null when nothing looks like a usable white.
export function autoGains(img, mask) {
  const W = img.width, H = img.height, d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const ys = [], step = Math.max(1, Math.floor(W * H / 60000));
  for (let p = 0; p < W * H; p += step) if (!mask || mask[p] < 0.2) ys.push([0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2], p]);
  if (ys.length < 300) return null;
  ys.sort((a, b) => b[0] - a[0]);
  const mean = list => { const r = [0, 0, 0]; for (const [, p] of list) for (let k = 0; k < 3; k++) r[k] += d[p * 4 + k]; return r.map(v => v / list.length); };
  // Item highlights: never push the piece's bright parts past near-white, or light colours (cream, ivory) turn to plain white.
  const itemHi = (() => { if (!mask) return 200; const v = []; for (let p = 0; p < W * H; p += step) if (mask[p] > 0.5) v.push(Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])); v.sort((a, b) => a - b); return v.length ? v[Math.floor(v.length * 0.95)] : 200; })();
  const finish = (ref, target, cap, maxTint) => {
    // Correct the colour cast, but barely brighten: a white reference in shade isn't lit like the piece.
    const g = ref.map(v => target / Math.max(v, 1));
    const gm = (g[0] + g[1] + g[2]) / 3; g.forEach((v, k) => g[k] = v / gm);
    // Brighten as far as the photo needs, but stop when the piece's brightest parts reach near-white.
    const lift = Math.max(1, Math.min(cap, gm, 245 / (Math.max(...g) * itemHi))); g.forEach((v, k) => g[k] = v * lift);
    const lo = Math.min(...g), hi = Math.max(...g); if (hi / lo > maxTint) return null;
    if (Math.abs(g[0] - 1) < 0.04 && Math.abs(g[1] - 1) < 0.04 && Math.abs(g[2] - 1) < 0.04) return null;
    return g;
  };
  // 1) The brightest part of the background, if it's a white or light grey (a wall, door, sheet).
  const top = ys.slice(Math.floor(ys.length * 0.005), Math.max(20, Math.floor(ys.length * 0.04)));
  const ref = mean(top), lab = rgbToLab(...ref.map(Math.round)), C = Math.hypot(lab[1], lab[2]);
  if (lab[0] >= 50 && C <= 14) { const g = finish(ref, 228, 1.4, 1.3); if (g) return g; }
  // 2) Otherwise the background as a whole, if it's close to grey: neutralise its colour cast without brightening much.
  const mid = ys.slice(Math.floor(ys.length * 0.2), Math.floor(ys.length * 0.8)), mref = mean(mid), mlab = rgbToLab(...mref.map(Math.round)), mC = Math.hypot(mlab[1], mlab[2]);
  if (mlab[0] >= 25 && mC <= 8) { const avg = (mref[0] + mref[1] + mref[2]) / 3; const g = finish(mref, Math.min(avg * 1.25, 215), 1.3, 1.2); if (g) return g; }
  // No neutral reference, but the piece looks underexposed: brighten only, no colour change.
  if (itemHi < 175) { const l = Math.min(1.3, 235 / itemHi); if (l > 1.04) return [l, l, l]; }
  return null;
}
export function applyGains(img, g) {
  const c = canvas(img.width, img.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height), p = id.data;
  for (let i = 0; i < p.length; i += 4) { p[i] = Math.min(255, p[i] * g[0]); p[i + 1] = Math.min(255, p[i + 1] * g[1]); p[i + 2] = Math.min(255, p[i + 2] * g[2]); }
  x.putImageData(id, 0, 0); return c;
}

// ImageNet classes (MobileNetV2) -> item types. Index: type.
const MAP = {
  610: 'top', 459: 'top', 638: 'top', 639: 'top', 887: 'top', 445: 'top',
  474: 'cardigan', 841: 'sweater', 911: 'sweater',
  608: 'pants', 842: 'pants', 697: 'pants',
  655: 'skirt', 689: 'skirt', 601: 'skirt', 775: 'skirt',
  578: 'dress', 399: 'dress', 614: 'dress', 400: 'dress',
  617: 'jacket', 652: 'jacket', 834: 'jacket', 465: 'jacket',
  869: 'coat', 568: 'coat', 501: 'coat', 735: 'coat',
  514: 'shoes', 502: 'shoes', 630: 'shoes', 770: 'shoes', 774: 'shoes', 806: 'shoes',
  748: 'bag', 414: 'bag', 636: 'bag', 893: 'bag', 728: 'bag',
  824: 'accessory', 552: 'accessory', 679: 'accessory', 836: 'accessory', 837: 'accessory', 457: 'accessory', 906: 'accessory',
  658: 'accessory', 452: 'accessory', 515: 'accessory', 808: 'accessory', 464: 'accessory', 531: 'accessory', 879: 'accessory',
};

// Returns [{type, p}] sorted, p = share of the clothing-related probability (shape adjusts it a little).
export async function guessType(cutout, mask) {
  clsP ||= session('mobilenetv2.onnx');
  const [o, sess] = await Promise.all([ort(), clsP]);
  const b = bbox(mask, cutout.width, cutout.height);
  const S = 224, c = canvas(S, S), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
  const s = 0.9 * S / Math.max(b.w, b.h), w = b.w * s, h = b.h * s;
  x.drawImage(cutout, b.x, b.y, b.w, b.h, (S - w) / 2, (S - h) / 2, w, h);
  const d = x.getImageData(0, 0, S, S).data;
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225], t = new Float32Array(3 * S * S);
  for (let p = 0; p < S * S; p++) for (let k = 0; k < 3; k++) t[k * S * S + p] = (d[p * 4 + k] / 255 - mean[k]) / std[k];
  const res = await sess.run({ [sess.inputNames[0]]: new o.Tensor('float32', t, [1, 3, S, S]) });
  const logits = res[sess.outputNames[0]].data;
  let mx = -Infinity; for (const v of logits) mx = Math.max(mx, v);
  let sum = 0; const pr = Array.from(logits, v => { const e = Math.exp(v - mx); sum += e; return e; });
  const by = {}; let clothing = 0;
  for (const [i, t2] of Object.entries(MAP)) { const p = pr[i] / sum; by[t2] = (by[t2] || 0) + p; clothing += p; }
  // Shape hint: tall narrow items lean to pants/dress/coat, short wide ones to shoes/bags.
  const ar = b.h / b.w;
  const shape = { pants: ar > 1.6 ? 1.4 : 1, dress: ar > 1.5 ? 1.3 : 1, coat: ar > 1.3 ? 1.2 : 1, shoes: ar < 0.9 ? 1.4 : 0.8, bag: ar < 1.2 ? 1.2 : 0.9 };
  // ImageNet's "cardigan" fires for many knit tops and sweaters; only trust it when it clearly wins.
  if (by.cardigan) { const others = Object.entries(by).filter(([t]) => t !== 'cardigan').reduce((s2, [, p]) => s2 + p, 0); if (by.cardigan < 0.55 * (by.cardigan + others) || by.cardigan < 0.35) { by.sweater = (by.sweater || 0) + by.cardigan * 0.6; by.top = (by.top || 0) + by.cardigan * 0.4; delete by.cardigan; } }
  const list = Object.entries(by).map(([type, p]) => ({ type, p: p * (shape[type] || 1) }));
  const tot = list.reduce((s2, l) => s2 + l.p, 0) || 1;
  list.forEach(l => l.p /= tot);
  list.sort((a, b2) => b2.p - a.p);
  return { list, confident: clothing > 0.15 && list[0]?.p > 0.45 };
}

// ---------- Palette swatch extraction (no model: region growing on flat colour areas, then grouping) ----------
export function extractSwatches(img) {
  const S = Math.min(1, 1400 / Math.max(img.width, img.height));
  const W = Math.round(img.width * S), H = Math.round(img.height * S);
  const c = canvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, W, H);
  const data = x.getImageData(0, 0, W, H).data;
  let groups = findSwatchGroups(data, W, H);
  // Round or textured swatches (circles, fabric photos) don't show up as flat squares; look for them as shapes on the card instead.
  const discs = findDiscGroups(data, W, H);
  const count = gs => gs.reduce((n, g) => n + g.swatches.length, 0);
  if (count(discs) > count(groups)) groups = discs;
  // Return boxes in 0..1 image coordinates so the UI can outline them on the original.
  groups.forEach(g => g.swatches.forEach(s => { s.box = [s.x0 / W, s.y0 / H, (s.x1 - s.x0 + 1) / W, (s.y1 - s.y0 + 1) / H]; }));
  return groups;
}

export function findSwatchGroups(d, W, H) {
  const N = W * H, lab = new Float32Array(N * 3);
  for (let p = 0; p < N; p++) lab.set(rgbToLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]), p * 3);
  const lbl = new Int32Array(N).fill(-1), q = new Int32Array(N), regions = [];
  for (let s0 = 0; s0 < N; s0++) {
    if (lbl[s0] >= 0) continue;
    const id = regions.length; let qh = 0, qt = 0; q[qt++] = s0; lbl[s0] = id;
    let sL = 0, sa = 0, sb = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, border = 0;
    while (qh < qt) {
      const p = q[qh++], px = p % W, py = (p / W) | 0;
      sL += lab[p * 3]; sa += lab[p * 3 + 1]; sb += lab[p * 3 + 2]; n++;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      if (px === 0 || py === 0 || px === W - 1 || py === H - 1) border++;
      const mL = sL / n, ma = sa / n, mb = sb / n;
      for (let k = 0; k < 4; k++) {
        let nb;
        if (k === 0) { if (px === 0) continue; nb = p - 1; } else if (k === 1) { if (px === W - 1) continue; nb = p + 1; }
        else if (k === 2) { if (py === 0) continue; nb = p - W; } else { if (py === H - 1) continue; nb = p + W; }
        if (lbl[nb] >= 0) continue;
        const dl = lab[nb * 3] - mL, da = lab[nb * 3 + 1] - ma, db = lab[nb * 3 + 2] - mb;
        const dn = Math.abs(lab[nb * 3] - lab[p * 3]) + Math.abs(lab[nb * 3 + 1] - lab[p * 3 + 1]) + Math.abs(lab[nb * 3 + 2] - lab[p * 3 + 2]);
        if (dl * dl + da * da + db * db < 64 && dn < 7) { lbl[nb] = id; q[qt++] = nb; }
      }
    }
    regions.push({ n, lab: [sL / n, sa / n, sb / n], x0, y0, x1, y1, border });
  }
  const minA = Math.max(60, N * 0.0006), maxA = N * 0.02;
  const sw = regions.filter(r => {
    const bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1, ar = bw / bh;
    return r.n >= minA && r.n <= maxA && r.border === 0 && ar > 0.4 && ar < 2.5 && r.n / (bw * bh) > 0.86;
  });
  // Group swatches that sit next to each other in a grid and are about the same size.
  const par = sw.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  for (let i = 0; i < sw.length; i++) for (let j = i + 1; j < sw.length; j++) {
    const a = sw[i], b = sw[j];
    const aw = a.x1 - a.x0, ah = a.y1 - a.y0, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    if (Math.max(aw * ah, bw * bh) / Math.max(1, Math.min(aw * ah, bw * bh)) > 2.2) continue;
    const gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
    const ovY = -gy / Math.min(ah, bh), ovX = -gx / Math.min(aw, bw);
    const m = Math.min(aw, ah, bw, bh);
    if ((ovY > 0.5 && gx < 0.6 * m) || (ovX > 0.5 && gy < 0.45 * m)) par[find(i)] = find(j);
  }
  const map = new Map();
  sw.forEach((r, i) => { const k = find(i); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
  const all = [...map.values()];
  const singles = all.filter(g => g.length === 1).map(g => g[0]);
  const stats = (x0, y0, x1, y1) => {
    let n = 0; const m = [0, 0, 0], q2 = [0, 0, 0];
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
      const p = (y * W + x) * 3; for (let k = 0; k < 3; k++) { m[k] += lab[p + k]; q2[k] += lab[p + k] ** 2; } n++;
    }
    if (!n) return null;
    const mean = m.map(v => v / n), sd = q2.map((v, k) => Math.sqrt(Math.max(0, v / n - mean[k] ** 2)));
    return { mean, sd };
  };
  const de = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Fill gaps and extend rows: a swatch that matches the card background (e.g. cream on cream)
  // or sits a little further along the row is picked up by checking the next slots in the row's rhythm.
  const groups0 = all.filter(g => g.length >= 2);
  for (const g of groups0) {
    const rows = [];
    for (const r of g.sort((a, b) => a.y0 - b.y0)) {
      const row = rows.find(rw => Math.abs(rw[0].y0 - r.y0) < (r.y1 - r.y0) * 0.5);
      row ? row.push(r) : rows.push([r]);
    }
    for (const row of rows) {
      if (row.length < 2) continue;
      row.sort((a, b) => a.x0 - b.x0);
      const dxs = row.slice(1).map((r, i) => r.x0 - row[i].x0).sort((a, b) => a - b);
      const pitch = dxs[dxs.length >> 1];
      const w = Math.round(row.reduce((s, r) => s + r.x1 - r.x0, 0) / row.length);
      const y0 = Math.round(row.reduce((s, r) => s + r.y0, 0) / row.length), y1 = Math.round(row.reduce((s, r) => s + r.y1, 0) / row.length);
      const gutterBg = (xa, xb) => stats(Math.round((xa + xb) / 2) - 1, y0 + Math.round((y1 - y0) * 0.2), Math.round((xa + xb) / 2) + 1, y1 - Math.round((y1 - y0) * 0.2));
      const g2 = pitch - w;
      const taken = groups0.filter(o => o !== g).flat();
      const trySlot = sx => {
        if (sx < 2 || sx + w >= W - 2) return 'stop';
        if (taken.some(t => t.x0 < sx + w && t.x1 > sx && t.y0 < y1 && t.y1 > y0)) return 'stop';
        const hit = singles.find(sg => !sg.used && Math.abs(sg.x0 - sx) < pitch * 0.35 && Math.abs(sg.y0 - y0) < (y1 - y0) * 0.4);
        if (hit) { hit.used = true; return hit; }
        const ix = Math.round(w * 0.2), iy = Math.round((y1 - y0) * 0.2);
        const st = stats(sx + ix, y0 + iy, sx + w - ix, y1 - iy);
        const lx = Math.round(sx - g2 / 2), rx = Math.round(sx + w + g2 / 2);
        const bl = stats(lx - 1, y0 + iy, lx + 1, y1 - iy), br = stats(rx - 1, y0 + iy, rx + 1, y1 - iy);
        if (!st || !bl || !br || st.sd[0] > 4) return null;
        if (de(st.mean, bl.mean) < 2.5 || de(st.mean, br.mean) < 2.5) return null;
        const vg = Math.max(3, Math.round(g2 / 2)), ba = stats(sx + ix, y0 - vg - 1, sx + w - ix, y0 - vg + 1), bb = stats(sx + ix, y1 + vg - 1, sx + w - ix, y1 + vg + 1);
        if (ba && bb && de(st.mean, ba.mean) < 2.5 && de(st.mean, bb.mean) < 2.5) return null;
        return { n: 0, lab: st.mean, x0: sx, y0, x1: sx + w, y1, border: 0, filled: true };
      };
      const added = [];
      for (let i = 1; i < row.length; i++) {           // inner gaps
        const gap = row[i].x0 - row[i - 1].x0;
        for (let k = 1; gap > pitch * (k + 0.5); k++) { const s2 = trySlot(row[i - 1].x0 + Math.round(pitch * k)); if (s2 && s2 !== 'stop') added.push(s2); }
      }
      for (const dir of [1, -1]) {                      // extend both ends
        let edge = dir > 0 ? row[row.length - 1] : row[0], misses = 0;
        for (let k = 1; k <= 4 && misses < 2; k++) {
          const s2 = trySlot(edge.x0 + dir * Math.round(pitch * k));
          if (s2 === 'stop') break;
          if (s2) { added.push(s2); edge = s2; k = 0; misses = 0; } else misses++;
        }
      }
      g.push(...added);
    }
  }
  const groups = groups0.map(g => {
    const rowH = Math.min(...g.map(r => r.y1 - r.y0)) * 0.5;
    g.sort((a, b) => Math.abs(a.y0 - b.y0) > rowH ? a.y0 - b.y0 : a.x0 - b.x0);
    const y = Math.min(...g.map(r => r.y0)), x = Math.min(...g.map(r => r.x0));
    return { y, x, swatches: g };
  });
  groups.sort((a, b) => Math.abs(a.y - b.y) > H * 0.02 ? a.y - b.y : a.x - b.x);
  return groups;
}

// Swatches as shapes sitting on a plain card: find the card colours, take everything else as shapes,
// keep the round or square ones of swatch size, and group them by which card (panel) they sit on.
export function findDiscGroups(d, W, H) {
  const N = W * H, lab = new Float32Array(N * 3);
  for (let p = 0; p < N; p++) lab.set(rgbToLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]), p * 3);
  // 1. Card colours = colours covering a big share of the page.
  const bins = new Map(), key = p => `${Math.round(lab[p * 3] / 4)},${Math.round(lab[p * 3 + 1] / 4)},${Math.round(lab[p * 3 + 2] / 4)}`;
  for (let p = 0; p < N; p += 2) { const k = key(p); bins.set(k, (bins.get(k) || 0) + 2); }
  const bg = [...bins].filter(([, n]) => n > N * 0.012).map(([k]) => k.split(',').map(v => +v * 4));
  if (!bg.length) return [];
  const isBg = new Uint8Array(N);
  for (let p = 0; p < N; p++) { const L = lab[p * 3], A = lab[p * 3 + 1], B = lab[p * 3 + 2]; for (const c of bg) if ((L - c[0]) ** 2 + (A - c[1]) ** 2 + (B - c[2]) ** 2 < 49) { isBg[p] = 1; break; } }
  // 2. Label connected areas: card areas (panels) and shapes.
  const lbl = new Int32Array(N).fill(-1), q = new Int32Array(N), comps = [];
  for (let s0 = 0; s0 < N; s0++) {
    if (lbl[s0] >= 0) continue;
    const id = comps.length, b = isBg[s0]; let qh = 0, qt = 0; q[qt++] = s0; lbl[s0] = id;
    let n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (qh < qt) {
      const p = q[qh++], px = p % W, py = (p / W) | 0; n++;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (b && dx && dy)) continue;
        const nx = px + dx, ny = py + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nb = ny * W + nx; if (lbl[nb] >= 0 || isBg[nb] !== b) continue; lbl[nb] = id; q[qt++] = nb;
      }
    }
    comps.push({ id, bg: b, n, x0, y0, x1, y1 });
  }
  // 3. Swatch-like shapes.
  const minS = Math.max(18, Math.min(W, H) * 0.02), maxS = Math.max(W, H) * 0.14, sw = [];
  for (const c of comps) {
    if (c.bg) continue;
    const w = c.x1 - c.x0 + 1, h = c.y1 - c.y0 + 1, ar = w / h, fill = c.n / (w * h);
    if (w < minS || h < minS || w > maxS || h > maxS) continue;
    const round = ar > 0.75 && ar < 1.33 && fill > 0.68 && fill < 0.9, rect = ar > 0.45 && ar < 2.2 && fill >= 0.9;
    if (!round && !rect) continue;
    // Colour: median of the middle, inside this shape only (textures and highlights average out).
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, rx = w * 0.3, ry = h * 0.3, Ls = [], As = [], Bs = [];
    for (let y = Math.round(cy - ry); y <= cy + ry; y++) for (let x = Math.round(cx - rx); x <= cx + rx; x++) { const p = y * W + x; if (lbl[p] !== c.id) continue; Ls.push(lab[p * 3]); As.push(lab[p * 3 + 1]); Bs.push(lab[p * 3 + 2]); }
    if (Ls.length < 20) continue;
    const med = a => a.sort((m, n) => m - n)[a.length >> 1];
    // Which card is around it: most common card area just outside the shape.
    const votes = new Map(), m = Math.max(3, Math.round(Math.min(w, h) * 0.12));
    for (const [x, y] of [[c.x0 - m, cy], [c.x1 + m, cy], [cx, c.y0 - m], [cx, c.y1 + m], [c.x0 - m, c.y0 - m], [c.x1 + m, c.y1 + m], [c.x0 - m, c.y1 + m], [c.x1 + m, c.y0 - m]]) {
      const X = Math.round(x), Y = Math.round(y); if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const l = lbl[Y * W + X]; if (comps[l].bg) votes.set(l, (votes.get(l) || 0) + 1);
    }
    const panel = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
    sw.push({ n: c.n, lab: [med(Ls), med(As), med(Bs)], x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, border: 0, panel, size: Math.sqrt(w * h) });
  }
  // 4. Group by layout: swatches in a row with a normal gap, and rows stacked at the usual spacing.
  // A wider gap than usual (a panel edge) splits groups, and so does a clear change of size.
  const ovY = (a, b) => (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)) / Math.min(a.y1 - a.y0, b.y1 - b.y0);
  const ovX = (a, b) => (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) / Math.min(a.x1 - a.x0, b.x1 - b.x0);
  const same = (a, b) => Math.max(a.size, b.size) / Math.min(a.size, b.size) < 1.35;
  const right = sw.map(a => { let best = null; for (const b of sw) if (b !== a && same(a, b) && ovY(a, b) > 0.5 && b.x0 > a.x0) { const g = b.x0 - a.x1; if (!best || g < best.g) best = { b, g }; } return best; });
  const below = sw.map(a => { let best = null; for (const b of sw) if (b !== a && same(a, b) && ovX(a, b) > 0.4 && b.y0 > a.y0) { const g = b.y0 - a.y1; if (!best || g < best.g) best = { b, g }; } return best; });
  const medOf = v => { v = v.filter(x => x != null).sort((m, n) => m - n); return v.length ? v[v.length >> 1] : null; };
  const par = sw.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i])), idx = new Map(sw.map((s, i) => [s, i]));
  sw.forEach((a, i) => {
    const r = right[i], dn = below[i];
    // gaps compared with this swatch's own size, so small and big grids are judged alike
    if (r) { const hs = sw.filter(s => same(s, a)).map((s, k) => right[idx.get(s)]?.g); const m = medOf(hs) ?? a.size * 0.2; if (r.g <= Math.max(m * 1.7, m + a.size * 0.12)) par[find(i)] = find(idx.get(r.b)); }
    if (dn) { const vs = sw.filter(s => same(s, a)).map(s => below[idx.get(s)]?.g); const m = medOf(vs) ?? a.size * 0.6; if (dn.g <= Math.max(m * 1.5, m + a.size * 0.15)) par[find(i)] = find(idx.get(dn.b)); }
  });
  const byG = new Map(); sw.forEach((s, i) => { const k = find(i); if (!byG.has(k)) byG.set(k, []); byG.get(k).push(s); });
  const groups = [];
  for (const items of byG.values()) {
    if (items.length < 2) continue;
    const spread = Math.max(...items.map(a => Math.max(...items.map(b => Math.hypot(a.lab[0] - b.lab[0], a.lab[1] - b.lab[1], a.lab[2] - b.lab[2])))));
    if (spread < 8) continue; // icons, not a palette
    const rowH = Math.min(...items.map(r => r.y1 - r.y0)) * 0.5;
    items.sort((a, b) => Math.abs(a.y0 - b.y0) > rowH ? a.y0 - b.y0 : a.x0 - b.x0);
    groups.push({ y: Math.min(...items.map(r => r.y0)), x: Math.min(...items.map(r => r.x0)), swatches: items });
  }
  groups.sort((a, b) => Math.abs(a.y - b.y) > H * 0.02 ? a.y - b.y : a.x - b.x);
  return groups;
}

// Average colour in a small disc (for tap-sampling skin/hair/eyes or a swatch).
export function sampleAt(img, fx, fy, rFrac = 0.012) {
  const x = img.getContext('2d', { willReadFrequently: true });
  const r = Math.max(2, Math.round(Math.max(img.width, img.height) * rFrac));
  const cx = Math.round(fx * img.width), cy = Math.round(fy * img.height);
  const sx = Math.max(0, cx - r), sy = Math.max(0, cy - r), w = Math.min(img.width - sx, 2 * r + 1), h = Math.min(img.height - sy, 2 * r + 1);
  const d = x.getImageData(sx, sy, w, h).data;
  // Median in Lab per channel resists stray highlights.
  const L = [], A = [], B = [];
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    if ((sx + xx - cx) ** 2 + (sy + yy - cy) ** 2 > r * r) continue;
    const p = (yy * w + xx) * 4, l = rgbToLab(d[p], d[p + 1], d[p + 2]); L.push(l[0]); A.push(l[1]); B.push(l[2]);
  }
  const med = a => a.sort((m, n) => m - n)[a.length >> 1] ?? 0;
  return [med(L), med(A), med(B)];
}

// Render a PDF's pages to canvases (pdf.js, bundled; no fonts or network needed for colours).
export async function pdfPages(file) {
  const pdfjs = await import('./pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const pg = await doc.getPage(i), vp0 = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: 1200 / Math.max(vp0.width, vp0.height) });
    const c = canvas(Math.round(vp.width), Math.round(vp.height));
    const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: cx, viewport: vp }).promise;
    pages.push(c);
  }
  return pages;
}

export const toBlob = (c, type = 'image/webp', q = 0.85) => new Promise(r => c.toBlob(r, type, q));

// Trim plain borders (e.g. black bars and status bar around a phone screenshot).
export function trimBorders(img) {
  const W = img.width, H = img.height, d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const bc = [d[0], d[1], d[2]], off = p => Math.abs(d[p] - bc[0]) + Math.abs(d[p + 1] - bc[1]) + Math.abs(d[p + 2] - bc[2]) > 40;
  const rowBusy = y => { let n = 0; for (let x = 0; x < W; x += 2) if (off((y * W + x) * 4)) n++; return n / (W / 2) > 0.3; };
  const colBusy = (x, y0, y1) => { let n = 0; for (let y = y0; y < y1; y += 2) if (off((y * W + x) * 4)) n++; return n / ((y1 - y0) / 2) > 0.3; };
  let y0 = 0, y1 = H - 1; while (y0 < H - 1 && !rowBusy(y0)) y0++; while (y1 > y0 && !rowBusy(y1)) y1--;
  let x0 = 0, x1 = W - 1; while (x0 < W - 1 && !colBusy(x0, y0, y1)) x0++; while (x1 > x0 && !colBusy(x1, y0, y1)) x1--;
  if (x1 - x0 < W * 0.2 || y1 - y0 < H * 0.1 || (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1)) return img;
  const c = canvas(x1 - x0 + 1, y1 - y0 + 1); c.getContext('2d').drawImage(img, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

// ---------- Body + face landmarks (MediaPipe Pose, bundled: pose.js + model files) ----------
// 33 points: nose, eyes, ears, mouth, shoulders, elbows, wrists, hips, knees, ankles, feet,
// plus a mask that separates you from the background. Runs on the phone.
let poseP = null, poseBusy = Promise.resolve();
function poseModel() {
  poseP ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = base + 'pose.js';
    s.onload = async () => {
      try {
        const p = new window.Pose({ locateFile: f => base + f });
        p.setOptions({ modelComplexity: 1, enableSegmentation: true, smoothLandmarks: false, smoothSegmentation: false, selfieMode: false, minDetectionConfidence: 0.4 });
        await p.initialize(); res(p);
      } catch (e) { rej(e); }
    };
    s.onerror = () => rej(new Error('pose model files missing'));
    document.head.append(s);
  });
  return poseP;
}
// Returns { lm: [{x,y,v}] in 0..1, mask: Float32Array (W*H) } for the given canvas.
export function detectPose(img) {
  const run = async () => {
    const p = await poseModel();
    const r = await new Promise((res, rej) => { p.onResults(res); p.send({ image: img }).catch(rej); });
    if (!r.poseLandmarks) return { lm: null, mask: null };
    const W = img.width, H = img.height, mc = canvas(W, H), mx = mc.getContext('2d', { willReadFrequently: true });
    let mask = null;
    if (r.segmentationMask) {
      mx.drawImage(r.segmentationMask, 0, 0, W, H);
      const d = mx.getImageData(0, 0, W, H).data; mask = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) mask[i] = Math.max(d[i * 4], d[i * 4 + 3] === 255 ? 0 : d[i * 4 + 3]) / 255;
    }
    return { lm: r.poseLandmarks.map(l => ({ x: l.x, y: l.y, v: l.visibility ?? 1 })), mask };
  };
  const job = poseBusy.then(run, run); poseBusy = job.catch(() => {}); return job;
}

// Colour adjustments: per-channel gains (brightness, warmth, tint) and saturation around each pixel's grey.
export function itemHighlight(img, mask) {
  const W = img.width, H = img.height, d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, step = Math.max(1, Math.floor(W * H / 60000)), v = [];
  for (let p = 0; p < W * H; p += step) if (!mask || mask[p] > 0.5) v.push(Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]));
  v.sort((a, b) => a - b); return v.length ? v[Math.floor(v.length * 0.95)] : 200;
}
export function applyAdjust(img, g, sat = 1) {
  const c = canvas(img.width, img.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height), p = id.data;
  for (let i = 0; i < p.length; i += 4) {
    let r = p[i] * g[0], gg = p[i + 1] * g[1], b = p[i + 2] * g[2];
    if (sat !== 1) { const y = 0.3 * r + 0.59 * gg + 0.11 * b; r = y + (r - y) * sat; gg = y + (gg - y) * sat; b = y + (b - y) * sat; }
    p[i] = r < 0 ? 0 : r > 255 ? 255 : r; p[i + 1] = gg < 0 ? 0 : gg > 255 ? 255 : gg; p[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  x.putImageData(id, 0, 0); return c;
}
