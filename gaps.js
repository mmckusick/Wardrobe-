// What's missing: coverage gaps, orphan pieces, the one piece that would unlock the most outfits,
// and pieces that score low. Plain counting on top of the outfit logic — no AI.
import { harmony, rule, scoreOutfit } from './outfits.js';
import { hexToLab, colourName, scoreItem } from './color.js';

const TOP = ['top', 'sweater'], BOTTOM = ['pants', 'skirt'];
const dr = it => it.dress || [0, 4], wr = it => it.warmth || [0, 4];
const overlap = (a, b) => !(a[1] < b[0] || b[1] < a[0]);

// Do two pieces go together? Colour harmony + a shared dressiness level.
export function pairs(a, b) {
  if (!overlap(dr(a), dr(b))) return false;
  if (!a.colours?.length || !b.colours?.length) return true;
  return harmony([a, b]).score >= 72;
}

export function analyseCloset(items, ctx) {
  const live = items.filter(i => !i.hidden && i.category);
  const by = c => live.filter(i => c.includes(i.category));
  const tops = by(TOP), bottoms = by(BOTTOM), dresses = by(['dress']), layers = [...by(['jacket', 'coat', 'cardigan']), ...live.filter(i => !['jacket', 'coat', 'cardigan'].includes(i.category) && (i.extras || []).some(e => e.startsWith('Layering piece')))], shoes = by(['shoes']), coats = by(['coat']);
  const gaps = [];
  // Balance
  if (tops.length && bottoms.length) {
    const ratio = tops.length / bottoms.length;
    if (ratio > 3) gaps.push({ kind: 'balance', text: `${tops.length} tops to ${bottoms.length} bottoms. More bottoms would multiply your outfits fastest.`, need: 'bottom' });
    else if (ratio < 1.2) gaps.push({ kind: 'balance', text: `${tops.length} tops to ${bottoms.length} bottoms. Usually 2–3 tops per bottom gives the most combinations.`, need: 'top' });
  } else if (!bottoms.length && tops.length) gaps.push({ kind: 'balance', text: 'No pants or skirts yet.', need: 'bottom' });
  else if (!tops.length && bottoms.length) gaps.push({ kind: 'balance', text: 'No tops yet.', need: 'top' });
  if (!shoes.length) gaps.push({ kind: 'shoes', text: 'No shoes added yet.', need: 'shoes' });
  else if (shoes.length < 3) gaps.push({ kind: 'shoes', text: `Only ${shoes.length} pair${shoes.length > 1 ? 's' : ''} of shoes.` });
  if (!layers.length) gaps.push({ kind: 'layers', text: 'No cardigans, jackets or coats yet.', need: 'jacket' });
  if (!coats.length) gaps.push({ kind: 'warmth', text: 'No coat for cold days.', need: 'coat' });
  // Warmth coverage: how many dress or top+bottom bases work at each weather level
  const warmth = [0, 1, 2, 3, 4].map(t => {
    const ok = i => { const [lo, hi] = wr(i); return lo - t < 2 && (t <= hi || t - hi <= 2); };
    const n = dresses.filter(ok).length + tops.filter(ok).length * bottoms.filter(ok).length;
    return n;
  });
  ['hot', 'warm', 'mild', 'cool', 'cold'].forEach((w, t) => { if (warmth[t] < 3 && live.length >= 6) gaps.push({ kind: 'warmth', text: `Few base outfits for ${w} weather (${warmth[t]}).` }); });
  // Occasion coverage
  const occ = ctx.occasions.map(o => {
    const R = rule(o);
    const ok = i => overlap(dr(i), R.range) && (!i.occasions?.length || i.occasions.includes(o));
    const n = dresses.filter(ok).length + tops.filter(ok).length * bottoms.filter(ok).length;
    return { o, n };
  });
  for (const x of occ) if (x.n < 2 && live.length >= 6) gaps.push({ kind: 'occasion', text: `Hardly anything for ${x.o} (${x.n} base outfit${x.n === 1 ? '' : 's'}).` });

  // Orphans: how many partners each piece has
  const partnersOf = it => {
    if (TOP.includes(it.category)) return bottoms.filter(b => pairs(it, b)).length;
    if (BOTTOM.includes(it.category)) return tops.filter(t => pairs(it, t)).length;
    if (it.category === 'dress') return shoes.filter(s => pairs(it, s)).length + layers.filter(l => pairs(it, l)).length;
    if (['jacket', 'coat'].includes(it.category)) return [...tops, ...dresses].filter(t => pairs(it, t)).length;
    if (it.category === 'shoes') return [...bottoms, ...dresses].filter(b => pairs(it, b)).length;
    return null;
  };
  const counts = live.map(it => ({ it, n: partnersOf(it) })).filter(x => x.n != null);
  const orphans = counts.filter(x => x.n <= 1).sort((a, b) => a.n - b.n);

  // One piece that unlocks the most: try each palette swatch as a new top / bottom / layer / shoes.
  const sw = ctx.prof ? [...ctx.prof.main, ...ctx.prof.neutrals] : [];
  const ideas = [];
  const kinds = [['top', 'top', tops.length ? bottoms : []], ['pants', 'bottom', tops], ['skirt', 'skirt', tops], ['jacket', 'jacket', [...tops, ...dresses]], ['shoes', 'pair of shoes', [...bottoms, ...dresses]]];
  for (const [cat, word, partners] of kinds) {
    if (!partners.length) continue;
    for (const s of sw) {
      const fake = { id: 'x', category: cat, colours: [{ hex: s.hex, share: 1 }], dress: [1, 3] };
      const good = partners.filter(p => pairs(fake, p));
      if (!good.length) continue;
      const already = live.filter(i => (cat === 'skirt' || cat === 'pants' ? BOTTOM : [cat]).includes(i.category) && i.colours?.[0] && Math.hypot(...hexToLab(i.colours[0].hex).map((v, k) => v - hexToLab(s.hex)[k])) < 12).length;
      const name = colourName(hexToLab(s.hex));
      ideas.push({ cat, word, hex: s.hex, name, n: good.length - already * 2, raw: good.length, owned: already, text: `A ${name} ${word} would pair with ${good.length} piece${good.length === 1 ? '' : 's'} you own${already ? ` (you have ${already} close to this already)` : ''}` });
    }
  }
  ideas.sort((a, b) => b.n - a.n);
  const seen = new Set(), top = [];
  for (const i of ideas) { const k = i.cat + i.name; if (seen.has(k) || i.n <= 0) continue; seen.add(k); top.push(i); if (top.length >= 6) break; }

  // Low scorers on your palette (and from your ratings, when that's active)
  const low = live.filter(it => it.category !== 'hair').map(it => ({ it, s: scoreItem(it, ctx.prof, ctx.contrast) })).filter(x => x.s && x.s.score < 55).sort((a, b) => a.s.score - b.s.score);
  return { gaps, warmth, occ, orphans, ideas: top, low, counts: { tops: tops.length, bottoms: bottoms.length, dresses: dresses.length, layers: layers.length, shoes: shoes.length } };
}
