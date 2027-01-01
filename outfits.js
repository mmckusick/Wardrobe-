// Outfit logic: which pieces go together, how warm an outfit is, and how it scores.
// Pure functions — no storage, no screen code.
import { hexToLab, chroma, hue, scoreItem, colourName, deltaE00, temperature } from './color.js';
import { pairRule, metal, family } from './pairs.js';

export const WEATHER = [['hot', 'Hot', '24°+'], ['warm', 'Warm', '18–24°'], ['mild', 'Mild', '12–18°'], ['cool', 'Cool', '5–12°'], ['cold', 'Cold', 'under 5°']];
// warmth index used on items matches WEATHER: 0 Hot, 1 Warm, 2 Mild, 3 Cool, 4 Cold
const SEASON_FOR = [['Summer'], ['Summer', 'Spring'], ['Spring', 'Fall'], ['Fall', 'Winter', 'Spring'], ['Winter']];

// Occasion rules: dressiness range (0 Home … 4 Formal) and extras.
const RULES = {
  'Cozy day': { range: [0, 1], noShoes: true, noOuter: true },
  'Regular casual': { range: [1, 2] },
  'Daytime out': { range: [1, 3] },
  'Work': { range: [1, 3], coverage: true },
  'Evening out': { range: [2, 4] },
  'Spiritual events': { range: [1, 4], moves: true },
  'Active indoor': { range: [0, 1], noOuter: true },
  'Active outside': { range: [0, 1] },
  'Professional event': { range: [3, 4], coverage: true },
  'Formal event': { range: [3, 4] },
  'Date night': { range: [2, 4] },
  'Beach': { range: [0, 2] },
  'Summer casual': { range: [1, 2] },
};
export const seasonsFor = t => SEASON_FOR[t];
export const ANY = '*';
const anyT = t => t == null || t < 0;
export const rule = occ => occ === ANY ? { range: [0, 4] } : RULES[occ] || (/festival|dress[- ]?up|costume|rave/i.test(occ || '') ? { range: [0, 4] } : { range: [1, 3] });

const AREA = { dress: 1, top: 0.55, sweater: 0.55, cardigan: 0.45, pants: 0.45, skirt: 0.45, jacket: 0.5, coat: 0.6, shoes: 0.12, bag: 0.1, accessory: 0.05 };
const NEAR_FACE = new Set(['top', 'sweater', 'cardigan', 'dress', 'jacket', 'coat']);
const wr = it => it.warmth || [0, 4];
const dr = it => it.dress || [0, 4];
export const isOverLayer = it => (it.extras || []).some(e => e.startsWith('Layering piece'));
const isBaseLayer = it => (it.extras || []).some(e => e.startsWith('Base layer'));
const moves = it => (it.extras || []).includes('Moves well');

// ---- piece filters ----
function coverageOK(it) {
  if (it.depth === 'Low') return false;
  if ((it.extras || []).includes('Sheer')) return false;
  if (['Mini', 'Shorts'].includes(it.length)) return false;
  return true;
}
function seasonOK(it, t, sn) { if (sn === ANY || (!sn && anyT(t))) return true; return !it.seasons?.length || (sn ? it.seasons.includes(sn) : it.seasons.some(s => SEASON_FOR[t].includes(s))); }
// Can this piece be worn at warmth t? 'ok', 'layer' (fine if something goes over it), or false.
function warmthFit(it, t) {
  if (anyT(t)) return 'ok';
  const [lo, hi] = wr(it);
  if (lo - t >= 2) return false;             // far too warm
  if (t <= hi) return 'ok';
  if (isBaseLayer(it) || t - hi <= 2) return 'layer';
  return false;
}
// A piece fits an occasion when its dressiness range overlaps the occasion's (no slack: a dressy piece stays out of casual).
function dressOK(it, range) { const [a, b] = dr(it); return !(b < range[0] || a > range[1]); }

// A piece tagged with occasions only shows for those occasions. Untagged pieces go by dressiness.
export const occTagOK = (it, occ) => !occ || occ === ANY || !it.occasions?.length || it.occasions.includes(occ);
export function eligible(items, occ, t, rain, sn) {
  const R = rule(occ);
  return items.filter(it => !it.hidden && !it.status && it.category && (!festOnly(it) || festOcc(occ)) && occTagOK(it, occ) && warmthFit(it, t) !== false && dressOK(it, R.range) && (!R.coverage || coverageOK(it)) && seasonOK(it, t, sn));
}

// ---- colour harmony ----
// Two colours together. Known pairings first, then colour-wheel relations judged with
// lightness and intensity (a bright and a muted version of the same relation behave differently).
const hueDiff = (A, B) => { let d = Math.abs(hue(A) - hue(B)); return d > 180 ? 360 - d : d; };
function pairHarmony(A, B, own) {
  const known = pairRule(A, B, own);
  if (known) return [known.score, known.why];
  const ca = chroma(A), cb = chroma(B), dL = Math.abs(A[0] - B[0]), dE = deltaE00(A, B);
  const muted = Math.min(ca, cb), bright = Math.max(ca, cb);
  // Neutrals: judge by temperature and depth rather than hue.
  if (ca < 12 || cb < 12) {
    if (ca < 12 && cb < 12) return dE < 6 ? [86, 'matching neutrals'] : dL < 10 ? [74, 'neutrals too close to read as a choice'] : [90, 'layered neutrals'];
    const col = ca < 12 ? B : A, neu = ca < 12 ? A : B, tc = temperature(col), tn = chroma(neu) < 4 ? 0 : temperature(neu);
    if (tn * tc < -0.15) return [82, `${tn > 0 ? 'warm' : 'cool'} neutral with a ${tc > 0 ? 'warm' : 'cool'} colour`];
    if (chroma(col) > 60 && neu[0] > 25 && neu[0] < 70 && chroma(neu) > 5) return [84, 'clear colour against a dusty neutral'];
    return [92, 'grounded by a neutral'];
  }
  if (dE < 4) return [90, 'matching colour'];
  const dh = hueDiff(A, B);
  if (dE < 10 && dL < 12) return [62, 'almost the same colour; reads like a near-miss'];
  if (dh < 15) return dL >= 15 ? [94, 'tonal: light and deep of one colour'] : [84, 'same colour family'];
  if (bright > 55 && muted < 25 && muted > 12 && Math.min(A[0], B[0]) < 45) return [66, 'a clear colour next to a muddy one'];
  if (dh < 40) return [91, 'analogous: neighbours on the colour wheel'];
  if (dh < 75) return dL >= 20 || muted < 30 ? [80, 'close hues with enough contrast'] : [68, 'close hues that blur together'];
  if (dh >= 105 && dh <= 135) return muted < 35 ? [82, 'triad, softened'] : [60, 'triad, both strong'];
  if (dh >= 140) {
    if (muted < 35 || dL >= 25) return [88, dh >= 165 ? 'complementary, softened' : 'split complementary'];
    if (dL < 15) return [40, 'strong complements at the same depth: they vibrate'];
    return [68, 'strong complementary'];
  }
  if (temperature(A) * temperature(B) < -0.2 && muted > 30) return [58, 'warm and cool colours competing'];
  return bright > 40 && muted > 40 ? [50, 'hues that compete'] : [72, 'contrasting hues'];
}

function colourList(pieces) {
  return pieces.flatMap(p => (p.colours || []).map(c => ({ lab: hexToLab(c.hex), hex: c.hex, w: (AREA[p.category] || 0.2) * c.share, piece: p.id, cat: p.category })));
}

export function harmony(pieces, own = []) {
  const cs = colourList(pieces);
  let sum = 0, wsum = 0, best = null, worst = null;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    if (cs[i].piece === cs[j].piece) continue;
    const [h, why] = pairHarmony(cs[i].lab, cs[j].lab, own), w = cs[i].w * cs[j].w;
    sum += h * w; wsum += w;
    if (!best || w > best.w) best = { w, h, why, a: cs[i], b: cs[j] };
    if (h < 70 && (!worst || h * (1 - w) < worst.h * (1 - worst.w))) worst = { w, h, why, a: cs[i], b: cs[j] };
  }
  let score = wsum ? sum / wsum : 85;
  const notes = [];
  // Whole-outfit checks.
  const chroms = cs.filter(c => chroma(c.lab) >= 12 && c.w > 0.04);
  const fams = new Set(chroms.map(c => Math.round(hue(c.lab) / 40) % 9));
  const hasNeutral = cs.some(c => chroma(c.lab) < 12 && c.w > 0.1);
  if (fams.size > 3) { score -= 10; notes.push('more than three colours'); }
  else if (fams.size === 3 && !hasNeutral) { score -= 5; notes.push('three colours and no neutral to rest the eye'); }
  // 60-30-10: one colour leading reads calmer than two equal ones fighting.
  const groups = new Map(); for (const c of cs) { const k = chroma(c.lab) < 12 ? 'n' + Math.round(c.lab[0] / 25) : 'h' + Math.round(hue(c.lab) / 40) % 9; groups.set(k, (groups.get(k) || 0) + c.w); }
  const tot = [...groups.values()].reduce((a, b) => a + b, 0) || 1, shares = [...groups.values()].map(v => v / tot).sort((a, b) => b - a);
  if (shares[0] >= 0.5 && groups.size >= 2 && shares[0] - shares[1] >= 0.15) { score += 3; notes.push('one colour leads, the rest support it'); }
  else if (shares.length >= 2 && shares[0] - shares[1] < 0.08 && chroms.length >= 2 && fams.size >= 2) { score -= 4; notes.push('two colours in equal amounts compete'); }
  // Intensity and temperature consistency.
  if (chroms.length >= 2) {
    const Cs = chroms.map(c => chroma(c.lab)), Ts = chroms.map(c => temperature(c.lab));
    if (Math.max(...Cs) - Math.min(...Cs) < 20) { score += 3; notes.push('even intensity across the colours'); }
    else if (Math.max(...Cs) > 60 && Math.min(...Cs) < 25) { score -= 4; notes.push('very clear and very dusty colours mixed'); }
    if (Ts.every(t => t > 0.2) || Ts.every(t => t < -0.2)) { score += 2; notes.push(Ts[0] > 0 ? 'all warm colours' : 'all cool colours'); }
    else if (chroms.length >= 3 && Ts.some(t => t > 0.4) && Ts.some(t => t < -0.4) && !hasNeutral) { score -= 4; notes.push('warm and cool mixed without a neutral between them'); }
  }
  // An accent that repeats a main colour ties the look together.
  const small = cs.filter(c => ['shoes', 'bag', 'accessory'].includes(c.cat)), big = cs.filter(c => !['shoes', 'bag', 'accessory'].includes(c.cat));
  if (small.some(s => big.some(b => deltaE00(s.lab, b.lab) < 10))) { score += 2; }
  const fmt = x => x.why.startsWith('classic') || x.why.startsWith('one of your') ? `${colourName(x.a.lab)} with ${colourName(x.b.lab)}: ${x.why.replace(/^classic pair: .*/, 'a classic pair')}` : `${colourName(x.a.lab)} and ${colourName(x.b.lab)}: ${x.why}`;
  const lead = worst && worst.h < 62 ? worst : best;
  const shownNote = lead === worst ? notes.find(n => !/leads|even|all warm|all cool/.test(n)) : notes[0];
  const reason = [lead ? fmt(lead) : '', shownNote || ''].filter(Boolean).join(' · ');
  return { score: Math.round(Math.max(0, Math.min(100, score))), reason, notes };
}

// ---- styling rules (fixed guidelines, no AI) ----
// Proportion, volume, pattern and season-depth checks. Each rule says why it fired.
export function styleRules(pieces, season = '', body = null, rules = {}) {
  const notes = []; let score = 82;
  const B = body || {};
  const top = pieces.find(p => p.category === 'top') || pieces.find(p => p.category === 'sweater');
  const bottom = pieces.find(p => p.category === 'pants' || p.category === 'skirt');
  const fit = p => p?.fit || [];
  const tucked = top && fit(top).some(f => f === 'Tucked in' || f === 'Half-tucked');
  const minus = [];
  { const g = generalRules(pieces, rules); score += g.delta; notes.push(...g.notes); minus.push(...g.minus); }
  const near = pieces.filter(p => ['top', 'sweater', 'cardigan', 'dress', 'jacket', 'coat'].includes(p.category) && p.colours?.length);
  const Ls = near.map(p => hexToLab(p.colours[0].hex)[0]), Cs = near.map(p => chroma(hexToLab(p.colours[0].hex)));
  const sea = season.toLowerCase();
  if (near.length) {
    if (sea.includes('deep') && Ls.every(L => L > 75)) { score -= 8; notes.push('only light colours near your face; Deep palettes favour some depth there'); }
    if (sea.includes('light') && Ls.every(L => L < 30)) { score -= 8; notes.push('only dark colours near your face; Light palettes favour lighter ones there'); }
    if (sea.includes('soft') && Cs.some(c => c > 60)) { score -= 6; notes.push('a very bright colour near your face; Soft palettes favour muted ones'); }
    if (sea.includes('bright') && Cs.every(c => c < 20)) { score -= 6; notes.push('only muted colours near your face; Bright palettes favour clear ones'); }
  }
  const bd = bodyRules(pieces, B); score += bd.delta; notes.push(...bd.notes); minus.push(...bd.minus);
  for (const n of notes) if (/^only |a very bright/.test(n)) minus.push(n);
  return { score: Math.max(0, Math.min(100, Math.round(score))), notes, minus };
}

// ---- General pairing and fit rules, for anyone. Each can be set to always, sometimes (half weight) or off.
export const STYLE_RULES = [
  ['balance', 'Balance volume', 'Loose on one half, closer on the other.'],
  ['split', 'Avoid the 50/50 split', 'A tuck or shorter top puts the line near one-third / two-thirds.'],
  ['wideTop', 'Wide legs want a short or tucked top', 'Show the waist above wide or flared pants.'],
  ['longLayer', 'Long layers over slim shapes', 'Long cardigans and dusters over slim bottoms, not wide legs.'],
  ['cropLayer', 'Cropped layers with high waists and midis', 'A layer that ends at the waist sits on high rises, midis and dresses.'],
  ['midi', 'Midi skirts like a defined waist', 'Tucked or fitted top with a midi.'],
  ['hem', 'Hems at narrow points', 'Knee or ankle hems; mid-calf hems hit the widest part of the calf.'],
  ['column', 'Colour column plus open layer', 'Top and bottom in one colour family under an open layer.'],
  ['shoeWeight', 'Match shoe weight to the leg', 'Chunky shoes with wide legs, slimmer shoes with slim legs.'],
  ['statement', 'One statement piece', 'One bold pattern; keep the rest quieter.'],
  ['belt', 'Belt the long, loose pieces', 'A belt gives shape to long cardigans and loose tops or dresses.'],
  ['necklace', 'Neckline and necklace together', 'Pendant with a V, longer chain with a crew, short or none with a high neck.'],
];
export const RULE_DEFAULTS = { shoeWeight: 'soft', statement: 'soft', belt: 'soft', necklace: 'soft' };
const WIDE = ['Wide / flared', 'Relaxed', 'Oversized', 'Flowy'], SLIM = ['Slim', 'Fitted'];
function generalRules(pieces, rules = {}) {
  let d = 0; const notes = [], minus = [];
  const w = k => { const v = rules[k] || RULE_DEFAULTS[k] || 'on'; return v === 'off' ? 0 : v === 'soft' ? 0.5 : 1; };
  const add = (k, v, why) => { const m = w(k); if (!m) return; d += v * m; if (why) { notes.push(why); if (v < 0) minus.push(why); } };
  const fit = p => p?.fit || [], has = (p, l) => fit(p).some(f => l.includes(f));
  const top = pieces.find(p => p.category === 'top') || pieces.find(p => p.category === 'sweater');
  const bottom = pieces.find(p => p.category === 'pants' || p.category === 'skirt'), dress = pieces.find(p => p.category === 'dress');
  const layer = pieces.find(p => ['cardigan', 'jacket', 'coat'].includes(p.category) || (p !== top && isOverLayer(p)));
  const shoes = pieces.find(p => p.category === 'shoes');
  const tucked = top && has(top, ['Tucked in', 'Half-tucked']), belted = pieces.some(p => fit(p).includes('Belted'));
  const loose = p => has(p, ['Oversized', 'Relaxed', 'Flowy']), wide = p => p && has(p, WIDE), slim = p => p && has(p, SLIM) && !has(p, ['Wide / flared']);
  const shortTop = top && (tucked || ['Cropped', 'Waist'].includes(top.length));
  const longTop = top && ['Hip', 'Long'].includes(top.length) && !tucked;
  const lenOf = bottom?.length || dress?.length;
  if (top && bottom) {
    if (loose(top) && wide(bottom) && !tucked && !belted) add('balance', -8, 'volume on both halves; one closer piece gives shape');
    else if (loose(top) && slim(bottom)) add('balance', 5, 'loose top over a slim bottom keeps balance');
    else if ((has(top, ['Fitted']) || tucked) && wide(bottom)) add('balance', 5, 'closer top over a fuller bottom keeps balance');
    if (longTop && ['Full length', 'Ankle', 'Maxi', 'Midi'].includes(bottom.length)) add('split', -8, 'top and bottom split near the middle; a tuck or half-tuck gives a 1/3 – 2/3 line');
    else if (shortTop) add('split', 3, null);
    if (bottom.category === 'pants' && wide(bottom)) { if (shortTop) add('wideTop', 5, 'the waist shows above the wide legs'); else if (longTop) add('wideTop', -7, 'a long untucked top over wide legs shortens the leg'); }
    if (bottom.category === 'skirt' && bottom.length === 'Midi') { if (shortTop || has(top, ['Fitted'])) add('midi', 5, 'a defined waist with the midi'); else if (loose(top)) add('midi', -6, 'an untucked loose top over a midi hides the waist'); }
  }
  if (layer) {
    if (['Long', 'Knee'].includes(layer.length)) { if (slim(bottom) || (bottom?.category === 'skirt' && !wide(bottom))) add('longLayer', 5, 'a long layer over a slim shape'); else if (wide(bottom)) add('longLayer', -6, 'a long layer over wide legs adds bulk all the way down'); }
    if (['Cropped', 'Waist'].includes(layer.length)) { if (bottom?.rise === 'High' || lenOf === 'Midi' || dress) add('cropLayer', 5, 'the cropped layer ends at the waist'); else if (longTop) add('cropLayer', -5, 'a long top sticks out under the cropped layer'); }
  }
  if (lenOf === 'Mid-calf') { const boots = shoes && /boot/i.test((shoes.name || '') + ' ' + (shoes.kind || '')); if (!boots) add('hem', -5, 'mid-calf hems hit the widest part of the calf; boots that meet the hem help'); }
  else if (['Knee', 'Ankle'].includes(lenOf)) add('hem', 2, null);
  const lab = p => p?.colours?.[0]?.hex ? hexToLab(p.colours[0].hex) : null;
  if (top && bottom && lab(top) && lab(bottom) && deltaE00(lab(top), lab(bottom)) < 15) add('column', layer ? 6 : 3, layer ? 'one colour top to bottom under an open layer draws a long line' : 'one colour top to bottom draws a long line');
  if (shoes && shoes.weight && (bottom || dress)) {
    const b = bottom || dress;
    if (wide(b) && shoes.weight === 'Slim / delicate') add('shoeWeight', -6, 'delicate shoes look lost under wide legs');
    else if (wide(b) && shoes.weight === 'Chunky') add('shoeWeight', 4, 'chunky shoes carry the wide legs');
    else if (slim(b) && shoes.weight === 'Chunky' && b.category === 'pants') add('shoeWeight', -3, 'chunky shoes under slim pants can look heavy');
    else if (slim(b) && shoes.weight !== 'Chunky') add('shoeWeight', 2, null);
  }
  const pat = pieces.filter(p => p.pattern && !['Solid', 'Texture'].includes(p.pattern) && !['shoes', 'bag', 'accessory', 'hair'].includes(p.category));
  if (pat.length >= 2) add('statement', -8, 'two patterns; keep one of them quieter');
  else if (pat.length === 1) add('statement', 2, null);
  const longLoose = [layer, top, dress].filter(Boolean).some(p => (['Long', 'Knee'].includes(p.length) && p.category === 'cardigan') || (loose(p) && p !== top) || (p === top && loose(top) && !tucked) || (p === dress && loose(dress)));
  if (belted && longLoose) add('belt', 5, 'the belt gives the loose piece a waist');
  else if (longLoose && !belted && w('belt') === 1) add('belt', -2, 'a belt could give the loose piece a waist');
  const neck = (top || dress)?.neckline, nk = pieces.find(p => p.category === 'accessory' && p.kind === 'Necklace');
  if (neck && nk?.nlen) {
    const ok = { 'V-neck': ['Pendant', 'Long chain'], 'Scoop': ['Pendant', 'Short / choker'], 'Crew': ['Long chain'], 'High / turtle': ['Long chain'], 'Boat': ['Short / choker', 'Long chain'], 'Square': ['Short / choker', 'Pendant'], 'Sweetheart': ['Short / choker', 'Pendant'], 'Off-shoulder': ['Short / choker'], 'Collar': [], 'Cowl': [] }[neck];
    if (ok) { if (ok.includes(nk.nlen)) add('necklace', 4, `the ${nk.nlen.toLowerCase()} suits the ${neck.toLowerCase()} neckline`); else add('necklace', -4, `a ${nk.nlen.toLowerCase()} fights the ${neck.toLowerCase()} neckline`); }
  }
  return { delta: d, notes, minus };
}

// ---- Proportion and flattery: long-standing dressmaking guidance applied to your body profile ----
// Each rule is small; together they nudge the styling score and explain why.
function bodyRules(pieces, B) {
  if (!B || !Object.keys(B).length) return { delta: 0, notes: [], minus: [] };
  let d = 0; const notes = [], minus = [], add = (v, why) => { d += v; if (why) { notes.push(why); if (v < 0) minus.push(why); } };
  const top = pieces.find(p => p.category === 'top') || pieces.find(p => p.category === 'sweater');
  const bottom = pieces.find(p => p.category === 'pants' || p.category === 'skirt'), dress = pieces.find(p => p.category === 'dress');
  const layer = pieces.find(p => ['cardigan', 'jacket', 'coat'].includes(p.category) || (p !== top && isOverLayer(p)));
  const fit = p => p?.fit || [], loose = p => fit(p).some(f => ['Oversized', 'Relaxed', 'Flowy'].includes(f));
  const tucked = top && fit(top).some(f => f === 'Tucked in' || f === 'Half-tucked'), belted = pieces.some(p => fit(p).includes('Belted'));
  const lab = p => p?.colours?.[0]?.hex ? hexToLab(p.colours[0].hex) : null, Lt = lab(top || dress), Lb = lab(bottom);
  const waistUp = tucked || ['Cropped', 'Waist'].includes(top?.length) || bottom?.rise === 'High';
  const upper = top || dress, neck = upper?.neckline;
  // Leg and torso length: the waistline you show sets where the eye splits the body.
  if (top && bottom) {
    if (B.legTorso === 'longTorso') { if (waistUp) add(5, 'a higher waistline balances a longer torso'); if (bottom.rise === 'Low') add(-6, 'a low rise lengthens the torso further'); }
    if (B.legTorso === 'longLegs' && ['Hip', 'Long'].includes(top.length) && !tucked) add(2, 'a longer top suits your longer legs');
  }
  // Shoulders and hips: add interest to the narrower half, keep the wider half simple.
  const brighter = (a, b) => a && b && (chroma(a) - chroma(b) > 15 || a[0] - b[0] > 20);
  if (B.shoulderHip === 'shoulders') {
    if (bottom && (loose(bottom) || (bottom.pattern && !['Solid', 'Texture'].includes(bottom.pattern)) || brighter(Lb, Lt))) add(4, 'interest below balances broader shoulders');
    if (['Boat', 'Off-shoulder'].includes(neck)) add(-4, 'a wide neckline widens the shoulders more');
    if (['V-neck', 'Scoop'].includes(neck)) add(3, 'a V or scoop narrows the shoulder line');
  }
  if (B.shoulderHip === 'hips') {
    if (upper && (brighter(Lt, Lb) || ['Boat', 'Square', 'Off-shoulder'].includes(neck) || (upper.pattern && !['Solid', 'Texture'].includes(upper.pattern)))) add(4, 'interest up top balances wider hips');
    if (bottom && Lb && Lb[0] > 70 && fit(bottom).includes('Fitted')) add(-4, 'a pale, close bottom draws the eye to the hips');
    if (Lt && Lb && Lb[0] < Lt[0] - 15) add(2, 'a darker bottom than top keeps the balance');
  }
  // Waist: show it when it's defined; straight shapes don't need forcing.
  if (B.waist === 'defined') { if (tucked || belted || (dress && fit(dress).includes('Fitted'))) add(4, 'shows your waist'); else if (top && bottom && loose(top) && loose(bottom)) add(-4, 'hides your waist under volume on both halves'); }
  if (B.waist === 'straight' && top && bottom && (loose(top) || fit(top).includes('Relaxed')) && !belted) add(2, 'a straighter cut follows your lines');
  // Height and scale.
  const tonal = Lt && Lb && deltaE00(Lt, Lb) < 15;
  if (B.height === 'petite') {
    if (tonal || dress) add(4, 'one colour top to bottom adds height');
    if (['Midi'].includes(bottom?.length || dress?.length) && !pieces.some(p => p.category === 'shoes' && /heel|platform|wedge/i.test((p.name || '') + ' ' + (p.notes || '')))) add(-3, 'midi length can shorten you; a heel or slit helps');
    if (top && bottom && fit(top).includes('Oversized') && loose(bottom)) add(-4, 'lots of volume can swamp a smaller frame');
  }
  if (B.height === 'tall' && (['Maxi', 'Full length'].includes(bottom?.length || dress?.length) || layer?.length === 'Long')) add(2, 'long lines suit your height');
  // Vertical line: an open layer draws a line down the body.
  if (layer && (B.lowkey || []).includes('midsection')) add(3, 'the open layer draws a vertical line over the middle');
  // What you like to show, and what you'd rather keep low-key.
  const hi = B.highlight || [], lo = B.lowkey || [];
  if (hi.includes('waist') && (tucked || belted)) add(3, 'highlights your waist');
  if (hi.includes('legs') && (['Shorts', 'Mini', 'Knee'].includes(bottom?.length || dress?.length) || fit(bottom).includes('Fitted'))) add(3, 'shows your legs');
  if (hi.includes('shoulders') && (['Boat', 'Off-shoulder', 'Square'].includes(neck) || upper?.sleeve === 'Sleeveless')) add(3, 'shows your shoulders');
  if (hi.includes('neck') && ['V-neck', 'Scoop', 'Square', 'Sweetheart'].includes(neck)) add(3, 'opens up the neck and collarbones');
  if (lo.includes('midsection')) { if (top?.length === 'Cropped') add(-6, 'a cropped top shows the midsection'); if (tucked && Lt && Lb && deltaE00(Lt, Lb) > 35) add(-3, 'strong contrast at the waist draws the eye there'); }
  if (lo.includes('hips') && bottom && Lb && Lb[0] > 70 && fit(bottom).includes('Fitted')) add(-4, 'a light, close bottom draws attention to the hips');
  if (lo.includes('arms') && upper?.sleeve === 'Sleeveless' && !layer) add(-5, 'sleeveless with no layer shows the arms');
  if (lo.includes('bust')) { if (['High / turtle'].includes(neck)) add(-2, 'a high neck makes the bust look larger'); if (['V-neck', 'Scoop'].includes(neck)) add(2, 'a V or scoop breaks up the bust line'); }
  // Fit and neckline preferences.
  if (B.fitPref === 'fitted' && pieces.some(p => fit(p).includes('Fitted'))) add(2, null);
  if (B.fitPref === 'mix' && top && bottom && (loose(top) !== loose(bottom))) add(3, 'one fitted and one relaxed piece, how you like it');
  if (B.fitPref === 'relaxed' && top && loose(top)) add(2, null);
  if ((B.necklines || []).length && neck) { if (B.necklines.includes(neck)) add(4, `a ${neck.toLowerCase()} neckline, one you like`); else add(-1, null); }
  return { delta: Math.max(-20, Math.min(15, d)), notes, minus };
}

// ---- small pieces: accessories, shoes, bags get their own judgement ----
const NEAR_FACE_KINDS = new Set(['Earrings', 'Necklace', 'Scarf', 'Hat', 'Glasses', 'Hair accessory']);
export function accentScore(acc, outfit, ctx) {
  const reasons = []; let score = 75;
  const main = outfit.filter(p => p && !['bag', 'accessory', 'shoes', 'hair'].includes(p.category));
  const col = acc.colours?.[0]?.hex ? hexToLab(acc.colours[0].hex) : null;
  const outCols = main.flatMap(p => (p.colours || []).filter(c => c.share >= 0.15).map(c => ({ lab: hexToLab(c.hex), w: (AREA[p.category] || 0.3) * c.share })));
  const m = acc.category === 'accessory' ? metal(acc) : null;
  if (col && outCols.length) {
    const echo = outCols.find(c => deltaE00(col, c.lab) < 12);
    if (echo) { score = 92; reasons.push(`repeats the ${colourName(echo.lab)} in the outfit`); }
    else {
      let best = null, worst = null;
      for (const c of [...outCols].sort((a, b) => b.w - a.w).slice(0, 3)) {
        const k = pairRule(col, c.lab, ctx.ownPairs || []);
        const v = k ? k.score : pairHarmony(col, c.lab, ctx.ownPairs || [])[0];
        const why = k ? k.why : null;
        if (!best || v > best.v) best = { v, why, c }; if (!worst || v < worst.v) worst = { v, why, c };
      }
      score = Math.round(best.v * 0.6 + worst.v * 0.4);
      if (worst.v < 60 && worst.why) reasons.push(worst.why);
      else if (best.why && !m) reasons.push(best.why.replace(/^classic pair: (\w+) and (\w+)$/, (x, a, b) => `${a} is a classic with the outfit's ${b}`).replace(/^classic pair: /, ''));
    }
  }
  if (m) {
    score = Math.max(score, 84);
    const T = ctx.prof?.T ?? 0, sea = (ctx.season || '').toLowerCase();
    const warm = T > 0.08 || /autumn|spring/.test(sea), cool = T < -0.08 || (/winter|summer/.test(sea) && !warm);
    if (m === 'gold' && warm) { score += 8; reasons.push('gold suits your warm palette'); }
    else if (m === 'silver' && warm) { score -= 6; reasons.push('silver is cooler than your palette'); }
    else if (m === 'silver' && cool) { score += 8; reasons.push('silver suits your cool palette'); }
    else if (m === 'gold' && cool) { score -= 6; reasons.push('gold is warmer than your palette'); }
    else reasons.push(`${m} works with most colours`);
  }
  if (NEAR_FACE_KINDS.has(acc.kind) && ctx.prof && !m) {
    const s = scoreItem(acc, ctx.prof, ctx.contrast);
    if (s) { score = Math.round(score * 0.6 + s.score * 0.4); if (s.score < 55) reasons.push('near your face and off your palette'); }
  }
  // dressiness: accessory should overlap the outfit's level
  let lo = 0, hi = 4; for (const p of main) { const [a, b] = dr(p); lo = Math.max(lo, a); hi = Math.min(hi, b); }
  const [al, ah] = dr(acc);
  if (lo <= hi && (ah < lo || al > hi)) { score -= 18; reasons.push(ah < lo ? 'more casual than the outfit' : 'dressier than the outfit'); }
  if (ctx.occ && ctx.occ !== ANY && acc.occasions?.length && !acc.occasions.includes(ctx.occ)) score -= 10;
  if (acc.rating) score += (acc.rating / 2 - 3) * 3;
  if (acc.fav) score += 4;
  const d = ctx.worn?.get(acc.id);
  if (d == null || d > 14) { score += 4; if (d != null && acc.category === 'accessory') reasons.push('not worn in a while'); }
  if (acc.kind === 'Necklace' && acc.nlen) { const g = generalRules([...outfit.filter(p => p && p.category !== 'accessory'), acc], ctx.rules || {}); const nk = g.notes.find(n => n.includes('neckline')); if (nk) { score += g.minus.includes(nk) ? -10 : 8; reasons.push(nk); } }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}
const pickAccents = (cands, outfit, ctx, n) => cands.map(c => ({ c, ...accentScore(c, outfit, ctx) })).sort((a, b) => b.score - a.score).slice(0, n);

// ---- full outfit score ----
export function scoreOutfit(pieces, ctx) {
  const { occ, t, prof, contrast } = ctx;
  pieces = pieces.filter(p => p && p.category !== 'hair');   // hairstyles don't count toward colour or dressiness scores
  const R = rule(occ), reasons = [];
  const main0 = pieces.filter(p => !['bag', 'accessory', 'shoes'].includes(p.category));
  const H = harmony(main0.length >= 2 ? main0 : pieces, ctx.ownPairs || []); if (H.reason) reasons.push(H.reason);
  // palette
  let ps = 0, pw = 0, faceLow = null;
  for (const p of pieces) {
    const s = scoreItem(p, prof, contrast); if (!s) continue;
    const w = (AREA[p.category] || 0.2) * (NEAR_FACE.has(p.category) ? 1.3 : 1);
    ps += s.score * w; pw += w;
    if (NEAR_FACE.has(p.category) && s.score < 50 && (!faceLow || s.score < faceLow.score)) faceLow = { score: s.score, name: s.colours[0]?.name };
  }
  const palette = pw ? Math.round(ps / pw) : null;
  if (palette != null) reasons.push(palette >= 80 ? 'close to your palette' : palette >= 65 ? 'mostly in your palette' : 'some colours off your palette');
  if (faceLow) reasons.push(`${faceLow.name} near your face scores low`);
  // dressiness
  const main = pieces.filter(p => !['bag', 'accessory'].includes(p.category));
  let lo = 0, hi = 4; for (const p of main) { const [a, b] = dr(p); lo = Math.max(lo, a); hi = Math.min(hi, b); }
  let dress, dressOff = occ && occ !== ANY && lo > hi;
  if (lo > hi) { dress = 45; reasons.push('pieces sit at different dressiness levels'); }
  else {
    const gap = hi < R.range[0] ? R.range[0] - hi : lo > R.range[1] ? lo - R.range[1] : 0;
    dress = Math.max(0, 100 - gap * 30); if (gap && occ && occ !== ANY) dressOff = true;
    if (occ && occ !== ANY) reasons.push(gap ? `${gap > 0 && hi < R.range[0] ? 'more casual' : 'dressier'} than ${occ} usually calls for` : `dressiness fits ${occ}`);
  }
  const tagged = main.filter(p => p.occasions?.length);
  if (occ && tagged.length) dress = Math.min(100, dress + 10 * tagged.filter(p => p.occasions.includes(occ)).length / tagged.length - 4);
  if (R.moves) { if (main.every(moves)) { dress = Math.min(100, dress + 6); reasons.push('everything moves well'); } }
  // contrast within the outfit vs your contrast level
  const Ls = main.filter(p => AREA[p.category] >= 0.4 && p.colours?.length).map(p => hexToLab(p.colours[0].hex)[0]);
  let contrastScore = null;
  if (Ls.length >= 2 && contrast) {
    const d = Math.max(...Ls) - Math.min(...Ls);
    const [a, b] = { low: [0, 30], medium: [20, 55], high: [40, 100] }[contrast];
    contrastScore = Math.max(0, Math.round(100 - 2 * (d < a ? a - d : d > b ? d - b : 0)));
    const lvl = d < 25 ? 'low' : d < 45 ? 'medium' : 'high';
    reasons.push(contrastScore >= 80 ? `${lvl} light–dark contrast suits you` : `${lvl} light–dark contrast; yours is ${contrast}`);
  }
  // warmth
  if (t != null) {
    const outer = pieces.filter(p => ['cardigan', 'jacket', 'coat'].includes(p.category) || isOverLayer(p));
    if (outer.length && main.some(p => warmthFit(p, t) === 'layer')) reasons.push(`${outer.map(o => o.category).join(' + ')} over lighter pieces for ${WEATHER[t][1].toLowerCase()} weather`);
  }
  const st = styleRules(pieces, ctx.season || '', ctx.body, ctx.rules || {});
  reasons.push(...st.notes);
  const parts = { harmony: H.score, palette, dress: Math.round(dress), contrast: contrastScore, style: st.score };
  const ws = [[H.score, 0.3], [palette, 0.3], [contrastScore, 0.2], [st.score, 0.2]].filter(([v]) => v != null);
  const score = Math.round(ws.reduce((s, [v, w]) => s + v * w, 0) / ws.reduce((s, [, w]) => s + w, 0));
  return { score, parts, reasons, dressOff };
}

// ---- generating new combinations ----
export const BOTTOMS = new Set(['pants', 'skirt']);
// "Festival only" pieces are only put with festival pieces (tagged Festival or Festival only).
export const festOnly = p => (p?.extras || []).includes('Festival only');
const fest = p => (p?.extras || []).some(e => e === 'Festival' || e === 'Festival only');
export const festOK = () => true; // festival-only pieces can pair with anything; where they appear is set by the occasion (festOcc)
// Festival-only pieces show up only for festival or dress-up occasions.
export const festOcc = occ => /festival|dress[- ]?up|costume|rave/i.test(occ || '');
export const oneBottom = ps => ps.filter(p => p && BOTTOMS.has(p.category)).length <= 1;
// One top per outfit: a sweater is a main piece like any top. Only cardigans and pieces tagged as layering go over.
export const TOPS = new Set(['top', 'sweater']);
export const dualTop = p => p?.category === 'cardigan' && (p.extras || []).includes('Also worn as a main top');
export const asMainTop = p => p && (TOPS.has(p.category) || dualTop(p));
export const oneTop = ps => ps.filter(p => p && asMainTop(p) && !isOverLayer(p)).length <= 1;
export const sig = ids => [...ids].sort().join('+');
export const outfitSig = o => sig(o.base);

function needsOuter(t) { return t >= 3; }

function pickBest(cands, base, ctx, n = 4) {
  return cands.map(c => ({ c, s: scoreOutfit([...base, c], ctx).score })).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.c);
}

// Fill slots around a base: layer (if needed), shoes, plus swap options for each slot.
export function dressBase(base, pool, ctx) {
  const { occ, t, rain, snow } = ctx, R = rule(occ);
  const has = id => base.some(b => b.id === id);
  const layersNeeded = base.some(b => warmthFit(b, t) === 'layer') || needsOuter(t) || ((rain || snow) && t >= 2);
  const topIsSweater = base.some(b => b.category === 'sweater');
  // What can go over the main pieces: cardigans and pieces tagged "Layering piece (goes over)" over a top or dress
  // (never over a sweater); jackets and coats over anything. A sweater is a main piece, not a layer.
  const overOK = p => p.category === 'jacket' || p.category === 'coat' || ((p.category === 'cardigan' || isOverLayer(p)) && !topIsSweater);
  const soft = p => p.category !== 'jacket' && p.category !== 'coat';
  const layerC = pool.filter(p => overOK(p) && !has(p.id) && festOK([...base, p]) && (!R.noOuter || soft(p)) && (layersNeeded ? wr(p)[1] >= Math.min(t, 4) - 1 : true));
  let layerOpts = pickBest(layerC.filter(p => t < 4 || !soft(p) || layerC.every(soft)), base, ctx, 6);
  if (rain || snow) layerOpts.sort((a, b) => soft(a) - soft(b));
  if (snow && !R.noOuter) layerOpts.sort((a, b) => (b.category === 'coat') - (a.category === 'coat'));
  if (t >= 4 && !R.noOuter) layerOpts.sort((a, b) => (b.category === 'coat') - (a.category === 'coat'));
  // A cardigan as an optional extra when no layer is needed.
  const optLayer = !layersNeeded && (t >= 1 || anyT(t)) ? layerOpts.find(soft) || null : null;
  const F = ctx.force || {};
  if (F.layer) layerOpts = [F.layer, ...layerOpts.filter(p => p.id !== F.layer.id)];
  const layer = F.layer || (layersNeeded ? layerOpts[0] || null : null);
  const withLayer = layer ? [...base, layer] : base;
  if (layersNeeded && !layer && base.some(b => warmthFit(b, t) === 'layer')) return null; // too light, nothing to put over
  const shoeTxt = p => (p.fabric || []).join(' ') + ' ' + (p.name || '') + ' ' + (p.notes || '') + ' ' + (p.kind || '');
  // Snow: no open shoes or suede, and boots first. Rain: no suede.
  let shoeC = pool.filter(p => p.category === 'shoes' && festOK([...base, p]) && !((rain || snow) && /suede/i.test(shoeTxt(p))) && !(snow && /sandal|flip|slide|espadrille|open.?toe/i.test(shoeTxt(p))));
  const shoeS = pickAccents(shoeC, withLayer, ctx, R.noShoes ? 3 : 6), shoeOpts = shoeS.map(x => x.c);
  if (snow) shoeOpts.sort((a, b) => /boot/i.test(shoeTxt(b)) - /boot/i.test(shoeTxt(a)));
  if (F.shoes) shoeOpts.unshift(F.shoes);
  const shoes = F.shoes || (R.noShoes ? null : shoeOpts[0] || null);
  const dressed = shoes ? [...withLayer, shoes] : withLayer;
  const bagS = R.noShoes ? [] : pickAccents(pool.filter(p => p.category === 'bag'), dressed, ctx, 3), bagOpts = bagS.map(x => x.c);
  const accS = pickAccents(pool.filter(p => p.category === 'accessory'), dressed, ctx, 8), accOpts = accS.map(x => x.c);
  // Wear the best accessory of each kind when it scores well: up to two pieces, earrings or necklace first.
  const accChosen = [], kinds = new Set(), notes = [];
  for (const x of accS) {
    if (accChosen.length >= 2 || x.score < 78) break;
    const k = x.c.kind || 'Other'; if (kinds.has(k)) continue;
    if (k === 'Scarf' && t < 2) continue;
    kinds.add(k); accChosen.push(x.c); notes.push(`${(x.c.name || x.c.kind || 'accessory').toLowerCase()}: ${x.reasons.slice(0, 2).join(', ') || 'goes with it'}`);
  }
  if (shoeS[0] && shoes && shoeS[0].reasons[0]) notes.unshift(`shoes: ${shoeS[0].reasons[0]}`);
  const bag = F.bag || (bagS[0] && bagS[0].score >= 75 ? bagS[0].c : null);
  if (F.acc && !accChosen.some(a => a.id === F.acc.id)) { accChosen.unshift(F.acc); if (accChosen.length > 2) accChosen.pop(); }
  // Hairstyles: ones tagged for this occasion (or untagged), your best-rated first.
  const hairOpts = pool.filter(p => p.category === 'hair' && (!p.occasions?.length || p.occasions.includes(occ))).sort((a, b) => ((b.fav ? 4 : 0) + (b.rating || 6)) - ((a.fav ? 4 : 0) + (a.rating || 6))).slice(0, 4);
  const hair = F.hair || (hairOpts[0] && ((hairOpts[0].rating || 0) >= 8 || hairOpts[0].fav) ? hairOpts[0] : null);
  return { layer, optLayer, shoes, hair, bag, acc: accChosen, notes, options: { layer: layerOpts.map(p => p.id), shoes: shoeOpts.map(p => p.id), bag: bagOpts.map(p => p.id), acc: accOpts.map(p => p.id), hair: hairOpts.map(p => p.id) } };
}

// items: all closet items; skip: Set of base signatures (saved or rejected); worn: Map itemId -> days since last worn
export function newCombos(items, ctx, skip, worn, max = 5) {
  const pool = eligible(items, ctx.occ, ctx.t, ctx.rain, ctx.seasonNow);
  // "Build around this": keep one piece in every suggestion, even if the weather or occasion wouldn't pick it.
  const must = ctx.must ? items.find(i => i.id === ctx.must) : null;
  if (must && !pool.includes(must)) pool.push(must);
  let tops = pool.filter(asMainTop);
  let bottoms = pool.filter(p => p.category === 'pants' || p.category === 'skirt');
  let dresses = pool.filter(p => p.category === 'dress');
  ctx = { ...ctx, force: {} };
  if (must) {
    const c = must.category;
    if (c === 'top' || c === 'sweater') { tops = [must]; dresses = []; }
    else if (c === 'cardigan' && dualTop(must)) { tops = [must]; dresses = []; }
    else if (c === 'cardigan') { ctx.force.layer = must; tops = tops.filter(p => p.category !== 'sweater'); }
    else if (c === 'pants' || c === 'skirt') { bottoms = [must]; dresses = []; }
    else if (c === 'dress') { dresses = [must]; tops = []; }
    else if (c === 'jacket' || c === 'coat') ctx.force.layer = must;
    else if (c === 'shoes') ctx.force.shoes = must;
    else if (c === 'bag') ctx.force.bag = must;
    else if (c === 'accessory') ctx.force.acc = must;
    else if (c === 'hair') ctx.force.hair = must;
  }
  const bases = [...dresses.map(d => [d])];
  for (const a of tops) for (const b of bottoms) if (!BOTTOMS.has(a.category) && festOK([a, b])) bases.push([a, b]);
  // Quick pass on the base alone, then fully dress the best ones.
  const quick = bases.filter(b => must || !skip.has(sig(b.map(p => p.id)))).map(b => {
    let s = scoreOutfit(b, ctx).score;
    if (!ctx.best) for (const p of b) { const d = worn.get(p.id); if (d != null && d < 7) s -= 6; }
    return { b, s };
  }).sort((x, y) => y.s - x.s).slice(0, ctx.best ? Math.max(120, max * 2) : 40);
  const out = [], uses = new Map(); let cardis = 0;
  for (const { b } of quick) {
    if (out.length >= max) break;
    if (!ctx.best && b.some(p => p !== must && (uses.get(p.id) || 0) >= 2)) continue;   // keep suggestions varied (not in Best overall)
    const d = dressBase(b, pool, ctx); if (!d) continue;
    let pieces = [...b, d.layer, d.shoes].filter(Boolean);
    let sc = scoreOutfit(pieces, ctx), added = false;
    if (sc.dressOff) continue;   // the pieces together are dressier (or more casual) than the occasion
    if (!d.layer && d.optLayer && cardis < Math.ceil(max / 2)) {
      const p2 = [...pieces, d.optLayer], s2 = scoreOutfit(p2, ctx);
      if (s2.score >= sc.score - 3) { d.layer = d.optLayer; pieces = p2; sc = s2; added = true; cardis++; sc.reasons = [`${(d.optLayer.name || (d.optLayer.catLabel || d.optLayer.category)).toLowerCase()} added over it (optional)`, ...sc.reasons]; }
    }
    out.push({ base: b.map(p => p.id), layer: d.layer?.id || null, layerOptional: added, shoes: d.shoes?.id || null, hair: d.hair?.id || null, bag: d.bag?.id || null, acc: d.acc.map(a => a.id), accNotes: d.notes, options: d.options, ...sc });
    b.forEach(p => uses.set(p.id, (uses.get(p.id) || 0) + 1));
  }
  return out.sort((x, y) => y.score - x.score);
}

// Weather levels (0 hot … 4 cold) an outfit's pieces can cover, counting its layer swaps.
export function weatherFit(o, byId) {
  const base = o.base.map(id => byId.get(id)).filter(Boolean); if (!base.length) return [];
  const layers = [o.chosen?.layer, ...(o.slots?.layer || [])].map(id => byId.get(id)).filter(Boolean);
  const out = [];
  for (let t = 0; t <= 4; t++) {
    if (base.some(p => warmthFit(p, t) === false)) continue;
    const needs = needsOuter(t) || base.some(p => warmthFit(p, t) === 'layer');
    if (needs && !layers.some(l => wr(l)[1] >= t - 1)) continue;
    out.push(t);
  }
  return out;
}

// Rank saved outfits for today.
export function rankSaved(outfits, byId, ctx, lastWornOutfit) {
  const R = rule(ctx.occ);
  return outfits.filter(o => !o.rejected).map(o => {
    const base = o.base.map(id => byId.get(id)).filter(Boolean);
    if (!base.length || base.some(p => p.hidden || p.status) || !oneBottom(base) || !oneTop(base)) return null;
    if (!festOcc(ctx.occ) && base.some(festOnly)) return null;
    if (ctx.occ !== ANY && o.occasions?.length && !o.occasions.includes(ctx.occ)) return null;
    if (!o.occasions?.length && base.some(p => !occTagOK(p, ctx.occ))) return null;   // untagged outfit with a piece tagged for other occasions
    if (!anyT(ctx.t) && o.weather?.length && !o.weather.includes(ctx.t)) return null;
    if (base.some(p => warmthFit(p, ctx.t) === false)) return null;
    const chosen = ['layer', 'shoes', 'bag'].map(k => byId.get(o.chosen?.[k])).filter(p => p && !p.status && (festOcc(ctx.occ) || !festOnly(p))).concat((o.chosen?.acc || []).map(id => byId.get(id)).filter(p => p && !p.status));
    let layer = chosen.find(p => !o.base.includes(p.id) && (['cardigan', 'jacket', 'coat'].includes(p.category) || isOverLayer(p)));
    const extra = [];
    if (!layer && (needsOuter(ctx.t) || base.some(p => warmthFit(p, ctx.t) === 'layer'))) {
      const opt = (o.slots?.layer || []).map(id => byId.get(id)).filter(p => p && wr(p)[1] >= ctx.t - 1);
      if (opt[0]) { layer = opt[0]; extra.push(opt[0]); } else if (base.some(p => warmthFit(p, ctx.t) === 'layer')) return null;
    }
    const pieces = [...base, ...chosen, ...extra];
    const sc = scoreOutfit(pieces, ctx);
    if (sc.dressOff && !o.occasions?.length) return null;   // untagged and too dressy or too casual for this occasion
    let rank = sc.score + (o.rating ? (o.rating / 2 - 3) * 6 : 0);
    const d = lastWornOutfit.get(o.id); if (d != null && d < 7) rank -= 30;
    if (!o.occasions?.length) rank -= 5;
    if (o.seasons?.length && ctx.seasonNow !== ANY && !(anyT(ctx.t) && !ctx.seasonNow) && !(ctx.seasonNow ? o.seasons.includes(ctx.seasonNow) : o.seasons.some(s => SEASON_FOR[ctx.t].includes(s)))) rank -= 20;
    return { o, rank, todayLayer: extra[0]?.id || null, ...sc };
  }).filter(Boolean).sort((a, b) => b.rank - a.rank);
}


// ---- capsule: the set of pieces that makes the most outfits together ----
// compatible(a, b) is passed in (colour pairing + shared dressiness). Greedy: add the piece that unlocks the most.
export function buildCapsule(items, size, season, compatible, scoreOf) {
  const core = items.filter(it => !it.hidden && !it.status && ['top', 'sweater', 'pants', 'skirt', 'dress', 'jacket', 'coat', 'shoes'].includes(it.category) && (!it.seasons?.length || !season || it.seasons.includes(season)));
  const isTop = p => p.category === 'top' || p.category === 'sweater', isBot = p => p.category === 'pants' || p.category === 'skirt';
  const chosen = [], cold = season === 'Winter' || season === 'Fall';
  const outfitsIn = set => { let n = 0; const T = set.filter(isTop), B = set.filter(isBot); for (const t of T) for (const b of B) if (compatible(t, b)) n++; return n + set.filter(p => p.category === 'dress').length; };
  while (chosen.length < size) {
    let best = null;
    for (const c of core) {
      if (chosen.includes(c)) continue;
      let g;
      if (isTop(c)) g = chosen.filter(isBot).filter(b => compatible(c, b)).length + 0.4;
      else if (isBot(c)) g = chosen.filter(isTop).filter(t => compatible(t, c)).length + 0.4;
      else if (c.category === 'dress') g = 1.2;
      else if (c.category === 'shoes') g = chosen.some(p => p.category === 'shoes') ? 0.3 : 2.5;
      else g = chosen.some(p => ['jacket', 'coat'].includes(p.category)) ? 0.4 : (cold ? 2.5 : 0.8);
      g += (scoreOf(c) - 50) / 100 + (c.fav ? 0.3 : 0) + ((c.rating || 6) / 2 - 3) * 0.15;
      if (!best || g > best.g) best = { c, g };
    }
    if (!best) break;
    chosen.push(best.c);
  }
  return { pieces: chosen, outfits: outfitsIn(chosen) };
}
