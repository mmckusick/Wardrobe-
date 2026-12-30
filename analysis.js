// Photo analysis: uses the body landmarks + person mask from MediaPipe Pose, then plain colour math.
// What it finds: the colour right under your face, the neckline depth, and where hems and
// waistlines fall relative to your shoulders, hips, knees and ankles.
import { rgbToLab, labToHex, hexToLab, mainColours, scoreColour, colourName } from './color.js';

const P = { nose: 0, mouthL: 9, mouthR: 10, shL: 11, shR: 12, hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankL: 27, ankR: 28, heelL: 29, heelR: 30 };
const de = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// Shadow-tolerant distance: lightness counts half, since dim light and folds change lightness more than colour.
const deW = (a, b) => Math.hypot(0.5 * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
// Could this colour be skin? (Rules out a black or white turtleneck read as "skin" at the neck.)
const skinLike = l => { if (!l) return false; const [L, A, B] = l, h = Math.atan2(B, A) * 180 / Math.PI; return L > 20 && L < 93 && A > 1 && B > 4 && A < 40 && B < 45 && h > 15 && h < 85; };
// Skin reference: neck, then cheeks, then your saved sample, keeping the first that looks like skin.
function skinRef(lm, W, H, labAt, person, stored) {
  const pt = i => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const sw = Math.hypot(pt(11).x - pt(12).x, pt(11).y - pt(12).y), r = Math.max(2, Math.round(sw * 0.035));
  const patch = (cx, cy) => { const s = []; for (let y = Math.round(cy) - r; y <= cy + r; y++) for (let x = Math.round(cx) - r; x <= cx + r; x++) if (x >= 0 && y >= 0 && x < W && y < H && person(x, y)) s.push(labAt(x, y)); if (!s.length) return null; s.sort((a, b) => a[0] - b[0]); return s[s.length >> 1]; };
  const c = [], mo = [pt(9), pt(10)], sh = [pt(11), pt(12)];
  if ((mo[0].ok || mo[1].ok) && sh[0].ok && sh[1].ok) { const my = (mo[0].y + mo[1].y) / 2, sy = (sh[0].y + sh[1].y) / 2; c.push(patch((sh[0].x + sh[1].x) / 2, my + (sy - my) * 0.45)); }
  for (const [eye, m] of [[2, 9], [5, 10]]) { const e = pt(eye), q = pt(m); if (e.ok && q.ok) c.push(patch(e.x + (q.x - e.x) * 0.15, e.y + (q.y - e.y) * 0.55)); }
  const ok = c.filter(skinLike);
  if (ok.length) { const s = ok[0]; return stored && skinLike(stored) && de(s, stored) > 35 ? stored : s; }
  return skinLike(stored) ? stored : null;
}

export function analyse(img, pose, { skinHex, hairHex, prof, contrast }) {
  const W = img.width, H = img.height, lm = pose.lm, mask = pose.mask;
  if (!lm) return { error: "Couldn't find a person in this photo." };
  const pt = i => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const mid = (a, b) => { const A = pt(a), B = pt(b); return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, ok: A.ok && B.ok, one: A.ok || B.ok, A, B }; };
  const sh = mid(P.shL, P.shR);
  if (!sh.ok) return { error: "Couldn't find both shoulders. Try a photo with your shoulders in view." };
  const sw = Math.hypot(sh.A.x - sh.B.x, sh.A.y - sh.B.y);
  const est = [];
  let hip = mid(P.hipL, P.hipR); if (!hip.ok) { hip = { x: sh.x, y: sh.y + 1.25 * sw }; est.push('hips'); }
  const torso = hip.y - sh.y;
  let knee = mid(P.kneeL, P.kneeR); if (!knee.ok) { knee = { x: hip.x, y: hip.y + 1.05 * torso }; est.push('knees'); }
  let ank = mid(P.ankL, P.ankR); if (!ank.ok) { ank = { x: knee.x, y: knee.y + 1.0 * (knee.y - hip.y) }; est.push('ankles'); }
  const data = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const labAt = (x, y) => { const p = (y * W + x) * 4; return rgbToLab(data[p], data[p + 1], data[p + 2]); };
  const person = (x, y) => !mask || mask[y * W + x] > 0.5;

  // Skin reference from this photo: the neck, between mouth and shoulders (lighting matches the photo).
  const mouth = mid(P.mouthL, P.mouthR);
  const stored = skinHex ? hexToLab(skinHex) : null;
  const skin = skinRef(lm, W, H, labAt, person, stored);
  const hair = hairHex ? hexToLab(hairHex) : null;
  const isSkin = l => skin && de(l, skin) < 18;
  const isHair = l => hair && de(l, hair) < 12;

  // 1) Colour right under your face: the area from just above the shoulder line to upper chest.
  const fz = { x0: Math.round(sh.x - 0.42 * sw), x1: Math.round(sh.x + 0.42 * sw), y0: Math.round(sh.y - 0.12 * sw), y1: Math.round(sh.y + 0.42 * sw) };
  const pts = [];
  const step = Math.max(1, Math.round(sw / 80));
  for (let y = Math.max(0, fz.y0); y < Math.min(H, fz.y1); y += step) for (let x = Math.max(0, fz.x0); x < Math.min(W, fz.x1); x += step) {
    if (!person(x, y)) continue; const l = labAt(x, y); if (isSkin(l) || isHair(l)) continue; pts.push(...l);
  }
  let face = null;
  if (pts.length / 3 > 30) {
    const cs = mainColours(new Float32Array(pts));
    if (cs[0]) { face = { hex: cs[0].hex, share: cs[0].share }; if (prof) Object.assign(face, scoreColour(cs[0].hex, prof, contrast)); else face.name = colourName(hexToLab(cs[0].hex)); }
  }

  // 2) Vertical profile down the middle of the body.
  const yTop = Math.max(0, Math.round(sh.y - 0.35 * sw)), yBot = Math.min(H - 1, Math.round(ank.y + 0.05 * sw));
  const half = Math.max(2, Math.round(0.12 * sw)), rows = [];
  for (let y = yTop; y <= yBot; y++) {
    const cx = Math.round(sh.x + (hip.x - sh.x) * Math.min(1, Math.max(0, (y - sh.y) / torso)));
    let L = 0, A = 0, B = 0, n = 0, sk = 0;
    for (let x = cx - half; x <= cx + half; x += 1) { if (x < 0 || x >= W || !person(x, y)) continue; const l = labAt(x, y); L += l[0]; A += l[1]; B += l[2]; n++; if (isSkin(l)) sk++; }
    rows.push(n > half * 0.6 ? { y, lab: [L / n, A / n, B / n], skin: sk / n > 0.5 } : { y, lab: null, skin: false });
  }
  // Find colour changes: compare the 8 rows above with the 8 rows below each row.
  const K = Math.max(4, Math.round(sw * 0.05)), cand = [];
  const avg = (a, b) => { let s = [0, 0, 0], n = 0, sk = 0; for (let i = a; i < b; i++) { const r = rows[i]; if (r?.lab) { s[0] += r.lab[0]; s[1] += r.lab[1]; s[2] += r.lab[2]; n++; sk += r.skin; } } return n ? { lab: s.map(v => v / n), skin: sk / n > 0.5 } : null; };
  for (let i = K; i < rows.length - K; i++) {
    const a = avg(i - K, i), b = avg(i, i + K); if (!a || !b) continue;
    const d = de(a.lab, b.lab);
    if (d > 13 || a.skin !== b.skin) cand.push({ i, y: rows[i].y, d: d + (a.skin !== b.skin ? 20 : 0), from: a.skin ? 'skin' : 'cloth', to: b.skin ? 'skin' : 'cloth' });
  }
  const edges = []; // keep local maxima, at least 0.1 shoulder-widths apart
  for (const c of cand.sort((a, b) => b.d - a.d)) if (!edges.some(e => Math.abs(e.y - c.y) < 0.1 * sw)) edges.push(c);
  edges.sort((a, b) => a.y - b.y);

  const where = y => {
    const t = (y - sh.y) / torso;
    if (t < 0.42) return 'under the bust';
    if (t < 0.8) return 'at your natural waist';
    if (t < 0.97) return 'at your high hip';
    if (t < 1.15) return 'at your hip';
    const u = (y - hip.y) / (knee.y - hip.y);
    if (u < 0.35) return 'at your upper thigh';
    if (u < 0.7) return 'at mid-thigh';
    if (u < 0.92) return 'just above the knee';
    if (u < 1.1) return 'at the knee';
    const v = (y - knee.y) / (ank.y - knee.y);
    if (v < 0.3) return 'just below the knee';
    if (v < 0.6) return 'at mid-calf';
    if (v < 0.9) return 'at the lower calf';
    return 'at the ankle';
  };
  const lines = [];
  // Neckline: first skin -> clothing change near the shoulder line.
  const neck = edges.find(e => e.from === 'skin' && e.to === 'cloth' && e.y < sh.y + 0.9 * sw);
  let neckline = null;
  if (neck) {
    const dpt = (neck.y - sh.y) / sw;
    neckline = dpt < 0.08 ? 'high' : dpt < 0.32 ? 'medium' : 'low';
    lines.push({ y: neck.y, kind: 'neck', label: `Neckline: ${neckline}` });
  } else if (rows.slice(0, Math.round(0.4 * sw)).every(r => !r.skin)) { neckline = 'high'; }
  // Hems / waistlines: changes below the chest.
  const lower = edges.filter(e => e.y > sh.y + 0.45 * sw && e.y < ank.y - 0.05 * sw && e !== neck);
  let topHem = null;
  for (const e of lower) {
    const pos = where(e.y);
    let label;
    if (e.from === 'cloth' && e.to === 'skin') label = `Hem ${pos}`;
    else if (e.from === 'skin' && e.to === 'cloth') label = `Shoes or socks start ${pos}`;
    else label = `Colour change ${pos}`;
    if (!topHem && e.from === 'cloth' && e.y < knee.y) { topHem = e; label = `Top ends ${pos}`; }
    lines.push({ y: e.y, kind: e.to === 'skin' ? 'hem' : 'waist', label });
  }
  const full = ank.y - sh.y;
  const split = topHem && !est.includes('ankles') ? Math.round((topHem.y - sh.y) / full * 100) / 100 : null;
  const notes = [];
  if (split != null) notes.push(split < 0.42 ? `Top takes about ${Math.round(split * 100)}% of your shoulder-to-ankle length: close to a 1/3 – 2/3 split` : split < 0.56 ? `Top and bottom split near the middle (${Math.round(split * 100)}%)` : `Longer top: ${Math.round(split * 100)}% of your shoulder-to-ankle length`);
  if (est.length) notes.push(`Couldn't see your ${est.length > 1 ? est.slice(0, -1).join(', ') + ' and ' + est.at(-1) : est[0]}, so those positions are estimated`);
  if (!mouth.one) notes.push("Your face is hidden (mirror selfie?), so the face colour check uses the area under your chin");
  return {
    v: 2, W, H, face, neckline, split, notes, est, w: bodyWidths(lm, mask, W, H), lm: lm.map(l => [Math.round(l.x * 1000) / 1000, Math.round(l.y * 1000) / 1000, Math.round(l.v * 100) / 100]),
    lines: lines.map(l => ({ ...l, fy: l.y / H })),
    zone: [fz.x0 / W, fz.y0 / H, (fz.x1 - fz.x0) / W, (fz.y1 - fz.y0) / H],
    marks: { sh: [sh.x / W, sh.y / H], hip: [hip.x / W, hip.y / H], knee: [knee.x / W, knee.y / H], ank: [ank.x / W, ank.y / H] },
    waistLine: lower.find(e => where(e.y).match(/waist|hip/)) ? where(lower.find(e => where(e.y).match(/waist|hip/)).y) : null,
    hemLine: [...lower].reverse().find(e => e.from === 'cloth') ? where([...lower].reverse().find(e => e.from === 'cloth').y) : null,
  };
}

// ---------- Finding pieces on you (for "start an outfit from a photo") ----------
// Uses the same body points + person mask. Returns regions for top, bottom (or a dress) and shoes,
// each with its main colours and a mask, so they can be matched to your closet or cut out as new items.
export function findPieces(img, pose, { skinHex, hairHex } = {}) {
  const W = img.width, H = img.height, lm = pose.lm, M = pose.mask;
  if (!lm) return { error: "Couldn't find a person in this photo." };
  const pt = i => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const shL = pt(11), shR = pt(12); if (!shL.ok || !shR.ok) return { error: "Couldn't find both shoulders." };
  const sh = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2 }, sw = Math.hypot(shL.x - shR.x, shL.y - shR.y);
  const hp = [pt(23), pt(24)], hip = hp[0].ok && hp[1].ok ? { x: (hp[0].x + hp[1].x) / 2, y: (hp[0].y + hp[1].y) / 2 } : { x: sh.x, y: sh.y + 1.25 * sw };
  const ak = [pt(27), pt(28)], ankOK = ak[0].ok && ak[1].ok;
  const ank = ankOK ? { x: (ak[0].x + ak[1].x) / 2, y: (ak[0].y + ak[1].y) / 2 } : { x: hip.x, y: Math.min(H - 1, hip.y + 2.1 * (hip.y - sh.y)) };
  const data = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const lab = new Float32Array(W * H * 3);
  for (let p = 0; p < W * H; p++) lab.set(rgbToLab(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]), p * 3);
  const L = p => [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]];
  // skin from the neck if visible, else the saved sample
  const skin = skinRef(lm, W, H, (x, y) => L(y * W + x), (x, y) => !M || M[y * W + x] > 0.5, skinHex ? hexToLab(skinHex) : null);
  // hair: your saved sample, plus a reading from beside your ears in this photo
  const hairs = hairHex ? [hexToLab(hairHex)] : [];
  for (const e of [pt(7), pt(8)]) {
    if (!e.ok) continue;
    for (const dx of [-0.3, 0.3]) { const x = Math.round(e.x + dx * sw), y = Math.round(e.y + 0.15 * sw); if (x < 0 || y < 0 || x >= W || y >= H) continue; const q = y * W + x; if (M && M[q] < 0.5) continue; const l = L(q); if (skin && de(l, skin) < 18) continue; hairs.push(l); }
  }
  const hair = hairs.length ? hairs : null;
  const isHair = l => hair && hair.some(h => de(l, h) < 11);
  const cloth = p => (!M || M[p] > 0.5) && !(skin && deW(L(p), skin) < 13) && !isHair(L(p));
  // vertical colour profile down the body centre to find the top/bottom boundary
  const rowCol = y => { const cx = Math.round(sh.x + (hip.x - sh.x) * Math.min(1, Math.max(0, (y - sh.y) / (hip.y - sh.y)))); const s = [0, 0, 0]; let n = 0; for (let x = cx - Math.round(0.12 * sw); x <= cx + Math.round(0.12 * sw); x++) { if (x < 0 || x >= W) continue; const p = y * W + x; if (!cloth(p)) continue; const l = L(p); s[0] += l[0]; s[1] += l[1]; s[2] += l[2]; n++; } return n > 3 ? s.map(v => v / n) : null; };
  const y0 = Math.round(sh.y + 0.45 * sw), y1 = Math.round(Math.min(ank.y, hip.y + 1.2 * (hip.y - sh.y))), K = Math.max(4, Math.round(sw * 0.06));
  let split = null, best = 0;
  for (let y = y0 + K; y < y1 - K; y += 2) {
    const a = [], b = [];
    for (let k = 1; k <= K; k += 2) { const u = rowCol(y - k), d = rowCol(y + k); if (u) a.push(u); if (d) b.push(d); }
    if (a.length < 2 || b.length < 2) continue;
    const m = arr => arr.reduce((s, v) => s.map((x, i) => x + v[i]), [0, 0, 0]).map(x => x / arr.length);
    const d = de(m(a), m(b)); if (d > best) { best = d; split = y; }
  }
  const twoPiece = best > 14;
  const top = Math.round(sh.y - 0.15 * sw), footTop = Math.round(ank.y - 0.12 * sw), bottomEnd = ankOK ? footTop : H - 1;
  const xs = [Math.max(0, Math.round(sh.x - 1.1 * sw)), Math.min(W - 1, Math.round(sh.x + 1.1 * sw))];
  const region = (yA, yB, xA = xs[0], xB = xs[1], extra = () => true) => {
    const raw = new Uint8Array(W * H);
    yA = Math.max(0, yA); yB = Math.min(H - 1, yB);
    for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) { const p = y * W + x; if (cloth(p) && extra(x, y)) raw[p] = 1; }
    // tidy: keep a pixel when most of its 7x7 neighbourhood is clothing (removes speckle, fills small holes)
    const I = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += raw[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
    const R = 3, sum = (x0, y0, x1, y1) => I[(y1 + 1) * (W + 1) + x1 + 1] - I[y0 * (W + 1) + x1 + 1] - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0];
    const mask = new Uint8Array(W * H); let n = 0, bx0 = W, by0 = H, bx1 = 0, by1 = 0;
    for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) {
      const c = sum(Math.max(0, x - R), Math.max(0, y - R), Math.min(W - 1, x + R), Math.min(H - 1, y + R));
      if (c >= 26 && (!M || M[y * W + x] > 0.3)) { const p = y * W + x; mask[p] = 1; n++; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    }
    if (n < Math.max(300, Math.min(sw * sw * 0.03, W * H * 0.01))) return null;
    const pts = []; const step = Math.max(1, Math.round(Math.sqrt(n / 4000)));
    for (let y = by0; y <= by1; y += step) for (let x = bx0; x <= bx1; x += step) if (mask[y * W + x]) pts.push(...L(y * W + x));
    return { mask, box: [bx0, by0, bx1, by1], colours: mainColours(new Float32Array(pts)) };
  };
  const out = [];
  if (twoPiece) {
    const ux = [Math.max(0, Math.round(Math.min(shL.x, shR.x) - 0.3 * sw)), Math.min(W - 1, Math.round(Math.max(shL.x, shR.x) + 0.3 * sw))];
    const u = region(top, split, ux[0], ux[1]), d = region(split, bottomEnd);
    if (u) out.push({ role: 'upper', label: 'Top', ...u });
    if (d) out.push({ role: 'lower', label: 'Bottom', ...d });
  } else {
    const ux = [Math.max(0, Math.round(Math.min(shL.x, shR.x) - 0.3 * sw)), Math.min(W - 1, Math.round(Math.max(shL.x, shR.x) + 0.3 * sw))];
    const all = region(top, bottomEnd, ux[0], ux[1]);
    if (all) out.push({ role: 'dress', label: 'Dress or one-piece (or a top and bottom in one colour)', ...all });
  }
  if (ankOK) {
    const fy1 = Math.min(H - 1, Math.round(ank.y + 0.35 * sw)), fx0 = Math.max(0, Math.round(Math.min(ak[0].x, ak[1].x) - 0.35 * sw)), fx1 = Math.min(W - 1, Math.round(Math.max(ak[0].x, ak[1].x) + 0.35 * sw));
    const f = region(footTop, fy1, fx0, fx1); if (f) out.push({ role: 'shoes', label: 'Shoes', ...f });
  }
  return { pieces: out, W, H, sw, lab, cloth };
}

// Tap on a piece (jacket, bag, scarf…): grow a region of similar colour from that spot.
export function pieceAt(img, found, fx, fy) {
  const W = img.width, H = img.height, { lab } = found;
  const sx = Math.round(fx * W), sy = Math.round(fy * H), s0 = sy * W + sx;
  const L = p => [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]];
  const mask = new Uint8Array(W * H), q = [s0]; mask[s0] = 1;
  let m = L(s0), n = 1, bx0 = sx, by0 = sy, bx1 = sx, by1 = sy;
  const cap = W * H * 0.35;
  while (q.length && n < cap) {
    const p = q.pop(), x = p % W, y = (p / W) | 0;
    for (const nb of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (nb < 0 || mask[nb]) continue;
      const l = L(nb); if (deW(l, m) > 12 || deW(l, L(p)) > 6) continue;
      mask[nb] = 1; q.push(nb); n++; m = m.map((v, i) => v + (l[i] - v) / n);
      const xx = nb % W, yy = (nb / W) | 0; if (xx < bx0) bx0 = xx; if (xx > bx1) bx1 = xx; if (yy < by0) by0 = yy; if (yy > by1) by1 = yy;
    }
  }
  if (n < 60) return null;
  return { role: 'any', label: 'Piece you tapped', mask, box: [bx0, by0, bx1, by1], colours: [{ hex: labToHex(m), share: 1 }] };
}

// ---------- Reading tags from a photo (suggestions only; you confirm them) ----------
// Pose landmark ids for arms.
const ARM = { L: [11, 13, 15], R: [12, 14, 16] };
const at = (mask, W, H, x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] > 0.5; };
// Width of the run of mask pixels through (cx, y), split into left and right halves.
function runAt(mask, W, H, cx, y) {
  y = Math.round(y); if (y < 0 || y >= H) return null;
  let l = Math.round(cx), r = Math.round(cx);
  if (!at(mask, W, H, cx, y)) { let f = -1; for (let d = 1; d < W * 0.08; d++) { if (at(mask, W, H, cx - d, y)) { f = cx - d; break; } if (at(mask, W, H, cx + d, y)) { f = cx + d; break; } } if (f < 0) return null; l = r = Math.round(f); }
  let gap = 0; while (l > 0 && (at(mask, W, H, l - 1, y) || (gap < 2 && at(mask, W, H, l - 2, y)))) l--;
  while (r < W - 1 && (at(mask, W, H, r + 1, y) || at(mask, W, H, r + 2, y))) r++;
  return { l, r, left: cx - l, right: r - cx, w: r - l };
}
function bodyPts(lm, W, H) {
  const pt = i => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const mid = (a, b) => { const A = pt(a), B = pt(b); return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, ok: A.ok && B.ok }; };
  const sh = mid(11, 12), hip = mid(23, 24), knee = mid(25, 26), ank = mid(27, 28);
  const sw = Math.hypot(pt(11).x - pt(12).x, pt(11).y - pt(12).y);
  return { pt, sh, hip, knee, ank, sw, t: hip.y - sh.y };
}
// Is an arm (elbow or wrist) lying against the body near this row, on this side?
function armNear(B, side, y, edgeX, W) {
  return ARM[side].slice(1).some(i => { const p = B.pt(i); return p.ok && Math.abs(p.y - y) < B.t * 0.3 && Math.abs(p.x - edgeX) < W * 0.05; });
}
// Piece worn in a photo: mask is the piece, lm the body points.
export function readPiece(W, H, lm, mask, role) {
  if (!lm) return null;
  const B = bodyPts(lm, W, H); if (!B.sh.ok || !B.hip.ok || B.t <= 0) return null;
  const out = {}, why = {};
  const rows = []; let y0 = H, y1 = -1;
  const cxAt = y => B.sh.x + (B.hip.x - B.sh.x) * Math.max(0, Math.min(1.5, (y - B.sh.y) / B.t));
  for (let y = 0; y < H; y++) { const r = runAt(mask, W, H, cxAt(y), y); if (r && r.w > B.sw * 0.25) { if (y < y0) y0 = y; y1 = y; } }
  if (y1 < 0) return null;
  const upper = ['top', 'sweater', 'cardigan', 'jacket', 'coat', 'dress'].includes(role);
  const legLen = B.ank.ok ? B.ank.y - B.hip.y : 2 * B.t;
  // Length
  if (['top', 'sweater', 'cardigan', 'jacket'].includes(role)) { const r = (y1 - B.sh.y) / B.t; out.length = r < 0.62 ? 'Cropped' : r < 0.86 ? 'Waist' : r < 1.2 ? 'Hip' : 'Long'; }
  if (role === 'coat') { const p = (y1 - B.hip.y) / legLen; out.length = p < 0.25 ? 'Hip' : p < 0.65 ? 'Knee' : 'Long'; }
  if ((role === 'pants' || role === 'skirt' || role === 'dress') && B.ank.ok) {
    const p = (y1 - B.hip.y) / legLen;
    out.length = role === 'pants' ? (p < 0.35 ? 'Shorts' : p < 0.84 ? 'Cropped' : p < 0.96 ? 'Ankle' : 'Full length')
      : (p < 0.38 ? 'Mini' : p < 0.6 ? 'Knee' : p < 0.76 ? 'Mid-calf' : p < 0.9 ? 'Midi' : 'Maxi');
  }
  // Sleeves: how far down each arm the piece reaches.
  if (upper) {
    let best = -1;
    for (const s of ['L', 'R']) {
      const [a, b, c] = ARM[s].map(B.pt); if (!a.ok || !b.ok) continue;
      const pts = [[a, b, 0.25], [a, b, 0.5], [a, b, 0.75], [a, b, 1], ...(c.ok ? [[b, c, 0.35], [b, c, 0.65], [b, c, 0.92]] : [])];
      let reach = 0;
      pts.forEach(([p, q, f], i) => { const x = p.x + (q.x - p.x) * f, y = p.y + (q.y - p.y) * f; let hit = 0; for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) hit += at(mask, W, H, x + dx, y + dy); if (hit >= 3 && reach === i) reach = i + 1; });
      best = Math.max(best, reach);
    }
    if (best >= 0) { const s = best <= 0 ? 'Sleeveless' : best <= 2 ? 'Short' : best <= 4 ? 'Elbow' : best <= 6 ? '3/4' : 'Long'; out.sleeve = s; }
  }
  // Fit: width of the piece against the shoulder width, skipping a side with an arm lying against it.
  const halfW = y => { const r = runAt(mask, W, H, cxAt(y), y); if (!r) return null; const okL = !armNear(B, 'L', y, r.l, W) && !armNear(B, 'R', y, r.l, W), okR = !armNear(B, 'R', y, r.r, W) && !armNear(B, 'L', y, r.r, W); return okL && okR ? r.w / 2 : okL ? r.left : okR ? r.right : null; };
  if (['top', 'sweater', 'cardigan', 'jacket', 'coat', 'dress'].includes(role)) {
    const ws = [0.55, 0.65, 0.75].map(f => halfW(B.sh.y + f * B.t)).filter(v => v != null);
    if (ws.length) { const r = 2 * Math.min(...ws) / B.sw; out.fit = r < 1.05 ? 'Fitted' : r < 1.3 ? 'Relaxed' : 'Oversized'; why.fit = Math.round(r * 100) / 100; }
  }
  if (role === 'pants' && B.ank.ok) {
    const y = B.hip.y + 0.85 * legLen, rs = [];
    for (const k of [25, 26]) { const kp = B.pt(k), ap = B.pt(k + 2); if (!kp.ok || !ap.ok) continue; const r = runAt(mask, W, H, kp.x + (ap.x - kp.x) * 0.7, y); if (r) rs.push(r.w); }
    if (rs.length) { const r = Math.min(...rs) / legLen; out.fit = r > 0.26 ? 'Wide / flared' : r < 0.18 ? 'Slim' : null; why.leg = Math.round(r * 100) / 100; }
  }
  if (role === 'skirt' || role === 'dress') {
    const top = halfW(Math.max(y0, B.hip.y)), bot = halfW(y1 - 0.05 * (y1 - y0));
    if (top && bot && y1 - B.hip.y > B.t * 0.4) { const r = bot / top; if (role === 'skirt') out.fit = r > 1.4 ? 'Wide / flared' : r < 1.1 ? 'Slim' : null; else if (r > 1.4) out.flowy = true; }
  }
  // Neckline: where the piece starts at your centre line, and the shape of the opening.
  if (['top', 'sweater', 'dress'].includes(role)) {
    let ty = null; for (let y = Math.round(B.sh.y - 0.3 * B.t); y < B.sh.y + 0.5 * B.t; y++) if (at(mask, W, H, B.sh.x, y)) { ty = y; break; }
    if (ty != null) {
      const d = (ty - B.sh.y) / B.t;
      out.depth = d < 0.06 ? 'High' : d < 0.2 ? 'Medium' : 'Low';
      const open = y => { let l = B.sh.x, r = B.sh.x; while (l > B.sh.x - B.sw && !at(mask, W, H, l, y)) l--; while (r < B.sh.x + B.sw && !at(mask, W, H, r, y)) r++; return r - l; };
      if (d < -0.08) out.neckline = 'High / turtle';
      else if (d < 0.08) out.neckline = open(B.sh.y - 0.02 * B.t) > 0.7 * B.sw ? 'Boat' : 'Crew';
      else { const wTop = open(B.sh.y + 0.01 * B.t), wMid = open(B.sh.y + (ty - B.sh.y) * 0.55); const r = wMid / Math.max(1, wTop); out.neckline = r < 0.62 ? 'V-neck' : r > 0.9 ? 'Square' : 'Scoop'; }
    }
  }
  return { tags: out, why };
}
// Piece on a hanger or laid flat: only its outline to go on, so fewer and rougher readings.
export function readHanger(mask, W, H, role) {
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const h = y1 - y0, out = {};
  const runs = y => { y = Math.round(y); const r = []; let s = -1; for (let x = x0; x <= x1 + 1; x++) { const on = x <= x1 && mask[y * W + x] > 0.5; if (on && s < 0) s = x; if (!on && s >= 0) { if (x - s > 2) r.push(x - s); s = -1; } } return r; };
  const width = y => runs(y).reduce((a, b) => a + b, 0) + 0, span = y => { const r = runs(y); return r.length ? r : null; };
  if (role === 'pants') {
    const w0 = width(y0 + 0.08 * h), aspect = h / Math.max(1, w0);
    if (aspect < 1.1) out.length = 'Shorts'; else if (aspect < 2.1) out.length = 'Cropped';
    const leg = span(y0 + 0.88 * h); if (leg && leg.length >= 2 && h > 0) { const r = Math.min(...leg.slice(0, 2)) / h; out.fit = r > 0.22 ? 'Wide / flared' : r < 0.15 ? 'Slim' : null; }
  }
  if (role === 'skirt') {
    const top = width(y0 + 0.15 * h), bot = width(y0 + 0.9 * h), aspect = h / Math.max(1, top);
    out.length = aspect < 1.35 ? 'Mini' : aspect < 1.95 ? 'Knee' : aspect < 2.6 ? 'Midi' : 'Maxi';
    const r = bot / Math.max(1, top); out.fit = r > 1.5 ? 'Wide / flared' : r < 1.15 ? 'Slim' : null;
  }
  if (role === 'top' || role === 'sweater') {
    const mid = span(y0 + 0.6 * h);
    if (mid && mid.length >= 3) out.sleeve = 'Long';
    if (mid && mid.length === 1) { const a = h / mid[0]; out.length = a < 0.85 ? 'Cropped' : a < 1.1 ? 'Waist' : a < 1.45 ? 'Hip' : 'Long'; }
  }
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return { tags: out, why: {} };
}
// Your outline at shoulders, waist and hips, from the person mask. Only meaningful in close-fitting clothes.
export function bodyWidths(lm, mask, W, H) {
  if (!lm || !mask) return null;
  const B = bodyPts(lm, W, H); if (!B.sh.ok || !B.hip.ok || B.t <= 0) return null;
  const cx = y => B.sh.x + (B.hip.x - B.sh.x) * Math.max(0, Math.min(1.4, (y - B.sh.y) / B.t));
  const half = y => { const r = runAt(mask, W, H, cx(y), y); if (!r) return null; const nl = armNear(B, 'L', y, r.l, W) || armNear(B, 'R', y, r.l, W), nr = armNear(B, 'R', y, r.r, W) || armNear(B, 'L', y, r.r, W); if (nl && nr) return null; return 2 * (nl ? r.right : nr ? r.left : r.w / 2); };
  const shw = half(B.sh.y + 0.08 * B.t);
  let wa = null; for (let f = 0.4; f <= 0.95; f += 0.05) { const v = half(B.sh.y + f * B.t); if (v != null && (wa == null || v < wa)) wa = v; }
  let hi = null; for (let f = 0.95; f <= 1.35; f += 0.05) { const v = half(B.sh.y + f * B.t); if (v != null && (hi == null || v > hi)) hi = v; }
  if (!shw || !wa || !hi) return null;
  return { sh: shw / B.sw, wa: wa / B.sw, hi: hi / B.sw };
}

// A sharper person outline: the cutout model's edges, kept only near where the pose model found a person.
export function combineMasks(pose, cut, W, H) {
  if (!pose || !cut) return pose || cut;
  let nCut = 0; for (let p = 0; p < W * H; p++) if (cut[p] > 0.5) nCut++;
  if (nCut < W * H * 0.04 || nCut > W * H * 0.92) return pose;
  const R = Math.max(4, Math.round(W * 0.03)), I = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += pose[y * W + x] > 0.3 ? 1 : 0; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
  const near = (x, y) => { const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(W - 1, x + R), y1 = Math.min(H - 1, y + R); return I[(y1 + 1) * (W + 1) + x1 + 1] - I[y0 * (W + 1) + x1 + 1] - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0] > 0; };
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; out[p] = (cut[p] > 0.5 && near(x, y)) || pose[p] > 0.9 ? 1 : 0; }
  return out;
}
