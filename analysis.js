// Photo analysis: uses the body landmarks + person mask from MediaPipe Pose, then plain colour math.
// What it finds: the colour right under your face, the neckline depth, and where hems and
// waistlines fall relative to your shoulders, hips, knees and ankles.
import { rgbToLab, labToHex, hexToLab, mainColours, scoreColour, colourName } from './color.js';

const P = { nose: 0, mouthL: 9, mouthR: 10, shL: 11, shR: 12, hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankL: 27, ankR: 28, heelL: 29, heelR: 30 };
const de = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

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
  let skin = null;
  if (mouth.one) {
    const ny = Math.round(mouth.y + (sh.y - mouth.y) * 0.45), nx = Math.round(sh.x), r = Math.max(2, Math.round(sw * 0.04));
    const s = [];
    for (let y = ny - r; y <= ny + r; y++) for (let x = nx - r; x <= nx + r; x++) if (x >= 0 && y >= 0 && x < W && y < H && person(x, y)) s.push(labAt(x, y));
    if (s.length) { s.sort((a, b) => a[0] - b[0]); skin = s[s.length >> 1]; }
  }
  const stored = skinHex ? hexToLab(skinHex) : null;
  if (!skin || (stored && de(skin, stored) > 35)) skin = stored || skin;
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
    if (t < 0.45) return 'under the bust';
    if (t < 0.7) return 'at your natural waist';
    if (t < 0.9) return 'at your high hip';
    if (t < 1.12) return 'at your hip';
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
    v: 1, W, H, face, neckline, split, notes, est, lm: lm.map(l => [Math.round(l.x * 1000) / 1000, Math.round(l.y * 1000) / 1000, Math.round(l.v * 100) / 100]),
    lines: lines.map(l => ({ ...l, fy: l.y / H })),
    zone: [fz.x0 / W, fz.y0 / H, (fz.x1 - fz.x0) / W, (fz.y1 - fz.y0) / H],
    marks: { sh: [sh.x / W, sh.y / H], hip: [hip.x / W, hip.y / H], knee: [knee.x / W, knee.y / H], ank: [ank.x / W, ank.y / H] },
    waistLine: lower.find(e => where(e.y).match(/waist|hip/)) ? where(lower.find(e => where(e.y).match(/waist|hip/)).y) : null,
    hemLine: [...lower].reverse().find(e => e.from === 'cloth') ? where([...lower].reverse().find(e => e.from === 'cloth').y) : null,
  };
}
