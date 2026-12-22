// Colour-pairing knowledge: well-known combinations that work, common clashes, metals and denim.
// Fixed rules (no AI). Used by outfit harmony and by the accessory, shoe and bag logic.
import { hexToLab, colourName, chroma, hue, deltaE00 } from './color.js';

// Colour family from a Lab colour, with a few practical special cases.
export function family(lab) {
  const C = chroma(lab), L = lab[0], h = hue(lab);
  if (h > 225 && h < 300 && L > 28 && L < 60 && C > 12 && C < 40) return 'denim';
  const n = colourName(lab).replace(/^(muted|bright|light|deep) /, '');
  const map = { 'off-white': 'white', 'light grey': 'grey', 'slate blue': 'blue', 'sky blue': 'blue', 'powder blue': 'blue', 'deep teal': 'teal', 'forest green': 'forest', 'dark brown': 'brown', 'cognac': 'brown', 'tan': 'camel', 'taupe': 'grey', 'peach': 'coral', 'orchid': 'lavender', 'mauve': 'plum', 'magenta': 'pink', 'rose': 'pink', 'chartreuse': 'olive', 'aqua': 'teal', 'terracotta': 'rust', 'gold': 'mustard', 'khaki': 'camel', 'indigo': 'plum', 'beige': 'cream', 'sage': 'green', 'charcoal': 'black' };
  return map[n] || n;
}
const NEUTRAL = new Set(['white', 'cream', 'grey', 'black', 'camel', 'denim']);

// Classic pairs that are widely recommended. Symmetric.
const GOOD = [
  ['navy', 'camel'], ['navy', 'rust'], ['navy', 'burgundy'], ['navy', 'mustard'], ['navy', 'cream'], ['navy', 'white'], ['navy', 'coral'], ['navy', 'red'], ['navy', 'pink'], ['navy', 'green'],
  ['rust', 'teal'], ['rust', 'olive'], ['rust', 'cream'], ['rust', 'denim'], ['rust', 'forest'], ['rust', 'brown'],
  ['olive', 'burgundy'], ['olive', 'mustard'], ['olive', 'cream'], ['olive', 'camel'], ['olive', 'pink'], ['olive', 'brown'], ['olive', 'plum'],
  ['burgundy', 'forest'], ['burgundy', 'camel'], ['burgundy', 'grey'], ['burgundy', 'pink'], ['burgundy', 'denim'], ['burgundy', 'mustard'],
  ['plum', 'forest'], ['plum', 'mustard'], ['plum', 'green'], ['plum', 'grey'], ['plum', 'teal'],
  ['teal', 'mustard'], ['teal', 'camel'], ['teal', 'coral'], ['teal', 'brown'], ['teal', 'cream'], ['teal', 'burgundy'],
  ['forest', 'camel'], ['forest', 'cream'], ['forest', 'mustard'], ['forest', 'brown'],
  ['brown', 'blue'], ['brown', 'cream'], ['brown', 'pink'], ['brown', 'denim'],
  ['mustard', 'grey'], ['mustard', 'denim'], ['mustard', 'brown'],
  ['black', 'camel'], ['black', 'cream'], ['black', 'white'], ['denim', 'white'], ['denim', 'cream'], ['denim', 'camel'], ['navy', 'grey'], ['grey', 'mustard'], ['camel', 'white'], ['camel', 'cream'],
  ['lavender', 'olive'], ['coral', 'cream'], ['pink', 'navy'], ['blue', 'rust'], ['green', 'camel'], ['plum', 'camel'], ['teal', 'pink'],
  ['red', 'denim'], ['red', 'camel'], ['coral', 'denim'], ['pink', 'grey'], ['lavender', 'grey'], ['lavender', 'green'], ['blue', 'camel'], ['green', 'pink'],
];
// Combinations commonly described as clashing or muddy. Bright pairs only clash when both are bright.
const CLASH = [
  ['red', 'pink', 'bright'], ['orange', 'pink', 'bright'], ['red', 'orange', 'bright'], ['red', 'green', 'bright'], ['purple', 'orange', 'bright'],
  ['brown', 'grey', 'muddy'], ['navy', 'black', 'close'], ['brown', 'black', 'close'], ['mustard', 'pink', 'bright'], ['olive', 'teal', 'muddy'],
];
const key = (a, b) => [a, b].sort().join('|');
const GOODSET = new Set(GOOD.map(([a, b]) => key(a, b)));
const CLASHMAP = new Map(CLASH.map(([a, b, k]) => [key(a, b), k]));

// Your own pairings (from Colour & me) are passed in as [[hexA, hexB], …].
export function pairRule(A, B, own = []) {
  for (const [x, y] of own) {
    const lx = hexToLab(x), ly = hexToLab(y);
    if ((deltaE00(A, lx) < 10 && deltaE00(B, ly) < 10) || (deltaE00(A, ly) < 10 && deltaE00(B, lx) < 10)) return { score: 97, why: 'one of your pairings' };
  }
  const fa = family(A), fb = family(B);
  if (fa === fb) return null;
  const k = key(fa, fb);
  if (GOODSET.has(k)) return { score: 93, why: `classic pair: ${fa} and ${fb}` };
  const c = CLASHMAP.get(k);
  if (c === 'bright' && chroma(A) > 45 && chroma(B) > 45) return { score: 38, why: `${fa} and ${fb} both bright: often seen as clashing` };
  if (c === 'muddy') return { score: 55, why: `${fa} and ${fb} can look muddy together` };
  if (c === 'close' && Math.abs(A[0] - B[0]) < 12) return { score: 60, why: `${fa} and ${fb} so close they can look mismatched` };
  if (fa === 'denim' || fb === 'denim') return { score: 88, why: 'denim works as a neutral' };
  return null;
}
export const isNeutralFamily = lab => NEUTRAL.has(family(lab)) || chroma(lab) < 10;

// Metals for jewellery: gold, silver, rose gold, or null.
export function metal(item) {
  const fab = (item.fabric || []).join(' ').toLowerCase(), nm = (item.name || '').toLowerCase() + ' ' + (item.notes || '').toLowerCase();
  if (/rose ?gold/.test(fab + nm)) return 'rose gold';
  if (/gold|brass/.test(fab + nm)) return 'gold';
  if (/silver|steel|platinum|white gold/.test(fab + nm)) return 'silver';
  const c = item.colours?.[0]?.hex; if (!c) return null;
  const lab = hexToLab(c), C = chroma(lab), h = hue(lab);
  if (C > 25 && h > 60 && h < 100 && lab[0] > 45) return 'gold';
  if (C < 8 && lab[0] > 55) return 'silver';
  return null;
}
