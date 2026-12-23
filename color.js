// Colour math: sRGB <-> CIELAB, Delta E 2000, colour names, k-means, palette scoring.
// Everything here is plain math that runs on the phone. No models.

const srgbToLin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const LIN = new Float32Array(256).map((_, i) => srgbToLin(i));
const f = t => t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116);

export function rgbToLab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToRgb(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = t => t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787;
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
  let R = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let G = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let B = x * 0.0557 + y * -0.2040 + z * 1.0570;
  const g = c => { c = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(c * 255))); };
  return [g(R), g(G), g(B)];
}

export const hexToRgb = h => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
export const hexToLab = h => rgbToLab(...hexToRgb(h));
export const labToHex = lab => rgbToHex(...labToRgb(...lab));

export function deltaE00([L1, a1, b1], [L2, a2, b2]) {
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  let hp1 = Math.atan2(b1, ap1) * deg; if (hp1 < 0) hp1 += 360;
  let hp2 = Math.atan2(b2, ap2) * deg; if (hp2 < 0) hp2 += 360;
  const dL = L2 - L1, dC = Cp2 - Cp1;
  let dh = 0;
  if (Cp1 * Cp2 !== 0) { dh = hp2 - hp1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * rad / 2);
  const Lb = (L1 + L2) / 2, Cpb = (Cp1 + Cp2) / 2;
  let hb = hp1 + hp2;
  if (Cp1 * Cp2 !== 0) { hb = Math.abs(hp1 - hp2) > 180 ? (hp1 + hp2 + (hp1 + hp2 < 360 ? 360 : -360)) / 2 : (hp1 + hp2) / 2; }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.20 * Math.cos((4 * hb - 63) * rad);
  const dTh = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpb ** 7 / (Cpb ** 7 + 25 ** 7));
  const Sl = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2);
  const Sc = 1 + 0.045 * Cpb, Sh = 1 + 0.015 * Cpb * T;
  const Rt = -Math.sin(2 * dTh * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

export const chroma = ([, a, b]) => Math.hypot(a, b);
export const hue = ([, a, b]) => { let h = Math.atan2(b, a) * 180 / Math.PI; return h < 0 ? h + 360 : h; };
// Temperature: projection onto the yellow-orange direction (~80deg in Lab), scaled by chroma.
// About +1 = clearly warm, -1 = clearly cool, near 0 = neutral or in between.
export const temperature = ([, a, b]) => {
  const C = Math.hypot(a, b);
  const p = a * Math.cos(80 * Math.PI / 180) + b * Math.sin(80 * Math.PI / 180);
  return Math.max(-1, Math.min(1, p / Math.max(C, 12)));
};
export const isNeutral = lab => chroma(lab) < 9;

export function colourName(lab) {
  const [L] = lab, C = chroma(lab), h = hue(lab), b = lab[2];
  // Washed denim and other cool pale colours are close to grey in numbers but read as blue.
  if (C >= 2.5 && C < 12 && h >= 200 && h < 300 && L > 35) return L > 78 ? (C < 5 ? 'pale blue-grey' : 'pale blue') : L > 62 ? 'light blue' : L > 48 ? 'denim blue' : 'dark denim';
  if (C < 9) {
    if (L > 92) return 'white';
    if (L > 82) return b > 4 ? 'cream' : 'off-white';
    if (L > 62) return b > 5 ? 'beige' : 'light grey';
    if (L > 42) return b > 5 ? 'taupe' : 'grey';
    if (L > 22) return b > 4 ? 'dark brown' : 'charcoal';
    return 'black';
  }
  let n;
  if (h >= 345 || h < 25) n = L > 68 ? 'pink' : L < 35 ? 'burgundy' : C > 50 ? 'red' : 'rose';
  else if (h < 50) n = L < 32 ? 'burgundy' : (C < 30 && L < 55) ? 'brown' : L > 62 ? (C < 35 ? 'peach' : 'coral') : (h < 45 && C > 58) ? 'red' : L < 52 ? 'rust' : 'terracotta';
  else if (h < 75) n = (L < 45 && C < 45) ? 'brown' : C < 35 ? (L > 72 ? 'tan' : 'camel') : C > 55 ? 'orange' : 'cognac';
  else if (h < 95) n = C < 25 ? (L > 86 ? 'cream' : L > 70 ? 'beige' : 'khaki') : L < 50 ? 'olive' : C > 55 ? (L > 85 ? 'yellow' : 'mustard') : 'gold';
  else if (h < 118) n = L < 60 ? 'olive' : C < 25 ? (L > 85 ? 'cream' : 'khaki') : L > 85 ? 'yellow' : 'chartreuse';
  else if (h < 165) n = L < 38 ? 'forest green' : L > 78 ? 'mint' : C < 25 ? 'sage' : 'green';
  else if (h < 215) n = L > 75 ? 'aqua' : L < 25 ? 'deep teal' : 'teal';
  else if (h < 300) n = (h > 280 && L < 35 && lab[1] > 6) ? 'indigo' : L < 30 ? 'navy' : L > 75 ? (C < 22 ? 'light blue' : 'sky blue') : (C < 22 && L > 60) ? 'light blue' : C < 22 ? (h < 280 && L > 40 ? 'denim blue' : 'slate blue') : 'blue';
  else if (h < 312 && L < 30) n = 'navy';
  else n = L > 70 ? (C < 30 ? 'lavender' : 'orchid') : L < 35 ? 'plum' : (h > 328 && C > 50) ? 'magenta' : C < 25 ? 'mauve' : 'purple';
  const basic = ['pink', 'red', 'green', 'teal', 'blue', 'purple', 'orange', 'yellow', 'brown'];
  if (L > 78 && basic.includes(n)) return 'light ' + n;
  if (C < 20 && basic.includes(n)) return 'muted ' + n;
  if (C > 62 && L > 35 && !['magenta', 'mustard', 'red', 'orange', 'rust'].includes(n)) return 'bright ' + n;
  if (L > 78 && basic.includes(n)) return 'light ' + n;
  if (L < 30 && basic.includes(n)) return 'deep ' + n;
  return n;
}

// k-means++ on Lab points. pts: Float32Array [L,a,b,...]. Returns clusters [{lab, share}] sorted by share.
export function kmeans(pts, k = 6, iters = 12) {
  const n = pts.length / 3; if (!n) return [];
  k = Math.min(k, n);
  const cent = [];
  const d2 = new Float32Array(n).fill(Infinity);
  let idx = Math.floor(n / 2);
  for (let c = 0; c < k; c++) {
    cent.push([pts[idx * 3], pts[idx * 3 + 1], pts[idx * 3 + 2]]);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const [L, a, b] = cent[c];
      const d = (pts[i * 3] - L) ** 2 + (pts[i * 3 + 1] - a) ** 2 + (pts[i * 3 + 2] - b) ** 2;
      if (d < d2[i]) d2[i] = d; sum += d2[i];
    }
    let r = ((c * 7919 + 104729) % 1000) / 1000 * sum; // deterministic "random"
    for (idx = 0; idx < n - 1 && (r -= d2[idx]) > 0; idx++);
  }
  const asg = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (pts[i * 3] - cent[c][0]) ** 2 + (pts[i * 3 + 1] - cent[c][1]) ** 2 + (pts[i * 3 + 2] - cent[c][2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      asg[i] = best; const A = acc[best]; A[0] += pts[i * 3]; A[1] += pts[i * 3 + 1]; A[2] += pts[i * 3 + 2]; A[3]++;
    }
    acc.forEach((A, c) => { if (A[3]) cent[c] = [A[0] / A[3], A[1] / A[3], A[2] / A[3]]; });
    if (it === iters - 1) return cent.map((lab, c) => ({ lab, share: acc[c][3] / n })).filter(x => x.share > 0).sort((x, y) => y.share - x.share);
  }
}

// Main colours of a cutout: up to 3, merged when within Delta E 8, dropped under 6% share.
export function mainColours(pts) {
  let cl = kmeans(pts, 7, 12);
  const out = [];
  for (const c of cl) {
    const m = out.find(o => deltaE00(o.lab, c.lab) < 8);
    if (m) { const s = m.share + c.share; m.lab = m.lab.map((v, i) => (v * m.share + c.lab[i] * c.share) / s); m.share = s; }
    else out.push({ lab: [...c.lab], share: c.share });
  }
  out.sort((a, b) => b.share - a.share);
  const kept = out.filter(o => o.share >= 0.06).slice(0, 3);
  const tot = kept.reduce((s, o) => s + o.share, 0) || 1;
  return kept.map(o => ({ hex: labToHex(o.lab), share: Math.round(o.share / tot * 100) / 100 }));
}

// ---------- Palette profile & scoring ----------

const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };

export function paletteProfile(palette) {
  const every = palette.cards.flatMap(c => c.swatches.map(hex => ({ hex, lab: hexToLab(hex), role: c.role })));
  const all = every.filter(s => s.role === 'main' || s.role === 'neutral');
  const avoid = every.filter(s => s.role === 'avoid'), caution = every.filter(s => s.role === 'caution');
  const main = all.filter(s => s.role === 'main');
  const neutrals = all.filter(s => s.role === 'neutral');
  const base = main.length ? main : all;
  if (!base.length) return null;
  const Ls = all.map(s => s.lab[0]), Cs = base.map(s => chroma(s.lab)), Ts = base.filter(s => chroma(s.lab) > 12).map(s => temperature(s.lab));
  return {
    all, main, neutrals, avoid, caution, combine: palette.combine !== false,
    L: [quant(Ls, 0.1), quant(Ls, 0.9)], C: [quant(Cs, 0.1), quant(Cs, 0.9)],
    T: Ts.length ? mean(Ts) : 0, Tspread: Ts.length ? Math.max(0.25, quant(Ts, 0.9) - quant(Ts, 0.1)) : 2,
  };
}

const NEAR_FACE = ['top', 'sweater', 'dress', 'jacket', 'coat', 'accessory'];

export function scoreColour(hex, prof, contrast) {
  const lab = hexToLab(hex), C = chroma(lab), L = lab[0], T = temperature(lab);
  const neutral = C < 9;
  // Which swatches to compare against
  let pool = prof.all;
  if (!prof.combine) pool = neutral && prof.neutrals.length ? prof.neutrals : (prof.main.length ? prof.main : prof.all);
  let best = null, dmin = Infinity;
  for (const s of pool) { const d = deltaE00(lab, s.lab); if (d < dmin) { dmin = d; best = s; } }
  const dist = Math.max(0, Math.min(100, 100 - Math.max(0, dmin - 3) * 4.5));
  // Character: lightness, chroma, temperature vs main palette range
  const out = (v, [lo, hi]) => v < lo ? v - lo : v > hi ? v - hi : 0;
  const dL = out(L, prof.L), dC = neutral ? 0 : out(C, prof.C);
  const dT = neutral ? 0 : (prof.Tspread < 1.2 ? T - prof.T : 0);
  const devs = { L: dL / 18, C: dC / 16, T: Math.abs(dT) > prof.Tspread / 2 ? (Math.abs(dT) - prof.Tspread / 2) / 0.5 * Math.sign(dT) : 0 };
  if (dmin < 4) { devs.L = devs.C = devs.T = 0; }
  const charScore = Math.max(0, Math.min(100, 100 - 22 * (Math.abs(devs.L) + Math.abs(devs.C) + Math.abs(devs.T))));
  const w = neutral && prof.neutrals.length ? 0.85 : 0.65;
  let score = Math.round(w * dist + (1 - w) * charScore);
  const near = (list) => { let m = Infinity, h = null; for (const s of list) { const d = deltaE00(lab, s.lab); if (d < m) { m = d; h = s.hex; } } return { d: m, hex: h }; };
  const av = near(prof.avoid), ca = near(prof.caution);
  let flag = '';
  if (av.d < 7 && av.d < dmin) { score = Math.min(score, 35); flag = 'close to a colour on your avoid list'; }
  else if (ca.d < 7 && ca.d < dmin) { score = Math.min(score, 60); flag = 'close to your use-with-caution colours'; }
  // Reason
  const name = colourName(lab);
  const bits = [];
  if (flag) bits.push(flag);
  if (dmin < 4) bits.push('matches one of your swatches');
  else if (dmin < 7) { bits.push('close to your palette'); devs.L = devs.C = devs.T = 0; }
  else if (dmin < 13) bits.push('near your palette');
  if (devs.C > 0.4) bits.push('brighter than your palette'); else if (devs.C < -0.4) bits.push('more muted than your palette');
  if (devs.L > 0.4) bits.push('lighter than your palette'); else if (devs.L < -0.4) bits.push('darker than your palette');
  if (devs.T > 0.3) bits.push('warmer than your palette'); else if (devs.T < -0.3) bits.push('cooler than your palette');
  if (!bits.length) bits.push(dmin < 18 ? 'in your range, though no swatch is very close' : 'far from your swatches');
  let faceNote = '';
  if (devs.C > 0.8) faceNote = 'may be too bright next to your face';
  else if (contrast === 'low' && (L < 22 || L > 94)) faceNote = 'strong next to your face for low contrast';
  else if (contrast === 'high' && C < 15 && L > 40 && L < 75) faceNote = 'may look washed out next to your face';
  return { hex, name, score, flag, flagHex: flag ? (av.d < 7 && av.d < dmin ? av.hex : ca.hex) : null, dist: Math.round(dist), charScore: Math.round(charScore), dmin: Math.round(dmin * 10) / 10, nearest: best?.hex, reason: `${name}, ${bits.join(', ')}`, faceNote };
}

export function scoreItem(item, prof, contrast) {
  if (!prof || !item.colours?.length) return null;
  const cs = item.colours.map(c => ({ ...scoreColour(c.hex, prof, contrast), share: c.share }));
  const tot = cs.reduce((s, c) => s + c.share, 0) || 1;
  const score = Math.round(cs.reduce((s, c) => s + c.score * c.share, 0) / tot);
  const nearFace = NEAR_FACE.includes(item.category);
  const faceNotes = nearFace ? cs.filter(c => c.faceNote && c.share > 0.25).map(c => `${c.name}: ${c.faceNote}`) : [];
  return { score, colours: cs, faceNotes, label: score >= 80 ? 'Great fit' : score >= 65 ? 'Good fit' : score >= 50 ? 'Mixed' : 'Off-palette' };
}

// Contrast from sampled skin / hair / eyes
export function contrastLevel(s) {
  if (!s?.skin || !s?.hair) return null;
  const Ls = hexToLab(s.skin)[0], Lh = hexToLab(s.hair)[0];
  let v = Math.abs(Ls - Lh);
  if (s.eyes) v = Math.max(v, 0.7 * Math.abs(Ls - hexToLab(s.eyes)[0]));
  return { value: Math.round(v), level: v < 25 ? 'low' : v < 45 ? 'medium' : 'high' };
}
