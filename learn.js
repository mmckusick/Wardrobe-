// Learning from your ratings — simple, readable statistics, no AI.
// Each rated photo (or rated outfit without photos) is one example. For every feature
// (a colour family, a fit, a hem position…) we average how far your ratings for outfits
// with that feature sit above or below your overall average, pulled toward zero until
// there are several examples ("shrinkage"), so one photo can't swing things.
import { hexToLab, colourName, chroma } from './color.js';

const fam = hex => colourName(hexToLab(hex)).replace(/^(muted|bright|light|deep) /, '');
const lightBucket = hex => { const L = hexToLab(hex)[0]; return L < 30 ? 'dark' : L < 65 ? 'mid-tone' : 'light'; };

export function features(pieces, analysis, hair) {
  const f = new Set();
  if (hair) { f.add(`hair|${hair}`); const nk = analysis?.neckline || ({ High: 'high', Medium: 'medium', Low: 'low' })[pieces.find(p => p.depth)?.depth]; if (nk) f.add(`hairneck|${hair}|${nk}`); }
  for (const p of pieces) {
    const c = p.category; if (!c) continue;
    if (c === 'hair') { f.add(`hair|${p.name || 'hairstyle'}`); continue; }
    const cl = p.catLabel || c;
    for (const x of p.fit || []) f.add(`fit|${cl}|${x}`);
    if (p.length) f.add(`length|${cl}|${p.length}`);
    if (p.rise) f.add(`rise|${cl}|${p.rise}`);
    if (p.neckline) f.add(`neck|${p.neckline}`);
    if (p.sleeve) f.add(`sleeve|${p.sleeve}`);
    if (p.pattern && p.pattern !== 'Solid') f.add(`pattern|${p.pattern}`);
    const main = p.colours?.[0]?.hex;
    if (main && !['shoes', 'bag', 'accessory'].includes(c)) { f.add(`colour|${fam(main)}`); f.add(`tone|${lightBucket(main)}`); if (chroma(hexToLab(main)) > 45) f.add('tone|saturated'); else if (chroma(hexToLab(main)) < 20) f.add('tone|muted'); }
  }
  if (analysis && !analysis.error) {
    if (analysis.face?.hex) f.add(`face|${fam(analysis.face.hex)}`);
    if (analysis.neckline) f.add(`necklineSeen|${analysis.neckline}`);
    if (analysis.split != null) f.add(`split|${analysis.split < 0.42 ? 'third' : analysis.split < 0.56 ? 'even' : 'long top'}`);
    if (analysis.waistLine) f.add(`waist|${analysis.waistLine}`);
    if (analysis.hemLine) f.add(`hem|${analysis.hemLine}`);
  }
  return [...f];
}

export function label(key) {
  const [k, a, b] = key.split('|');
  switch (k) {
    case 'fit': return `${b.toLowerCase()} ${a}s`;
    case 'length': { const x = b.toLowerCase(); if (x === 'shorts') return 'shorts'; if (['cropped', 'mini', 'midi', 'maxi', 'full length'].includes(x)) return `${x.replace(' ', '-')} ${a}s`; return `${x}-length ${a}s`; }
    case 'rise': return `${b.toLowerCase()}-rise ${a}`;
    case 'neck': return `${a.toLowerCase()} necklines`;
    case 'sleeve': return `${a.toLowerCase()} sleeves`;
    case 'pattern': return `${a.toLowerCase()} patterns`;
    case 'colour': return `${a} pieces`;
    case 'tone': return `${a} colours`;
    case 'face': return `${a} right under your face`;
    case 'necklineSeen': return `${a} necklines (from photos)`;
    case 'split': return a === 'third' ? 'a 1/3 – 2/3 top/bottom split' : a === 'even' ? 'an even top/bottom split' : 'longer tops';
    case 'waist': return `waistlines ${a}`;
    case 'hem': return `hems ${a}`;
    case 'hair': return `hair ${a.toLowerCase()}`;
    case 'hairneck': return `hair ${a.toLowerCase()} with ${b} necklines`;
  }
  return key;
}

// examples: [{ rating 1..5 (app ratings out of 10 are halved), feats: [...] }]
export function train(examples) {
  if (!examples.length) return { n: 0, mean: null, eff: new Map() };
  const mean = examples.reduce((s, e) => s + e.rating, 0) / examples.length;
  const acc = new Map();
  for (const e of examples) for (const f of e.feats) { const a = acc.get(f) || { s: 0, n: 0 }; a.s += e.rating - mean; a.n++; acc.set(f, a); }
  const eff = new Map([...acc].map(([f, a]) => [f, { e: a.s / (a.n + 3), n: a.n, raw: a.s / a.n }]));
  return { n: examples.length, mean, eff };
}

export const MIN_EXAMPLES = 5;
// 0–100 score for a new outfit; null until there are enough rated examples.
export function predict(model, feats) {
  if (!model || model.n < MIN_EXAMPLES) return null;
  let s = 0, used = 0;
  for (const f of feats) { const x = model.eff.get(f); if (x && x.n >= 2) { s += x.e; used++; } }
  if (!used) return { score: 50, used: 0 };
  return { score: Math.max(0, Math.min(100, Math.round(50 + 18 * s / Math.sqrt(used)))), used };
}

export function insights(model) {
  if (!model || model.n < MIN_EXAMPLES) return [];
  return [...model.eff].filter(([, x]) => x.n >= 3 && Math.abs(x.raw) >= 0.35)
    .map(([f, x]) => ({ f, text: label(f), diff: Math.round(x.raw * 20) / 10, n: x.n }))
    .sort((a, b) => b.diff - a.diff);
}
