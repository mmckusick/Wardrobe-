import { db, uid, exportAll, importAll } from './db.js';
import * as ML from './ml.js';
import { hexToLab, labToHex, colourName, paletteProfile, scoreItem, contrastLevel, rgbToHex, deltaE00, rgbToLab } from './color.js';
import * as OF from './outfits.js';
import * as LR from './learn.js';
import { analyse, findPieces, pieceAt, readPiece, readHanger, combineMasks } from './analysis.js';
import * as GP from './gaps.js';
import * as BD from './board.js';

// ---------- Vocabulary ----------
// Item types. Built-in ones plus your own; each of yours "works like" a built-in role so outfits know how to use it.
const BUILTIN = [['top', 'Top'], ['sweater', 'Sweater'], ['cardigan', 'Cardigan'], ['pants', 'Pants'], ['skirt', 'Skirt'], ['dress', 'Dress'], ['romper', 'Romper / jumpsuit'], ['jacket', 'Jacket'], ['coat', 'Coat'], ['shoes', 'Shoes'], ['bag', 'Bag'], ['accessory', 'Accessory'], ['hair', 'Hairstyle']];
const BUILTIN_ROLE = { romper: 'dress' };
const ROLES_FOR_TYPES = [['top', 'Top'], ['sweater', 'Warm top (like a sweater, worn on its own)'], ['cardigan', 'Layer over a top or dress (like a cardigan)'], ['pants', 'Bottom, pants-like'], ['skirt', 'Bottom, skirt-like'], ['dress', 'One-piece (dress, jumpsuit)'], ['jacket', 'Outer layer (jacket)'], ['coat', 'Warm outer layer (coat)'], ['shoes', 'Shoes'], ['bag', 'Bag'], ['accessory', 'Accessory']];
const CATS = [], CATNAME = {}, ROLE = {};
function rebuildCats() {
  CATS.length = 0; for (const k in CATNAME) delete CATNAME[k]; for (const k in ROLE) delete ROLE[k];
  for (const [k, n] of BUILTIN) { CATS.push([k, n]); CATNAME[k] = n; ROLE[k] = BUILTIN_ROLE[k] || k; }
  for (const c of S.meta.cats || []) { CATS.push([c.key, c.name]); CATNAME[c.key] = c.name; ROLE[c.key] = c.role; }
}
const roleOf = k => ROLE[k] || k;
// What the outfit logic sees: same item, with its type swapped for the role it works like.
const LI = i => { if (!i) return i; const r = roleOf(i.category); return r === i.category ? i : { ...i, category: r, realCat: i.category, catLabel: (CATNAME[i.category] || r).toLowerCase() }; };
const Litems = () => S.items.map(LI);
// Your own extra options on tag rows (fabric, pattern, accessory kind, hairstyle…)
const extraOpts = k => S.meta.extraOpts?.[k] || [];
const WARMTH = ['Hot 24°+', 'Warm 18–24°', 'Mild 12–18°', 'Cool 5–12°', 'Cold under 5°'];
const DRESS = ['Home', 'Casual', 'Put-together', 'Dressy', 'Formal'];
const SEASONS = ['Spring', 'Summer', 'Fall', 'Winter'];
const DEFAULT_OCC = ['Cozy day', 'Regular casual', 'Daytime out', 'Work', 'Evening out', 'Spiritual events', 'Active indoor', 'Active outside', 'Professional event', 'Formal event', 'Date night', 'Beach', 'Summer casual', 'Festival / dress up'];
const FABRIC = ['Cotton', 'Linen', 'Wool', 'Cashmere', 'Silk', 'Denim', 'Knit', 'Jersey', 'Fleece', 'Leather', 'Suede', 'Velvet', 'Synthetic', 'Blend'];
const PATTERN = ['Solid', 'Stripe', 'Check / plaid', 'Floral', 'Print', 'Texture', 'Colour block'];
const FIT = ['Fitted', 'Relaxed', 'Oversized', 'Flowy', 'Tucked in', 'Half-tucked', 'Belted'];
const LEN = {
  top: ['Cropped', 'Waist', 'Hip', 'Long'], cardigan: ['Cropped', 'Waist', 'Hip', 'Long'], sweater: ['Cropped', 'Waist', 'Hip', 'Long'], jacket: ['Cropped', 'Waist', 'Hip', 'Long'],
  skirt: ['Mini', 'Knee', 'Mid-calf', 'Midi', 'Maxi'], dress: ['Mini', 'Knee', 'Mid-calf', 'Midi', 'Maxi'], pants: ['Shorts', 'Cropped', 'Ankle', 'Full length'], coat: ['Hip', 'Knee', 'Long'],
};
const RISE = ['Low', 'Mid', 'High'];
const FITB = [...FIT, 'Wide / flared', 'Slim'], fitOpts = c => ['pants', 'skirt'].includes(c) ? FITB : FIT;
const SHOEW = ['Chunky', 'Medium', 'Slim / delicate'], NLEN = ['Short / choker', 'Pendant', 'Long chain'];
const NECK = ['Crew', 'V-neck', 'Scoop', 'Square', 'Boat', 'High / turtle', 'Collar', 'Cowl', 'Off-shoulder', 'Sweetheart'];
const SLEEVE = ['Sleeveless', 'Short', 'Elbow', '3/4', 'Long'];
const DEPTH = ['High', 'Medium', 'Low'];
const HAIR_BASE = ['Down', 'Half up', 'Ponytail', 'Low bun', 'High bun', 'Braid', 'Clipped back', 'Up-do', 'Covered / hat'];
const hairOpts = () => [...HAIR_BASE, ...extraOpts('hair')];
const KINDS = ['Earrings', 'Necklace', 'Bracelet', 'Watch', 'Ring', 'Scarf', 'Belt', 'Hat', 'Glasses', 'Hair accessory', 'Other'];
const EXTRAS = ['Moves well', 'Festival', 'Festival only', 'Base layer (goes under)', 'Layering piece (goes over)', 'Also worn as a main top', 'Sheer'];
const extrasFor = c => EXTRAS.filter(e => e !== 'Also worn as a main top' || c === 'cardigan').filter(e => e !== 'Layering piece (goes over)' || c !== 'cardigan');
const ROLES = [['main', 'Main palette'], ['neutral', 'Neutrals'], ['caution', 'Use with caution'], ['avoid', 'Avoid'], ['skip', 'Skip']];
const SEASON12 = ['Bright Spring', 'True Spring', 'Light Spring', 'Light Summer', 'True Summer', 'Soft Summer', 'Soft Autumn', 'True Autumn', 'Deep Autumn', 'Deep Winter', 'True Winter', 'Bright Winter'];
const has = (cats, c) => cats.includes(c);

// ---------- State ----------
const S = { stack: [], outfits: [], wears: [], tab: 'closet', items: [], meta: {}, filter: 'all', sort: 'new', showHidden: false, urls: new Map(), ed: null, queue: [] };
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inFrame = (() => { try { return self !== top; } catch { return true; } })();

async function loadAll() {
  S.items = (await db.all('items')).sort((a, b) => b.created - a.created);
  for (const k of ['palette', 'contrast', 'occasions', 'lastTags', 'season']) S.meta[k] = await db.get('meta', k);
  S.meta.palette ||= { cards: [], combine: true };
  S.meta.occasions ||= [...DEFAULT_OCC];
  if (!S.meta.occasions.some(n => /festival|dress[- ]?up|costume|rave/i.test(n))) { S.meta.occasions.push('Festival / dress up'); db.put('meta', S.meta.occasions, 'occasions').catch(() => {}); }
  S.meta.contrast ||= {};
  for (const k of ['cats', 'extraOpts', 'pairs', 'plan', 'trip', 'lastBackup']) S.meta[k] = await db.get('meta', k);
  // Types made before roles were guessed default to "top": fix the ones whose name says otherwise (jeans, skirts…).
  { const fixed = []; for (const c of S.meta.cats || []) { const g = guessRole(c.name); if (g && g !== c.role && (c.role === 'top' || ['pants', 'skirt'].includes(g))) { c.role = g; fixed.push(c.name); } }
    if (fixed.length) { await saveMeta('cats'); setTimeout(() => toast(`Fixed how ${fixed.join(', ')} ${fixed.length > 1 ? 'work' : 'works'} in outfits`, 3500), 800); } }
  rebuildCats();
  for (const k of ['today', 'rejected', 'skipToday', 'rejectedLooks', 'guideDone', 'body', 'styleRules']) S.meta[k] = await db.get('meta', k);
  S.outfits = (await db.all('outfits')).sort((a, b) => b.created - a.created);
  if (!(await db.get('meta', 'looks1'))) {
    const bySig = new Map(); for (const o of [...S.outfits].sort((a, b) => a.created - b.created)) { if (!o.base?.length) continue; const k = OF.sig(o.base); if (!bySig.has(k)) bySig.set(k, o); else if (!o.parent) { o.parent = bySig.get(k).id; await db.put('outfits', o); } }
    await db.put('meta', true, 'looks1');
  }
  if (!(await db.get('meta', 'looks2')) && false) {
    const wears = await db.all('wears');
    for (const o of [...S.outfits]) {
      if (o.parent || !o.base?.length) continue;
      const ex = [o.chosen?.layer, o.chosen?.shoes, o.chosen?.bag, o.chosen?.hair, ...(o.chosen?.acc || [])].filter(Boolean);
      if (!ex.length) continue;  // main pieces only (even with photos) stays a base outfit
      const lk = { ...structuredClone(o), id: uid(), parent: o.id, name: 'Look 1', created: (o.created || Date.now()) + 1 };
      await db.put('outfits', lk); S.outfits.push(lk);
      for (const w of wears) if (w.outfitId === o.id) { w.outfitId = lk.id; await db.put('wears', w); }
      Object.assign(o, { chosen: { layer: null, shoes: null, bag: null, acc: [], hair: null }, photos: [], rating: null, coverKey: null, cover: 0 }); delete o.coverKey;
      await db.put('outfits', o);
    }
    S.outfits.sort((a, b) => b.created - a.created);
    await db.put('meta', true, 'looks2');
  }
  if (!(await db.get('meta', 'looks4'))) {
    // Looks made automatically from an outfit's suggested extras go back into the outfit: a look is something you add.
    const wears = await db.all('wears');
    for (const k of [...S.outfits]) {
      if (!k.parent || k.name !== 'Look 1') continue; const b = S.outfits.find(x => x.id === k.parent); if (!b || (k.created || 0) - (b.created || 0) !== 1) continue;
      b.photos = [...(b.photos || []), ...(k.photos || [])]; if (k.rating && !b.rating) b.rating = k.rating; if (k.coverKey && !b.coverKey) { b.coverKey = k.coverKey; b.cover = k.cover; } if (k.notes && !b.notes) b.notes = k.notes;
      for (const s of ['layer', 'shoes', 'bag', 'acc', 'hair']) b.slots[s] = [...new Set([...(b.slots?.[s] || []), ...(k.slots?.[s] || [])])];
      await db.put('outfits', b); await db.del('outfits', k.id); S.outfits = S.outfits.filter(x => x !== k);
      for (const w of wears) if (w.outfitId === k.id) { w.outfitId = b.id; await db.put('wears', w); }
    }
    // Base outfits are the main pieces; their old picked extras stay as swap options.
    for (const b of S.outfits) { if (b.parent) continue; const ex = [b.chosen?.layer, b.chosen?.shoes, b.chosen?.bag, b.chosen?.hair, ...(b.chosen?.acc || [])].filter(Boolean); if (!ex.length) continue;
      for (const s of ['layer', 'shoes', 'bag', 'hair']) if (b.chosen[s]) b.slots[s] = [...new Set([...(b.slots?.[s] || []), b.chosen[s]])];
      b.slots.acc = [...new Set([...(b.slots?.acc || []), ...(b.chosen.acc || [])])]; b.chosen = { layer: null, shoes: null, bag: null, acc: [], hair: null }; await db.put('outfits', b); }
    await db.put('meta', true, 'looks4'); await db.put('meta', true, 'looks3');
  }
  if (!(await db.get('meta', 'looks3'))) {
    const wears = await db.all('wears');
    for (const k of [...S.outfits]) {
      if (!k.parent) continue; const b = S.outfits.find(x => x.id === k.parent); if (!b) { delete k.parent; await db.put('outfits', k); continue; }
      if ([k.chosen?.layer, k.chosen?.shoes, k.chosen?.bag, k.chosen?.hair, ...(k.chosen?.acc || [])].some(Boolean)) continue;
      b.photos = [...(b.photos || []), ...(k.photos || [])]; if (!b.rating && k.rating) b.rating = k.rating; if (!b.coverKey && k.coverKey) b.coverKey = k.coverKey;
      await db.put('outfits', b); await db.del('outfits', k.id); S.outfits = S.outfits.filter(x => x !== k);
      for (const w of wears) if (w.outfitId === k.id) { w.outfitId = b.id; await db.put('wears', w); }
    }
    await db.put('meta', true, 'looks3');
  }
  S.wears = await db.all('wears');
  // Ratings moved from 5 stars to a score out of 10.
  if (!(await db.get('meta', 'r10'))) {
    for (const it of S.items) if (it.rating) { it.rating = Math.min(10, it.rating * 2); await db.put('items', it); }
    for (const o of S.outfits) { let ch = false; if (o.rating) { o.rating = Math.min(10, o.rating * 2); ch = true; } for (const p of o.photos || []) if (p.rating) { p.rating = Math.min(10, p.rating * 2); ch = true; } if (ch) await db.put('outfits', o); }
    await db.put('meta', true, 'r10');
  }
}
const R10 = n => n ? `${n}/10` : '';
// Rating row out of 10. attr: data attribute name, v: current value.
const rate10 = (attr, v) => `<div class="r10">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button data-${attr}="${n}" class="${v === n ? 'on' : v >= n ? 'in' : ''}" aria-label="${n} out of 10">${n}</button>`).join('')}</div>`;
const saveMeta = k => db.put('meta', S.meta[k], k);
const profile = () => paletteProfile(S.meta.palette);
const contrast = () => S.meta.contrast.override || contrastLevel(S.meta.contrast)?.level || null;
const klass = s => s >= 80 ? 'great' : s >= 65 ? 'good' : s >= 50 ? 'mixed' : 'off';

async function imgURL(key) {
  if (S.urls.has(key)) return S.urls.get(key);
  const b = await db.get('images', key); if (!b) return '';
  const u = URL.createObjectURL(b); S.urls.set(key, u); return u;
}
function dropURL(key) { const u = S.urls.get(key); if (u) { URL.revokeObjectURL(u); S.urls.delete(key); } }

function toast(msg, ms = 2600) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), ms); }
function sheet(html, onMount) {
  const sc = document.createElement('div'); sc.className = 'scrim';
  sc.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
  sc.addEventListener('click', e => { if (e.target === sc) sc.remove(); });
  document.body.append(sc); onMount?.(sc.firstElementChild, () => sc.remove()); return sc;
}
function ask(title, body, yes = 'OK', no = 'Cancel', danger = false) {
  return new Promise(res => sheet(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row" style="margin-top:16px"><button class="btn grow" data-n>${esc(no)}</button><button class="btn grow ${danger ? 'danger' : 'pri'}" data-y>${esc(yes)}</button></div>`,
    (el, close) => { el.querySelector('[data-y]').onclick = () => { close(); res(true); }; el.querySelector('[data-n]').onclick = () => { close(); res(false); }; }));
}
// A sheet with a few choices; resolves with the chosen key, or null.
function choose(title, opts) {
  return new Promise(res => sheet(`<h2>${esc(title)}</h2><div style="display:grid;gap:10px;margin-top:12px">${opts.map(([k, l, d]) => `<button class="btn" data-ch="${esc(k)}" style="text-align:left;flex-direction:column;align-items:flex-start"><b>${esc(l)}</b>${d ? `<span class="small">${esc(d)}</span>` : ''}</button>`).join('')}<button class="btn ghost" data-ch="">Cancel</button></div>`,
    (el, close) => el.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { close(); res(b.dataset.ch || null); }), () => res(null)));
}
function pick(input) { return new Promise(res => { const el = $(input); el.value = ''; el.onchange = () => res([...el.files]); el.click(); }); }
// Camera or photo library for a single photo.
function pickPhoto(title = 'Add a photo') { return new Promise(res => sheet(`<h2>${esc(title)}</h2><div class="row" style="margin-top:10px"><button class="btn pri grow" id="ppCam">📷 Take a photo</button><button class="btn grow" id="ppGal">🖼 From my photos</button></div>`, (el, close) => {
  el.querySelector('#ppCam').onclick = () => { close(); pick('#camIn').then(res); };
  el.querySelector('#ppGal').onclick = () => { close(); pick('#photoIn').then(res); };
})); }

// ---------- Navigation ----------
function setTab(t) {
  if (t === 'add') return startAdd();
  S.tab = t; S.ed = null; S.stack = []; render();
}
$('#nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
addEventListener('popstate', () => { if (S.stack.length) { const from = S.tab; S.tab = S.stack.pop(); if (from === 'edit') S.ed = null; if (from === 'pick') S.pk = null; if (from === 'outfit') S.od = null; if (from === 'photo') S.pv = null; if (from === 'tryon') S.tb = null; render(); } });
function go(t) { S.stack.push(S.tab); S.tab = t; history.pushState({ t }, ''); render(); }

// Where the picture sits inside a canvas shown with object-fit: contain (it can be letterboxed), so taps land on the right pixel.
function fitRect(cv) {
  const r = cv.getBoundingClientRect(); if (!cv.width || !cv.height) return r;
  const s = Math.min(r.width / cv.width, r.height / cv.height), w = cv.width * s, h = cv.height * s, left = r.left + (r.width - w) / 2, top = r.top + (r.height - h) / 2;
  return { left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top };
}
const MAIN_TABS = ['closet', 'outfits', 'me'];
function goBack() {
  const before = S.tab;
  if (S.stack.length) { history.back(); setTimeout(() => { if (S.tab === before && S.stack.length) { S.tab = S.stack.pop(); render(); } }, 350); }
  else setTab({ outfit: 'outfits', olist: 'outfits', photo: 'outfits', tryon: 'outfits', fromphoto: 'outfits', check: 'me', contrast: 'me', 'palette-review': 'me' }[S.tab] || 'closet');
}
function render() {
  { const hb = $('#hback'); if (hb) { hb.hidden = MAIN_TABS.includes(S.tab); hb.onclick = goBack; } }
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#headx').innerHTML = '';
  scrollTo(0, 0);
  ({ closet: renderCloset, outfits: renderOutfits, me: renderMe, edit: renderEdit, 'palette-review': renderReview, contrast: renderContrast, outfit: renderOutfit, pick: renderPick, photo: renderPhoto, tryon: renderTryon, fromphoto: renderFromPhoto, check: renderCheck, olist: () => renderOutfits(true) })[S.tab]();
}

// ---------- Forgotten favourites, storing, goes-with, repeats, what you wear, side by side ----------
function favNudge() {
  const c = todayCtx(), pool = OF.eligible(Litems(), c.occ, c.t, c.rain, c.seasonNow).filter(p => !['hair', 'accessory', 'bag'].includes(p.category));
  const ids = new Set(pool.map(p => p.id));
  const favs = S.items.filter(i => ids.has(i.id) && (i.fav || (i.rating || 0) >= 8) && !i.status && !i.hidden)
    .map(i => ({ i, d: i.lastWorn ? daysSince(i.lastWorn) : daysSince(new Date(i.created || Date.now()).toISOString().slice(0, 10)) }))
    .filter(x => x.d != null && x.d >= 30).sort((a, b) => b.d - a.d).slice(0, 2);
  if (!favs.length) return '';
  return `<div class="card nudge favn"><div class="grow"><b>Haven't worn in a while</b><div class="row" style="margin-top:6px">${favs.map(({ i, d }) => `<button class="fnbtn" data-fn="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt=""><span class="small">${i.lastWorn ? `${d} days` : 'not worn yet'}<br><b>Build around it</b></span></button>`).join('')}</div></div></div>`;
}
function storeSheet() {
  const sel = new Set(); const list = S.items.filter(i => !i.status || i.status === 'stored');
  sheet(`<h2>Store a season</h2><p class="small">Pick what's going into storage. Stored pieces leave the closet view and suggestions until you bring them back.</p>
    <div class="chips" style="margin:8px 0">${SEASONS.map(s => `<button class="chip" data-ss="${s}">All ${s.toLowerCase()} pieces</button>`).join('')}</div>
    <div class="grid" id="stGrid"></div><div class="row" style="margin-top:12px"><span class="small grow" id="stN">0 picked</span><button class="btn" id="stC">Cancel</button><button class="btn pri" id="stS">Store</button></div>`, async (el, close) => {
    const g = el.querySelector('#stGrid'), upd = () => { g.querySelectorAll('[data-sid]').forEach(b => b.classList.toggle('sel', sel.has(b.dataset.sid))); el.querySelector('#stN').textContent = `${sel.size} picked`; };
    g.innerHTML = list.filter(i => i.status !== 'stored').map(i => `<button class="tile" data-sid="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt=""></button>`).join('');
    g.querySelectorAll('[data-sid]').forEach(b => b.onclick = () => { sel.has(b.dataset.sid) ? sel.delete(b.dataset.sid) : sel.add(b.dataset.sid); upd(); });
    // Only pieces tagged for that season alone, so all-year pieces stay out.
    el.querySelectorAll('[data-ss]').forEach(b => b.onclick = () => { for (const i of list) if (i.status !== 'stored' && i.seasons?.length && i.seasons.every(s => s === b.dataset.ss || (b.dataset.ss === 'Summer' && s === 'Spring') || (b.dataset.ss === 'Winter' && s === 'Fall'))) sel.add(i.id); upd(); });
    el.querySelector('#stC').onclick = close;
    el.querySelector('#stS').onclick = async () => { for (const id of sel) { const it = S.items.find(i => i.id === id); it.status = 'stored'; await db.put('items', it); } close(); toast(`${sel.size} stored`); render(); };
    for (const im of g.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
  });
}
function bringBackSheet() {
  const list = S.items.filter(i => i.status === 'stored'), sel = new Set();
  sheet(`<h2>Bring back from storage</h2><div class="chips" style="margin:8px 0"><button class="chip" data-bb="all">Everything</button>${SEASONS.map(s => `<button class="chip" data-bb="${s}">${s} pieces</button>`).join('')}</div>
    <div class="grid" id="bbGrid">${list.map(i => `<button class="tile" data-bid="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt=""></button>`).join('')}</div>
    <div class="row" style="margin-top:12px"><span class="small grow" id="bbN">0 picked</span><button class="btn" id="bbC">Cancel</button><button class="btn pri" id="bbS">Bring back</button></div>`, async (el, close) => {
    const upd = () => { el.querySelectorAll('[data-bid]').forEach(b => b.classList.toggle('sel', sel.has(b.dataset.bid))); el.querySelector('#bbN').textContent = `${sel.size} picked`; };
    el.querySelectorAll('[data-bid]').forEach(b => b.onclick = () => { sel.has(b.dataset.bid) ? sel.delete(b.dataset.bid) : sel.add(b.dataset.bid); upd(); });
    el.querySelectorAll('[data-bb]').forEach(b => b.onclick = () => { for (const i of list) if (b.dataset.bb === 'all' || !i.seasons?.length || i.seasons.includes(b.dataset.bb)) sel.add(i.id); upd(); });
    el.querySelector('#bbC').onclick = close;
    el.querySelector('#bbS').onclick = async () => { for (const id of sel) { const it = S.items.find(i => i.id === id); it.status = null; await db.put('items', it); } close(); toast(`${sel.size} back in the closet`); render(); };
    for (const im of el.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
  });
}
// How many main pieces each item works with, and how many saved outfits it's in.
function goesWithAll() {
  if (S._gw && S._gwKey === S.items.length + ':' + S.outfits.length + ':' + (S.items.reduce((s, i) => s + (i.updated || 0), 0))) return S._gw;
  const L = Litems().filter(i => !i.hidden), M = new Map();
  const tops = L.filter(i => ['top', 'sweater'].includes(i.category)), bots = L.filter(i => OF.BOTTOMS.has(i.category)), dresses = L.filter(i => i.category === 'dress');
  const layers = L.filter(i => ['cardigan', 'jacket', 'coat'].includes(i.category)), shoes = L.filter(i => i.category === 'shoes');
  const mains = [...tops, ...dresses];
  const partners = i => {
    if (['top', 'sweater'].includes(i.category)) return bots;
    if (OF.BOTTOMS.has(i.category)) return tops;
    if (i.category === 'dress') return [...shoes, ...layers];
    if (['cardigan', 'jacket', 'coat', 'shoes'].includes(i.category)) return mains;
    return [];
  };
  for (const i of L) {
    if (['hair', 'accessory', 'bag'].includes(i.category)) continue;
    const n = partners(i).filter(p => p.id !== i.id && GP.pairs(i, p)).length;
    const saved = S.outfits.filter(o => o.base.includes(i.id) || Object.values(o.chosen || {}).flat().includes(i.id)).length;
    M.set(i.id, { n, saved, of: partners(i).length });
  }
  S._gw = M; S._gwKey = S.items.length + ':' + S.outfits.length + ':' + (S.items.reduce((s, i) => s + (i.updated || 0), 0));
  return M;
}
// A piece you may already own: same kind, nearly the same main colour.
function similarOwned(it) {
  const h = it.colours?.[0]?.hex; if (!h) return [];
  const r = roleOf(it.category), lab = hexToLab(h);
  return S.items.filter(o => o.id !== it.id && roleOf(o.category) === r && o.colours?.[0]?.hex && deltaE00(lab, hexToLab(o.colours[0].hex)) < 7);
}
// Which palette colours you wear, from the last 90 days of logged wears.
async function wearColoursHTML() {
  const P = S.meta.palette; const sw = (P?.cards || []).filter(c => c.role === 'main' || c.role === 'neutral').flatMap(c => c.swatches);
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), ws = S.wears.filter(w => w.date >= since);
  if (!sw.length || ws.length < 3) return `<details class="tip"><summary>ⓘ Colours you wear</summary><p class="small">${!sw.length ? 'Add your palette under Colour & me to see which of its colours you wear.' : 'Log a few more wears and a chart of the colours you wear most shows here.'}</p></details>`;
  const M = byId(), labs = sw.map(hexToLab), tally = new Array(sw.length).fill(0); let off = 0, tot = 0;
  const AREA = { dress: 1, top: 0.6, sweater: 0.6, pants: 0.5, skirt: 0.45, cardigan: 0.45, jacket: 0.5, coat: 0.7, shoes: 0.12 };
  for (const w of ws) for (const id of w.items) { const p = M.get(id); if (!p || !AREA[p.category]) continue;
    for (const c of p.colours || []) { const l = hexToLab(c.hex), a = AREA[p.category] * (c.share || 1); let bi = -1, bd = 1e9; labs.forEach((s, i) => { const d = deltaE00(l, s); if (d < bd) { bd = d; bi = i; } }); tot += a; if (bd < 14) tally[bi] += a; else off += a; } }
  const rows = sw.map((h, i) => ({ h, v: tally[i] })).filter(r => r.v > 0).sort((a, b) => b.v - a.v).slice(0, 8), max = rows[0]?.v || 1;
  const never = sw.filter((h, i) => !tally[i]);
  return `<div class="card"><h3 style="margin:0 0 8px">Colours you wear <span class="small">· last 90 days, ${ws.length} wears</span></h3>
    ${rows.map(r => `<div class="wbar"><i class="dot" style="background:${r.h}"></i><span class="small wname">${esc(colourName(hexToLab(r.h)))}</span><span class="wtrack"><span style="width:${Math.round(r.v / max * 100)}%;background:${r.h}"></span></span><span class="small">${Math.round(r.v / tot * 100)}%</span></div>`).join('')}
    ${off / (tot || 1) > 0.05 ? `<p class="small" style="margin-top:6px">${Math.round(off / tot * 100)}% was in colours outside your palette.</p>` : ''}
    ${never.length ? `<p class="small" style="margin-top:8px">Not worn lately:</p><div class="row" style="flex-wrap:wrap;gap:4px">${never.slice(0, 16).map(h => `<i class="dot big" style="background:${h}" title="${esc(colourName(hexToLab(h)))}"></i>`).join('')}</div>` : ''}</div>`;
}
// Two outfits next to each other.
async function compareSheet(first) {
  const M = byId(), ctx = ctxFor(todayCtx()); const pool = S.outfits.filter(o => o.id !== first.o?.id);
  const colFor = async x => { const ids = x.o ? outfitPieces(x.o, M).map(p => p.id) : x.ids; const pcs = ids.map(id => M.get(id)).filter(Boolean); const r = OF.scoreOutfit(pcs, ctx);
    return `<div class="cmpcol">${await collage(ids, x.o ? coverOf(x.o) : null)}<div class="ometa"><span class="grow">${esc(x.name)}</span><b class="${klass(r.score)}">${r.score}</b></div>
      ${[['Harmony', r.parts.harmony], ['Palette', r.parts.palette], ['Contrast', r.parts.contrast], ['Styling', r.parts.style]].map(([n, v]) => `<div class="cmprow"><span class="small grow">${n}</span><b class="${klass(v)}">${v}</b></div>`).join('')}
      <p class="small" style="margin-top:6px">${esc((r.reasons || [])[0] || '')}</p>${x.o ? `<button class="btn sm" data-cw="${esc(x.o.id)}" style="width:100%;margin-top:6px">Wearing this</button>` : ''}</div>`; };
  const show = async second => sheet(`<h2>Side by side</h2><div class="cmp">${await colFor(first)}${await colFor(second)}</div>`, (el, close) => {
    el.querySelectorAll('[data-cw]').forEach(b => b.onclick = () => { const o = S.outfits.find(x => x.id === b.dataset.cw); close(); logWear(o, outfitPieces(o, M).map(p => p.id)); });
  });
  if (!pool.length) { toast('Save another outfit to compare'); return; }
  sheet(`<h2>Compare with…</h2><div class="grid" id="cmpG">${pool.map(o => `<button class="tile" data-cmp="${esc(o.id)}"><img data-img="${esc(coverOf(o) || (o.base[0] + '_thumb'))}" alt=""><span class="iname">${esc(o.name || (o.occasions || []).join(', ') || 'Outfit')}</span></button>`).join('')}</div>`, async (el, close) => {
    el.querySelectorAll('[data-cmp]').forEach(b => b.onclick = () => { const o = S.outfits.find(x => x.id === b.dataset.cmp); close(); show({ o, name: o.name || (o.occasions || []).join(', ') || 'Saved outfit' }); });
    for (const im of el.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
  });
}

// ---------- Two photos per item: on a hanger and on you ----------
const KIND = { hanger: 'On a hanger / flat', worn: 'On me' };
const otherKind = k => k === 'worn' ? 'hanger' : 'worn';
function itemPhotosHTML(ed) {
  if (ed.editingAlt) return '';
  const it = ed.item, mk = it.mainKind || 'hanger', has = ed.alt || (it.alt && !ed.altRemoved);
  const altSrc = ed.alt ? ed.alt.cut.toDataURL('image/png') : '';
  return `<div class="tagrow"><label>Photos of this item <span class="small">· the main one shows in your closet; "On me" is used when trying outfits on</span></label>
    <div class="row iph">
      <div class="iphc main"><div class="iphimg">${ed.cut ? `<img src="${ed.cut.toDataURL('image/png')}" alt="">` : ''}</div><span class="small"><b>Main</b></span>
        <div class="chips">${['hanger', 'worn'].map(k => `<button class="chip ${mk === k ? 'on' : ''}" data-mk="${k}">${KIND[k]}</button>`).join('')}</div></div>
      ${has ? `<div class="iphc"><div class="iphimg"><img ${altSrc ? `src="${altSrc}"` : `data-altimg="${esc(it.id)}_alt_thumb"`} alt=""></div><span class="small">${KIND[ed.alt?.kind || it.alt.kind]}</span>
        <div class="row"><button class="btn sm" id="altEdit">Edit</button><button class="btn sm" id="altMain">Make main</button><button class="btn sm ghost" id="altDel">Remove</button></div></div>`
      : `<button class="iphc iphadd" id="altAdd"><span>+</span><span class="small">Add ${otherKind(mk) === 'worn' ? 'an on-me' : 'a hanger'} version</span></button>`}
    </div></div>`;
}
async function cutoutFrom(file) {
  let img = await ML.loadImage(file, 1024); const mask = await ML.removeBackground(img);
  const g = ML.autoGains(img, mask); if (g) img = ML.applyGains(img, g);
  return { img, mask, cut: ML.renderCutout(img, mask) };
}
function bindItemPhotos(ed) {
  const it = ed.item;
  view.querySelectorAll('[data-altimg]').forEach(async im => im.src = await imgURL(im.dataset.altimg));
  view.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => { it.mainKind = b.dataset.mk; if (ed.alt) ed.alt.kind = otherKind(it.mainKind); else if (it.alt) it.alt.kind = otherKind(it.mainKind); renderEdit(true); });
  $('#altAdd') && ($('#altAdd').onclick = async () => {
    const [f] = await pickPhoto(otherKind(it.mainKind || 'hanger') === 'worn' ? 'Photo of you wearing it' : 'Photo on a hanger or laid flat'); if (!f) return;
    ed.status = 'Removing background…'; renderEditStatus();
    try { ed.alt = { ...(await cutoutFrom(f)), kind: otherKind(it.mainKind || 'hanger') }; ed.altRemoved = false; ed.status = 'Second photo added. Use Crop or Erase on it after making it main, if needed. Tap Save to keep it.'; }
    catch (e) { ed.status = 'Could not read that photo: ' + e.message; }
    renderEdit(true);
  });
  $('#altDel') && ($('#altDel').onclick = () => { ed.alt = null; ed.altRemoved = true; renderEdit(true); });
  $('#altMain') && ($('#altMain').onclick = async () => {
    const alt = await loadAlt(ed); if (!alt) return;
    const old = { img: ed.img, mask: ed.mask, cut: ed.cut, kind: it.mainKind || 'hanger' };
    ed.wbBase = ed.wbK = ed.adj = null; ed.img = alt.img; ed.mask = alt.mask; ed.cut = alt.cut; it.mainKind = alt.kind; ed.alt = old; ed.altRemoved = false; ed.hist = []; ed.status = 'Swapped. Tap Save to keep it.';
    renderEdit();
  });
}
async function saveAltPhoto(it, alt) {
  const tr = ML.trimmed(alt.cut, alt.mask, 800), th = ML.trimmed(alt.cut, alt.mask, 300);
  const mc = ML.canvas(alt.img.width, alt.img.height), mx = mc.getContext('2d'), md = mx.createImageData(mc.width, mc.height);
  for (let p = 0; p < alt.mask.length; p++) { const v = Math.round(alt.mask[p] * 255); md.data[p * 4] = md.data[p * 4 + 1] = md.data[p * 4 + 2] = v; md.data[p * 4 + 3] = 255; }
  mx.putImageData(md, 0, 0);
  const [bc, bt, bo, bm] = await Promise.all([ML.toBlob(tr), ML.toBlob(th, 'image/webp', 0.8), ML.toBlob(alt.img, 'image/jpeg', 0.85), ML.toBlob(mc, 'image/png')]);
  await db.put('images', bc, it.id + '_alt_cut'); await db.put('images', bt, it.id + '_alt_thumb'); await db.put('images', bo, it.id + '_alt_orig'); await db.put('images', bm, it.id + '_alt_mask');
  ['alt_cut', 'alt_thumb'].forEach(s => dropURL(it.id + '_' + s)); it.alt = { kind: alt.kind };
}
// The cut-out to use when trying an outfit on: the "on me" photo if there is one.
const tryKey = it => !it ? null : (it.mainKind === 'worn' || it.alt?.kind !== 'worn') ? it.id + '_cut' : it.id + '_alt_cut';

// Ideas for styled looks on a base outfit: dress it for a few likely days (its occasions, a dressier
// evening, warm and cool weather) and keep the best distinct sets of extras it doesn't have yet.
async function lookIdeasHTML(o) {
  const M = byId(), bp = o.base.map(id => M.get(id)).filter(Boolean); if (bp.length !== o.base.length) return '';
  const festBase = bp.some(OF.festOnly) || (o.occasions || []).some(OF.festOcc);
  const occs = festBase ? S.meta.occasions.filter(OF.festOcc).slice(0, 3) : [...new Set([...(o.occasions || []), todayCtx().occ, 'Evening out', 'Daytime out'].filter(x => x && x !== OF.ANY && S.meta.occasions.includes(x) && !OF.festOcc(x)))].slice(0, 3);
  const temps = [...new Set([...(o.weather?.length ? o.weather : [1, 3])])].slice(0, 3);
  const known = new Set(looksOf(o).map(extrasSig)), seen = new Set(), ideas = [], gaps = { shoes: [], layer: [] };
  for (const occ of occs) for (const t of temps) {
    const ctx = { ...ctxFor({ occ, t, rain: false, seasonNow: OF.ANY }), force: {} }, pool = OF.eligible(Litems(), occ, t, false, OF.ANY);
    const d = OF.dressBase(bp, pool, ctx); if (!d) continue;
    const lay = d.layer || d.optLayer, chosen = { layer: lay?.id || null, shoes: d.shoes?.id || null, bag: d.bag?.id || null, acc: d.acc.map(p => p.id), hair: d.hair?.id || null };
    if (!d.shoes) gaps.shoes.push(occ); if (t >= 3 && !lay) gaps.layer.push(occ);
    const sg = extrasSig({ chosen }); if (!sg || known.has(sg) || seen.has(sg)) continue; seen.add(sg);
    const pcs = [...bp, lay, d.shoes, d.bag, ...d.acc].filter(Boolean), sc = OF.scoreOutfit(pcs, ctx);
    const L = learnedFor(pcs), rank = sc.score + (L ? 0.4 * (L.score - 50) : 0) + itemPref(pcs);
    const wx = OF.WEATHER[t]?.[1].toLowerCase();
    ideas.push({ chosen, occ, t, score: sc.score, rank, notes: d.notes || [], reasons: sc.reasons, label: `${occ}${wx ? ', ' + wx : ''}`, added: [lay, d.shoes, d.bag, ...d.acc, d.hair].filter(Boolean) });
  }
  ideas.sort((a, b) => b.rank - a.rank); ideas.length = Math.min(ideas.length, 4);
  if (S.od) S.od.ideas = ideas;
  // One gentle hint when something is missing for this outfit, in the palette neutral that goes best with it.
  const neutrals = (S.meta.palette?.cards || []).filter(c => c.role === 'neutral').flatMap(c => c.swatches);
  const bestNeutral = cat => { let best = null; for (const h of neutrals) { const sc = OF.harmony([...bp, { id: '_', category: cat, colours: [{ hex: h, share: 1 }] }]).score; if (!best || sc > best.sc) best = { h, sc }; } return best ? colourName(hexToLab(best.h)) : 'neutral'; };
  const hint = gaps.shoes.length ? `None of your shoes fit this outfit for ${[...new Set(gaps.shoes)].join(' or ')}. A pair in ${bestNeutral('shoes')} would go with it.`
    : gaps.layer.length ? `Nothing in your closet layers over this outfit for cool days. A cardigan or jacket in ${bestNeutral('cardigan')} would.` : '';
  const hintHTML = hint ? `<p class="small hintline">💡 ${esc(hint)}</p>` : '';
  if (!ideas.length) return `<div class="tagrow"><label>Ideas for a styled look</label><p class="small">No new ideas right now. Add shoes, layers or jewellery to your closet, or tag them for this outfit's occasions.</p>${hintHTML}</div>`;
  const cards = await Promise.all(ideas.map(async (x, i) => `<div class="card idea"><div class="row"><span class="grow small"><b>${esc(x.label)}</b></span><b class="${klass(x.score)}">${x.score}</b></div>
    ${await lookPic(o, x.added.map(p => p.id))}
    <p class="small">+ ${esc(x.added.map(p => p.name ? p.name.toLowerCase() : `${p.colours?.[0]?.hex ? colourName(hexToLab(p.colours[0].hex)) + ' ' : ''}${(p.kind || CATNAME[p.realCat || p.category] || p.category).toLowerCase()}`).join(', '))}</p>
    ${x.notes.length ? `<p class="small">${esc(x.notes[0])}</p>` : ''}
    <div class="ideabtns"><button class="btn sm pri" data-idea="${i}" data-act="save">Save as look</button><button class="btn sm" data-idea="${i}" data-act="try">Try extras</button></div></div>`));
  return `<div class="tagrow"><label>Ideas for a styled look <span class="small">· picked for its occasions and weather, using your palette, colour pairings and what you rate highly</span></label><div class="ideagrid">${cards.join('')}</div>${hintHTML}</div>`;
}

// First steps for a new or restored closet: palette, a few pieces, then outfits. Hides itself once done.
function guideHTML() {
  if (S.meta.guideDone) return '';
  const pal = (S.meta.palette?.cards || []).some(c => c.swatches?.length), n = S.items.length, outfits = S.outfits.length > 0;
  if (pal && n >= 5 && outfits) return '';
  const step = (ok, k, t, d) => `<button class="gstep ${ok ? 'done' : ''}" data-gstep="${k}"><span class="gnum">${ok ? '✓' : ''}</span><span class="grow"><b>${t}</b><span class="small">${d}</span></span><span class="ctxchg">›</span></button>`;
  return `<div class="card guide"><div class="row"><b class="grow">Getting started</b><button class="btn sm ghost" id="guideX" aria-label="Hide getting started">Hide</button></div>
    ${step(pal, 'pal', 'Add your colour palette', 'Upload your palette picture or PDF under Colour & me')}
    ${step(n >= 5, 'add', `Add 5 pieces${n && n < 5 ? ` (${n} so far)` : ''}`, 'Tops, bottoms, a dress, shoes: a photo each is enough')}
    ${step(outfits, 'out', 'See your outfits', 'Today suggests outfits; save the ones you like')}</div>`;
}
// ---------- Closet ----------
async function renderCloset() {
  $('#title').textContent = 'Closet';
  S.ctab ||= 'pieces';
  const chead = `<div class="chips" style="margin-bottom:8px">${[['pieces', 'Pieces'], ['gaps', "What's missing"]].map(([k, n]) => `<button class="chip ${S.ctab === k ? 'on' : ''}" data-ct="${k}">${n}</button>`).join('')}</div>`;
  if (S.ctab === 'gaps') return renderGaps(chead);
  const prof = profile(), con = contrast();
  const stored = S.items.filter(i => i.status === 'stored');
  const items = S.items.filter(i => (S.showHidden || !i.hidden) && (S.showStored || i.status !== 'stored'));
  const counts = {}; items.forEach(i => counts[i.category] = (counts[i.category] || 0) + 1);
  S.group ||= 'type';
  const fs = S.fSeason, fo = S.fOcc;
  let list = (S.filter === 'all' ? items : S.filter === '__layer' ? items.filter(i => OF.isOverLayer(i)) : items.filter(i => i.category === S.filter))
    .filter(i => !fs || (fs === '-' ? !i.seasons?.length : i.seasons?.includes(fs)))
    .filter(i => !fo || (fo === '-' ? !i.occasions?.length : i.occasions?.includes(fo)));
  const sc = new Map(list.map(i => [i.id, roleOf(i.category) === 'hair' ? null : scoreItem(LI(i), prof, con)]));
  if (S.sort === 'fit') list = [...list].sort((a, b) => (sc.get(b.id)?.score ?? -1) - (sc.get(a.id)?.score ?? -1));
  if (S.sort === 'mine') list = [...list].sort((a, b) => ((b.fav ? 10 : 0) + (b.rating || 0)) - ((a.fav ? 10 : 0) + (a.rating || 0)));
  if (S.sort === 'cpw') list = [...list].sort((a, b) => (b.price ? b.price / Math.max(1, b.wornCount || 0) : -1) - (a.price ? a.price / Math.max(1, a.wornCount || 0) : -1));
  if (S.sort === 'worn') list = [...list].sort((a, b) => (a.wornCount || 0) - (b.wornCount || 0) || (a.lastWorn || '').localeCompare(b.lastWorn || ''));
  const favFirst = (a, b) => ((b.fav ? 1 : 0) - (a.fav ? 1 : 0)) || ((b.rating || 0) - (a.rating || 0)) || ((b.created || 0) - (a.created || 0));
  if (S.sort === 'recent') list = [...list].sort((a, b) => (b.created || 0) - (a.created || 0));
  if (S.sort === 'vers') { const gw = goesWithAll(); list = [...list].sort((a, b) => (gw.get(b.id)?.n ?? -1) - (gw.get(a.id)?.n ?? -1)); }
  if (S.sort === 'colour') list = [...list].sort((a, b) => hexToLab(a.colours?.[0]?.hex || '#888')[0] - hexToLab(b.colours?.[0]?.hex || '#888')[0]);
  const tile = i => { const s = sc.get(i.id); return `<button class="tile ${i.hidden ? 'hid' : ''}" data-id="${esc(i.id)}" aria-label="${esc(CATNAME[i.category] || 'Item')}"><img data-img="${esc(i.id)}_thumb" alt="">
    <span class="dots">${(i.colours || []).map(c => `<i class="dot" style="background:${esc(c.hex)}"></i>`).join('')}</span>
    ${s ? `<span class="badge ${klass(s.score)}">${s.score}</span>` : ''}${i.name ? `<span class="iname">${esc(i.name)}</span>` : ''}${i.fav ? '<span class="heart">♥</span>' : ''}${i.rating ? `<span class="istars">${i.rating}/10</span>` : ''}${i.status ? `<span class="stag">${STATUS_SHORT[i.status]}</span>` : ''}</button>`; };
  let body;
  if (!S.items.length) body = `<div class="empty"><p>Your closet is empty.</p><p class="small">Tap + to add your first item. Set up your palette under "Colour &amp; me" to see palette scores.</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn pri" id="firstAdd">Add an item</button><button class="btn" id="goPal">Set up palette</button></div></div>`;
  else if (S.group === 'season') body = [...SEASONS.map(x => [x, list.filter(i => i.seasons?.includes(x))]), ['No season set', list.filter(i => !i.seasons?.length)]].filter(([, l]) => l.length).map(([n, l]) => `<div class="secthead"><h2>${n}</h2><span class="small">${l.length}</span></div><div class="grid">${l.map(tile).join('')}</div>`).join('') || '<p class="empty">Nothing matches.</p>';
  else if (S.group === 'occ') body = [...S.meta.occasions.map(x => [x, list.filter(i => i.occasions?.includes(x))]), ['No occasion set', list.filter(i => !i.occasions?.length)]].filter(([, l]) => l.length).map(([n, l]) => `<div class="secthead"><h2>${esc(n)}</h2><span class="small">${l.length}</span></div><div class="grid">${l.map(tile).join('')}</div>`).join('') || '<p class="empty">Nothing matches.</p>';
  else if (S.filter === 'all' && S.sort === 'new') body = CATS.filter(([k]) => counts[k]).map(([k, n]) => `<div class="secthead"><h2>${n}</h2><span class="small">${counts[k]}</span></div><div class="grid">${list.filter(i => i.category === k).sort(favFirst).map(tile).join('')}</div>`).join('')
    + (list.some(i => !CATNAME[i.category]) ? `<h2>Other</h2><div class="grid">${list.filter(i => !CATNAME[i.category]).map(tile).join('')}</div>` : '');
  else body = list.length ? `<div class="grid" style="margin-top:12px">${list.map(tile).join('')}</div>` : `<p class="empty">Nothing here yet.</p>`;
  const away = S.items.filter(i => i.status && i.status !== 'stored'), wash = away.filter(i => i.status === 'laundry');
  view.innerHTML = `${chead}${backupNudge()}
    ${away.length ? `<div class="card nudge"><div class="grow"><b>${away.length} away</b><p class="small">${['laundry', 'cleaner', 'repair'].map(k => [k, away.filter(i => i.status === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${STATUS.find(x => x[0] === k)[1].toLowerCase()}`).join(' · ')}. Not suggested until they're back.</p></div>${wash.length ? '<button class="btn sm" id="allBack">Wash is done</button>' : ''}</div>` : ''}
    ${guideHTML()}
    ${stored.length ? `<div class="card nudge"><div class="grow"><b>${stored.length} stored for the season</b><p class="small">Hidden from the closet and suggestions.</p></div><button class="btn sm" id="showStored">${S.showStored ? 'Hide them' : 'Show'}</button><button class="btn sm" id="bringBack">Bring back…</button></div>` : ''}
    <div class="chips scroll"><button class="chip ${S.filter === 'all' ? 'on' : ''}" data-f="all">All ${items.length}</button>${CATS.filter(([k]) => counts[k]).map(([k, n]) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-f="${k}">${n} ${counts[k]}</button>`).join('')}${items.some(i => OF.isOverLayer(i) && !['cardigan', 'jacket', 'coat'].includes(roleOf(i.category))) ? `<button class="chip ${S.filter === '__layer' ? 'on' : ''}" data-f="__layer">Tagged to go over ${items.filter(i => OF.isOverLayer(i)).length}</button>` : ''}</div>
    <details class="cf" ${S.cfOpen ? 'open' : ''}><summary>Sort &amp; filter ▾ <span class="small">· ${esc([{ new: 'By type, favourites first', recent: 'Newest added', mine: 'Favourites & rating', fit: 'Palette fit', colour: 'Light to dark', worn: 'Least worn', cpw: 'Cost per wear', vers: 'Goes with most' }[S.sort || 'new'], S.group !== 'type' ? 'by ' + (S.group === 'occ' ? 'occasion' : 'season') : '', fs ? (fs === '-' ? 'no season' : fs) : '', fo ? (fo === '-' ? 'no occasion' : fo) : '', S.showHidden ? 'incl. hidden' : ''].filter(Boolean).join(' · '))}</span></summary>
    <div class="row" style="margin-top:4px"><span class="small">Sort</span>${[['new', 'By type'], ['recent', 'Newest added'], ['mine', 'Favourites & rating'], ['fit', 'Palette fit'], ['vers', 'Goes with most'], ['colour', 'Light to dark'], ['worn', 'Least worn'], ['cpw', 'Cost per wear']].map(([k, n]) => `<button class="chip ${S.sort === k ? 'on' : ''}" data-s="${k}">${n}</button>`).join('')}
    <button class="chip ${S.showHidden ? 'on' : ''}" id="hid">Show "don't suggest"</button><button class="chip" id="storeSeason">Store a season…</button></div>
    <div class="row" style="margin-top:8px"><span class="small">Group by</span>${[['type', 'Type'], ['season', 'Season'], ['occ', 'Occasion']].map(([k, n]) => `<button class="chip ${S.group === k ? 'on' : ''}" data-gb="${k}">${n}</button>`).join('')}</div>
    <div class="chips scroll" style="margin-top:8px"><span class="small" style="align-self:center;flex:none">Season</span>${[['', 'Any'], ...SEASONS.map(x => [x, x]), ['-', 'Not set']].map(([k, n]) => `<button class="chip ${(fs || '') === k ? 'on' : ''}" data-fs="${k}">${n}</button>`).join('')}</div>
    <div class="chips scroll" style="margin-top:6px"><span class="small" style="align-self:center;flex:none">Occasion</span>${[['', 'Any'], ...S.meta.occasions.map(x => [x, x]), ['-', 'Not set']].map(([k, n]) => `<button class="chip ${(fo || '') === k ? 'on' : ''}" data-fo="${esc(k)}">${esc(n)}</button>`).join('')}</div>
    </details>
    ${fs || fo ? `<p class="small" style="margin-top:6px">${list.length} item${list.length === 1 ? '' : 's'} match. Items only show under a season or occasion once tagged with it.</p>` : ''}
    ${!prof && S.items.length ? `<p class="small" style="margin-top:10px">Add your palette under "Colour &amp; me" to see scores.</p>` : ''}
    ${body}`;
  view.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => { S.ctab = b.dataset.ct; render(); });
  $('#nudgeBk') && ($('#nudgeBk').onclick = saveBackup);
  $('#guideX') && ($('#guideX').onclick = () => { S.meta.guideDone = true; saveMeta('guideDone'); render(); });
  view.querySelectorAll('[data-gstep]').forEach(b => b.onclick = () => { const s = b.dataset.gstep; if (s === 'pal') { S.tab = 'me'; S.stack = []; render(); } else if (s === 'add') startAdd(); else { S.tab = 'outfits'; S.otab = 'today'; S.stack = []; render(); } });
  $('#showStored') && ($('#showStored').onclick = () => { S.showStored = !S.showStored; render(); });
  $('#bringBack') && ($('#bringBack').onclick = () => bringBackSheet());
  $('#storeSeason') && ($('#storeSeason').onclick = () => storeSheet());
  $('#allBack') && ($('#allBack').onclick = async () => { for (const it of wash) { it.status = null; await db.put('items', it); } toast('Back in the closet'); render(); });
  view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { S.filter = b.dataset.f; render(); });
  view.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { S.sort = b.dataset.s; render(); });
  view.querySelector('details.cf').ontoggle = e => { S.cfOpen = e.target.open; };
  view.querySelectorAll('[data-gb]').forEach(b => b.onclick = () => { S.group = b.dataset.gb; render(); });
  view.querySelectorAll('[data-fs]').forEach(b => b.onclick = () => { S.fSeason = b.dataset.fs || null; render(); });
  view.querySelectorAll('[data-fo]').forEach(b => b.onclick = () => { S.fOcc = b.dataset.fo || null; render(); });
  $('#hid') && ($('#hid').onclick = () => { S.showHidden = !S.showHidden; render(); });
  $('#firstAdd') && ($('#firstAdd').onclick = startAdd);
  $('#goPal') && ($('#goPal').onclick = () => setTab('me'));
  view.querySelectorAll('.tile').forEach(t => t.onclick = () => openItem(t.dataset.id));
  for (const im of view.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
}

// ---------- Outfits ----------
const SLOTS = [['layer', 'Layer / cardigan / jacket', ['cardigan', 'jacket', 'coat']], ['shoes', 'Shoes', ['shoes']], ['bag', 'Bag', ['bag']], ['acc', 'Jewellery & accessories', ['accessory']], ['hair', 'Hairstyle', ['hair']]];
const BASE_CATS = ['top', 'sweater', 'pants', 'skirt', 'dress'];
const inBase = it => !!it && (BASE_CATS.includes(it.category) || OF.dualTop(it));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysSince = ds => Math.round((new Date(todayStr()) - new Date(ds)) / 864e5);
function wornMaps() {
  const items = new Map(), outfits = new Map(), count = new Map();
  for (const w of S.wears) {
    const d = daysSince(w.date);
    for (const id of w.items) { if (!items.has(id) || d < items.get(id)) items.set(id, d); count.set(id, (count.get(id) || 0) + 1); }
    if (w.outfitId && (!outfits.has(w.outfitId) || d < outfits.get(w.outfitId))) outfits.set(w.outfitId, d);
  }
  return { items, outfits, count };
}
// Season from the date (Vancouver), unless you've set one.
const seasonByDate = () => ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Fall', 'Fall', 'Fall', 'Winter'][new Date().getMonth()];
// Weather, rain and season stay as you last set them; the occasion is guessed fresh each day.
function todayCtx() {
  const c = S.meta.today || {};
  const now = new Date(), wd = now.getDay(), h = now.getHours();
  const has = o => S.meta.occasions.includes(o);
  const guessOcc = (wd >= 1 && wd <= 5 && h < 16 && has('Work')) ? 'Work' : has('Regular casual') ? 'Regular casual' : S.meta.occasions[0];
  const sameDay = c.date === todayStr();
  const occ = sameDay && c.occ ? c.occ : guessOcc, occs = sameDay && c.occs?.length > 1 ? c.occs.filter(x => S.meta.occasions.includes(x)) : [occ];
  return { date: todayStr(), occ: occs[0] || occ, occs: occs.length ? occs : [occ], guessed: !(sameDay && c.occ), t: c.ts?.length > 1 ? c.ts[0] : c.t ?? [3, 3, 3, 3, 2, 1, 1, 1, 2, 3, 3, 3][now.getMonth()], ts: c.ts?.length > 1 ? c.ts : null, rain: c.rain ?? false, snow: c.snow ?? false, season: c.seasons?.length > 1 ? c.seasons[0] : c.season || null, seasons: c.seasons?.length > 1 ? c.seasons : null, seasonNow: c.seasons?.length > 1 ? c.seasons[0] : c.season || seasonByDate() };
}
const ctxFor = c => ({ occ: c.occ, t: c.t, rain: c.rain, snow: !!c.snow, seasonNow: c.seasonNow || seasonByDate(), prof: profile(), contrast: contrast(), season: S.meta.season || '', ownPairs: S.meta.pairs || [], worn: wornMaps().items, body: S.meta.body || null, rules: S.meta.styleRules || {} });
const byId = () => new Map(S.items.map(i => [i.id, LI(i)]));
const outfitPieces = (o, M = byId()) => [...o.base, o.chosen?.layer, o.chosen?.shoes, o.chosen?.bag, o.chosen?.hair, ...(o.chosen?.acc || [])].filter(Boolean).map(id => M.get(id)).filter(Boolean);

// Your own item ratings and favourites nudge suggestions (separate from colour logic).
const itemPref = pieces => { const ps = pieces.filter(Boolean); if (!ps.length) return 0; return ps.reduce((s, p) => s + (p.rating ? (p.rating / 2 - 3) * 3 : 0) + (p.fav ? 4 : 0), 0) / Math.sqrt(ps.length); };
// ---------- Learning from ratings ----------
function examples() {
  const M = byId(), ex = [];
  for (const o of S.outfits) {
    const pcs = outfitPieces(o, M);
    const rated = (o.photos || []).filter(p => p.rating);
    if (rated.length) for (const p of rated) ex.push({ rating: p.rating / 2, feats: LR.features(pcs, p.analysis, p.hair || o.hair) });
    else if (o.rating) ex.push({ rating: o.rating / 2, feats: LR.features(pcs, null, o.hair) });
  }
  for (const it of S.items) if (it.rating) ex.push({ rating: it.rating / 2, feats: LR.features([LI(it)], null) });
  // How a worn outfit felt counts like a rating: great 4.5, fine 3, not quite 1.5 (out of 5).
  for (const w of S.wears || []) if (w.felt) { const pcs = w.items.map(id => M.get(id)).filter(Boolean); if (pcs.length) ex.push({ rating: [0, 1.5, 3, 4.5][w.felt], feats: LR.features(pcs, null) }); }
  return ex;
}
const model = () => (S.model ||= LR.train(examples()));
// Best-rated hairstyle so far for an outfit's neckline (or overall), from your ratings.
function hairTip(o, pieces) {
  const m = model(); if (m.n < LR.MIN_EXAMPLES) return '';
  const nk = o?.photos?.find(p => p.analysis?.neckline)?.analysis.neckline || ({ High: 'high', Medium: 'medium', Low: 'low' })[pieces.find(p => p.depth)?.depth];
  const pick = pre => [...m.eff].filter(([f, x]) => f.startsWith(pre) && x.n >= 2 && x.raw > 0.3).sort((a, b) => b[1].raw - a[1].raw)[0];
  const best = (nk && pick(`hairneck|`) && [...m.eff].filter(([f, x]) => f.startsWith('hairneck|') && f.endsWith('|' + nk) && x.n >= 2 && x.raw > 0.3).sort((a, b) => b[1].raw - a[1].raw)[0]) || pick('hair|');
  if (!best) return '';
  const [, h, n] = best[0].split('|');
  return `Hair: you rate ${h.toLowerCase()} highest${n ? ` with ${n} necklines` : ''} (+${(Math.round(best[1].raw * 20) / 10)} out of 10, ${best[1].n} ratings)`;
}
function learnedFor(pieces, analysisObj) { return LR.predict(model(), LR.features(pieces, analysisObj)); }
const learnedHTML = (L, m = model()) => L ? `<span class="small">Your likely rating: <b class="${L.score >= 60 ? 'great' : L.score >= 55 ? 'good' : L.score > 45 ? '' : 'off'}">${L.score}</b> <span class="small">(${m.n} ratings${L.used ? '' : ', nothing in this outfit rated yet'})</span></span>` : '';

async function analysePhoto(p) {
  const b = await db.get('images', p.key); if (!b) return;
  const img = await ML.loadImage(b, 1200);
  const pose = await ML.detectPose(img);
  p.analysis = analyse(img, pose, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair, prof: profile(), contrast: contrast() });
  S.model = null;
}

// The outfit's picture: your cropped cover if you made one, else its first photo.
// A base outfit's picture: its own photo, or a photo from one of its styled looks.
const baseCover = o => coverOf(o) || looksOf(o).map(coverOf).find(Boolean) || null;
const coverOf = o => o?.coverKey || o?.photos?.[o.cover || 0]?.key || o?.photos?.[0]?.key || null;
async function collage(ids, photoKey) {
  const order = ['coat', 'jacket', 'cardigan', 'sweater', 'top', 'dress', 'pants', 'skirt', 'shoes', 'bag', 'accessory'];
  const M = byId(), ps = ids.map(id => M.get(id)).filter(Boolean).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  const photo = photoKey ? await imgURL(photoKey) : '';
  if (photo) return `<div class="collage"><img class="cover" src="${photo}" alt="Photo of you in this outfit"></div>`;
  // Fewer pieces, bigger pictures. Main pieces get the most room; shoes, bags and jewellery stack beside them.
  // Main pieces: top or sweater, bottom, dress. Cardigans, jackets, coats and over-layers go with the add-ons on the right.
  const MAIN = new Set(['sweater', 'top', 'dress', 'pants', 'skirt']);
  const tops = ps.filter(p => ['top', 'sweater'].includes(p.category));
  const isMain = p => (MAIN.has(p.category) && !(OF.isOverLayer(p) && tops.length > 1)) || (OF.dualTop(p) && !tops.length);
  const mains = ps.filter(isMain), extras = ps.filter(p => !isMain(p));
  // Pieces with two ways of wearing show the photo picked for the role they play here.
  const keyFor = p => { const dual = OF.dualTop(p) || (OF.TOPS.has(p.category) && OF.isOverLayer(p)); if (!dual || !p.alt) return p.id + '_thumb'; const role = isMain(p) ? 'top' : 'layer', v = (p.rolePhoto || {})[role] || (role === 'top' ? 'main' : 'alt'); return p.id + (v === 'alt' ? '_alt_thumb' : '_thumb'); };
  const th = await Promise.all(ps.map(p => imgURL(keyFor(p))));
  const img = (p, style = '') => `<img src="${th[ps.indexOf(p)]}" alt="${esc(CATNAME[p.realCat || p.category])}"${style ? ` style="${style}"` : ''}>`;
  if (!extras.length && mains.length >= 2 && mains.length <= 3) return `<div class="collage cg"><div class="pcs st"><div class="stm">${mains.map(p => img(p)).join('')}</div></div></div>`;
  if (!extras.length || !mains.length || mains.length > 3) {
    const n = ps.length, cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4, rows = Math.max(1, Math.ceil(n / cols));
    return `<div class="collage cg"><div class="pcs g" style="grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr))">${ps.map((p, i) => img(p, n === 3 && i === 0 ? 'grid-row:span 2' : '')).join('')}</div></div>`;
  }
  // Outfit order: main pieces stacked top to bottom on the left, extras in a narrow column (two if many) on the right.
  const ec = extras.length > 4 ? 2 : 1, cols = Array.from({ length: ec }, (_, c) => extras.filter((_, i) => i % ec === c));
  return `<div class="collage cg"><div class="pcs st"><div class="stm">${mains.map(p => img(p)).join('')}</div>${cols.map(col => `<div class="ste">${col.map(p => img(p)).join('')}</div>`).join('')}</div></div>`;
}
const partsHTML = r => `<div class="parts">${[['Harmony', r.parts.harmony], ['Palette', r.parts.palette], ['Contrast', r.parts.contrast], ['Styling', r.parts.style]].filter(([, v]) => v != null).map(([n, v]) => `<span><b class="${klass(v)}">${v}</b> ${n}</span>`).join('')}</div>`;

async function renderOutfits(all = false) {
  $('#title').textContent = 'Outfits';
  S.otab ||= 'today'; if (all) S.otab = 'today';
  $('#headx').innerHTML = `<button class="btn sm" id="newOutfit">+ Outfit</button>`;
  $('#newOutfit').onclick = newOutfitSheet;
  const tabs = `<div class="chips" style="margin-bottom:6px">${[['today', 'Today'], ['plan', 'Week'], ['saved', `Saved ${S.outfits.length}`], ['worn', 'Worn'], ['trip', 'Trip']].map(([k, n]) => `<button class="chip ${S.otab === k ? 'on' : ''}" data-ot="${k}">${n}</button>`).join('')}</div>`;
  const bindTabs = () => view.querySelectorAll('[data-ot]').forEach(b => b.onclick = () => { S.otab = b.dataset.ot; render(); });
  if (S.otab === 'saved') return renderSaved(tabs);
  if (S.otab === 'plan') { await renderPlan(tabs); return bindTabs(); }
  if (S.otab === 'trip') { await renderTrip(tabs); return bindTabs(); }
  if (S.otab === 'worn') { await renderWorn(tabs); return bindTabs(); }
  const c = todayCtx(), ctx = ctxFor(c);
  const W = wornMaps(), M = byId();
  const skipToday = S.meta.skipToday?.date === todayStr() ? new Set(S.meta.skipToday.ids) : new Set();
  const occList = c.occ === OF.ANY ? [OF.ANY] : c.occs, tList = c.t < 0 ? [c.t] : (c.ts || [c.t]), snList = c.seasonNow === OF.ANY ? [OF.ANY] : (c.seasons || [c.seasonNow]);
  const ctxs = occList.flatMap(occ => tList.flatMap(t => snList.map(sn => (occ === ctx.occ && t === ctx.t && sn === ctx.seasonNow ? ctx : { ...ctx, occ, t, seasonNow: sn }))));
  // Several occasions picked: work each one out, then merge, keeping each outfit once with its best showing.
  const mergeBest = (lists, key) => { const m = new Map(); for (const l of lists) for (const x of l) { const k = key(x), p = m.get(k); const xs = [...new Set([...(p?.occs || (p ? [p.occ] : [])), x.occ])]; if (!p || (x.order ?? x.rank) > (p.order ?? p.rank)) { x.occs = xs; m.set(k, x); } else p.occs = xs; } return [...m.values()]; };
  const rankFor = cx => OF.rankSaved(S.outfits.filter(o => !skipToday.has(o.id) && (!S.around || outfitPieces(o, M).some(p => p.id === S.around) || Object.values(o.slots || {}).flat().includes(S.around))), M, cx, W.outfits).map(x => { const L = learnedFor(outfitPieces(x.o, M), x.o.photos?.find(p => p.analysis)?.analysis); x.rank += (L ? 0.4 * (L.score - 50) : 0) + itemPref(outfitPieces(x.o, M)) + mixAdjust(x.o, W); x.order = blendOrder(x.score, x.rank); return x; }).sort((a, b) => b.order - a.order).map(x => (x.occ = cx.occ, x));
  const perRank = ctxs.map(rankFor);
  const savedRanked = mergeBest(perRank, x => x.o.id).sort((a, b) => (b.order ?? b.rank) - (a.order ?? a.rank));
  const seenKey = [occList.join('+'), tList.join('+') + snList.join('+'), ctx.t, ctx.rain, ctx.snow, ctx.seasonNow, S.around].join('|'); if (S.seen?.key !== seenKey) S.seen = { key: seenKey, set: new Set(), round: 0, savedOff: 0, ideasN: 6 };
  const savedAll = savedRanked.filter(x => !x.o.parent), SN = all ? 999 : 3; if (S.seen.savedOff >= savedAll.length) S.seen.savedOff = 0;
  const saved = savedAll.slice(S.seen.savedOff, S.seen.savedOff + SN), savedMore = savedAll.length > SN;
  const looksAll = savedRanked.filter(x => x.o.parent && extrasOf(x.o).length && S.outfits.some(b => b.id === x.o.parent)); S.seen.looksOff ||= 0; if (S.seen.looksOff >= looksAll.length) S.seen.looksOff = 0;
  const looks = looksAll.slice(S.seen.looksOff, S.seen.looksOff + SN), looksMore = looksAll.length > SN;
  const skip = new Set([...S.outfits.map(OF.outfitSig), ...(S.meta.rejected || []), ...S.seen.set]);
  const around = S.around ? M.get(S.around) : null; if (S.around && !around) S.around = null;
  // Best overall: purely by score, repeats allowed. Also used for the "What should I wear today?" results.
  const best = all && (S.ideasBest || (S.olistKind === 'wear' && !!S.wear));
  const freshFor = cx => {
  const fr = OF.newCombos(Litems(), { ...cx, must: around?.id, best }, skip, W.items, best ? 100 : 80);
  for (const f of fr) { f.learned = learnedFor([...f.base, f.layer, f.shoes].filter(Boolean).map(id => M.get(id))); f.rank = f.score + (f.learned ? 0.4 * (f.learned.score - 50) : 0) + itemPref([...f.base, f.layer, f.shoes].map(id => M.get(id))); f.favs = [...f.base, f.layer, f.shoes].map(id => M.get(id)).filter(p => p?.fav).length; }
  fr.forEach(f => { f.order = best ? f.score : blendOrder(f.score, f.rank); f.occ = cx.occ; }); return fr;
  };
  const fresh = mergeBest(ctxs.map(freshFor), f => OF.outfitSig(f)).sort((a, b) => b.order - a.order); fresh.length = Math.min(fresh.length, best ? 100 : 40);
  for (const sv of [...saved, ...looks]) { sv.learned = learnedFor(outfitPieces(sv.o, M), sv.o.photos?.find(p => p.analysis)?.analysis); }
  // New styled looks: a saved outfit's main pieces with extras it hasn't been worn or saved with.
  S.seen.lookSet ||= new Set();
  const looksFor = (cx, savedAllX) => { const newLooks = [];
  { const pool = OF.eligible(Litems(), cx.occ, cx.t, cx.rain, cx.seasonNow), rej = new Set([...(S.meta.rejectedLooks || []), ...S.seen.lookSet]);
    const uses = new Map(), CAP = 2, use = p => p && uses.set(p.id, (uses.get(p.id) || 0) + 1);
    // Same layer, shoes or bag in more than two new looks? Use its next-best option instead, for variety.
    const vary = (cur, opts, ok) => { if (best || !cur || (uses.get(cur.id) || 0) < CAP) return cur; for (const id of opts || []) { const p = M.get(id); if (p && p.id !== cur.id && (uses.get(id) || 0) < CAP && ok(p)) return p; } return cur; };
    for (const x of savedAllX) {
      const b = x.o, bp = b.base.map(id => M.get(id)).filter(Boolean); if (bp.length !== b.base.length) continue;
      const d = OF.dressBase(bp, pool, { ...cx, force: {} }); if (!d) continue;
      const keep = p => !bp.some(q => q.id === p.id);
      if (d.layer) d.layer = vary(d.layer, d.options.layer, keep); else if (d.optLayer) d.optLayer = vary(d.optLayer, d.options.layer, keep);
      d.shoes = vary(d.shoes, d.options.shoes, keep); d.bag = vary(d.bag, d.options.bag, keep);
      const lay = d.layer || d.optLayer, chosen = { layer: lay?.id || null, shoes: d.shoes?.id || null, bag: d.bag?.id || null, acc: d.acc.map(p => p.id), hair: d.hair?.id || null };
      const sg = extrasSig({ chosen }); if (!sg) continue;
      const known = new Set([extrasSig(b), ...looksOf(b).map(extrasSig)]); const key = b.id + '|' + sg;
      if (known.has(sg) || rej.has(key)) continue;
      const pcs = [...bp, lay, d.shoes, d.bag, ...d.acc].filter(Boolean), sc = OF.scoreOutfit(pcs, cx);
      if (sc.dressOff && !b.occasions?.length) continue;
      const added = [lay, d.shoes, d.bag, ...d.acc].filter(p => p && ![b.chosen?.layer, b.chosen?.shoes, b.chosen?.bag, ...(b.chosen?.acc || [])].includes(p.id));
      if (!added.length) continue;
      [lay, d.shoes, d.bag].forEach(use);
      newLooks.push({ base: b, chosen, key, ids: pcs.map(p => p.id), added, notes: d.notes, ...sc, rank: x.rank, occ: cx.occ, order: blendOrder(sc.score, sc.score + (x.rank - x.score)) });
      if (newLooks.length >= 60) break;
    }
  }
    return newLooks; };

  const newLooks = mergeBest(ctxs.map((cx, i) => looksFor(cx, perRank[i].filter(x => !x.o.parent))), x => x.key).sort((a, b) => b.order - a.order); newLooks.length = Math.min(newLooks.length, 40);
  S.fresh = fresh;
  const ideas = [...fresh.map(r => ({ kind: 'fresh', r, order: best ? r.score : r.order ?? r.score })), ...newLooks.map(r => ({ kind: 'nl', r, order: best ? r.score : r.order ?? r.score }))].sort((a, b) => b.order - a.order);
  // Building around one piece: every saved outfit and styled look it's in, as one swipeable row.
  let aroundCar = null;
  if (around && !all) {
    const rk = new Map(savedRanked.map(x => [x.o.id, x.rank]));
    const inIt = S.outfits.filter(o => (o.parent ? extrasOf(o).length : true) && outfitPieces(o, M).some(p => p.id === around.id))
      .map(o => ({ o, r: rk.get(o.id) ?? OF.scoreOutfit(outfitPieces(o, M), ctx).score - 15 })).sort((a, b) => b.r - a.r);
    const cards = await Promise.all(inIt.map(async ({ o }) => { const sc = OF.scoreOutfit(outfitPieces(o, M), ctx).score; const par = o.parent ? S.outfits.find(b => b.id === o.parent) : null;
      return `<div class="lcard"><button class="lopen" data-lopen="${esc(o.id)}">${o.parent ? await lookPic(o) : `<div class="lpic">${await collage(outfitPieces(o, M).map(p => p.id), baseCover(o))}</div>`}<span class="small"><b>${esc(outfitName(o))}</b>${par ? ` · look of ${esc(outfitName(par))}` : ''}${o.rating ? ' · ' + R10(o.rating) : ''} · <b class="${klass(sc)}">${sc}</b>${rk.has(o.id) ? '' : ' · <span class="small">not for today</span>'}</span></button><button class="btn sm pri" data-lwear="${esc(o.id)}">Wear</button></div>`; }));
    aroundCar = `<div class="row secthead"><h2 class="grow">Your outfits with it</h2><span class="small">${inIt.length}</span></div>${inIt.length ? `<div class="lcarw">${inIt.length > 2 ? '<button class="larr l" data-larr="-1" aria-label="Previous">‹</button><button class="larr r" data-larr="1" aria-label="More">›</button>' : ''}<div class="lcar">${cards.join('')}</div></div>` : '<p class="small">Not in any saved outfit yet. New combinations with it are below.</p>'}`;
  }
  const LL = Litems(), enough = LL.some(i => i.category === 'dress') || (LL.some(i => ['top', 'sweater'].includes(i.category)) && LL.some(i => ['pants', 'skirt'].includes(i.category)));
  view.innerHTML = `${tabs}
    ${S.around ? '' : '<button class="btn pri wearbtn" id="wearQ">✨ What should I wear today?</button>'}
    <details class="ctxsum" ${S.ctxOpen ? 'open' : ''}><summary><span class="ctxline"><b>${c.occ === OF.ANY ? 'Any occasion' : esc(c.occs.join(' + '))}</b> · ${c.t < 0 ? 'any weather' : (c.ts || [c.t]).map(t => OF.WEATHER[t][1]).join(' + ')}${c.rain ? ' · rain' : ''}${c.snow ? ' · snow' : ''} · ${c.seasonNow === OF.ANY ? 'any season' : esc((c.seasons || [c.seasonNow]).join(' + '))}</span><span class="ctxchg">Change ▾</span></summary>
    <div class="tagrow"><label>Occasion${c.guessed ? ' <span class="pill">guessed</span>' : ''}</label><div class="chips scroll"><button class="chip ${c.occ === OF.ANY ? 'on' : ''}" data-occx="${OF.ANY}">Any</button>${S.meta.occasions.map(o => `<button class="chip ${c.occ !== OF.ANY && c.occs.includes(o) ? 'on' : ''}" data-occx="${esc(o)}">${esc(o)}</button>`).join('')}</div><p class="small" style="margin:4px 0 0">Pick more than one to see outfits for any of them.</p></div>
    <div class="tagrow"><label>Season ${c.season ? '' : '<span class="pill">from the date</span>'}</label><div class="chips"><button class="chip ${c.seasonNow === OF.ANY ? 'on' : ''}" data-sn="${OF.ANY}">Any</button>${SEASONS.map(x => `<button class="chip ${c.seasonNow !== OF.ANY && (c.seasons || [c.seasonNow]).includes(x) ? 'on' : ''}" data-sn="${x}">${x}</button>`).join('')}${c.season ? '<button class="chip ghostchip" data-sn="">Use the date</button>' : ''}</div></div>
    <div class="tagrow"><label>Weather <span class="small">· stays until you change it</span></label><div class="chips"><button class="chip ${c.t < 0 ? 'on' : ''}" data-wx="-1">Any</button>${OF.WEATHER.map(([, n, r], i) => `<button class="chip ${c.t >= 0 && (c.ts || [c.t]).includes(i) ? 'on' : ''}" data-wx="${i}">${n} <span class="tag">${r}</span></button>`).join('')}<button class="chip ${c.rain ? 'on' : ''}" id="rainx">Rain</button><button class="chip ${c.snow ? 'on' : ''}" id="snowx">Snow</button></div></div>
    </details>
    ${around ? `<div class="card around"><img src="${await imgURL(around.id + '_thumb')}" alt=""><div class="grow"><b>Built around ${esc(around.name || CATNAME[around.realCat || around.category]?.toLowerCase() || 'this piece')}</b><p class="small">Every suggestion below includes it.</p></div><button class="btn sm" id="clearAround">Clear</button></div>` : `<button class="btn sm" id="pickAround" style="margin:4px 0 6px">Build around a piece…</button>`}
    ${!around ? favNudge() : ''}
    ${!enough ? `<p class="empty">Add a few tops and bottoms (or dresses) to your closet and suggestions will show here.</p>` : ''}
    ${S.meta.plan?.[todayStr()]?.ids ? `<h2>Planned for today</h2><div class="card" id="plannedToday"></div>` : ''}
    ${aroundCar !== null ? aroundCar : saved.length ? `<div class="row secthead"><h2 class="grow">Your outfits</h2>${savedMore ? `<span class="small">${S.seen.savedOff + 1}–${S.seen.savedOff + saved.length} of ${savedAll.length}</span><button class="btn sm" id="moreSaved">↻ ${S.seen.savedOff + SN >= savedAll.length ? 'Back to the top' : 'Show others'}</button>` : ''}</div><div id="savedList"></div>${savedAll.length > SN ? `<button class="btn ghost seeall" data-all="saved">See all ${savedAll.length} outfits ›</button>` : ''}` : ''}
    ${aroundCar === null && looks.length ? `<div class="row secthead"><h2 class="grow">Styled looks</h2>${looksMore ? `<span class="small">${S.seen.looksOff + 1}–${S.seen.looksOff + looks.length} of ${looksAll.length}</span><button class="btn sm" id="moreLooks">↻ ${S.seen.looksOff + SN >= looksAll.length ? 'Back to the top' : 'Show others'}</button>` : ''}</div><div id="looksList"></div>${looksAll.length > SN ? `<button class="btn ghost seeall" data-all="looks">See all ${looksAll.length} styled looks ›</button>` : ''}` : ''}
    ${enough ? `<div class="row secthead"><h2 class="grow">Ideas</h2>${ideas.length ? `<span class="small">${Math.min(S.seen.ideasN, ideas.length)} of ${ideas.length}</span>` : ''}</div><p class="small" style="margin:-4px 0 8px">New outfits from your closet, and your outfits with extras you haven't tried with them. Best first.</p>${ideas.length ? `<div id="ideasList"></div>${!all && S.seen.ideasN < ideas.length ? '<button class="btn seeall" id="moreIdeas">Show 6 more ideas</button>' : ''}<button class="btn ghost seeall" data-all="ideas">See all ${ideas.length} ideas ›</button>` : `<p class="small">Nothing new fits this occasion and weather yet. Try another weather setting, or tag more items for ${c.occ === OF.ANY ? 'it' : esc(c.occ)}.</p>`}` : ''}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">Your outfits are main pieces you've saved, shown with their usual extras. Styled looks are the same main pieces with a specific layer, shoes and jewellery, with their own photos and rating. The big number is the score: colour harmony, palette, contrast and styling rules. Your rating is yours and shows on the card corner. For outfits you haven't rated, "Your likely rating" is the app's guess from your other ratings; it starts after ${LR.MIN_EXAMPLES} ratings and nudges the order.</p></details>`;
  let wearShown = null;
  if (all && S.olistKind === 'wear' && S.wear) {
    // "What should I wear today?" results: your answers decide which outfits count, and your mood re-orders them.
    const w = S.wear, pcsOf = x => x.kind === 'saved' ? outfitPieces(x.r.o, M) : x.kind === 'nl' ? x.r.ids.map(id => M.get(id)).filter(Boolean) : [...x.r.base, x.r.layer, x.r.shoes, x.r.bag, ...(x.r.acc || [])].filter(Boolean).map(id => M.get(id)).filter(Boolean);
    let list = [...(w.kind !== 'new' ? [...savedAll, ...looksAll].map(r => ({ kind: 'saved', r, order: r.order ?? r.rank })) : []), ...(w.kind !== 'saved' ? ideas : [])];
    list.forEach(x => { x.mood = moodAdj(pcsOf(x), w.mood); x.final = x.order + x.mood; }); list.sort((a, b) => b.final - a.final);
    const N = S.wearN || 6;
    $('#title').textContent = 'What to wear'; $('#headx').innerHTML = '';
    const ans = [c.occ === OF.ANY ? 'any occasion' : c.occs.join(' + '), (c.t < 0 ? 'any weather' : (c.ts || [c.t]).map(t => OF.WEATHER[t][1].toLowerCase()).join(' + ')) + (c.rain ? ', rain' : '') + (c.snow ? ', snow' : ''), { saved: 'something you own as an outfit', new: 'something new', either: 'saved or new' }[w.kind], [...(w.mood?.vibes || []).map(v => VIBES.find(m => m[0] === v)?.[1]), w.mood?.colour && w.mood.colour !== 'any' ? COLOURS.find(m => m[0] === w.mood.colour)?.[1] : ''].filter(Boolean).join(', ').toLowerCase(), S.around ? 'with ' + (M.get(S.around)?.name || 'your piece').toLowerCase() : ''].filter(Boolean);
    const top = list.slice(0, 5), more = list.slice(5, 5 + N);
    const slides = await Promise.all(top.map(async (x, i) => {
      const r = x.r, isSaved = x.kind === 'saved', ids = pcsOf(x).map(p => p.id);
      const pic = isSaved ? (r.o.parent ? await lookPic(r.o) : await collage(ids, baseCover(r.o))) : x.kind === 'nl' ? await lookPic(r.base, r.added.map(p => p.id)) : await collage(ids);
      const name = isSaved ? outfitName(r.o) : x.kind === 'nl' ? `New look of ${outfitName(r.base)}` : 'New outfit';
      const why = (r.reasons || []).filter(s => !/dressiness/.test(s)).slice(0, 3).join(' · ');
      return `<div class="wslide" data-ws="${i}"><div class="wpic opicw">${pic}<span class="hscore ${klass(r.score)}">${r.score}</span>${isSaved && r.o.rating ? `<span class="ostars hstars">${R10(r.o.rating)}</span>` : ''}</div>
        <div class="row" style="margin-top:8px"><b class="grow">${esc(name)}</b><span class="small">${i + 1} of ${top.length}</span></div>
        ${why ? `<p class="small">${esc(why)}</p>` : ''}
        <div class="row wsbtns"><button class="btn pri grow" data-wa="wear" data-wi="${i}">Wearing it today</button><button class="btn" data-wa="open" data-wi="${i}">Open</button></div>
        <div class="row wsbtns">${isSaved ? '' : `<button class="btn sm" data-wa="save" data-wi="${i}">Save</button>`}<button class="btn sm ghost" data-wa="no" data-wi="${i}">Not for me</button></div></div>`;
    }));
    view.innerHTML = `<div class="card"><p class="small" style="margin:0">${esc(ans.join(' · '))}</p><div class="row" style="margin-top:8px"><button class="btn sm" id="wChange">Change answers</button><button class="btn sm ghost" id="wDone">Done</button></div></div>
      ${top.length ? `<div class="wcarw"><div class="wcar" id="wcar">${slides.join('')}</div>${top.length > 1 ? '<button class="larr l" data-wcar="-1" aria-label="Previous">‹</button><button class="larr r" data-wcar="1" aria-label="Next">›</button>' : ''}</div>
        <div class="wdots">${top.map((_, i) => `<span class="${i ? '' : 'on'}"></span>`).join('')}</div>
        ${list.length > 5 ? (S.wearGrid ? `<div class="row secthead"><h2 class="grow">More options</h2><span class="small">${more.length} of ${list.length - 5}</span></div><div id="wearList"></div>${list.length > 5 + N ? '<button class="btn seeall" id="wMore">Show 6 more</button>' : ''}` : `<button class="btn seeall" id="wGrid">See ${list.length - 5} more options ›</button>`) : ''}`
      : `<p class="empty">Nothing fits all of that. Try ${w.kind === 'saved' ? '"Either" for saved or new' : 'another occasion or weather'}.</p>`}`;
    wearShown = S.wearGrid ? more : null;
    const car = $('#wcar');
    if (car) {
      const dots = view.querySelectorAll('.wdots span'), cur = () => Math.round(car.scrollLeft / car.clientWidth);
      car.addEventListener('scroll', () => { const k = cur(); dots.forEach((d, i) => d.classList.toggle('on', i === k)); }, { passive: true });
      view.querySelectorAll('[data-wcar]').forEach(b => b.onclick = () => car.scrollTo({ left: (cur() + +b.dataset.wcar) * car.clientWidth, behavior: 'smooth' }));
      view.querySelectorAll('[data-wa]').forEach(b => b.onclick = async () => {
        const x = top[+b.dataset.wi], r = x.r, ids = pcsOf(x).map(p => p.id), act = b.dataset.wa;
        if (x.kind === 'saved') { if (act === 'wear') logWear(r.o, ids); else if (act === 'open') openOutfit(r.o); else { const st = S.meta.skipToday?.date === todayStr() ? S.meta.skipToday : { date: todayStr(), ids: [] }; st.ids.push(r.o.id); S.meta.skipToday = st; await saveMeta('skipToday'); renderOutfits(true); } return; }
        if (x.kind === 'nl') { if (act === 'wear') { const lk = await makeLook(r.base, r.chosen); logWear(lk, r.ids); } else if (act === 'save') { const lk = await makeLook(r.base, r.chosen); toast(`Saved as ${lk.name} of ${outfitName(r.base)}`); renderOutfits(true); } else if (act === 'open') openOutfit(r.base); else { S.meta.rejectedLooks = [...(S.meta.rejectedLooks || []), r.key]; await saveMeta('rejectedLooks'); renderOutfits(true); } return; }
        if (act === 'wear') { const oo = await saveCombo(r, c); logWear(oo, ids); } else if (act === 'save') { await saveCombo(r, c); toast('Saved to your outfits'); renderOutfits(true); } else if (act === 'open') openOutfit(comboToOutfit(r, c), true); else { S.meta.rejected = [...(S.meta.rejected || []), OF.outfitSig(r)]; await saveMeta('rejected'); toast('Won\'t suggest that combination again'); renderOutfits(true); }
      });
    }
    $('#wGrid') && ($('#wGrid').onclick = () => { S.wearGrid = true; keepPlace(() => renderOutfits(true)); });
    $('#wChange').onclick = () => wearWizard();
    $('#wDone').onclick = () => { S.wear = null; S.around = null; S.wearN = 6; S.wearGrid = false; history.back(); };
    $('#wMore') && ($('#wMore').onclick = () => { S.wearN = N + 6; keepPlace(() => renderOutfits(true)); });
    S.wearGridReset = false;
  }
  else if (all) {
    const k = { fresh: 'ideas', nl: 'ideas' }[S.olistKind] || S.olistKind, T = { saved: 'Your outfits', looks: 'Styled looks', ideas: 'Ideas' }[k];
    const n = { saved: savedAll.length, looks: looksAll.length, ideas: ideas.length, fresh: fresh.length, nl: newLooks.length }[k];
    $('#title').textContent = T; $('#headx').innerHTML = '';
    view.innerHTML = `<p class="small" style="margin:0 0 10px">${n} for ${c.occ === OF.ANY ? 'any occasion' : esc(c.occ)} · ${c.t < 0 ? 'any weather' : OF.WEATHER[c.t][1].toLowerCase()} · ${c.seasonNow === OF.ANY ? 'any season' : esc(c.seasonNow)}. Best first.</p>
      ${n ? `<div id="${{ saved: 'savedList', looks: 'looksList', ideas: 'ideasList' }[k]}"></div>` : '<p class="empty">Nothing here for these settings.</p>'}
      ${k === 'saved' ? notShownHTML(savedAll.map(x => x.o.id), c, M) : ''}`;
    if (k === 'ideas') { const hd = document.createElement('div'); hd.className = 'chips'; hd.style.margin = '0 0 10px'; hd.innerHTML = `<button class="chip ${S.ideasBest ? '' : 'on'}" data-ib="0">Varied mix</button><button class="chip ${S.ideasBest ? 'on' : ''}" data-ib="1">Best overall</button><span class="small" style="align-self:center">${S.ideasBest ? 'Highest scores in your whole closet, repeats allowed' : 'Best first, no piece more than twice'}</span>`; const lst = view.querySelector('#ideasList'); lst?.parentNode.insertBefore(hd, lst); hd.querySelectorAll('[data-ib]').forEach(b => b.onclick = () => { S.ideasBest = b.dataset.ib === '1'; renderOutfits(true); }); }
    view.querySelectorAll('[data-nso]').forEach(b => b.onclick = () => openOutfit(S.outfits.find(x => x.id === b.dataset.nso)));
  }
  $('.ctxsum') && $('.ctxsum').addEventListener('toggle', e => { S.ctxOpen = e.target.open; });
  $('#wearQ') && ($('#wearQ').onclick = () => wearWizard());
  const setC = patch => { const keepOcc = patch.occ ?? (c.guessed ? null : c.occ), keepOccs = patch.occs ?? (c.guessed ? null : c.occs); S.meta.today = { t: c.t, ts: c.ts, rain: c.rain, snow: c.snow, season: c.season, seasons: c.seasons, ...patch, occ: keepOcc, occs: keepOccs, date: todayStr() }; saveMeta('today'); const y = scrollY; renderOutfits(all).then(() => scrollTo(0, y)); };
  view.querySelectorAll('[data-ot]').forEach(b => b.onclick = () => { S.otab = b.dataset.ot; render(); });
  view.querySelectorAll('[data-occx]').forEach(b => b.onclick = () => {
    const v = b.dataset.occx; if (v === OF.ANY) return setC({ occ: OF.ANY, occs: [OF.ANY] });
    let l = c.occ === OF.ANY || c.guessed ? [] : [...c.occs]; l = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; if (!l.length) l = [v];
    setC({ occ: l[0], occs: l });
  });
  view.querySelectorAll('[data-wx]').forEach(b => b.onclick = () => {
    const v = +b.dataset.wx; if (v < 0) return setC({ t: -1, ts: null });
    let l = c.t < 0 ? [] : [...(c.ts || [c.t])]; l = l.includes(v) ? l.filter(x => x !== v) : [...l, v].sort(); if (!l.length) l = [v];
    setC({ t: l[0], ts: l.length > 1 ? l : null });
  });
  view.querySelectorAll('[data-sn]').forEach(b => b.onclick = () => {
    const v = b.dataset.sn; if (!v || v === OF.ANY) return setC({ season: v || null, seasons: null });
    let l = c.seasonNow === OF.ANY || !c.season ? [] : [...(c.seasons || [c.seasonNow])]; l = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; if (!l.length) l = [v];
    setC({ season: l[0], seasons: l.length > 1 ? l : null });
  });
  $('#rainx') && ($('#rainx').onclick = () => setC({ rain: !c.rain }));
  $('#snowx') && ($('#snowx').onclick = () => setC({ snow: !c.snow }));
  $('#clearAround') && ($('#clearAround').onclick = () => { S.around = null; renderOutfits(all); });
  $('#pickAround') && ($('#pickAround').onclick = () => aroundSheet());
  view.querySelectorAll('[data-fn]').forEach(b => b.onclick = () => { S.around = b.dataset.fn; renderOutfits(all); });
  if (aroundCar !== null) bindCarousel(view, () => { const y = scrollY; renderOutfits(all).then(() => scrollTo(0, y)); });
  view.querySelectorAll('[data-all]').forEach(b => b.onclick = () => { S.olistKind = b.dataset.all; go('olist'); });
  $('#moreLooks') && ($('#moreLooks').onclick = () => { S.seen.looksOff += SN; keepPlace(() => renderOutfits(all)); });
  $('#moreIdeas') && ($('#moreIdeas').onclick = () => { S.seen.ideasN += 6; keepPlace(() => renderOutfits(all)); });
  $('#moreSaved') && ($('#moreSaved').onclick = () => { S.seen.savedOff += SN; keepPlace(() => renderOutfits(all)); });
  const pt = $('#plannedToday');
  if (pt) { const p = S.meta.plan[todayStr()]; pt.innerHTML = `${await collage(p.ids)}<div class="row" style="margin-top:8px"><button class="btn sm pri" id="ptWear">Wearing it today</button><button class="btn sm" id="ptWeek">See the week</button></div>`;
    $('#ptWear').onclick = async () => { const o = await saveCombo(p.combo, c); logWear(o, p.ids); }; $('#ptWeek').onclick = () => { S.otab = 'plan'; render(); }; }
  const savedCards = async (sl, list, noFlush = false) => { if (sl) for (const r of list) {
    const o = r.o, ids = [...outfitPieces(o).map(p => p.id), r.todayLayer].filter(Boolean);
    const el = document.createElement('div'); el.className = 'oacc';
    gridTile(sl, el, `<div class="opicw">${o.parent ? await lookPic(o) : await collage(ids, baseCover(o))}${o.rating ? `<span class="ostars">${R10(o.rating)}</span>` : ''}</div><div class="ometa"><span class="grow">${o.parent ? `${esc(outfitName(o))} <span class="small">of ${esc(outfitName(S.outfits.find(b => b.id === o.parent) || {}))}</span>` : esc(outfitName(o))}</span><b class="${klass(r.score)}">${r.score}</b></div>`);
    el.innerHTML = `<div class="row"><b class="grow">${esc(o.name || (o.occasions || []).join(', ') || 'Saved outfit')}</b><b class="${klass(r.score)}" style="font-size:22px">${r.score}</b></div>
      ${partsHTML(r)}${o.rating ? '' : learnedHTML(r.learned)}<p class="small">${esc(r.reasons.join(' · '))}${r.todayLayer ? ' · adds a layer from its swaps for today' : ''}${(() => { const t = o.hair ? `Hair: ${o.hair.toLowerCase()}` : hairTip(o, outfitPieces(o)); return t ? ' · ' + esc(t) : ''; })()}${W.outfits.has(o.id) ? ` · last worn ${W.outfits.get(o.id) === 0 ? 'today' : W.outfits.get(o.id) + ' days ago'}${(() => { const w = S.wears.filter(x => x.outfitId === o.id && x.note).sort((a, b) => b.date.localeCompare(a.date))[0]; return w ? ` (${esc(w.note)})` : ''; })()}` : ''}</p>
      ${!o.parent ? (() => { const best = OF.rankSaved(looksOf(o), M, ctx, W.outfits).map(x => ({ ...x, rank: x.rank + mixAdjust(x.o, W) })).sort((p, q) => q.rank - p.rank)[0]; return best ? `<div class="bestlook"><span class="small grow">Best look for today: <b>${esc(outfitName(best.o))}</b> · ${best.score}</span><button class="btn sm pri" data-bestwear="${esc(best.o.id)}">Wear it</button></div>` : ''; })() : ''}
      ${!o.parent ? `<div class="tagrow" style="margin:8px 0 4px"><label>Styled looks</label>${await looksCarousel(o)}</div>` : ''}
      <div class="row"><button class="btn sm pri" data-a="wear">Wearing it today</button><button class="btn sm" data-a="open">Open / swap</button><button class="btn sm ghost" data-a="skip">Not today</button><button class="btn sm ghost" data-a="cmp">Compare…</button></div>`;
    el.querySelector('[data-a=cmp]').onclick = () => compareSheet({ o, name: outfitName(o) });
    bindCarousel(el, () => { const y = scrollY; renderOutfits(all).then(() => scrollTo(0, y)); });
    el.querySelector('[data-bestwear]') && (el.querySelector('[data-bestwear]').onclick = () => { const k = S.outfits.find(x => x.id === el.querySelector('[data-bestwear]').dataset.bestwear); logWear(k, outfitPieces(k).map(p => p.id)); });
    el.querySelector('[data-a=wear]').onclick = () => logWear(o, ids);
    el.querySelector('[data-a=open]').onclick = () => openOutfit(o);
    el.querySelector('[data-a=skip]').onclick = () => { const st = S.meta.skipToday?.date === todayStr() ? S.meta.skipToday : { date: todayStr(), ids: [] }; st.ids.push(o.id); S.meta.skipToday = st; saveMeta('skipToday'); renderOutfits(all); };
  }
  if (sl && !noFlush) flushGrid(sl); };
  await savedCards($('#savedList'), saved); await savedCards($('#looksList'), looks);
  const ih = $('#ideasList');
  const nlTile = async (nl, r) => {
    const el = document.createElement('div'); el.className = 'oacc';
    const add = r.added.map(p => p.name ? p.name.toLowerCase() : `${p.colours?.[0]?.hex ? colourName(hexToLab(p.colours[0].hex)) + ' ' : ''}${(p.kind || CATNAME[p.realCat || p.category] || p.category).toLowerCase()}`).slice(0, 3).join(', ');
    gridTile(nl, el, `<div class="opicw">${await lookPic(r.base, r.added.map(p => p.id))}<span class="ikind">New look${occList.length > 1 && r.occs?.length ? " · " + esc(r.occs.join(", ")) : ""}</span></div><div class="ometa"><span class="grow">${esc(outfitName(r.base))} + ${esc(add)}</span><b class="${klass(r.score)}">${r.score}</b></div>`);
    el.innerHTML = `<div class="row"><b class="grow">${esc(outfitName(r.base))}</b><b class="${klass(r.score)}" style="font-size:22px">${r.score}</b></div>
      <p class="small">New with it: ${esc(add)}${r.notes?.length ? ' · ' + esc(r.notes.join(' · ')) : ''}</p>${partsHTML(r)}<p class="small">${esc(r.reasons.join(' · '))}</p>
      <div class="row"><button class="btn sm pri" data-a="wear">Wearing it today</button><button class="btn sm" data-a="save">Save as styled look</button><button class="btn sm ghost" data-a="no">Not for me</button></div>`;
    el.querySelector('[data-a=save]').onclick = async () => { const lk = await makeLook(r.base, r.chosen); toast(`Saved as ${lk.name} of ${outfitName(r.base)}`); renderOutfits(all); };
    el.querySelector('[data-a=wear]').onclick = async () => { const lk = await makeLook(r.base, r.chosen); logWear(lk, r.ids); };
    el.querySelector('[data-a=no]').onclick = async () => { S.meta.rejectedLooks = [...(S.meta.rejectedLooks || []), r.key]; await saveMeta('rejectedLooks'); renderOutfits(all); };
  };
  const freshTile = async (fl, r) => {
    const ids = [...r.base, r.layer, r.shoes, r.bag, ...(r.acc || []), r.hair].filter(Boolean);
    const el = document.createElement('div'); el.className = 'oacc';
    const fname = esc(ids.filter(id => !['hair', 'accessory', 'bag', 'shoes'].includes(M.get(id)?.category)).map(id => colourName(hexToLab(M.get(id)?.colours?.[0]?.hex || '#888888'))).slice(0, 3).join(', '));
    gridTile(fl, el, `<div class="opicw">${await collage(ids)}<span class="ikind">New outfit${occList.length > 1 && r.occs?.length ? " · " + esc(r.occs.join(", ")) : ""}</span></div><div class="ometa"><span class="grow">${fname}${r.layerOptional ? ` · +${esc((M.get(r.layer)?.catLabel || CATNAME[M.get(r.layer)?.realCat || M.get(r.layer)?.category] || 'layer').toLowerCase())}` : ''}</span><b class="${klass(r.score)}">${r.score}</b></div>`);
    el.innerHTML = `<div class="row"><b class="grow">${fname}</b><b class="${klass(r.score)}" style="font-size:22px">${r.score}</b></div>
 ${r.hair ? `<p class="small">Hair: ${esc(M.get(r.hair)?.name || 'your hairstyle')}</p>` : ''}${r.accNotes?.length ? `<p class="small">${esc(r.accNotes.join(' · '))}</p>` : ''}
      ${partsHTML(r)}${learnedHTML(r.learned)}<p class="small">${r.favs ? `${r.favs === 1 ? 'includes a favourite' : `includes ${r.favs} favourites`} · ` : ''}${esc(r.reasons.join(' · '))}</p>
      <div class="row"><button class="btn sm pri" data-a="wear">Wearing it today</button><button class="btn sm" data-a="save">Save</button><button class="btn sm" data-a="open">Swap pieces</button><button class="btn sm ghost" data-a="no">Not for me</button><button class="btn sm ghost" data-a="cmp">Compare…</button></div>`;
    el.querySelector('[data-a=cmp]').onclick = () => compareSheet({ ids, name: fname.replace(/&amp;/g, '&') });
    el.querySelector('[data-a=wear]').onclick = async () => { const o = await saveCombo(r, c); logWear(o, ids); };
    el.querySelector('[data-a=save]').onclick = async () => { await saveCombo(r, c); toast('Saved to your outfits'); renderOutfits(all); };
    el.querySelector('[data-a=open]').onclick = () => openOutfit(comboToOutfit(r, c), true);
    el.querySelector('[data-a=no]').onclick = async () => { S.meta.rejected = [...(S.meta.rejected || []), OF.outfitSig(r)]; await saveMeta('rejected'); toast('Won\'t suggest that combination again'); renderOutfits(all); };
  };
  if (ih) { for (const x of (all ? ideas : ideas.slice(0, S.seen.ideasN))) await (x.kind === 'nl' ? nlTile(ih, x.r) : freshTile(ih, x.r)); flushGrid(ih); }
  const wl = wearShown && $('#wearList');
  if (wl) { for (const x of wearShown) await (x.kind === 'saved' ? savedCards(wl, [x.r], true) : x.kind === 'nl' ? nlTile(wl, x.r) : freshTile(wl, x.r)); flushGrid(wl); }
}
// Re-render without the page moving: hold the height while it redraws, then put the scroll back.
async function keepPlace(fn) { const y = scrollY, h = view.offsetHeight; view.style.minHeight = h + 'px'; try { await fn(); } finally { scrollTo(0, y); requestAnimationFrame(() => { view.style.minHeight = ''; scrollTo(0, y); }); } }
// Two-per-row outfit grid. Tapping a tile opens its details full width under that row.
function gridTile(host, det, html) {
  host.classList.add('ogrid'); host._q ||= [];
  const t = document.createElement('button'); t.className = 'otile'; t.innerHTML = html; t.setAttribute('aria-expanded', 'false');
  det.hidden = true; host._q.push([t, det]);
  t.onclick = () => { const open = det.hidden; host.querySelectorAll('.oacc').forEach(d => d.hidden = true); host.querySelectorAll('.otile').forEach(x => { x.classList.remove('sel'); x.setAttribute('aria-expanded', 'false'); });
    if (open) { det.hidden = false; t.classList.add('sel'); t.setAttribute('aria-expanded', 'true'); const y = det.getBoundingClientRect().bottom; if (y > innerHeight - 80) det.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } };
}
function flushGrid(host) {
  const q = host._q || []; host._q = [];
  for (let i = 0; i < q.length; i += 3) { const row = q.slice(i, i + 3); row.forEach(([t]) => host.append(t)); row.forEach(([, d]) => host.append(d)); }
}
// A closet picker with a type dropdown. list: items to show; onPick(id).
function itemPicker(title, list, onPick, startCat) {
  const types = CATS.filter(([k]) => list.some(i => i.category === k));
  let cur = startCat && types.some(([k]) => k === startCat) ? startCat : S.aroundCat && types.some(([k]) => k === S.aroundCat) ? S.aroundCat : (types[0]?.[0] || '');
  sheet(`<h2>${esc(title)}</h2>${list.length ? `<div class="row" style="margin:6px 0 4px"><label class="small" for="arCat">Type</label><select id="arCat" class="grow">${types.map(([k, n]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(n)} (${list.filter(i => i.category === k).length})</option>`).join('')}<option value="__fav" ${cur === '__fav' ? 'selected' : ''}>Favourites</option></select></div>
    <div class="grid" id="arGrid" style="margin-top:10px"></div>` : '<p class="small">Add some clothes first.</p>'}`, async (el, close) => {
    const grid = el.querySelector('#arGrid'); if (!grid) return;
    const fill = async () => {
      const pool = (cur === '__fav' ? list.filter(i => i.fav || (i.rating || 0) >= 8) : list.filter(i => i.category === cur)).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || (b.rating || 0) - (a.rating || 0) || (b.created || 0) - (a.created || 0));
      grid.innerHTML = pool.map(i => `<button class="tile" data-ar="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt="">${i.fav ? '<span class="heart">♥</span>' : ''}${i.name ? `<span class="iname">${esc(i.name)}</span>` : ''}</button>`).join('') || '<p class="small">Nothing here yet.</p>';
      grid.querySelectorAll('[data-ar]').forEach(b => b.onclick = () => { close(); onPick(b.dataset.ar); });
      for (const im of grid.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
    };
    el.querySelector('#arCat').onchange = e => { cur = e.target.value; if (cur !== '__fav') S.aroundCat = cur; fill(); };
    fill();
  });
}
function aroundSheet() {
  itemPicker('Build around a piece', S.items.filter(i => !i.hidden && !i.status), id => { S.around = id; S.tab = 'outfits'; S.otab = 'today'; S.stack = []; render(); });
}
function comboToOutfit(r, c) {
  return { id: uid(), created: Date.now(), base: [...r.base], chosen: { layer: r.layer, shoes: r.shoes, bag: r.bag || null, acc: [...(r.acc || [])], hair: r.hair || null },
    slots: { layer: [...r.options.layer], shoes: [...r.options.shoes], bag: [...r.options.bag], acc: [...r.options.acc], hair: [...(r.options.hair || [])] }, occasions: c.occ === OF.ANY ? [] : [c.occ], weather: c.t < 0 ? [] : [c.t], seasons: c.seasonNow === OF.ANY ? [] : [c.seasonNow || seasonByDate()], photos: [], rating: null, name: '', notes: '' };
}
async function saveCombo(r, c) {
  // Main pieces become (or join) a base outfit; anything more is saved as one of its styled looks.
  // A suggestion's shoes and jewellery are only ideas, so saving it keeps the base outfit; they stay as swap options.
  const o = comboToOutfit(r, c), had = baseFor(o.base), base = await ensureBase(o);
  if (!r.asLook || !extrasSig(o)) { toast(had ? 'Already saved' : 'Saved as a base outfit'); return base; }
  const same = looksOf(base).find(k => extrasSig(k) === extrasSig(o)); if (same) { toast('Already saved as ' + outfitName(same)); return same; }
  o.parent = base.id; o.name = nextLookName(base); await db.put('outfits', o); S.outfits.unshift(o);
  toast(had ? `Added as a styled look of ${outfitName(base)}` : 'Saved: base outfit and a styled look'); return o;
}
const baseFor = ids => S.outfits.find(o => !o.parent && o.base.length && OF.sig(o.base) === OF.sig(ids));
const looksOf = o => S.outfits.filter(x => x.parent === o.id && (extrasOf(x).length || x.pending || x.photos?.length)).sort((a, b) => (a.order ?? a.created ?? 0) - (b.order ?? b.created ?? 0));
const outfitName = o => o.name || (o.occasions || []).join(', ') || (o.parent ? 'Styled look' : 'Saved outfit');
const nextLookName = base => `Look ${looksOf(base).length + 1}`;
const extrasOf = o => [o.chosen?.layer, o.chosen?.shoes, o.chosen?.bag, o.chosen?.hair, ...(o.chosen?.acc || [])].filter(Boolean);
const extrasSig = o => OF.sig(extrasOf(o));
const EMPTY = () => ({ layer: null, shoes: null, bag: null, acc: [], hair: null });
// The base outfit for these main pieces, made if it doesn't exist yet. A base outfit is the main pieces only.
async function ensureBase(src) {
  let b = baseFor(src.base); if (b) { for (const k of ['layer', 'shoes', 'bag', 'acc', 'hair']) b.slots[k] = [...new Set([...(b.slots[k] || []), ...(src.slots?.[k] || [])])]; await db.put('outfits', b); return b; }
  b = { id: uid(), created: Date.now(), base: [...src.base], chosen: EMPTY(), slots: structuredClone(src.slots || { layer: [], shoes: [], bag: [], acc: [], hair: [] }), occasions: [...(src.occasions || [])], weather: [...(src.weather || [])], seasons: [...(src.seasons || [])], photos: [], rating: null, name: '', notes: '' };
  await db.put('outfits', b); S.outfits.unshift(b); return b;
}
// Make a styled look from an outfit's current extras.
async function makeLook(base, chosen, extra = {}) {
  const lk = { id: uid(), created: Date.now(), parent: base.id, base: [...base.base], chosen: structuredClone(chosen), slots: structuredClone(base.slots), occasions: [...(base.occasions || [])], weather: [...(base.weather || [])], seasons: [...(base.seasons || [])], photos: [], rating: null, name: nextLookName(base), notes: '', hair: base.hair || null, ...extra };
  for (const k of ['layer', 'shoes', 'bag', 'hair']) if (lk.chosen[k] && !lk.slots[k].includes(lk.chosen[k])) lk.slots[k].push(lk.chosen[k]);
  for (const id of lk.chosen.acc || []) if (!lk.slots.acc.includes(id)) lk.slots.acc.push(id);
  await db.put('outfits', lk); S.outfits.unshift(lk); return lk;
}
// A styled look's picture: your photo if it has one, otherwise the base outfit with the added pieces beside it.
async function lookPic(o, extra = null) {
  const cov = coverOf(o); if (cov && !extra) return `<div class="lpic"><img class="lph" src="${await imgURL(cov)}" alt=""></div>`;
  const ex = extra || extrasOf(o);
  // Left: the base outfit's own photo when it has one, otherwise its main pieces.
  const par = o.parent ? S.outfits.find(b => b.id === o.parent) : o, bc = par && coverOf(par);
  return `<div class="lpic"><div class="lbase">${bc ? `<img class="lbph" src="${await imgURL(bc)}" alt="Base outfit">` : await collage(o.base)}</div><div class="ladds">${(await Promise.all(ex.map(async id => `<span><b>+</b><img src="${await imgURL(id + '_thumb')}" alt=""></span>`))).join('')}</div></div>`;
}
// Carousel of a base outfit's styled looks, with a card at the end for a new one.
// How often and how recently a saved outfit or look was worn.
function wornInfo(o) { const ws = S.wears.filter(w => w.outfitId === o.id); if (!ws.length) return ''; const last = ws.map(w => w.date).sort().pop(), d = daysSince(last);
  return `worn ${ws.length}× · ${d === 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : d < 60 ? Math.round(d / 7) + ' weeks ago' : Math.round(d / 30) + ' months ago'}`; }
async function looksCarousel(base) {
  const ks = looksOf(base);
  const card = async k => `<div class="lcard"><button class="lmore" data-lmore="${esc(k.id)}" aria-label="Rename or move ${esc(outfitName(k))}">⋯</button><button class="lopen" data-lopen="${esc(k.id)}">${await lookPic(k)}<span class="small"><b>${esc(outfitName(k))}</b>${k.photos?.length ? ' · 📷' : ''}</span>
      ${k.weather?.length ? `<span class="ltags">${k.weather.map(t => `<span class="tag">${OF.WEATHER[t][1]}</span>`).join('')}</span>` : ''}${wornInfo(k) ? `<span class="small lworn">${wornInfo(k)}</span>` : ''}</button>
      <div class="row lrow"><select class="lrate" data-lrate="${esc(k.id)}" aria-label="Rate ${esc(outfitName(k))}"><option value="">Rate</option>${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option value="${n}" ${k.rating === n ? 'selected' : ''}>${n}/10</option>`).join('')}</select><button class="btn sm pri grow" data-lwear="${esc(k.id)}">Wear</button></div></div>`;
  return `<div class="lcarw">${ks.length > 1 ? '<button class="larr l" data-larr="-1" aria-label="Previous looks">‹</button><button class="larr r" data-larr="1" aria-label="More looks">›</button>' : ''}<div class="lcar">${(await Promise.all(ks.map(card))).join('')}
    <button class="lcard lnew" data-lnew="${esc(base.id)}"><span>+</span><span class="small">New look</span></button></div></div>`;
}
// Rename or reorder a look from its card.
function lookMenu(k, after) {
  const sibs = looksOf({ id: k.parent }), i = sibs.findIndex(x => x.id === k.id);
  sheet(`<h2>${esc(outfitName(k))}</h2><div style="display:grid;gap:8px;margin-top:8px"><button class="btn" id="lmR">Rename</button>
    <div class="row"><button class="btn grow" id="lmL" ${i <= 0 ? 'disabled' : ''}>‹ Move earlier</button><button class="btn grow" id="lmN" ${i >= sibs.length - 1 ? 'disabled' : ''}>Move later ›</button></div><button class="btn" id="lmO">Open look</button></div>`, (el, close) => {
    const move = async d => { const arr = [...sibs]; const [x] = arr.splice(i, 1); arr.splice(i + d, 0, x); for (const [n, s] of arr.entries()) { s.order = n; await db.put('outfits', s); } close(); after(); };
    el.querySelector('#lmL').onclick = () => move(-1); el.querySelector('#lmN').onclick = () => move(1);
    el.querySelector('#lmO').onclick = () => { close(); openOutfit(k); };
    el.querySelector('#lmR').onclick = () => { close(); renameSheet('Rename look', outfitName(k), async v => { k.name = v; await db.put('outfits', k); after(); }); };
  });
}
function bindCarousel(root, after = () => render()) {
  root.querySelectorAll('[data-lmore]').forEach(b => b.onclick = e => { e.stopPropagation(); const k = S.outfits.find(x => x.id === b.dataset.lmore); if (k) lookMenu(k, after); });
  root.querySelectorAll('[data-lrate]').forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = async () => { const k = S.outfits.find(x => x.id === s.dataset.lrate); if (!k) return; k.rating = +s.value || null; S.model = null; await db.put('outfits', k); toast(k.rating ? `Rated ${k.rating}/10` : 'Rating cleared', 1200); }; });
  root.querySelectorAll('[data-larr]').forEach(b => b.onclick = e => { e.stopPropagation(); const car = b.parentElement.querySelector('.lcar'); car.scrollBy({ left: +b.dataset.larr * car.clientWidth * 0.9, behavior: 'smooth' }); });
  root.querySelectorAll('[data-lopen]').forEach(b => b.onclick = () => openOutfit(S.outfits.find(x => x.id === b.dataset.lopen)));
  root.querySelectorAll('[data-lwear]').forEach(b => b.onclick = () => { const k = S.outfits.find(x => x.id === b.dataset.lwear); logWear(k, outfitPieces(k).map(p => p.id)); });
  root.querySelectorAll('[data-lnew]').forEach(b => b.onclick = () => { const bo = S.outfits.find(x => x.id === b.dataset.lnew); S.extrasOpen = true; openOutfit(bo); toast('Pick extras below, then save as a styled look', 2600); });
}
// Rest and favourites: a mix of fit, your ratings and not repeating yourself.
// ---------- What should I wear today? A few questions, then options ----------
// How you want to feel: a vibe (pick any) and a colour mood. Both only re-order the options, never the score.
const VIBES = [['comfy', 'Comfy'], ['cozy', 'Cozy and warm'], ['relaxed', 'Relaxed but nice'], ['together', 'Put together'], ['dressed', 'Dressed up'], ['romantic', 'Soft and romantic'], ['playful', 'Playful'], ['edgy', 'Edgy'], ['sporty', 'Sporty']];
const COLOURS = [['any', 'Any colours'], ['bright', 'Bold and bright'], ['soft', 'Soft and light'], ['dark', 'Dark and moody'], ['neutral', 'Neutrals'], ['tonal', 'All one colour']];
const MOODS = [...VIBES, ...COLOURS];
function moodAdj(pieces, mood) {
  if (!mood || !pieces.length) return 0;
  const vibes = mood.vibes || [], col = mood.colour || 'any';
  const main = pieces.filter(p => !['accessory', 'bag', 'hair'].includes(p.category)); if (!main.length) return 0;
  const tags = p => [...(p.fit || []), ...(p.extras || [])], has = (p, l) => tags(p).some(x => l.includes(x));
  const lab = p => p.colours?.[0]?.hex ? hexToLab(p.colours[0].hex) : null, Ls = main.map(lab).filter(Boolean);
  const C = l => Math.hypot(l[1], l[2]), avg = f => Ls.length ? Ls.reduce((s, l) => s + f(l), 0) / Ls.length : 0;
  const per = f => main.reduce((s, p) => s + f(p), 0) / main.length;
  const pat = p => p.pattern && !['Solid', 'Texture'].includes(p.pattern), dr = p => p.dress || [0, 4];
  const lightRange = Ls.length > 1 ? Math.max(...Ls.map(l => l[0])) - Math.min(...Ls.map(l => l[0])) : 0;
  const V = {
    comfy: () => per(p => (has(p, ['Moves well', 'Relaxed', 'Oversized', 'Flowy', 'Wide / flared']) ? 10 : 0) - (has(p, ['Fitted', 'Belted']) ? 6 : 0) - (dr(p)[0] >= 3 ? 8 : 0)),
    cozy: () => per(p => (['sweater', 'cardigan', 'coat'].includes(p.category) ? 12 : 0) + (p.sleeve === 'Long' ? 3 : 0) - (p.sleeve === 'Sleeveless' ? 8 : 0)),
    relaxed: () => per(p => (dr(p)[0] <= 2 && dr(p)[1] >= 2 ? 6 : 0) + (has(p, ['Half-tucked', 'Relaxed']) ? 5 : 0) - (dr(p)[0] >= 3 ? 6 : 0)),
    // Smart casual: work-in-jeans or out-and-about. Neat, not loungey, not formal.
    together: () => per(p => (dr(p)[0] <= 2 && dr(p)[1] >= 2 ? 5 : 0) + (has(p, ['Tucked in', 'Half-tucked', 'Belted', 'Fitted', 'Slim']) ? 6 : 0) + (['jacket', 'cardigan'].includes(p.category) ? 5 : 0) - (has(p, ['Oversized']) ? 6 : 0) - (dr(p)[1] <= 1 ? 8 : 0) - (dr(p)[0] >= 4 ? 6 : 0)),
    dressed: () => per(p => (dr(p)[1] >= 3 ? 7 : -4) + (['Midi', 'Maxi'].includes(p.length) ? 4 : 0) + (pat(p) ? -3 : 0)) + (lightRange < 25 ? 4 : 0),
    romantic: () => per(p => (['dress', 'skirt'].includes(p.category) ? 8 : 0) + (has(p, ['Flowy', 'Sheer']) ? 6 : 0) + (p.pattern === 'Floral' ? 6 : 0)) + avg(l => (l[0] > 62 && C(l) < 40 ? 5 : 0)),
    playful: () => per(p => (pat(p) ? 8 : 0) + (['Mini', 'Shorts', 'Cropped'].includes(p.length) ? 4 : 0)) + avg(l => (C(l) > 35 ? 5 : 0)),
    edgy: () => avg(l => (l[0] < 28 ? 7 : 0)) + (lightRange > 50 ? 5 : 0) + per(p => (p.category === 'jacket' ? 6 : 0) + (has(p, ['Fitted', 'Slim']) ? 3 : 0) - (p.pattern === 'Floral' ? 6 : 0)),
    sporty: () => per(p => (has(p, ['Moves well']) ? 10 : 0) + ((p.occasions || []).some(o => /active/i.test(o)) ? 8 : 0) - (dr(p)[0] >= 3 ? 8 : 0)),
  };
  let s = vibes.length ? vibes.reduce((t, v) => t + (V[v] ? V[v]() : 0), 0) / vibes.length : 0;
  if (col === 'bright') s += Math.max(-10, Math.min(12, (avg(C) - 22) / 2.5));
  if (col === 'soft') s += Math.max(-10, Math.min(12, (avg(l => l[0]) - 60) / 2.5 - Math.max(0, avg(C) - 35) / 3));
  if (col === 'dark') s += Math.max(-10, Math.min(12, (50 - avg(l => l[0])) / 2.5));
  if (col === 'neutral') s += Math.max(-12, Math.min(12, (18 - avg(C)) / 2));
  if (col === 'tonal' && Ls.length > 1) { let m = 0; for (let i = 0; i < Ls.length; i++) for (let j = i + 1; j < Ls.length; j++) m = Math.max(m, deltaE00(Ls[i], Ls[j])); s += m < 15 ? 12 : m < 25 ? 6 : -6; }
  return Math.max(-20, Math.min(20, s));
}
function wearWizard() {
  const c = todayCtx(), a = { occs: c.occ === OF.ANY || c.guessed ? [] : [...c.occs], ts: c.t < 0 ? [] : [...(c.ts || [c.t])], rain: c.rain, snow: c.snow, kind: S.wear?.kind || 'either', mood: S.wear?.mood && typeof S.wear.mood === 'object' ? { vibes: [...(S.wear.mood.vibes || [])], colour: S.wear.mood.colour || 'any' } : { vibes: [], colour: 'any' }, piece: S.around || null };
  const q = (title, body) => `<div class="wq"><p class="wqt">${title}</p>${body}</div>`;
  const draw = el => {
    el.querySelector('#wz').innerHTML = `<h2>What should I wear today?</h2>
      ${q('1. Where are you going? <span class="small">· pick any</span>', `<div class="chips">${S.meta.occasions.map(o => `<button class="chip ${a.occs.includes(o) ? 'on' : ''}" data-wo="${esc(o)}">${esc(o)}</button>`).join('')}</div>`)}
      ${q('2. What\'s the weather? <span class="small">· pick any</span>', `<div class="chips">${OF.WEATHER.map(([, n], i) => `<button class="chip ${a.ts.includes(i) ? 'on' : ''}" data-wt="${i}">${esc(n)}</button>`).join('')}<button class="chip ${a.rain ? 'on' : ''}" data-wr="1">Rain</button><button class="chip ${a.snow ? 'on' : ''}" data-wsn="1">Snow</button></div>`)}
      ${q('3. A saved outfit, or something new?', `<div class="chips">${[['saved', 'One of my outfits'], ['new', 'Something new'], ['either', 'Either']].map(([k, n]) => `<button class="chip ${a.kind === k ? 'on' : ''}" data-wk="${k}">${n}</button>`).join('')}</div>`)}
      ${q('4. What vibe? <span class="small">· pick any, or none</span>', `<div class="chips">${VIBES.map(([k, n]) => `<button class="chip ${a.mood.vibes.includes(k) ? 'on' : ''}" data-wv="${k}">${n}</button>`).join('')}</div>`)}
      ${q('5. What colours?', `<div class="chips">${COLOURS.map(([k, n]) => `<button class="chip ${a.mood.colour === k ? 'on' : ''}" data-wc="${k}">${n}</button>`).join('')}</div>`)}
      ${q('6. Start from a piece? <span class="small">· optional</span>', `<div class="row" style="gap:8px">${a.piece ? `<span class="small grow">${esc((byId().get(a.piece)?.name) || 'Chosen piece')}</span><button class="btn sm ghost" data-wp="clear">Clear</button>` : '<span class="small grow">Any piece</span>'}<button class="btn sm" data-wp="pick">Choose a piece</button></div>`)}
      <p class="small" id="wzErr" aria-live="polite" style="color:var(--off)"></p>
      <div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn" id="wzC">Cancel</button><button class="btn pri" id="wzGo">Show me options</button></div>`;
    const redraw = () => { draw(el); };
    el.querySelectorAll('[data-wo]').forEach(b => b.onclick = () => { const v = b.dataset.wo; a.occs = a.occs.includes(v) ? a.occs.filter(x => x !== v) : [...a.occs, v]; redraw(); });
    el.querySelectorAll('[data-wt]').forEach(b => b.onclick = () => { const v = +b.dataset.wt; a.ts = a.ts.includes(v) ? a.ts.filter(x => x !== v) : [...a.ts, v].sort(); redraw(); });
    el.querySelectorAll('[data-wsn]').forEach(b => b.onclick = () => { a.snow = !a.snow; redraw(); });
    el.querySelectorAll('[data-wr]').forEach(b => b.onclick = () => { a.rain = !a.rain; redraw(); });
    el.querySelectorAll('[data-wk]').forEach(b => b.onclick = () => { a.kind = b.dataset.wk; redraw(); });
    el.querySelectorAll('[data-wv]').forEach(b => b.onclick = () => { const v = b.dataset.wv; a.mood.vibes = a.mood.vibes.includes(v) ? a.mood.vibes.filter(x => x !== v) : [...a.mood.vibes, v]; redraw(); });
    el.querySelectorAll('[data-wc]').forEach(b => b.onclick = () => { a.mood.colour = b.dataset.wc; redraw(); });
    el.querySelectorAll('[data-wp]').forEach(b => b.onclick = () => { if (b.dataset.wp === 'clear') { a.piece = null; return redraw(); } el._close(); S.wizA = a; pickItemSheet('Start from which piece?', id => { a.piece = id; wearWizard.resume(a); }); });
    el.querySelector('#wzC').onclick = () => el._close();
    el.querySelector('#wzGo').onclick = () => {
      if (!a.occs.length) { el.querySelector('#wzErr').textContent = 'Pick at least one place you\'re going.'; return; }
      S.meta.today = { date: todayStr(), occ: a.occs[0], occs: a.occs, t: a.ts.length ? a.ts[0] : -1, ts: a.ts.length > 1 ? a.ts : null, rain: a.rain, snow: a.snow, season: c.season, seasons: c.seasons }; saveMeta('today');
      S.around = a.piece; S.wear = { kind: a.kind, mood: a.mood }; S.wearN = 6; S.wearGrid = false; S.olistKind = 'wear'; el._close();
      if (S.tab === 'olist') renderOutfits(true); else go('olist');
    };
  };
  sheet(`<div id="wz"></div>`, (el, close) => { el._close = close; draw(el); });
  wearWizard.resume = saved => { S.wear = { kind: saved.kind, mood: saved.mood }; S.around = saved.piece; S.meta.today = { ...(S.meta.today || {}), date: todayStr(), occ: saved.occs[0] || c.occ, occs: saved.occs.length ? saved.occs : c.occs, t: saved.ts.length ? saved.ts[0] : -1, ts: saved.ts.length > 1 ? saved.ts : null, rain: saved.rain, snow: saved.snow }; wearWizard(); };
}
// A simple sheet listing your pieces to pick one.
async function pickItemSheet(title, cb) {
  const list = Litems().filter(i => i.category && !i.hidden && !['hair'].includes(i.category)).sort((a, b) => (a.category || '').localeCompare(b.category || ''));
  const th = await Promise.all(list.map(async i => `<button class="sthumb" data-pi="${esc(i.id)}" title="${esc(i.name || '')}"><img src="${await imgURL(i.id + '_thumb')}" alt="${esc(i.name || i.category)}"></button>`));
  sheet(`<h2>${esc(title)}</h2><div class="slot" style="flex-wrap:wrap;max-height:60vh;overflow:auto">${th.join('')}</div><div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn" id="piC">Cancel</button></div>`, (el, close) => {
    el.querySelector('#piC').onclick = close;
    el.querySelectorAll('[data-pi]').forEach(b => b.onclick = () => { close(); cb(b.dataset.pi); });
  });
}
// Saved outfits left out of the list, each with the reason.
function notShownHTML(shownIds, c, M) {
  const shown = new Set(shownIds), STN = Object.fromEntries(STATUS);
  const nm = p => p.name || `${p.colours?.[0]?.hex ? colourName(hexToLab(p.colours[0].hex)) + ' ' : ''}${(CATNAME[p.realCat || p.category] || p.category).toLowerCase()}`;
  const why = o => {
    if (o.rejected) return 'you chose not to have it suggested';
    const base = o.base.map(id => M.get(id));
    if (!base.length || base.some(p => !p)) return 'one of its pieces was deleted';
    const off = base.find(p => p.hidden || p.status);
    if (off) return `${nm(off)} is ${off.hidden ? 'hidden' : (STN[off.status] || off.status).toLowerCase()}`;
    if (!OF.oneBottom(base)) return 'it has two bottoms';
    if (!OF.oneTop(base)) return 'it has two tops (tag one "Layering piece (goes over)")';
    if (!OF.festOcc(c.occ) && base.some(OF.festOnly)) return 'it has a festival-only piece, so it only shows for Festival / dress up';
    if (c.occ !== OF.ANY && o.occasions?.length && !o.occasions.includes(c.occ)) return `it isn't tagged for ${c.occ}`;
    if (c.t >= 0 && o.weather?.length && !o.weather.includes(c.t)) return 'its weather tags don\'t include this weather';
    { const tg = c.occ !== OF.ANY && !o.occasions?.length && base.find(p => !OF.occTagOK(p, c.occ)); if (tg) return `${nm(tg)} is tagged for other occasions, not ${c.occ} (tag the outfit for ${c.occ} to include it)`; }
    if (c.occ !== OF.ANY && !o.occasions?.length && OF.scoreOutfit(base, ctxFor(c)).dressOff) return `its pieces are dressier or more casual than ${c.occ} usually calls for (tag the outfit for ${c.occ} to include it)`;
    return 'its pieces don\'t suit this weather or season';
  };
  const list = S.outfits.filter(o => !o.parent && !shown.has(o.id));
  if (!list.length) return '';
  return `<div class="card"><b>${list.length} saved outfit${list.length === 1 ? '' : 's'} not shown</b>${list.map(o => `<div class="row" style="margin-top:8px;gap:8px"><div class="grow"><b class="small">${esc(outfitName(o))}</b><p class="small" style="margin:0">${esc(why(o))}</p></div><button class="btn sm" data-nso="${esc(o.id)}">Open</button></div>`).join('')}</div>`;
}
// Order = the overall score, plus half of the personal nudges (your ratings, favourite pieces, what you rate highly, resting recently worn outfits).
const blendOrder = (score, rank) => score + 0.5 * ((rank ?? score) - score);
function mixAdjust(o, W) {
  let adj = o.rating ? (o.rating / 2 - 3) * 3 : 0;      // ratings count a bit more on top of the fit score
  const d = W.outfits.get(o.id);
  if (d == null) adj += (Date.now() - (o.created || 0)) > 14 * 864e5 ? 3 : 0; // never worn yet
  else if (d > 7 && d <= 21) adj -= 6;                  // worn recently: rest it a little longer
  else if (d >= 30) adj += 4;                           // not worn in a month: bring it back up
  return adj;
}

async function renderSaved(tabs) {
  S.sseason ??= ''; S.socc ??= ''; S.ssort ||= 'fav';
  const M = byId(), W = wornMaps();
  const sf = o => (!S.sseason || (S.sseason === '-' ? !o.seasons?.length && !o.weather?.length : (o.seasons || []).includes(S.sseason) || (o.weather || []).some(t => OF.seasonsFor(t).includes(S.sseason) && !o.seasons?.length)))
    && (!S.socc || (S.socc === '-' ? !o.occasions?.length : o.occasions?.includes(S.socc)));
  const list = S.outfits.filter(sf);
  let order;
  if (S.ssort === 'today') { const ctx = ctxFor(todayCtx()); const rk = new Map(OF.rankSaved(list, M, { ...ctx, occ: OF.ANY, t: -1, seasonNow: OF.ANY }, W.outfits).map(x => [x.o.id, x.rank + mixAdjust(x.o, W)])); order = (a, b) => (rk.get(b.id) ?? -999) - (rk.get(a.id) ?? -999); }
  else if (S.ssort === 'new') order = (a, b) => (b.created || 0) - (a.created || 0);
  else { const favs = o => outfitPieces(o, M).filter(p => p.fav).length; order = (a, b) => ((b.rating || 0) - (a.rating || 0)) || (favs(b) - favs(a)) || ((b.created || 0) - (a.created || 0)); }
  const bases = list.filter(o => !o.parent).sort(order), lks = list.filter(o => o.parent && extrasOf(o).length).sort(order);
  const occs = S.meta.occasions.filter(g => S.outfits.some(o => o.occasions?.includes(g)));
  view.innerHTML = `${tabs}${!S.outfits.length ? `<p class="empty">No saved outfits yet. Save one from Today, or tap "+ Outfit" to put one together or start from a photo of you.</p>` : `
    <div class="chips scroll" style="margin-bottom:6px"><span class="small" style="align-self:center;flex:none">Sort</span>${[['fav', 'Favourites & rating'], ['today', 'Best fit'], ['new', 'Newest']].map(([k, n]) => `<button class="chip ${S.ssort === k ? 'on' : ''}" data-ssort="${k}">${n}</button>`).join('')}</div>
    <div class="chips scroll" style="margin-bottom:6px"><span class="small" style="align-self:center;flex:none">Occasion</span><button class="chip ${!S.socc ? 'on' : ''}" data-socc="">Any</button>${occs.map(g => `<button class="chip ${S.socc === g ? 'on' : ''}" data-socc="${esc(g)}">${esc(g)}</button>`).join('')}<button class="chip ${S.socc === '-' ? 'on' : ''}" data-socc="-">Not set</button></div>
    <div class="chips scroll" style="margin-bottom:6px"><span class="small" style="align-self:center;flex:none">Season</span>${[['', 'Any'], ...SEASONS.map(x => [x, x]), ['-', 'Not set']].map(([k, n]) => `<button class="chip ${S.sseason === k ? 'on' : ''}" data-ssn="${k}">${n}</button>`).join('')}</div>
    <h2>Your outfits <span class="small">${bases.length}</span></h2>${bases.length ? '<div class="grid2" id="sgB"></div>' : '<p class="small">None match.</p>'}
    ${lks.length || S.outfits.some(o => o.parent) ? `<h2>Styled looks <span class="small">${lks.length}</span></h2>${lks.length ? '<div class="grid2" id="sgL"></div>' : '<p class="small">None match.</p>'}` : '<details class="tip"><summary>ⓘ Styled looks</summary><p class="small">Open an outfit and tap "+ Save these extras as a styled look" to keep a version with a specific layer, shoes and jewellery, with its own photos and rating.</p></details>'}`}`;
  view.querySelectorAll('[data-ot]').forEach(b => b.onclick = () => { S.otab = b.dataset.ot; render(); });
  view.querySelectorAll('[data-ssort]').forEach(b => b.onclick = () => { S.ssort = b.dataset.ssort; render(); });
  view.querySelectorAll('[data-socc]').forEach(b => b.onclick = () => { S.socc = b.dataset.socc; render(); });
  view.querySelectorAll('[data-ssn]').forEach(b => b.onclick = () => { S.sseason = b.dataset.ssn; render(); });
  for (const [box, arr] of [[$('#sgB'), bases], [$('#sgL'), lks]]) {
    if (!box) continue;
    for (const o of arr) {
      const el = document.createElement('button'); el.className = 'ocard';
      const par = o.parent ? S.outfits.find(b => b.id === o.parent) : null, nk = o.parent ? 0 : looksOf(o).length;
      el.innerHTML = `${o.parent ? await lookPic(o) : await collage(outfitPieces(o).map(p => p.id), baseCover(o))}<span class="small">${esc(outfitName(o))}${par ? ` <span class="small">of ${esc(outfitName(par))}</span>` : ''}${o.rating ? ' · ' + R10(o.rating) : ''}${nk ? ` · ${nk} look${nk > 1 ? 's' : ''}` : ''}${o.weather?.length ? ' · ' + o.weather.map(t => OF.WEATHER[t][1]).join('/') : ''}</span>`;
      el.onclick = () => openOutfit(o); box.append(el);
    }
  }
}

function newOutfitSheet() {
  sheet(`<h2>New outfit</h2><div style="display:grid;gap:10px"><button class="btn pri" id="noPick">Choose pieces from my closet</button><button class="btn" id="noPhoto">Start from a photo of me</button></div>
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">With a photo, the app finds the pieces you're wearing and matches them to your closet. Anything new can be added straight from the photo.</p></details>`, (el, close) => {
    const blank = () => ({ id: uid(), created: Date.now(), base: [], chosen: { layer: null, shoes: null, bag: null, acc: [], hair: null }, slots: { layer: [], shoes: [], bag: [], acc: [], hair: [] }, occasions: [], photos: [], rating: null, name: '', notes: '' });
    el.querySelector('#noPick').onclick = () => { close(); openOutfit(blank(), true); pickPieces(S.od.o, 'base'); };
    el.querySelector('#noPhoto').onclick = async () => { close(); const [f] = await pickPhoto(); if (!f) return; startFromPhoto(f); };
  });
}
async function addPhoto(o, f) {
  const c = await ML.loadImage(f, 1600), key = 'op_' + uid();
  await db.put('images', await ML.toBlob(c, 'image/jpeg', 0.85), key);
  o.photos.push({ key, rating: null, added: Date.now() });
}

function openOutfit(o, isNew = false) { const c = structuredClone(o); c.slots.hair ||= []; c.chosen.hair ??= null; S.od = { o: c, isNew }; go('outfit'); }

async function renderOutfit() {
  const od = S.od; if (!od) return setTab('outfits');
  const o = od.o, M = byId();
  $('#title').textContent = od.isNew && !o.parent ? 'New outfit' : o.parent ? (o.name || 'Styled look') : (o.name || 'Outfit');
  const parent = o.parent ? S.outfits.find(b => b.id === o.parent) : null, kids = !o.parent && !od.isNew ? looksOf(o) : [];
  const c = todayCtx(), occ = o.occasions?.[0] || c.occ;
  const pieces = outfitPieces(o, M);
  const r = pieces.length ? OF.scoreOutfit(pieces, { ...ctxFor(c), occ, t: null }) : null;
  const th = async id => `<img src="${await imgURL(id + '_thumb')}" alt="">`;
  const slotRow = async ([k, label]) => {
    const opts = o.slots[k] || [];
    const isOn = id => k === 'acc' ? o.chosen.acc.includes(id) : o.chosen[k] === id;
    const fitWith = o.base.map(id => M.get(id)).concat(M.get(o.chosen.layer)).filter(Boolean);
    const badge = id => { if (!['shoes', 'bag', 'acc'].includes(k) || !fitWith.length || !M.get(id)) return ''; const a = OF.accentScore(M.get(id), fitWith, ctxFor(c)); return `<span class="sbadge ${klass(a.score)}" title="${esc(a.reasons.join(', '))}">${a.score}</span>`; };
    return `<div class="tagrow"><label>${label} <span class="small">· ${!o.parent && !od.isNew ? 'try it on, then save as a styled look' : 'tap to wear, ✎ to edit'}</span></label><div class="slot">${(await Promise.all(opts.map(async id => M.get(id) ? `<span class="sthwrap"><button class="sthumb ${isOn(id) ? 'on' : ''}" data-slot="${k}" data-id="${id}">${await th(id)}${badge(id)}</button><button class="pen" data-edit="${id}" aria-label="Edit this piece">✎</button></span>` : ''))).join('')}<button class="sthumb add" data-manage="${k}">${opts.length ? 'Edit' : '+ Add'}</button></div></div>`;
  };
  const __h = `
    ${coverOf(o) ? `<div class="coverbig opicw"><img src="${await imgURL(coverOf(o))}" alt="Outfit picture">${r ? `<span class="hscore ${klass(r.score)}">${r.score}</span>` : ''}${o.rating ? `<span class="ostars hstars">${R10(o.rating)}</span>` : ''}</div>` : o.base.length && !od.isNew ? `<div class="herobig opicw">${o.parent ? await lookPic(o) : await collage(o.base)}${r ? `<span class="hscore ${klass(r.score)}">${r.score}</span>` : ''}${o.rating ? `<span class="ostars hstars">${R10(o.rating)}</span>` : ''}</div>` : ''}
    <div class="row" style="margin:4px 0 8px"><button class="btn pri grow" id="tryOn">Try on and swap</button><button class="btn" id="shareO">Share picture</button></div>
    ${!o.parent && !OF.oneTop(o.base.map(id => byId().get(id)).filter(Boolean)) ? `<div class="card nudge"><div class="grow"><b>Two tops in the main pieces</b><p class="small">A sweater counts as a top unless it's tagged "Layering piece (goes over)". Tap Edit under Main pieces and keep one, or tag the one that goes over. Until then this outfit won't be suggested on Today.</p></div></div>` : ''}
    ${parent && !extrasOf(o).length ? `<div class="card nudge"><div class="grow"><b>No extras yet</b><p class="small">Pick them under Extras below. Not in your closet yet? ${o.photos.length ? 'Tap Find pieces under the photo to cut them out of it as new items, or add them to your closet later.' : 'Add a photo and cut them out of it, or add them later.'}</p></div></div>` : ''}
    ${parent ? `<div class="card nudge">${coverOf(parent) ? `<img class="parthumb" src="${await imgURL(coverOf(parent))}" alt="Base outfit photo">` : ''}<div class="grow"><b>Styled look</b><p class="small">of ${esc(outfitName(parent))}. Main pieces come from that outfit; this look keeps its own extras, photos and rating.</p></div><button class="btn sm" id="openParent">Open outfit</button></div>` : ''}
    ${!o.parent && !od.isNew ? `<div class="tagrow"><label>Styled looks <span class="small">· this outfit with shoes, layers, jewellery</span></label>${await looksCarousel(o)}</div>` : ''}
    <div class="tagrow"><label>Photos of you in it${!o.parent && !od.isNew ? ' <span class="small">· with extras picked below, the photo goes on a new styled look</span>' : ''}</label><div class="slot">${(await Promise.all(o.photos.map(async (p, i) => `<div class="mephoto"><button class="phbtn" data-pv="${i}"><img src="${await imgURL(p.key)}" alt="Photo ${i + 1}">${p.analysis ? (p.analysis.error ? '<span class="phtag">No body found</span>' : p.analysis.face?.score != null ? `<span class="phtag"><i class="dot" style="background:${esc(p.analysis.face.hex)}"></i> face ${p.analysis.face.score}</span>` : '<span class="phtag">Analysed</span>') : '<span class="phtag">Analysing…</span>'}</button><div class="phedit"><button class="btn sm" data-prot="${i}">↻ Rotate</button><button class="btn sm" data-plight="${i}">☀ Light</button><button class="btn sm" data-pcrop="${i}">${o.photos.length > 1 && (o.cover || 0) !== i ? 'Use as picture' : 'Frame'}</button></div><div class="phedit"><button class="btn sm" data-pfind="${i}">Find pieces</button><button class="btn sm ghost danger" data-pdel="${i}">Remove</button></div></div>`))).join('')}<button class="sthumb add tall" id="addPh">+ Photo of me</button></div>
      <details class="tip"><summary>ⓘ How this works</summary><p class="small">Tap a photo for the body check: the colour under your face and where hems and waistlines fall. Rotate, Light and Frame edit the photo itself.</p></details></div>
    <div class="tagrow"><label>Main pieces <span class="small">· tap one to edit it</span></label><div class="slot">${(await Promise.all(o.base.map(async id => M.get(id) ? `<button class="sthumb on" data-edit="${id}" aria-label="Edit this piece">${await th(id)}<span class="pen">✎</span></button>` : ''))).join('')}<button class="sthumb add" data-manage="base" ${o.parent ? 'hidden' : ''}>${o.base.length ? 'Edit' : '+ From my closet'}</button>${o.photos.length ? `<button class="sthumb add" data-pfind="0">Find in my photo</button>` : ''}</div>
      ${!o.base.length ? `<p class="small">${o.photos.length ? '"Find in my photo" outlines what you\'re wearing in your photo, matches it to your closet, and lets you add anything new straight from the photo.' : 'Pieces come from your closet. If they\'re not in it yet, add a photo of you in the outfit and use "Find in my photo", or add them from the picker.'}</p>` : ''}</div>
    <details class="fold" ${o.parent || od.isNew || S.extrasOpen ? 'open' : ''} data-fold="extras"><summary><b>Extras</b><span class="small grow"> · layer, shoes, bag, jewellery, hair${extrasOf(o).length ? ` · ${extrasOf(o).length} picked` : ''}</span><span class="ctxchg">▾</span></summary>
    ${(await Promise.all(SLOTS.map(slotRow))).join('')}
    </details>
    ${r ? `<div class="card"><div class="${o.rating ? '' : 'split'}"><div><div class="small">Score</div><div class="score ${klass(r.score)}"><b>${r.score}</b></div>${partsHTML(r)}</div>
      ${o.rating ? '' : `<div><div class="small">Your likely rating</div>${(() => { const L = learnedFor(pieces, o.photos.find(p => p.analysis)?.analysis); return L ? `<div class="score ${klass(L.score)}"><b>${L.score}</b></div><p class="small">${model().n} ratings so far</p>` : `<div class="score"><b style="color:var(--mute)">–</b></div><p class="small">Starts after ${LR.MIN_EXAMPLES} rated photos or outfits (${model().n} so far).</p>`; })()}</div>`}</div><p class="small">${esc(r.reasons.join(' · '))}</p></div>` : ''}
    <div class="tagrow"><label>Your rating</label>${rate10('or', o.rating)}</div>
    <details class="fold" ${od.isNew || S.detailsOpen ? 'open' : ''} data-fold="details"><summary><b>Details</b><span class="small grow"> · hair, weather, seasons, occasions, name, notes</span><span class="ctxchg">▾</span></summary>
    <div class="tagrow"><label>Hair with this outfit</label><div class="chips">${hairOpts().map(h => `<button class="chip ${o.hair === h ? 'on' : ''}" data-oh="${esc(h)}">${esc(h)}</button>`).join('')}<button class="chip ghostchip" id="addHair">+ Add</button></div>${(() => { const t = hairTip(o, pieces); return t ? `<p class="small" style="margin-top:6px">${esc(t)}</p>` : ''; })()}</div>
    <div class="tagrow"><label>Weather it works for</label><div class="chips">${OF.WEATHER.map(([, n, rr], t) => `<button class="chip ${(o.weather || []).includes(t) ? 'on' : ''}" data-ow="${t}">${n} <span class="tag">${rr}</span></button>`).join('')}</div>
      ${(() => { const sug = OF.weatherFit(o, M); return sug.length ? `<p class="small" style="margin-top:6px">From its pieces and layer swaps: ${sug.map(t => OF.WEATHER[t][1]).join(', ')}. ${JSON.stringify(sug) !== JSON.stringify([...(o.weather || [])].sort()) ? '<button class="btn sm" id="useWx">Use this</button>' : ''}</p>` : (o.base.length ? '<p class="small" style="margin-top:6px">Add warmth to its pieces (or a layer swap) for a suggestion.</p>' : ''); })()}</div>
    <div class="tagrow"><label>Seasons</label><div class="chips">${SEASONS.map(x => `<button class="chip ${(o.seasons || []).includes(x) ? 'on' : ''}" data-os="${x}">${x}</button>`).join('')}</div></div>
    <div class="tagrow"><label>Occasions</label><div class="chips">${S.meta.occasions.map(x => `<button class="chip ${o.occasions.includes(x) ? 'on' : ''}" data-oo="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
    <div class="tagrow"><label for="oname">Name (optional)</label><input type="text" id="oname" value="${esc(o.name)}" placeholder="e.g. Teal knit + rust skirt"></div>
    <div class="tagrow"><label for="onotes">Notes</label><textarea id="onotes">${esc(o.notes)}</textarea></div>
    </details>
    ${!o.parent && !od.isNew && o.base.length ? await lookIdeasHTML(o) : ''}
    ${!od.isNew ? `<button class="btn danger" id="odel">${o.parent ? 'Delete styled look' : 'Delete outfit'}</button>` : ''}
    <div class="foot"><button class="btn" id="oback">${od.isNew ? 'Cancel' : 'Back'}</button><button class="btn" id="owear">Wearing it today</button><button class="btn pri" id="osave">${!o.parent && extrasSig(o) ? 'Save as styled look' : 'Save'}</button></div>`;
  if (S.tab !== 'outfit' || S.od !== od) return;
  view.innerHTML = __h;
  const keep = fn => () => { fn(); const y = scrollY; renderOutfit().then(() => scrollTo(0, y)); };
  view.querySelectorAll('[data-slot]').forEach(b => b.onclick = keep(() => {
    const k = b.dataset.slot, id = b.dataset.id;
    if (k === 'acc') o.chosen.acc = o.chosen.acc.includes(id) ? o.chosen.acc.filter(x => x !== id) : [...o.chosen.acc, id];
    else o.chosen[k] = o.chosen[k] === id ? null : id;
  }));
  view.querySelectorAll('[data-manage]').forEach(b => b.onclick = () => pickPieces(o, b.dataset.manage));
  $('#openParent') && ($('#openParent').onclick = () => openOutfit(parent));
  bindCarousel(view, () => { const y = scrollY; renderOutfit().then(() => scrollTo(0, y)); });
  view.querySelectorAll('details[data-fold]').forEach(d => d.addEventListener('toggle', () => { if (d.dataset.fold === 'extras') S.extrasOpen = d.open; else S.detailsOpen = d.open; }));
  view.querySelectorAll('[data-idea]').forEach(b => b.onclick = async () => { const idea = (od.ideas || [])[+b.dataset.idea]; if (!idea) return;
    if (b.dataset.act === 'try') { S.extrasOpen = true; o.chosen = structuredClone(idea.chosen); for (const k of ['layer', 'shoes', 'bag', 'hair']) if (o.chosen[k] && !o.slots[k].includes(o.chosen[k])) o.slots[k].push(o.chosen[k]); for (const id of o.chosen.acc) if (!o.slots.acc.includes(id)) o.slots.acc.push(id); scrollTo(0, 0); renderOutfit(); toast('Extras picked. Save as styled look to keep it.', 2400); return; }
    const lk = await makeLook(o, idea.chosen, { name: idea.label, weather: idea.t >= 0 ? [idea.t] : [...(o.weather || [])], occasions: idea.occ ? [idea.occ] : [...(o.occasions || [])] }); toast(`Saved ${lk.name}`); const y = scrollY; renderOutfit().then(() => scrollTo(0, y)); });
  $('#newLook') && ($('#newLook').onclick = async () => {
    if (!extrasSig(o)) { toast('Pick a layer, shoes, bag or jewellery first'); return; }
    if (kids.some(k => extrasSig(k) === extrasSig(o))) { toast('A styled look with these extras already exists'); return; }
    renameSheet('Name this styled look', nextLookName(o), async v => { const lk = await makeLook(o, o.chosen, { name: v, rating: null }); toast(`Saved ${lk.name}`); openOutfit(lk); });
  });
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = e => { e.stopPropagation(); openItem(b.dataset.edit); });
  view.querySelectorAll('[data-prs]').forEach(b => b.onchange = keep(() => { const p = o.photos[+b.dataset.prs]; p.rating = +b.value || null; }));
  view.querySelectorAll('[data-pdel]').forEach(b => b.onclick = keep(() => { const i = +b.dataset.pdel; o.photos.splice(i, 1); if ((o.cover || 0) === i) { o.cover = 0; o.coverKey = null; } else if ((o.cover || 0) > i) o.cover--; }));
  view.querySelectorAll('[data-prot]').forEach(b => b.onclick = () => rotateOutfitPhoto(o, +b.dataset.prot, () => { const y = scrollY; renderOutfit().then(() => scrollTo(0, y)); }));
  view.querySelectorAll('[data-pcrop]').forEach(b => b.onclick = () => cropSheet(o, +b.dataset.pcrop, () => { const y = scrollY; renderOutfit().then(() => scrollTo(0, y)); }));
  view.querySelectorAll('[data-or]').forEach(b => b.onclick = keep(() => { o.rating = o.rating === +b.dataset.or ? null : +b.dataset.or; }));
  $('#addHair').onclick = () => addOption('hair', () => renderOutfit());
  view.querySelectorAll('[data-ow]').forEach(b => b.onclick = keep(() => { const t = +b.dataset.ow; o.weather = (o.weather || []).includes(t) ? o.weather.filter(x => x !== t) : [...(o.weather || []), t].sort(); }));
  view.querySelectorAll('[data-os]').forEach(b => b.onclick = keep(() => { const x = b.dataset.os; o.seasons = (o.seasons || []).includes(x) ? o.seasons.filter(y => y !== x) : [...(o.seasons || []), x]; }));
  $('#useWx') && ($('#useWx').onclick = keep(() => { o.weather = OF.weatherFit(o, M); const map = [['Summer'], ['Summer'], ['Spring', 'Fall'], ['Fall', 'Winter'], ['Winter']]; if (!o.seasons?.length) o.seasons = [...new Set(o.weather.flatMap(t => map[t]))]; }));
  view.querySelectorAll('[data-oh]').forEach(b => b.onclick = keep(() => { o.hair = o.hair === b.dataset.oh ? null : b.dataset.oh; S.model = null; }));
  view.querySelectorAll('[data-oo]').forEach(b => b.onclick = keep(() => { const x = b.dataset.oo; o.occasions = o.occasions.includes(x) ? o.occasions.filter(y => y !== x) : [...o.occasions, x]; }));
  $('#shareO').onclick = () => { if (!o.base.length) { toast('Add the main pieces first'); return; } shareOutfit(o); };
  $('#tryOn').onclick = () => { if (!o.base.length) { toast('Add the main pieces first'); return; } S.tb = { o }; go('tryon'); };
  $('#addPh').onclick = async () => { const [f] = await pickPhoto(); if (!f) return;
    if (!o.parent && !od.isNew && !extrasSig(o)) {
      const which = await choose('Where does this photo go?', [['base', 'This outfit, just the main pieces'], ['look', 'A new styled look', 'With shoes, layers or jewellery, even ones not in your closet yet']]);
      if (!which) return;
      if (which === 'look') { const lk = await makeLook(o, EMPTY(), { pending: true }); await addPhoto(lk, f); await db.put('outfits', lk); toast(`Saved on a new styled look, ${lk.name}. Add its extras from your closet, or tap Find pieces to cut them out of the photo.`, 5000); openOutfit(lk); return; }
    }
    if (!o.parent && !od.isNew && extrasSig(o)) { const lk = await makeLook(o, o.chosen); await addPhoto(lk, f); await db.put('outfits', lk); toast(`Photo saved on a new styled look, ${lk.name}, with the extras picked`); o.chosen = EMPTY(); openOutfit(lk); return; }
    await addPhoto(o, f); renderOutfit(); };
  view.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { S.pv = { o, i: +b.dataset.pv }; go('photo'); });
  view.querySelectorAll('[data-pfind]').forEach(b => b.onclick = () => startFromPhoto(null, od, +b.dataset.pfind));
  view.querySelectorAll('[data-plight]').forEach(b => b.onclick = () => photoColourSheet(o, +b.dataset.plight, async () => { if (!od.isNew) await db.put('outfits', o); const y = scrollY; renderOutfit().then(() => scrollTo(0, y)); }));
  const todo = o.photos.filter(p => !p.analysis || (!p.analysis.error && (p.analysis.v || 1) < 2));
  if (todo.length && !od.analysing) { od.analysing = true; (async () => { for (const p of todo) { try { await analysePhoto(p); } catch (e) { p.analysis = { error: 'Analysis could not run: ' + e.message }; } } od.analysing = false; if (!od.isNew) await db.put('outfits', o); if (S.tab === 'outfit' && S.od === od) { const y = scrollY; await renderOutfit(); scrollTo(0, y); } })(); }
  $('#oname').oninput = e => o.name = e.target.value;
  $('#onotes').oninput = e => o.notes = e.target.value;
  const save = async () => { S.model = null; if (!o.base.length) { toast('Add at least one main piece'); return false; } o.updated = Date.now(); S.model = null;
    // Main pieces only = base outfit. With extras or photos = a styled look of that base (made if needed).
    if (!o.parent && extrasSig(o)) {
      if (od.isNew) { const had = baseFor(o.base), b = await ensureBase(o); o.parent = b.id; o.name ||= nextLookName(b); toast(had ? `Saved as a styled look of ${outfitName(b)}` : 'Saved: base outfit and a styled look'); }
      else { if (looksOf(o).some(k => extrasSig(k) === extrasSig(o)) && !o.photos.length) { toast('A styled look with these extras already exists'); return false; }
        const lk = await makeLook(o, o.chosen, { rating: null }); o.chosen = EMPTY(); await db.put('outfits', o); toast(`Saved as ${lk.name}`); return lk; }
    } else if (od.isNew && !o.parent && baseFor(o.base)) { toast('Already saved'); return baseFor(o.base); }
    if (!o.parent) for (const k of looksOf(o)) if (OF.sig(k.base) !== OF.sig(o.base)) { k.base = [...o.base]; await db.put('outfits', k); }
    await db.put('outfits', o); const i = S.outfits.findIndex(x => x.id === o.id); if (i >= 0) S.outfits[i] = o; else S.outfits.unshift(o); od.isNew = false; return o; };
  $('#osave').onclick = async () => { if (await save()) { toast('Outfit saved'); history.back(); } };
  $('#owear').onclick = async () => { const s = await save(); if (s) { await logWear(s, outfitPieces(s).map(p => p.id)); history.back(); } };
  $('#oback').onclick = () => history.back();
  $('#odel') && ($('#odel').onclick = async () => { const ks = o.parent ? [] : looksOf(o); if (await ask(o.parent ? 'Delete this styled look?' : 'Delete this outfit?', `The pieces stay in your closet. Photos attached to ${ks.length ? `this outfit and its ${ks.length} styled look${ks.length > 1 ? 's' : ''}` : 'it'} are removed.`, 'Delete', 'Keep', true)) { for (const z of [o, ...ks]) { for (const p of z.photos || []) await db.del('images', p.key); if (z.coverKey) await db.del('images', z.coverKey); await db.del('outfits', z.id); } S.outfits = S.outfits.filter(x => x.id !== o.id && !ks.includes(x)); history.back(); } });
}

// Crop the outfit picture: drag the frame, resize with the slider. Frame is 3:4 like the cards.
function itemCropSheet(ed) {
  const W = ed.img.width, H = ed.img.height;
  let r = null;
  sheet(`<h2>Crop</h2><p class="small">Drag across the part you want to keep.</p>
    <div style="position:relative;touch-action:none;margin-top:8px"><canvas id="icCv" style="width:100%;display:block;border-radius:14px;background:#EDE6DA"></canvas></div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="icR">Start again</button><span class="grow"></span><button class="btn" id="icC">Cancel</button><button class="btn pri" id="icS">Crop</button></div>`, (el, close) => {
    const cv = el.querySelector('#icCv'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
    const draw = () => { x.clearRect(0, 0, W, H); x.drawImage(ed.cut || ed.img, 0, 0, W, H); if (!r) return;
      const [a, b, c, d] = [Math.min(r.x0, r.x1), Math.min(r.y0, r.y1), Math.abs(r.x1 - r.x0), Math.abs(r.y1 - r.y0)];
      x.fillStyle = 'rgba(46,42,37,.55)'; x.fillRect(0, 0, W, b); x.fillRect(0, b + d, W, H - b - d); x.fillRect(0, b, a, d); x.fillRect(a + c, b, W - a - c, d);
      x.strokeStyle = '#fff'; x.lineWidth = Math.max(2, W / 200); x.strokeRect(a, b, c, d); };
    draw();
    const pt = e => { const b = fitRect(cv); return [Math.max(0, Math.min(W, (e.clientX - b.left) / b.width * W)), Math.max(0, Math.min(H, (e.clientY - b.top) / b.height * H))]; };
    let down = false;
    cv.addEventListener('pointerdown', e => { const [px, py] = pt(e); r = { x0: px, y0: py, x1: px, y1: py }; down = true; cv.setPointerCapture(e.pointerId); draw(); });
    cv.addEventListener('pointermove', e => { if (!down) return; [r.x1, r.y1] = pt(e); draw(); });
    const up = () => { down = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    el.querySelector('#icR').onclick = () => { r = null; draw(); };
    el.querySelector('#icC').onclick = close;
    el.querySelector('#icS').onclick = () => {
      if (!r) { toast('Drag across the part to keep first'); return; }
      const sx = Math.round(Math.min(r.x0, r.x1)), sy = Math.round(Math.min(r.y0, r.y1)), sw = Math.round(Math.abs(r.x1 - r.x0)), sh = Math.round(Math.abs(r.y1 - r.y0));
      if (sw < 20 || sh < 20) { toast('That area is too small'); return; }
      const img = ML.canvas(sw, sh); img.getContext('2d').drawImage(ed.img, sx, sy, sw, sh, 0, 0, sw, sh);
      const m = new Float32Array(sw * sh); for (let y = 0; y < sh; y++) for (let xx = 0; xx < sw; xx++) m[y * sw + xx] = ed.mask ? ed.mask[(sy + y) * W + sx + xx] : 1;
      snapshot(ed); ed.src = null; ed.wbBase = ed.wbK = ed.adj = null; ed.img = img; ed.mask = m; ed.cut = ML.renderCutout(img, m);
      if (!ed.item.colours?.some(c => c.picked)) ed.item.colours = ML.coloursFromCutout(img, m);
      ed.status = 'Cropped. Tap Save to keep it.'; close(); renderEdit();
    };
  });
}
// ---------- Rotate and straighten ----------
// turns: quarter turns clockwise; fine: degrees. Fine angles zoom in slightly so no blank corners show.
function rotateCanvas(src, turns, fine, smooth = true) {
  turns = ((turns % 4) + 4) % 4; const W0 = src.width, H0 = src.height, sw = turns % 2 ? H0 : W0, sh = turns % 2 ? W0 : H0;
  const c = ML.canvas(sw, sh), x = c.getContext('2d'); x.imageSmoothingEnabled = smooth;
  const t = fine * Math.PI / 180, s = fine ? Math.abs(Math.cos(t)) + Math.abs(Math.sin(t)) * Math.max(sw / sh, sh / sw) : 1;
  x.translate(sw / 2, sh / 2); x.rotate(turns * Math.PI / 2 + t); x.scale(s, s); x.drawImage(src, -W0 / 2, -H0 / 2); return c;
}
function rotateMask(mask, W, H, turns, fine) {
  const m = ML.canvas(W, H), mx = m.getContext('2d'), d = mx.createImageData(W, H);
  for (let p = 0; p < mask.length; p++) { const v = Math.round(mask[p] * 255); d.data[p * 4] = d.data[p * 4 + 1] = d.data[p * 4 + 2] = v; d.data[p * 4 + 3] = 255; }
  mx.putImageData(d, 0, 0); const r = rotateCanvas(m, turns, fine), rd = r.getContext('2d').getImageData(0, 0, r.width, r.height).data, out = new Float32Array(r.width * r.height);
  for (let p = 0; p < out.length; p++) out[p] = rd[p * 4] / 255; return out;
}
function rotateSheet(src, onApply) {
  let turns = 0, fine = 0; const k = Math.min(1, 700 / Math.max(src.width, src.height)), small = ML.canvas(Math.round(src.width * k), Math.round(src.height * k)); small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
  sheet(`<h2>Rotate</h2><div class="row"><button class="btn grow" id="rtL">↺ Turn left</button><button class="btn grow" id="rtR">↻ Turn right</button></div>
    <div style="position:relative;margin-top:10px"><canvas id="rtCv" style="width:100%;max-height:52vh;object-fit:contain;display:block;border-radius:14px;background:#EDE6DA"></canvas></div>
    <label class="small" for="rtF" style="display:block;margin-top:10px">Straighten <b id="rtV">0°</b> · line up the grid with a wall, door or mirror edge</label>
    <input type="range" id="rtF" min="-20" max="20" step="0.5" value="0" style="width:100%">
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="rtZ">Reset</button><span class="grow"></span><button class="btn" id="rtC">Cancel</button><button class="btn pri" id="rtS">Save</button></div>`, (el, close) => {
    const cv = el.querySelector('#rtCv');
    const draw = () => { const r = rotateCanvas(small, turns, fine); cv.width = r.width; cv.height = r.height; const x = cv.getContext('2d'); x.drawImage(r, 0, 0);
      if (fine) { x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 1; for (let i = 1; i < 6; i++) { x.beginPath(); x.moveTo(r.width * i / 6, 0); x.lineTo(r.width * i / 6, r.height); x.moveTo(0, r.height * i / 6); x.lineTo(r.width, r.height * i / 6); x.stroke(); } }
      el.querySelector('#rtV').textContent = `${fine > 0 ? '+' : ''}${fine}°`; };
    draw();
    el.querySelector('#rtL').onclick = () => { turns--; draw(); }; el.querySelector('#rtR').onclick = () => { turns++; draw(); };
    el.querySelector('#rtF').oninput = e => { fine = +e.target.value; draw(); };
    el.querySelector('#rtZ').onclick = () => { turns = 0; fine = 0; el.querySelector('#rtF').value = 0; draw(); };
    el.querySelector('#rtC').onclick = close;
    el.querySelector('#rtS').onclick = async () => { close(); if (((turns % 4) + 4) % 4 || fine) await onApply(turns, fine); };
  });
}
// Keep the version before an edit so it can be undone (one step back).
function keepPrev(p, key) {
  if (p.prevKey) { db.del('images', p.prevKey).catch(() => {}); dropURL(p.prevKey); }
  p.prevKey = p.key; dropURL(p.key); p.key = key; delete p.analysis;
}
function dropCover(o, i) { if ((o.cover || 0) === i && o.coverKey) { db.del('images', o.coverKey).catch(() => {}); dropURL(o.coverKey); delete o.coverKey; } }
// Brightness, warmth, tint and colour strength for an outfit photo, with a live preview.
async function photoColourSheet(o, i, done) {
  const p = o.photos[i], b = await db.get('images', p.key); if (!b) return;
  const full = await ML.loadImage(b, 1600), sm = await ML.loadImage(b, 600), a = { b: 0, w: 0, t: 0, s: 0 };
  const gains = () => { const f = 1 + a.b / 100; return [f * (1 + a.w / 150), f * (1 - a.t / 150), f * (1 - a.w / 150)]; };
  sheet(`<h2>Adjust colour</h2><canvas id="pcv" style="width:100%;max-height:42vh;object-fit:contain;border-radius:12px"></canvas>
    ${ADJ.map(([k, n, lo, hi, mn, mx]) => `<div class="adjrow"><label for="pa_${k}">${n}</label><div class="adjs"><span class="small">${lo}</span><input type="range" id="pa_${k}" data-pa="${k}" min="${mn}" max="${mx}" step="2" value="0"><span class="small">${hi}</span></div></div>`).join('')}
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="paC">Cancel</button><button class="btn pri" id="paS">Save</button></div>`, (el, close) => {
    const cv = el.querySelector('#pcv'); cv.width = sm.width; cv.height = sm.height;
    const draw = () => cv.getContext('2d').drawImage(ML.applyAdjust(sm, gains(), 1 + a.s / 100), 0, 0); draw();
    let raf = 0; el.querySelectorAll('[data-pa]').forEach(s => s.oninput = () => { a[s.dataset.pa] = +s.value; if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); });
    el.querySelector('#paC').onclick = close;
    el.querySelector('#paS').onclick = async () => {
      const key = 'op_' + uid(); await db.put('images', await ML.toBlob(ML.applyAdjust(full, gains(), 1 + a.s / 100), 'image/jpeg', 0.9), key);
      keepPrev(p, key); dropCover(o, i); close(); toast('Saved', 1200); done?.();
    };
  });
}
// Rotate one of an outfit's photos in place. Its body check and crop are redone afterwards.
async function rotateOutfitPhoto(o, i, done) {
  const p = o.photos[i], b = await db.get('images', p.key); if (!b) return;
  const im = await ML.loadImage(b, 1600);
  rotateSheet(im, async (turns, fine) => {
    const r = rotateCanvas(im, turns, fine), key = 'op_' + uid();
    await db.put('images', await ML.toBlob(r, 'image/jpeg', 0.88), key); keepPrev(p, key); delete p.crop;
    dropCover(o, i);
    if (!S.od?.isNew && S.outfits.some(x => x.id === o.id)) await db.put('outfits', o);
    toast('Rotated', 1200); done?.();
  });
}

async function cropSheet(o, i, done) {
  const p = o.photos[i]; const b = await db.get('images', p.key); if (!b) return;
  const im = await ML.loadImage(b, 1600), W = im.width, H = im.height, AR = 3 / 4;
  let c = p.crop ? { ...p.crop } : (() => { const h = Math.min(H, W / AR); return { x: (W - h * AR) / 2, y: (H - h) / 2, h }; })();
  const maxH = Math.min(H, W / AR);
  sheet(`<h2>Outfit picture</h2><p class="small">Drag the frame over the part you want. Use the slider to make it bigger or smaller.</p>
    <div style="position:relative;touch-action:none"><canvas id="cropCv" style="width:100%;display:block;border-radius:10px"></canvas></div>
    <label class="small" for="cropSz" style="display:block;margin-top:10px">Frame size</label><input type="range" id="cropSz" min="20" max="100" value="${Math.round(c.h / maxH * 100)}" style="width:100%">
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="cropC">Cancel</button><button class="btn pri" id="cropS">Use as picture</button></div>`, (el, close) => {
    const cv = el.querySelector('#cropCv'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
    const clamp = () => { c.h = Math.min(maxH, Math.max(maxH * 0.2, c.h)); c.x = Math.min(W - c.h * AR, Math.max(0, c.x)); c.y = Math.min(H - c.h, Math.max(0, c.y)); };
    const draw = () => { clamp(); x.drawImage(im, 0, 0); x.fillStyle = 'rgba(0,0,0,.5)'; const w = c.h * AR;
      x.fillRect(0, 0, W, c.y); x.fillRect(0, c.y + c.h, W, H - c.y - c.h); x.fillRect(0, c.y, c.x, c.h); x.fillRect(c.x + w, c.y, W - c.x - w, c.h);
      x.strokeStyle = '#fff'; x.lineWidth = Math.max(2, W / 200); x.strokeRect(c.x, c.y, w, c.h); };
    draw();
    let drag = null;
    cv.addEventListener('pointerdown', e => { const r = fitRect(cv), k = W / r.width; drag = { px: e.clientX, py: e.clientY, x: c.x, y: c.y, k }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!drag) return; c.x = drag.x + (e.clientX - drag.px) * drag.k; c.y = drag.y + (e.clientY - drag.py) * drag.k; draw(); });
    const up = () => { drag = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    el.querySelector('#cropSz').oninput = e => { const cx = c.x + c.h * AR / 2, cy = c.y + c.h / 2; c.h = maxH * e.target.value / 100; c.x = cx - c.h * AR / 2; c.y = cy - c.h / 2; draw(); };
    el.querySelector('#cropC').onclick = close;
    el.querySelector('#cropS').onclick = async () => {
      const out = ML.canvas(600, 800); out.getContext('2d').drawImage(im, c.x, c.y, c.h * AR, c.h, 0, 0, 600, 800);
      const key = 'cov_' + uid(); await db.put('images', await ML.toBlob(out, 'image/jpeg', 0.88), key);
      if (o.coverKey) { await db.del('images', o.coverKey); dropURL(o.coverKey); }
      p.crop = c; o.cover = i; o.coverKey = key;
      if (!S.od?.isNew) { await db.put('outfits', o); const j = S.outfits.findIndex(z => z.id === o.id); if (j >= 0) S.outfits[j] = o; }
      close(); toast('Outfit picture updated'); done?.();
    };
  });
}

// Photo analysis view
async function renderPhoto() {
  const pv = S.pv; if (!pv) return history.back();
  const p = pv.o.photos[pv.i]; if (!p) return history.back();
  $('#title').textContent = 'Photo check';
  const a = p.analysis;
  view.innerHTML = `<div class="imgwrap"><canvas id="phc"></canvas></div>
    <div class="toolrow"><span class="toollbl">Edit</span><div class="tools"><button class="chip" id="peRot">↻ Rotate</button><button class="chip" id="peCol">☀ Light and colour</button><button class="chip" id="peCrop">Frame</button>${p.prevKey ? '<button class="chip" id="peUndo">↶ Undo</button>' : ''}</div></div>
    <div class="toolrow"><span class="toollbl">Show</span><div class="tools"><button class="chip ${S.showLines ? 'on' : ''}" id="peLines">Body lines</button></div></div>
    <details class="fold" ${S.pcOpen ? 'open' : ''} id="pcF"><summary><b>Body check</b><span class="small grow"> · colour by your face, hem and waist lines, why this score</span><span class="ctxchg">▾</span></summary>
    <div class="tagrow"><label>Hair in this photo</label><div class="chips">${hairOpts().map(h => `<button class="chip ${(p.hair || pv.o.hair) === h ? 'on' : ''}" data-ph="${esc(h)}">${esc(h)}</button>`).join('')}</div></div>
    ${!a ? '<p class="status">Analysing…</p>' : a.error ? `<p class="card">${esc(a.error)}</p>` : `
    <div class="card"><b>Right under your face</b>${a.face ? `<div class="sw"><span class="sq" style="background:${esc(a.face.hex)}"></span>${a.face.nearest ? `<span class="sq sm" style="background:${esc(a.face.nearest)}"></span>` : ''}<div class="grow">${esc(a.face.reason || a.face.name)}${a.face.faceNote ? `<div class="small" style="color:var(--mixed)">${esc(a.face.faceNote)}</div>` : ''}</div>${a.face.score != null ? `<b class="${klass(a.face.score)}">${a.face.score}</b>` : ''}</div>` : '<p class="small">Couldn\'t read clothing in that area.</p>'}</div>
    <div class="card"><b>Lines on your body</b>${a.lines.length ? a.lines.map(l => `<p>${esc(l.label)}</p>`).join('') : '<p class="small">No clear hem or waistline found. Plain backgrounds and pieces in different colours make these easier to see.</p>'}
      ${a.neckline && !a.lines.some(l => l.kind === 'neck') ? `<p>Neckline: ${esc(a.neckline)}</p>` : ''}
      ${a.notes.map(n => `<p class="small">${esc(n)}</p>`).join('')}</div>`}
    ${outfitCheckHTML(outfitPieces(pv.o, byId()), null)}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">The box shows the area checked for the colour under your face. Lines are where colours change down the middle of your body, named against your shoulders, hips, knees and ankles found in the photo. Positions are estimates; a loose or same-colour outfit can hide a line.</p></details>
    <div class="row"><button class="btn" id="rerun">Run again</button></div>
    </details>`;
  view.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => { p.rating = +b.dataset.r; S.model = null; await db.put('outfits', pv.o); const i = S.outfits.findIndex(x => x.id === pv.o.id); if (i >= 0) S.outfits[i] = pv.o; renderPhoto(); });
  view.querySelectorAll('[data-ph]').forEach(b => b.onclick = async () => { p.hair = (p.hair || pv.o.hair) === b.dataset.ph ? null : b.dataset.ph; S.model = null; await db.put('outfits', pv.o); renderPhoto(); });
  const after = async () => { const i = S.outfits.findIndex(x => x.id === pv.o.id); if (i >= 0) S.outfits[i] = pv.o; await db.put('outfits', pv.o); renderPhoto(); try { await analysePhoto(p); } catch (e) { p.analysis = { error: e.message }; } await db.put('outfits', pv.o); if (S.tab === 'photo') renderPhoto(); };
  $('#peLines').onclick = () => { S.showLines = !S.showLines; renderPhoto(); };
  $('#pcF').ontoggle = e => { S.pcOpen = e.target.open; };
  $('#peRot').onclick = () => rotateOutfitPhoto(pv.o, pv.i, after);
  $('#peCrop').onclick = () => cropSheet(pv.o, pv.i, () => renderPhoto());
  $('#peCol').onclick = () => photoColourSheet(pv.o, pv.i, after);
  $('#peUndo') && ($('#peUndo').onclick = async () => { const k = p.key; p.key = p.prevKey; p.prevKey = k; delete p.analysis; dropCover(pv.o, pv.i); await after(); toast('Undone', 1200); });
  $('#rerun').onclick = async () => { p.analysis = null; renderPhoto(); try { await analysePhoto(p); } catch (e) { p.analysis = { error: e.message }; } await db.put('outfits', pv.o); renderPhoto(); };
  const b = await db.get('images', p.key); if (!b) return;
  const img = await ML.loadImage(b, 1200), cv = $('#phc'); cv.width = img.width; cv.height = img.height;
  const x = cv.getContext('2d'); x.drawImage(img, 0, 0);
  if (a && !a.error && S.showLines) {
    const W = img.width, H = img.height, lw = Math.max(2, W / 250), fs = Math.max(13, W / 32);
    x.lineWidth = lw; x.strokeStyle = '#fff'; x.setLineDash([lw * 3, lw * 2]);
    x.strokeRect(a.zone[0] * W, a.zone[1] * H, a.zone[2] * W, a.zone[3] * H); x.setLineDash([]);
    for (const [, [mx, my]] of Object.entries(a.marks)) { x.fillStyle = '#fff'; x.beginPath(); x.arc(mx * W, my * H, lw * 2.5, 0, 7); x.fill(); }
    x.font = `600 ${fs}px system-ui, sans-serif`;
    for (const l of a.lines) {
      const y = l.fy * H; x.strokeStyle = l.kind === 'neck' ? '#ffd84a' : l.kind === 'hem' ? '#7fd6ff' : '#ff9c7a';
      x.beginPath(); x.moveTo(W * 0.08, y); x.lineTo(W * 0.92, y); x.stroke();
      const tw = x.measureText(l.label).width; x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(W * 0.08, y - fs * 1.3, tw + 12, fs * 1.25); x.fillStyle = '#fff'; x.fillText(l.label, W * 0.08 + 6, y - fs * 0.35);
    }
  }
}

// Piece picker: for main pieces, a slot's options, or "all" (from a photo).
function pickPieces(o, k) {
  const cats = k === 'base' ? [...BASE_CATS, 'cardigan'] : k === 'all' ? [...new Set(CATS.map(c => roleOf(c[0])))] : SLOTS.find(s => s[0] === k)[2];
  const cur = k === 'base' ? o.base : k === 'all' ? [...o.base, ...Object.values(o.slots).flat()] : o.slots[k];
  S.pk = { o, k, cats, sel: new Set(cur), filter: 'all' };
  go('pick');
}
async function renderPick() {
  const pk = S.pk; if (!pk) return history.back();
  const o = pk.o, M = byId();
  $('#title').textContent = pk.k === 'base' ? 'Main pieces' : pk.k === 'all' ? 'What are you wearing?' : 'Swap options';
  const c = todayCtx(), ctx = { ...ctxFor(c), occ: o.occasions?.[0] || c.occ, t: null };
  const basePieces = o.base.map(id => M.get(id)).filter(Boolean);
  let list = S.items.filter(i => (pk.cats.includes(roleOf(i.category)) || (pk.k === 'layer' && OF.isOverLayer(i))) && !(pk.k === 'base' && i.category === 'cardigan' && !OF.dualTop(i)) && (pk.filter === 'all' || i.category === pk.filter));
  const sc = new Map(list.map(i => [i.id, basePieces.length && !o.base.includes(i.id) ? OF.scoreOutfit([...basePieces, LI(i)], ctx).score : (roleOf(i.category) === 'hair' ? null : scoreItem(LI(i), ctx.prof, ctx.contrast)?.score ?? null)]));
  list.sort((a, b) => (pk.sel.has(b.id) - pk.sel.has(a.id)) || ((sc.get(b.id) ?? 0) - (sc.get(a.id) ?? 0)));
  const present = CATS.map(c => c[0]).filter(cc => S.items.some(i => i.category === cc && (pk.cats.includes(roleOf(cc)) || (pk.k === 'layer' && OF.isOverLayer(i)))));
  view.innerHTML = `<p class="small">${pk.k === 'base' ? 'Pick a dress, or a top and a bottom. A sweater can be the top.' : pk.k === 'all' ? 'Tap every closet piece you have on in the photo. Best matches for colour go first.' : 'Tap the pieces you\'d wear with this. You choose between them on the outfit.'} ${basePieces.length && pk.k !== 'base' ? 'Numbers show how well each goes with the main pieces.' : ''}</p>
    ${present.length > 1 ? `<div class="chips scroll"><button class="chip ${pk.filter === 'all' ? 'on' : ''}" data-pf="all">All</button>${present.map(cc => `<button class="chip ${pk.filter === cc ? 'on' : ''}" data-pf="${cc}">${CATNAME[cc]}</button>`).join('')}</div>` : ''}
    ${list.length ? `<div class="grid" style="margin-top:10px">${list.map(i => `<button class="tile ${pk.sel.has(i.id) ? 'sel' : ''}" data-pid="${i.id}"><img data-img="${i.id}_thumb" alt="${esc(CATNAME[i.category])}">${sc.get(i.id) != null ? `<span class="badge ${klass(sc.get(i.id))}">${sc.get(i.id)}</span>` : ''}${pk.sel.has(i.id) ? '<span class="check">✓</span>' : ''}${i.fav ? '<span class="heart">♥</span>' : ''}</button>`).join('')}</div>` : `<div class="empty"><p>Nothing of that type in your closet yet.</p>${o.photos?.length ? '<button class="btn pri" id="pkFind">Find it in my outfit photo</button>' : ''}</div>`}
    <div class="row" style="margin-top:12px"><button class="btn sm" id="pkNew">+ Add a new item now</button>${list.length && o.photos?.length ? '<button class="btn sm" id="pkFind2">Find in my outfit photo</button>' : ''}</div>${''}
    <div class="foot"><button class="btn" id="pkc">Cancel</button><button class="btn pri" id="pkd">Done (${pk.sel.size})</button></div>`;
  view.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { pk.filter = b.dataset.pf; renderPick(); });
  view.querySelectorAll('[data-pid]').forEach(b => b.onclick = () => { const id = b.dataset.pid; if (pk.sel.has(id)) pk.sel.delete(id); else { const isB = OF.BOTTOMS.has(roleOf(S.items.find(i => i.id === id)?.category)); if (isB && (pk.k === 'base' || pk.k === 'all')) for (const x of [...pk.sel]) if (OF.BOTTOMS.has(roleOf(S.items.find(i => i.id === x)?.category))) { pk.sel.delete(x); toast('One bottom per outfit, so the other one was swapped out'); }
      const asTop = it => it && OF.TOPS.has(roleOf(it.category)) && !OF.isOverLayer({ ...it, category: roleOf(it.category) });
      if (asTop(S.items.find(i => i.id === id)) && pk.k === 'base') for (const x of [...pk.sel]) if (asTop(S.items.find(i => i.id === x))) { pk.sel.delete(x); toast('One top or sweater per outfit, so the other one was swapped out'); } pk.sel.add(id); } const y = scrollY; renderPick().then(() => scrollTo(0, y)); });
  $('#pkc').onclick = () => history.back();
  const findIn = () => { const od = S.od; history.back(); setTimeout(() => startFromPhoto(null, od, 0), 150); };
  $('#pkFind') && ($('#pkFind').onclick = findIn); $('#pkFind2') && ($('#pkFind2').onclick = findIn);
  $('#pkNew').onclick = () => sheet(`<h2>Add a new item</h2><div style="display:grid;gap:10px"><button class="btn pri" id="pnC">Take a photo</button><button class="btn" id="pnG">Choose from gallery</button></div>`, (el, close) => {
    const go3 = async sel => { close(); const f = await pick(sel); if (!f.length) return; S.queue = [f[0]]; S.qTotal = 1; nextInQueue(); S.ed.onSaved = it => { pk.sel.add(it.id); }; };
    el.querySelector('#pnC').onclick = () => go3('#camIn'); el.querySelector('#pnG').onclick = () => go3('#galIn');
  });
  $('#pkd').onclick = () => {
    const ids = [...pk.sel];
    if (pk.k === 'base') o.base = ids;
    else if (pk.k === 'all') {
      o.base = ids.filter(id => inBase(M.get(id)));
      for (const [k2, , cs] of SLOTS) { const got = ids.filter(id => cs.includes(M.get(id)?.category) && !o.base.includes(id)); o.slots[k2] = [...new Set([...o.slots[k2], ...got])]; if (k2 === 'acc') o.chosen.acc = got; else o.chosen[k2] = got[0] || null; }
    } else {
      o.slots[pk.k] = ids;
      if (pk.k === 'acc') o.chosen.acc = o.chosen.acc.filter(id => ids.includes(id));
      else if (!ids.includes(o.chosen[pk.k])) o.chosen[pk.k] = ids[0] || null;
    }
    history.back();
  };
  for (const im of view.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
}

// ---------- What's missing (stage 4) ----------
async function renderGaps(head) {
  const ctx = { prof: profile(), contrast: contrast(), occasions: S.meta.occasions };
  const R = GP.analyseCloset(Litems(), ctx);
  const maxW = Math.max(1, ...R.warmth), maxO = Math.max(1, ...R.occ.map(o => o.n));
  const unworn = S.items.filter(i => !i.hidden && !i.wornCount);
  const bars = (rows, max) => rows.map(([n, v]) => `<div class="barrow"><span>${esc(n)}</span><div class="bar"><i style="width:${Math.round(v / max * 100)}%"></i></div><b>${v}</b></div>`).join('');
  const thumbs = list => `<div class="slot">${list.map(({ it, note }) => `<button class="sthumb tallish" data-open="${esc(it.id)}"><img data-img="${esc(it.id)}_thumb" alt=""><span class="small">${esc(note)}</span></button>`).join('')}</div>`;
  view.innerHTML = `${head}
    ${S.items.length < 4 ? '<p class="empty">Add more of your closet and this fills in.</p>' : `
    <div class="card"><div class="row small">${Object.entries({ Tops: R.counts.tops, Bottoms: R.counts.bottoms, Dresses: R.counts.dresses, Layers: R.counts.layers, Shoes: R.counts.shoes }).map(([k, v]) => `<span><b style="font-size:20px;color:var(--ink)">${v}</b> ${k}</span>`).join(' · ')}</div></div>
    <h2>Capsule for ${esc(todayCtx().seasonNow === OF.ANY ? seasonByDate() : todayCtx().seasonNow)}</h2><div class="chips">${[10, 15, 20].map(n => `<button class="chip ${(S.capN || 12) === n ? 'on' : ''}" data-cap="${n}">${n} pieces</button>`).join('')}</div><div id="capsule"></div>
    <h2>Let-go list</h2><div id="letgo"></div>
    <h2>Gaps</h2>${R.gaps.length ? R.gaps.map(g => `<p>• ${esc(g.text)}</p>`).join('') : '<p class="small">No obvious gaps.</p>'}
    <h2>One piece that would unlock the most</h2>
    ${R.ideas.length ? R.ideas.map(i => `<div class="sw"><span class="sq" style="background:${esc(i.hex)}"></span><div class="grow">${esc(i.text)}</div></div>`).join('') : `<p class="small">${profile() ? 'Needs a few tops and bottoms first.' : 'Set up your palette first: ideas are built from your swatches.'}</p>`}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">Each idea tries a swatch from your palette as a new top, bottom, jacket or shoes, and counts the pieces you own it would pair with (shared dressiness and a harmony score of 72+).</p></details>
    <h2>Pieces that go with little</h2>
    ${R.orphans.length ? thumbs(R.orphans.map(o => ({ it: o.it, note: o.n ? 'pairs with 1' : 'pairs with none' }))) : '<p class="small">Every piece pairs with at least two others.</p>'}
    <h2>Low on your palette</h2>
    ${R.low.length ? thumbs(R.low.map(l => ({ it: l.it, note: `${l.s.score} · ${l.s.colours[0]?.name || ''}` }))) : `<p class="small">${profile() ? 'Nothing scores under 55.' : 'Set up your palette to see this.'}</p>`}
    ${(() => { const lowR = S.items.filter(i => !i.hidden && i.rating && i.rating <= 4); return lowR.length ? `<h2>Pieces you rated low</h2>${thumbs(lowR.map(it => ({ it, note: R10(it.rating) })))}` : ''; })()}
    ${(() => { const ins = LR.insights(model()).filter(i => i.diff < 0).slice(0, 4); return ins.length ? `<h2>Rated lower by you</h2>${ins.map(i => `<p>${esc(i.text)} <b class="off">${i.diff}</b> <span class="small">(${i.n})</span></p>`).join('')}` : ''; })()}
    <h2>Not worn yet <span class="small">${unworn.length}</span></h2>
    ${unworn.length ? thumbs(unworn.slice(0, 30).map(it => ({ it, note: CATNAME[it.category] || '' }))) : '<p class="small">Everything has been logged as worn at least once.</p>'}
    <h2>Base outfits by weather</h2>${bars(OF.WEATHER.map(([, n], t) => [n, R.warmth[t]]), maxW)}
    <h2>Base outfits by occasion</h2>${bars(R.occ.map(o => [o.o, o.n]), maxO)}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">"Base outfits" counts dresses plus every top and bottom pair that fits, before layers and shoes.</p></details>`}`;
  view.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => { S.ctab = b.dataset.ct; render(); });
  {
    const n = S.capN || 12, sea = todayCtx().seasonNow === OF.ANY ? seasonByDate() : todayCtx().seasonNow, prof = profile(), con = contrast();
    const C = OF.buildCapsule(Litems(), n, sea, GP.pairs, p => scoreItem(p, prof, con)?.score ?? 60);
    const cap = $('#capsule'); if (cap) cap.innerHTML = C.pieces.length ? `<p class="small">These ${C.pieces.length} pieces make about ${C.outfits} top-and-bottom or dress outfits together for ${esc(sea.toLowerCase())}, picked for pieces that pair with the most others. Season comes from Outfits → Today.</p><div class="slot">${C.pieces.map(p => `<button class="sthumb" data-open="${esc(p.id)}"><img data-img="${esc(p.id)}_thumb" alt=""></button>`).join('')}</div>` : '<p class="small">Add more pieces for this season first.</p>';
    view.querySelectorAll('[data-cap]').forEach(b => b.onclick = () => { S.capN = +b.dataset.cap; render(); });
    const LG = letGoList(), lg = $('#letgo');
    if (lg) lg.innerHTML = LG.length ? LG.map(x => `<div class="sw"><button class="sthumb" data-open="${esc(x.it.id)}" style="width:56px;height:70px"><img data-img="${esc(x.it.id)}_thumb" alt=""></button><div class="grow"><div>${esc(x.it.name || CATNAME[x.it.category] || 'Item')}</div><div class="small">${esc(x.why.join(' · '))}</div></div><button class="btn sm" data-keep="${esc(x.it.id)}">Keep</button></div>`).join('') + '<p class="small">Only a list to review. Tap Keep to stop seeing a piece here.</p>' : '<p class="small">Nothing to review right now.</p>';
    view.querySelectorAll('[data-keep]').forEach(b => b.onclick = async () => { const it = S.items.find(i => i.id === b.dataset.keep); it.keep = true; await db.put('items', it); render(); });
  }
  view.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openItem(b.dataset.open));
  for (const im of view.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
}

// ---------- Try-on board ----------
async function renderTryon() {
  const tb = S.tb; if (!tb) return history.back();
  const o = tb.o, M = byId();
  const photo = (o.photos || []).find(p => p.analysis?.lm);
  tb.mode ||= photo ? 'photo' : 'figure';
  $('#title').textContent = 'Try on';
  const slotRow = async ([k, label]) => {
    const opts = (o.slots[k] || []).filter(id => M.get(id));
    if (!opts.length) return '';
    const on = id => k === 'acc' ? o.chosen.acc.includes(id) : o.chosen[k] === id;
    return `<div class="tagrow"><label>${label}</label><div class="slot">${(await Promise.all(opts.map(async id => `<button class="sthumb ${on(id) ? 'on' : ''}" data-ts="${k}" data-id="${id}"><img src="${await imgURL(id + '_thumb')}" alt=""></button>`))).join('')}</div></div>`;
  };
  view.innerHTML = `<div class="chips"><button class="chip ${tb.mode === 'figure' ? 'on' : ''}" data-tm="figure">On a figure</button><button class="chip ${tb.mode === 'photo' ? 'on' : ''}" data-tm="photo" ${photo ? '' : 'disabled'}>On my photo</button></div>
    ${!photo ? '<p class="small">Add a photo of you to this outfit to try pieces on it.</p>' : ''}
    <div class="board"><canvas id="tcv" style="touch-action:none"></canvas></div>
    <div class="row" style="margin-top:6px"><p class="small grow" id="tsel">Drag a piece to move it, pinch to resize.</p><button class="btn sm" id="tsm" aria-label="Smaller">−</button><button class="btn sm" id="tbg" aria-label="Bigger">+</button><button class="btn sm ghost" id="treset">Reset</button></div>
    <p class="small" id="tnote"></p>
    ${(await Promise.all(SLOTS.map(slotRow))).join('') || '<p class="small">No swap options yet. Add some on the outfit with Edit on each row.</p>'}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">A flat preview built from your item cutouts, using an item's On me photo when it has one, so drape and angles won't match a mirror. Drag any piece to move it and pinch (or use − and +) to resize; your changes are kept with the outfit. Layers go over the main pieces and jewellery goes on top. ${tb.mode === 'photo' ? 'On your photo, only the swap pieces are added; the main pieces are already on you.' : ''} Set the kind of each accessory (earrings, necklace…) on the item so it lands in the right spot.</p></details>
    <div class="foot"><button class="btn pri" id="tdone">Done</button></div>`;
  view.querySelectorAll('[data-tm]').forEach(b => b.onclick = () => { tb.mode = b.dataset.tm; renderTryon(); });
  view.querySelectorAll('[data-ts]').forEach(b => b.onclick = () => {
    const k = b.dataset.ts, id = b.dataset.id;
    if (k === 'acc') o.chosen.acc = o.chosen.acc.includes(id) ? o.chosen.acc.filter(x => x !== id) : [...o.chosen.acc, id];
    else o.chosen[k] = o.chosen[k] === id ? null : id;
    view.querySelectorAll(`[data-ts="${k}"]`).forEach(x => x.classList.toggle('on', k === 'acc' ? o.chosen.acc.includes(x.dataset.id) : o.chosen[k] === x.dataset.id));
    draw();
  });
  $('#tdone').onclick = () => history.back();
  tb.cache ||= new Map();
  const loadImg = async key => { if (tb.cache.has(key)) return tb.cache.get(key); const u = await imgURL(key); if (!u) return null; const im = new Image(); im.src = u; await im.decode().catch(() => {}); tb.cache.set(key, im); return im; };
  // Your moves and resizes, kept with the outfit: per view (figure, or this photo) and per piece.
  const vk = () => tb.mode === 'photo' ? 'ph:' + photo?.key : 'fig';
  o.tryAdj ||= {}; const adjs = () => (o.tryAdj[vk()] ||= {});
  let sel = null, busy = false, again = false;
  const draw = async () => {
    if (busy) { again = true; return; } busy = true;
    try { await drawNow(); } finally { busy = false; if (again) { again = false; draw(); } }
  };
  const drawNow = async () => {
    const cv = $('#tcv'); if (!cv) return;
    const ids = tb.mode === 'photo' ? [o.chosen.layer, o.chosen.shoes, o.chosen.bag, ...o.chosen.acc].filter(Boolean) : [o.chosen.hair, ...o.base, o.chosen.layer, o.chosen.shoes, o.chosen.bag, ...o.chosen.acc].filter(Boolean);
    const pieces = (await Promise.all(ids.map(async id => { const raw = S.items.find(i => i.id === id); return { id, item: M.get(id), img: await loadImg(tryKey(raw) || id + '_cut'), layer: id === o.chosen.layer, adj: adjs()[id] }; }))).filter(p => p.item && p.img?.width);
    if (tb.mode === 'photo') {
      if (!tb.photoImg) { const b = await db.get('images', photo.key); tb.photoImg = await ML.loadImage(b, 1200); }
      const im = tb.photoImg;
      const r = BD.renderOnPhoto(cv, im, photo.analysis, pieces);
      $('#tnote').textContent = Array.isArray(r) && r.length ? `Couldn't place: ${r.join(', ')} (that part of you isn't visible, or the accessory kind isn't set).` : typeof r === 'string' ? 'Body points missing on this photo; try another photo.' : '';
    } else { BD.renderFigure(cv, pieces); $('#tnote').textContent = ''; }
    const hit = BD.lastPlaced.find(p => p.id === sel);
    if (hit) { const x = cv.getContext('2d'), [rx, ry, rw, rh] = hit.rect; x.save(); x.setLineDash([8, 6]); x.lineWidth = Math.max(2, cv.width / 300); x.strokeStyle = '#2F5D5A'; x.strokeRect(rx, ry, rw, rh); x.restore(); }
  };
  draw();
  // Touch: drag to move the piece under your finger, pinch to resize it.
  const cv = $('#tcv'), pts = new Map(); let start = null;
  const toCv = e => { const r = fitRect(cv); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
  const name = id => { const it = M.get(id); return (it?.name || it?.kind || CATNAME[it?.realCat || it?.category] || 'piece').toLowerCase(); };
  const snap = () => { const a = adjs()[sel] || { dx: 0, dy: 0, s: 1 }; const ps = [...pts.values()]; start = { a: { ...a }, p: ps.map(q => ({ ...q })), d: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0 }; };
  cv.addEventListener('pointerdown', e => {
    const p = toCv(e); pts.set(e.pointerId, p); cv.setPointerCapture(e.pointerId);
    if (pts.size === 1) { const top = [...BD.lastPlaced].reverse().find(q => p.x >= q.rect[0] && p.x <= q.rect[0] + q.rect[2] && p.y >= q.rect[1] && p.y <= q.rect[1] + q.rect[3]); sel = top?.id || null; $('#tsel').textContent = sel ? `Moving: ${name(sel)}. Pinch to resize.` : 'Drag a piece to move it, pinch to resize.'; draw(); }
    if (sel) snap();
  });
  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !sel || !start) return; pts.set(e.pointerId, toCv(e));
    const ps = [...pts.values()], W = cv.width, a = { ...start.a };
    if (ps.length > 1 && start.p.length > 1) { const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y); a.s = Math.max(0.3, Math.min(3, start.a.s * d / (start.d || 1))); const mx = (ps[0].x + ps[1].x) / 2 - (start.p[0].x + start.p[1].x) / 2, my = (ps[0].y + ps[1].y) / 2 - (start.p[0].y + start.p[1].y) / 2; a.dx = start.a.dx + mx / W; a.dy = start.a.dy + my / W; }
    else { a.dx = start.a.dx + (ps[0].x - start.p[0].x) / W; a.dy = start.a.dy + (ps[0].y - start.p[0].y) / W; }
    adjs()[sel] = a; draw();
  });
  const up = e => { pts.delete(e.pointerId); if (sel && pts.size) snap(); else start = null; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  const nudge = f => { if (!sel) { toast('Tap a piece on the picture first'); return; } const a = adjs()[sel] || { dx: 0, dy: 0, s: 1 }; a.s = Math.max(0.3, Math.min(3, (a.s || 1) * f)); adjs()[sel] = a; draw(); };
  $('#tsm').onclick = () => nudge(1 / 1.1); $('#tbg').onclick = () => nudge(1.1);
  $('#treset').onclick = () => { if (sel) delete adjs()[sel]; else o.tryAdj[vk()] = {}; draw(); };
}

// ---------- Start an outfit from a photo of you ----------
const ROLE_CATS = { upper: ['top', 'sweater', 'cardigan', 'jacket'], lower: ['pants', 'skirt'], dress: ['dress', 'top', 'sweater'], shoes: ['shoes'], any: null };
function matchesFor(card) {
  const allow = ROLE_CATS[card.role], main = card.colours?.[0]?.hex; if (!main) return [];
  const ml = hexToLab(main);
  return S.items.filter(i => !allow || allow.includes(roleOf(i.category))).filter(i => i.colours?.length)
    .map(i => { let d = Infinity; for (const c of i.colours.slice(0, 2)) d = Math.min(d, deltaE00(ml, hexToLab(c.hex)) + (c === i.colours[0] ? 0 : 4)); return { it: i, d }; })
    .sort((a, b) => a.d - b.d).slice(0, 5);
}
const blankOutfit = () => ({ id: uid(), created: Date.now(), base: [], chosen: { layer: null, shoes: null, bag: null, acc: [], hair: null }, slots: { layer: [], shoes: [], bag: [], acc: [], hair: [] }, occasions: [], photos: [], rating: null, name: '', notes: '' });
async function startFromPhoto(f, existing = null, pi = 0, mode = null) {
  const o = existing ? existing.o : blankOutfit(); if (f) { await addPhoto(o, f); pi = o.photos.length - 1; }
  S.fp = { o, pi, existing, itemsOnly: mode === 'items', status: 'Finding the pieces you\'re wearing…', cards: [] };
  go('fromphoto');
  await detectFP(mode);
}
async function detectFP(mode = S.fp?.itemsOnly ? 'items' : null) {
  const { o, pi } = S.fp;
  try {
    const b = await db.get('images', o.photos[pi].key), img = await ML.loadImage(b, 900);
    const pose = await ML.detectPose(img);
    // Read the pieces from a lighting-corrected copy with a sharper outline; the photo itself is unchanged.
    let work = img, pm = pose.mask;
    try { const g = pose.mask && ML.autoGains(img, pose.mask); if (g) work = ML.applyGains(img, g); } catch {}
    try { if (pose.lm) pm = combineMasks(pose.mask, await ML.removeBackground(work), img.width, img.height); } catch (e) { console.warn(e); }
    const found = findPieces(work, { ...pose, mask: pm }, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair });
    S.fp.img = img; S.fp.found = found; S.fp.lm = pose.lm;
    if (found.error) S.fp.status = found.error + ' You can still tap pieces on the photo, or pick them from your closet.';
    else { S.fp.cards = found.pieces.map(p => { const c = { ...p, id: uid(), sel: new Set() }; c.matches = matchesFor(c); if (mode !== 'items' && c.matches[0] && c.matches[0].d < 5) c.sel.add(c.matches[0].it.id); return c; }); S.fp.status = ''; }
    // also analyse it for the photo check while we're here
    o.photos[pi].analysis = analyse(img, pose, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair, prof: profile(), contrast: contrast() });
  } catch (e) { S.fp.status = 'Could not read the photo: ' + e.message; }
  if (S.tab === 'fromphoto') renderFromPhoto();
}
const FPCOL = ['#e0503a', '#2f7de1', '#2aa36b', '#c58a00', '#9b51e0', '#d1477f', '#1d9fb0'];
async function renderFromPhoto() {
  const fp = S.fp; if (!fp) return history.back();
  $('#title').textContent = fp.itemsOnly ? 'Add clothes from a photo' : 'Outfit from a photo';
  const th = async id => `<img src="${await imgURL(id + '_thumb')}" alt="">`;
  const M = byId();
  const cardHTML = async (c, i) => { const chosen = [...c.sel].map(id => M.get(id)).filter(Boolean)[0];
    return `<div class="card fpcard" style="border-left:6px solid ${FPCOL[i % FPCOL.length]};border-radius:0 var(--r) var(--r) 0">
    <div class="row"><span class="fpnum" style="background:${FPCOL[i % FPCOL.length]}">${i + 1}</span><b class="grow">${esc(c.label)}</b><button class="btn sm ghost" data-rmcard="${c.id}">Remove</button></div>
    ${chosen ? `<div class="fpdone"><img src="${await imgURL(chosen.id + '_thumb')}" alt="" data-fedit="${esc(chosen.id)}" role="button" tabindex="0" aria-label="Edit this item"><div class="grow"><b>✓ ${c.added === chosen.id ? 'Added to your closet' : fp.itemsOnly ? 'Already in your closet' : 'From your closet'}</b><p class="small">${esc(chosen.name || CATNAME[chosen.category] || '')}</p></div><div class="fpbtns"><button class="btn sm" data-fedit="${esc(chosen.id)}">Edit</button><button class="btn sm" data-fchange="${c.id}">Change</button></div></div>${c.added !== chosen.id && fp.img && c.mask && (chosen.mainKind || 'hanger') !== 'worn' ? (chosen.alt?.kind === 'worn' ? `<button class="btn sm ghost" data-fworn="${c.id}" style="margin-top:6px;width:100%">Replace its on-me photo with this one</button>` : `<button class="btn sm pri" data-fworn="${c.id}" style="margin-top:6px;width:100%">📷 Add this as its on-me photo</button><p class="small" style="margin-top:4px">It only has a hanger photo. This cuts it out of your picture for trying outfits on.</p>`) : ''}` : `
    ${fp.itemsOnly ? `<button class="btn pri" data-fnew="${c.id}" style="width:100%;margin-top:8px">+ Add it to my closet</button><p class="fpq" style="margin-top:12px">Already have it? Tap it to skip</p>` : '<p class="fpq">Is it one of these?</p>'}
    ${c.matches.length ? `<div class="slot">${(await Promise.all(c.matches.map(async (m, j) => `<button class="sthumb" data-fsel="${c.id}" data-id="${m.it.id}">${await th(m.it.id)}${j === 0 && m.d < 10 ? '<span class="sbadge">closest</span>' : ''}</button>`))).join('')}<button class="sthumb add" data-fmore="${c.id}">More…</button></div>` : '<p class="small">Nothing similar in your closet yet.</p>'}
    ${fp.itemsOnly ? '' : `<p class="fpq" style="margin-top:12px">Not in your closet?</p>
    <button class="btn pri" data-fnew="${c.id}" style="width:100%">+ Add it as a new item from this photo</button>`}`}</div>`; };
  const todo = fp.cards.filter(c => !c.sel.size).length, done = fp.cards.length - todo;
  view.innerHTML = `<p class="small" style="margin:0 0 8px">${fp.itemsOnly ? 'Each coloured outline is one piece. Tap <b>Add it to my closet</b> for the ones you want; each opens the item screen to check and save. Tap the photo to outline anything it missed.' : 'Each coloured outline is one piece. For each one, pick it from your closet or add it as new. Tap the photo to outline anything it missed, like a jacket or bag.'}</p>
    <div class="imgwrap"><canvas id="fpc"></canvas></div>
    ${fp.img ? `<div class="row" style="margin-top:6px"><span class="grow"></span><button class="btn sm ghost" id="fpRot">↻ Photo crooked? Rotate it</button></div>` : ''}
    ${fp.status ? `<p class="status">${esc(fp.status)}</p>` : ''}
    ${fp.cards.length ? `<p class="fpprog"><b>${done} of ${fp.cards.length}</b> pieces sorted${todo ? '' : ' · ready'}</p>` : ''}
    ${(await Promise.all(fp.cards.map(cardHTML))).join('')}
    ${fp.itemsOnly ? `<button class="btn" id="fpO" style="width:100%;margin-top:10px">Also save this as an outfit</button>` : ''}
    ${fp.itemsOnly ? '' : outfitCheckHTML([...new Set(fp.cards.flatMap(c => [...c.sel]))].map(id => M.get(id)), fp.o.photos[fp.pi]?.analysis)}
    <div class="foot"><button class="btn" id="fpC">${fp.itemsOnly ? 'Close' : 'Cancel'}</button><button class="btn pri grow" id="fpD">${fp.itemsOnly ? `Done${fp.cards.some(c => c.added) ? ` (${fp.cards.filter(c => c.added).length} added)` : ''}` : (fp.existing ? 'Add to outfit' : 'Make outfit') + (done ? ` (${done})` : '')}</button></div>`;
  const cv = $('#fpc'), b = await db.get('images', fp.o.photos[fp.pi].key), im = fp.img || await ML.loadImage(b, 900);
  cv.width = im.width; cv.height = im.height; const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
  fp.cards.forEach((c, i) => {
    const W = im.width, H = im.height, col = FPCOL[i % FPCOL.length], d = x.getImageData(0, 0, W, H);
    const [r, g, bb] = [1, 3, 5].map(k => parseInt(col.slice(k, k + 2), 16));
    const [x0, y0, x1, y1] = c.box;
    for (let y = Math.max(1, y0); y < Math.min(H - 1, y1 + 1); y++) for (let xx = Math.max(1, x0); xx < Math.min(W - 1, x1 + 1); xx++) {
      const p = y * W + xx; if (!c.mask[p]) continue;
      if (!c.mask[p - 1] || !c.mask[p + 1] || !c.mask[p - W] || !c.mask[p + W]) { d.data[p * 4] = r; d.data[p * 4 + 1] = g; d.data[p * 4 + 2] = bb; }
      else { d.data[p * 4] = (d.data[p * 4] * 3 + r) / 4; d.data[p * 4 + 1] = (d.data[p * 4 + 1] * 3 + g) / 4; d.data[p * 4 + 2] = (d.data[p * 4 + 2] * 3 + bb) / 4; }
    }
    x.putImageData(d, 0, 0);
  });
  cv.onclick = e => {
    if (!fp.found || fp.found.error && !fp.found.lab) return;
    const r = fitRect(cv), c = pieceAt(im, fp.found, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    if (!c) { toast('Couldn\'t outline that spot; try the middle of the piece'); return; }
    const card = { ...c, id: uid(), sel: new Set() }; card.matches = matchesFor(card);
    fp.cards.push(card); const y = scrollY; renderFromPhoto().then(() => scrollTo(0, y));
  };
  const card = id => fp.cards.find(c => c.id === id);
  view.querySelectorAll('[data-rmcard]').forEach(b2 => b2.onclick = () => { fp.cards = fp.cards.filter(c => c.id !== b2.dataset.rmcard); renderFromPhoto(); });
  const rerender = () => { const y = scrollY; renderFromPhoto().then(() => scrollTo(0, y)); };
  view.querySelectorAll('[data-fsel]').forEach(b2 => b2.onclick = () => { const c = card(b2.dataset.fsel); c.sel = new Set([b2.dataset.id]); c.added = null; rerender(); });
  view.querySelectorAll('[data-fworn]').forEach(b2 => b2.onclick = async () => { const c = card(b2.dataset.fworn), it = S.items.find(i => i.id === [...c.sel][0]); if (it && fp.img) { await wornFromRegion(c, fp.img, it); rerender(); } });
  view.querySelectorAll('[data-fchange]').forEach(b2 => b2.onclick = () => { card(b2.dataset.fchange).sel.clear(); rerender(); });
  view.querySelectorAll('[data-fedit]').forEach(b2 => { b2.onclick = () => openItem(b2.dataset.fedit); b2.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') openItem(b2.dataset.fedit); }; });
  view.querySelectorAll('[data-fmore]').forEach(b2 => b2.onclick = () => { const c = card(b2.dataset.fmore), allow = ROLE_CATS[c.role]; itemPicker('Pick from your closet', S.items, id => { c.sel = new Set([id]); c.added = null; if (!c.matches.some(m => m.it.id === id)) c.matches.unshift({ it: S.items.find(i => i.id === id), d: 99 }); rerender(); }, allow?.find(k => S.items.some(i => roleOf(i.category) === k && i.category === k))); });
  view.querySelectorAll('[data-fnew]').forEach(b2 => b2.onclick = () => newItemFromRegion(card(b2.dataset.fnew), im));
  const dropPhoto = () => { if (!fp.existing) db.del('images', fp.o.photos[fp.pi].key).catch(() => {}); };
  $('#fpRot') && ($('#fpRot').onclick = () => rotateOutfitPhoto(fp.o, fp.pi, async () => { fp.status = 'Finding the pieces again…'; fp.cards = []; fp.img = null; await renderFromPhoto(); await detectFP(); }));
  $('#fpC').onclick = () => { dropPhoto(); S.fp = null; history.back(); };
  const makeOutfit = () => {
    const o = fp.o, M = byId(), ids = [...new Set(fp.cards.flatMap(c => [...c.sel]))];
    const newBase = o.parent ? [] : ids.filter(id => inBase(M.get(id)) && !(M.get(id).category === 'cardigan' && ids.some(j => j !== id && OF.TOPS.has(M.get(j)?.category))));
    if (!o.parent) o.base = [...new Set([...(fp.existing ? o.base : []), ...newBase])];
    { const ts = o.base.filter(id => { const p = M.get(id); return p && OF.TOPS.has(p.category) && !OF.isOverLayer(p); }); if (ts.length > 1) { const keepT = newBase.filter(id => ts.includes(id)).pop() || ts.pop(); o.base = o.base.filter(id => !ts.includes(id) || id === keepT); toast('One top or sweater per outfit, so only one was kept'); } }
    { const bs = o.base.filter(id => OF.BOTTOMS.has(M.get(id)?.category)); if (bs.length > 1) { const keepB = newBase.filter(id => bs.includes(id)).pop() || bs.pop(); o.base = o.base.filter(id => !bs.includes(id) || id === keepB); toast('One bottom per outfit, so only one was kept'); } }
    for (const [k, , cs] of SLOTS) { const got = ids.filter(id => cs.includes(M.get(id)?.category) && !o.base.includes(id)); o.slots[k] = [...new Set([...(fp.existing ? o.slots[k] : []), ...got])]; if (got.length) { if (k === 'acc') o.chosen.acc = [...new Set([...(o.chosen.acc || []), ...got])]; else o.chosen[k] = got[0]; } }
    if (!o.base.length) { toast('Pick at least one main piece (top and bottom, or a dress)'); return; }
    if (fp.existing) { S.fp = null; history.back(); return; }
    S.fp = null; S.od = { o: structuredClone(o), isNew: true }; S.tab = 'outfit'; render();
  };
  $('#fpD').onclick = () => { if (!fp.itemsOnly) return makeOutfit(); dropPhoto(); S.fp = null; S.tab = 'closet'; S.stack = []; render(); };
  $('#fpO') && ($('#fpO').onclick = () => { fp.itemsOnly = false; makeOutfit(); });
}
// Use the piece outlined on your photo as an item's "on me" picture.
async function wornFromRegion(c, im, it) {
  const W = im.width, H = im.height, [x0, y0, x1, y1] = c.box, pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.06);
  const sx = Math.max(0, x0 - pad), sy = Math.max(0, y0 - pad), sw = Math.min(W, x1 + pad) - sx, sh = Math.min(H, y1 + pad) - sy;
  let crop = ML.canvas(sw, sh); crop.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
  const g0 = ML.autoGains(im, c.mask); if (g0) crop = ML.applyGains(crop, g0);
  const mask = new Float32Array(sw * sh); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) mask[y * sw + x] = c.mask[(sy + y) * W + sx + x];
  if ((it.mainKind || 'hanger') === 'worn') { toast('Its main photo is already an on-me photo'); return; }
  await saveAltPhoto(it, { img: crop, mask, cut: ML.renderCutout(crop, mask), kind: 'worn' });
  const got = S.fp?.lm ? readingTags(it, readPiece(W, H, S.fp.lm, c.mask, roleOf(it.category))) : {}, filled = [];
  for (const [k, v] of Object.entries(got)) if (tagIsEmpty(it, k)) { setTag(it, k, v); filled.push(`${TAGNAME[k].toLowerCase()} ${v}`); }
  await db.put('items', it); { const i = S.items.findIndex(x => x.id === it.id); if (i >= 0) S.items[i] = it; }
  toast(filled.length ? `Saved as its on-me photo. Also filled in ${filled.join(', ')}; check them on the item.` : 'Saved as its on-me photo for trying on', filled.length ? 5000 : 2500);
}
function newItemFromRegion(c, im) {
  const W = im.width, H = im.height, [x0, y0, x1, y1] = c.box, pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.06);
  const sx = Math.max(0, x0 - pad), sy = Math.max(0, y0 - pad), sw = Math.min(W, x1 + pad) - sx, sh = Math.min(H, y1 + pad) - sy;
  let crop = ML.canvas(sw, sh); crop.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
  const g0 = ML.autoGains(im, c.mask), rawCrop = crop; if (g0) crop = ML.applyGains(crop, g0);
  const mask = new Float32Array(sw * sh); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) mask[y * sw + x] = c.mask[(sy + y) * W + sx + x];
  const guessCat = { upper: 'top', lower: null, dress: 'dress', shoes: 'shoes', any: null }[c.role];
  const item = { id: uid(), created: Date.now(), category: guessCat, colours: [], warmth: null, dress: null, seasons: [], occasions: [], fabric: [], pattern: null, fit: [], length: null, rise: null, neckline: null, sleeve: null, depth: null, extras: [], notes: 'Added from a photo of me', hidden: false };
  const ed = S.ed = { isNew: true, item, img: crop, rawImg: g0 ? rawCrop : null, autoFix: !!g0, mask, status: 'Guessing the item type…', mode: null, lastTags: null, fromPhoto: true, onSaved: it => { c.sel = new Set([it.id]); c.added = it.id; c.matches = [{ it, d: 0 }, ...c.matches.filter(m => m.it.id !== it.id)]; } };
  ed.cut = ML.renderCutout(crop, mask); item.colours = ML.coloursFromCutout(crop, mask);
  if (S.fp?.lm) ed.region = { W, H, lm: S.fp.lm, mask: c.mask };
  ed.src = { im, mask: c.mask, box: [sx, sy, sx + sw, sy + sh], g0 };
  item.mainKind = 'worn';
  go('edit');
  ML.guessType(ed.cut, mask).then(g => { ed.guess = g; if (!item.category && g.list[0]) item.category = g.list[0].type; ed.status = ''; autoRead(ed); if (S.ed === ed && S.tab === 'edit') { const y = scrollY; renderEdit(true); scrollTo(0, y); } }).catch(() => { ed.status = ''; });
}

// ---------- Extras: plan the week, packing list, wear calendar, share, status ----------
const STATUS = [['', 'Available'], ['laundry', 'In the wash'], ['cleaner', 'At the cleaner'], ['repair', 'Needs repair'], ['stored', 'Stored for the season']];
const STATUS_SHORT = { laundry: 'Wash', cleaner: 'Cleaner', repair: 'Repair', stored: 'Stored' };
const dayStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return d; };
const nice = ds => new Date(ds + 'T12:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
const guessOccFor = d => { const has = o => S.meta.occasions.includes(o), wd = d.getDay(); return wd >= 1 && wd <= 5 && has('Work') ? 'Work' : has('Daytime out') ? 'Daytime out' : S.meta.occasions[0]; };
const comboIds = r => [...r.base, r.layer, r.shoes, r.bag, ...(r.acc || []), r.hair].filter(Boolean);

// Log a wear, then ask (optionally) where/with whom, and whether the pieces go in the wash.
async function logWear(o, ids, date = todayStr()) {
  const w = { id: uid(), date, outfitId: o?.id || null, items: [...new Set(ids)], note: '' };
  await db.put('wears', w); S.wears.push(w);
  for (const id of w.items) { const it = S.items.find(i => i.id === id); if (it) { it.lastWorn = w.date; it.wornCount = (it.wornCount || 0) + 1; await db.put('items', it); } }
  const M = byId(), washable = w.items.map(id => M.get(id)).filter(p => p && !['shoes', 'bag', 'accessory', 'hair'].includes(p.category));
  sheet(`<h2>Logged as worn</h2><div class="tagrow"><label>How did it feel? (optional)</label><div class="chips">${[[3, 'Felt great'], [2, 'Fine'], [1, 'Not quite']].map(([v, n]) => `<button class="chip" data-felt="${v}">${n}</button>`).join('')}</div></div><div class="tagrow"><label for="wNote">Where, or who with? (optional)</label><input type="text" id="wNote" placeholder="e.g. Sam's birthday, team meeting"></div>
    ${washable.length ? `<label class="switch"><span>Put the clothes in the wash<br><span class="small">They stay out of suggestions until you mark them back.</span></span><input type="checkbox" id="wWash"></label>` : ''}
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="wSkip">Skip</button><button class="btn pri" id="wSave">Save</button></div>`, (el, close) => {
    el.querySelectorAll('[data-felt]').forEach(b => b.onclick = () => { w.felt = w.felt === +b.dataset.felt ? null : +b.dataset.felt; el.querySelectorAll('[data-felt]').forEach(x => x.classList.toggle('on', +x.dataset.felt === w.felt)); });
    const done = async save => {
      if (save) { w.note = el.querySelector('#wNote').value.trim(); await db.put('wears', w); if (w.felt) S.model = null;
        if (el.querySelector('#wWash')?.checked) for (const p of washable) { const it = S.items.find(i => i.id === p.id); it.status = 'laundry'; await db.put('items', it); } }
      close(); if (S.tab === 'outfits') render();
    };
    el.querySelector('#wSkip').onclick = () => done(false); el.querySelector('#wSave').onclick = () => done(true);
  });
}

// Plan the week
const bindOtabs = () => view.querySelectorAll('[data-ot]').forEach(b => b.onclick = () => { S.otab = b.dataset.ot; render(); });
function planCtx(ds, p) { const base = todayCtx(); return { ...base, occ: p.occ || guessOccFor(new Date(ds + 'T12:00')), t: p.t ?? base.t, rain: false }; }
function planDay(ds, plan, n = 0) {
  const p = plan[ds] ||= {};
  const c = planCtx(ds, p), ctx = ctxFor(c);
  // avoid tops/dresses used elsewhere this week, and bottoms used the day before or after
  const other = Object.entries(plan).filter(([d]) => d !== ds && d >= todayStr());
  const M = byId();
  // strict: no top/dress twice in the week; relaxed (small closets): just not on neighbouring days
  const avoidSet = strict => { const avoid = new Set(); for (const [d, q] of other) {
    if (!q.ids) continue;
    const near = Math.abs((new Date(d) - new Date(ds)) / 864e5) <= 1;
    for (const id of q.ids) { const it = M.get(id); if (!it) continue; if ((strict || near) && ['top', 'sweater', 'dress'].includes(it.category) || (near && ['pants', 'skirt'].includes(it.category))) avoid.add(id); }
  } return avoid; };
  const run = strict => { const avoid = avoidSet(strict); return OF.newCombos(Litems().map(i => avoid.has(i.id) ? { ...i, hidden: true } : i), ctx, new Set(S.meta.rejected || []), wornMaps().items, 8); };
  let list = run(true); if (!list.length) list = run(false);
  if (!list.length) { p.ids = null; p.none = true; return; }
  const r = list[n % list.length];
  Object.assign(p, { occ: c.occ, t: c.t, ids: comboIds(r), base: r.base, combo: r, n, none: false });
}
async function renderPlan(tabs) {
  S.meta.plan ||= {};
  const plan = S.meta.plan;
  for (const d of Object.keys(plan)) if (d < todayStr()) delete plan[d];
  const days = [...Array(7)].map((_, i) => dayStr(addDays(i)));
  view.innerHTML = `${tabs}<div class="row" style="margin:6px 0"><button class="btn pri" id="planAll">Fill the empty days</button><button class="btn" id="planClear">Clear the week</button></div>
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">Each day uses its occasion and weather. Tops and dresses aren't repeated within the week, and bottoms aren't worn two days running.</p></details><div id="planDays"></div>`;
  bindOtabs();
  const box = $('#planDays');
  for (const ds of days) {
    const p = plan[ds] || {}, c = planCtx(ds, p);
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<div class="row"><b class="grow">${ds === todayStr() ? 'Today · ' : ''}${esc(nice(ds))}</b>
        <select data-pocc>${S.meta.occasions.map(o => `<option ${o === c.occ ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
        <select data-pt>${OF.WEATHER.map(([, n], t) => `<option value="${t}" ${t === c.t ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${p.ids ? await collage(p.ids) : `<p class="small" style="margin:10px 0">${p.none ? 'Nothing fits this day yet; try other weather or tag more pieces.' : 'Nothing planned.'}</p>`}
      <div class="row" style="margin-top:6px"><button class="btn sm" data-a="sug">${p.ids ? 'Another' : 'Suggest'}</button>${p.ids ? '<button class="btn sm" data-a="open">Open / swap</button><button class="btn sm" data-a="save">Save outfit</button>' : ''}${ds === todayStr() && p.ids ? '<button class="btn sm pri" data-a="wear">Wearing it</button>' : ''}${p.ids ? '<button class="btn sm ghost" data-a="clr">Clear</button>' : ''}</div>`;
    const keep = async () => { await saveMeta('plan'); const y = scrollY; await renderPlan(tabs); scrollTo(0, y); };
    el.querySelector('[data-pocc]').onchange = e => { plan[ds] = { ...(plan[ds] || {}), occ: e.target.value }; if (plan[ds].ids) planDay(ds, plan, 0); keep(); };
    el.querySelector('[data-pt]').onchange = e => { plan[ds] = { ...(plan[ds] || {}), t: +e.target.value }; if (plan[ds].ids) planDay(ds, plan, 0); keep(); };
    el.querySelector('[data-a=sug]').onclick = () => { planDay(ds, plan, p.ids ? (p.n || 0) + 1 : 0); keep(); };
    el.querySelector('[data-a=clr]') && (el.querySelector('[data-a=clr]').onclick = () => { delete plan[ds]; keep(); });
    el.querySelector('[data-a=open]') && (el.querySelector('[data-a=open]').onclick = () => openOutfit(comboToOutfit(p.combo, c), true));
    el.querySelector('[data-a=save]') && (el.querySelector('[data-a=save]').onclick = async () => { await saveCombo(p.combo, c); toast('Saved to your outfits'); });
    el.querySelector('[data-a=wear]') && (el.querySelector('[data-a=wear]').onclick = async () => { const o = await saveCombo(p.combo, c); logWear(o, p.ids); });
    box.append(el);
  }
  $('#planAll').onclick = async () => { for (const ds of days) if (!plan[ds]?.ids) planDay(ds, plan, 0); await saveMeta('plan'); renderPlan(tabs); };
  $('#planClear').onclick = async () => { S.meta.plan = {}; await saveMeta('plan'); renderPlan(tabs); };
}

// Packing list
async function renderTrip(tabs) {
  const T = S.meta.trip ||= { days: 4, temps: [todayCtx().t], occs: [S.meta.occasions.includes('Daytime out') ? 'Daytime out' : S.meta.occasions[0]], packed: {}, result: null };
  view.innerHTML = `${tabs}
    <div class="tagrow"><label>Days</label><div class="row"><button class="btn sm" id="tdM">−</button><b style="min-width:2em;text-align:center">${T.days}</b><button class="btn sm" id="tdP">+</button></div></div>
    <div class="tagrow"><label>Weather there (pick any)</label><div class="chips">${OF.WEATHER.map(([, n, rr], t) => `<button class="chip ${T.temps.includes(t) ? 'on' : ''}" data-tt="${t}">${n} <span class="tag">${rr}</span></button>`).join('')}</div></div>
    <div class="tagrow"><label>Occasions on the trip (pick any)</label><div class="chips">${S.meta.occasions.map(o => `<button class="chip ${T.occs.includes(o) ? 'on' : ''}" data-to="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>
    <button class="btn pri" id="tripGo" style="width:100%">Make my packing list</button>
    <div id="tripOut"></div>`;
  bindOtabs();
  const save = async () => { await saveMeta('trip'); renderTrip(tabs); };
  $('#tdM').onclick = () => { T.days = Math.max(1, T.days - 1); save(); };
  $('#tdP').onclick = () => { T.days = Math.min(21, T.days + 1); save(); };
  view.querySelectorAll('[data-tt]').forEach(b => b.onclick = () => { const t = +b.dataset.tt; T.temps = T.temps.includes(t) ? T.temps.filter(x => x !== t) : [...T.temps, t]; save(); });
  view.querySelectorAll('[data-to]').forEach(b => b.onclick = () => { const o = b.dataset.to; T.occs = T.occs.includes(o) ? T.occs.filter(x => x !== o) : [...T.occs, o]; save(); });
  $('#tripGo').onclick = async () => {
    if (!T.temps.length || !T.occs.length) { toast('Pick weather and at least one occasion'); return; }
    const packed = new Set(), days = [], items = Litems();
    let prevTop = null;
    for (let i = 0; i < T.days; i++) {
      const occ = T.occs[i % T.occs.length], t = T.temps[i % T.temps.length];
      const ctx = ctxFor({ ...todayCtx(), occ, t, rain: false });
      const cands = OF.newCombos(items, ctx, new Set(), new Map(), 10);
      let best = null;
      for (const r of cands) {
        const ids = comboIds(r).filter(id => byId().get(id)?.category !== 'hair');
        const fresh = ids.filter(id => !packed.has(id)).length;
        const v = r.score - 14 * fresh - (r.base.includes(prevTop) ? 40 : 0);
        if (!best || v > best.v) best = { v, r, ids };
      }
      if (!best) { days.push({ occ, t, ids: null }); continue; }
      best.ids.forEach(id => packed.add(id)); prevTop = best.r.base[0];
      days.push({ occ, t, ids: best.ids });
    }
    T.result = { days, pack: [...packed] }; T.packed = {}; await saveMeta('trip'); renderTrip(tabs);
  };
  const R = T.result; if (!R) return;
  const M = byId(), byCat = {};
  for (const id of R.pack) { const it = M.get(id); if (!it) continue; (byCat[it.realCat || it.category] ||= []).push(it); }
  const out = $('#tripOut');
  out.innerHTML = `<h2>Pack ${R.pack.length} pieces for ${R.days.length} days</h2>
    ${Object.entries(byCat).map(([k, l]) => `<h3>${esc(CATNAME[k] || k)}</h3>${l.map(it => `<label class="switch packrow"><span class="row" style="gap:8px"><img data-img="${esc(it.id)}_thumb" alt="" style="width:40px;height:50px;object-fit:contain">${esc(it.name || colourName(hexToLab(it.colours?.[0]?.hex || '#888888')) + ' ' + (CATNAME[k] || '').toLowerCase())}</span><input type="checkbox" data-pk="${esc(it.id)}" ${T.packed[it.id] ? 'checked' : ''}></label>`).join('')}`).join('')}
    <h2>Day by day</h2><div id="tripDays"></div>`;
  out.querySelectorAll('[data-pk]').forEach(b => b.onchange = async () => { T.packed[b.dataset.pk] = b.checked; await saveMeta('trip'); });
  const td = $('#tripDays');
  for (const [i, d] of R.days.entries()) { const el = document.createElement('div'); el.className = 'card'; el.innerHTML = `<b>Day ${i + 1} · ${esc(d.occ)} · ${OF.WEATHER[d.t][1]}</b>${d.ids ? await collage(d.ids) : '<p class="small">Nothing fits this day.</p>'}`; td.append(el); }
  for (const im of out.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
}

// Wear history calendar
async function renderWorn(tabs) {
  S.wmonth ||= todayStr().slice(0, 7);
  const [Y, Mo] = S.wmonth.split('-').map(Number), first = new Date(Y, Mo - 1, 1), daysIn = new Date(Y, Mo, 0).getDate();
  const byDay = {}; for (const w of S.wears) if (w.date.startsWith(S.wmonth)) (byDay[w.date] ||= []).push(w);
  const M = byId();
  const thumbFor = async w => { const o = S.outfits.find(x => x.id === w.outfitId); const k = coverOf(o) || (w.items.map(id => M.get(id)).find(p => p && ['top', 'sweater', 'dress'].includes(p.category))?.id + '_thumb'); return k ? await imgURL(k) : ''; };
  const cells = [];
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells.push('<div></div>');
  for (let d = 1; d <= daysIn; d++) { const ds = `${S.wmonth}-${String(d).padStart(2, '0')}`, w = byDay[ds]?.[0]; cells.push(`<button class="cal ${ds === todayStr() ? 'today' : ''}" data-day="${ds}">${w ? `<img src="${await thumbFor(w)}" alt="">` : ''}<span>${d}</span></button>`); }
  view.innerHTML = `${tabs}<div class="row" style="margin:6px 0"><button class="btn sm" id="wmP">‹</button><b class="grow" style="text-align:center">${first.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}</b><button class="btn sm" id="wmN">›</button></div>
    <div class="calgrid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span class="small" style="text-align:center">${x}</span>`).join('')}${cells.join('')}</div>
    ${await wearColoursHTML()}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">Tap a day to see what you wore and add where you went or who with. Saved outfits show where they were last worn, so you can avoid repeats with the same people.</p></details>`;
  bindOtabs();
  const mv = n => { const d = new Date(Y, Mo - 1 + n, 1); S.wmonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; renderWorn(tabs); };
  $('#wmP').onclick = () => mv(-1); $('#wmN').onclick = () => mv(1);
  view.querySelectorAll('[data-day]').forEach(b => b.onclick = async () => {
    const ds = b.dataset.day, ws = byDay[ds] || [];
    sheet(`<h2>${esc(nice(ds))}</h2>${ws.length ? (await Promise.all(ws.map(async (w, i) => `<div class="card">${await collage(w.items, coverOf(S.outfits.find(x => x.id === w.outfitId)))}<input type="text" data-wn="${i}" value="${esc(w.note || '')}" placeholder="Where, or who with?" style="margin-top:8px"><button class="btn sm ghost danger" data-wd="${i}" style="margin-top:6px">Remove this entry</button></div>`))).join('') : '<p class="small">Nothing logged.</p>'}
      <div class="row" style="margin-top:10px"><button class="btn" id="dayLog">Log an outfit for this day</button><span class="grow"></span><button class="btn pri" id="dayOk">Done</button></div>`, (el, close) => {
      el.querySelectorAll('[data-wn]').forEach(inp => inp.onchange = async () => { const w = ws[+inp.dataset.wn]; w.note = inp.value.trim(); await db.put('wears', w); });
      el.querySelectorAll('[data-wd]').forEach(x => x.onclick = async () => { const w = ws[+x.dataset.wd]; await db.del('wears', w.id); S.wears = S.wears.filter(z => z.id !== w.id); close(); renderWorn(tabs); });
      el.querySelector('#dayOk').onclick = () => { close(); renderWorn(tabs); };
      el.querySelector('#dayLog').onclick = () => { close(); sheet(`<h2>Which outfit?</h2><div class="grid2">${S.outfits.map(o => `<button class="ocard" data-lo="${o.id}">${esc(o.name || (o.occasions || []).join(', ') || 'Outfit')}</button>`).join('') || '<p class="small">No saved outfits yet.</p>'}</div>`, (el2, close2) => {
        el2.querySelectorAll('[data-lo]').forEach(x => x.onclick = () => { const o = S.outfits.find(z => z.id === x.dataset.lo); close2(); logWear(o, outfitPieces(o).map(p => p.id), ds).then(() => renderWorn(tabs)); });
      }); };
    });
  });
}

// Share an outfit as a picture
async function shareOutfit(o) {
  const W = 1080, H = 1350, c = ML.canvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#f6f5f2'; x.fillRect(0, 0, W, H);
  const load = async key => { const u = await imgURL(key); if (!u) return null; const im = new Image(); im.src = u; await im.decode().catch(() => {}); return im.width ? im : null; };
  const cov = coverOf(o);
  if (cov) { const im = await load(cov); if (im) { const s = Math.max(W / im.width, (H - 120) / im.height), w = im.width * s, h = im.height * s; x.drawImage(im, (W - w) / 2, (H - 120 - h) / 2, w, h); } }
  else {
    const ps = outfitPieces(o).filter(p => p.category !== 'hair'), n = ps.length, cols = n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), cw = W / cols, ch = (H - 120) / rows;
    for (const [i, p] of ps.entries()) { const im = await load(p.id + '_cut'); if (!im) continue; const s = Math.min((cw - 40) / im.width, (ch - 40) / im.height); x.drawImage(im, (i % cols) * cw + (cw - im.width * s) / 2, Math.floor(i / cols) * ch + (ch - im.height * s) / 2, im.width * s, im.height * s); }
  }
  x.fillStyle = '#1e2220'; x.font = '600 44px system-ui, sans-serif'; x.fillText(o.name || (o.occasions || []).join(' · ') || 'Outfit', 48, H - 50);
  const blob = await ML.toBlob(c, 'image/jpeg', 0.9), file = new File([blob], 'outfit.jpg', { type: 'image/jpeg' });
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'outfit.jpg'; document.body.append(a); a.click(); a.remove(); toast('Picture saved');
}

// Let-go list (shown on What's missing)
function letGoList() {
  const now = Date.now(), prof = profile(), con = contrast(), M = byId();
  const R = GP.analyseCloset(Litems(), { prof, contrast: con, occasions: S.meta.occasions });
  const orph = new Set(R.orphans.filter(x => x.n === 0).map(x => x.it.id));
  return S.items.filter(it => !it.keep && roleOf(it.category) !== 'hair').map(it => {
    const why = [];
    const last = it.lastWorn ? new Date(it.lastWorn).getTime() : null;
    if (last ? now - last > 180 * 864e5 : now - it.created > 90 * 864e5) why.push(last ? 'not worn in 6+ months' : 'never worn in 3+ months');
    if (it.rating && it.rating <= 4) why.push(`you rated it ${R10(it.rating)}`);
    const s = scoreItem(M.get(it.id), prof, con); if (s && s.score < 45) why.push(`off your palette (${s.score})`);
    if (orph.has(it.id)) why.push('goes with nothing you own');
    if (it.price && it.wornCount && it.price / it.wornCount > 50) why.push(`$${Math.round(it.price / it.wornCount)} per wear`);
    return { it, why };
  }).filter(x => x.why.length >= 1 && (x.why.length >= 2 || x.why[0].startsWith('not worn') || x.why[0].startsWith('you rated')));
}

// Backup reminder (top of the Closet)
function backupNudge() {
  if (!S.items.length || inFrame) return '';
  const last = S.meta.lastBackup, days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  if (days != null && days < 14) return '';
  return `<div class="card nudge"><div class="grow"><b>${days == null ? 'No backup yet' : `Last backup ${days} days ago`}</b><p class="small">Everything lives only on this phone.</p></div><button class="btn sm pri" id="nudgeBk">Save backup</button></div>`;
}

// Adding clothes from a photo of you wearing them. One photo can give several items.
function mirrorGuide() {
  sheet(`<h2>Add clothes from a mirror photo</h2>
    <ul class="tips"><li><b>Whole body in the frame</b>, head to shoes. Step back 1–2 m from the mirror.</li>
    <li><b>Light in front of you</b>, like facing a window. Light from behind turns colours grey.</li>
    <li><b>Phone off to one side</b> at chest height, so it doesn't cover your top.</li>
    <li><b>Plain wall behind you</b> if you can, and stand a little turned so arms don't overlap your sides.</li>
    <li><b>Daylight</b> gives truer colours than warm lamps. If colours look off later, use <b>Fix colour</b> on the item and tap something white.</li></ul>
    <div class="row" style="margin-top:12px"><button class="btn pri grow" id="mgCam">📷 Take the photo</button><button class="btn grow" id="mgGal">🖼 From my photos</button></div>`, (el, close) => {
    const run = async input => { close(); const [f] = await pick(input); if (f) startFromPhoto(f, null, 0, 'items'); };
    el.querySelector('#mgCam').onclick = () => run('#camIn'); el.querySelector('#mgGal').onclick = () => run('#photoIn');
  });
  ML.warmUp().catch(() => {});
}

// ---------- Add / edit item ----------
async function startAdd() {
  sheet(`<h2>Add clothes</h2><div style="display:grid;gap:10px"><button class="btn pri" id="aCam">Take a photo</button><button class="btn" id="aGal">Choose from gallery (several at once is fine)</button><button class="btn" id="aMir">🪞 From a mirror photo of me wearing it</button></div>
    <h2 style="margin-top:16px">Add an outfit</h2><div style="display:grid;gap:10px"><button class="btn" id="aOut">👗 Outfit from a mirror photo</button></div>
    <p class="small" style="margin-top:12px">Tip: a hanger against a plain wall or door gives the cleanest cutout.</p>`, (el, close) => {
    el.querySelector('#aCam').onclick = async () => { close(); const f = await pick('#camIn'); if (f.length) { S.queue = f; nextInQueue(); } };
    el.querySelector('#aGal').onclick = async () => { close(); const f = await pick('#galIn'); if (f.length) { S.queue = f; S.qTotal = f.length; nextInQueue(); } };
    el.querySelector('#aMir').onclick = () => { close(); mirrorGuide(); };
    el.querySelector('#aOut').onclick = async () => { close(); const [f] = await pickPhoto('Outfit from a mirror photo'); if (f) startFromPhoto(f); };
  });
  ML.warmUp().catch(() => {});
}
function nextInQueue() {
  const f = S.queue.shift(); if (!f) { if (S.tab === 'edit') history.back(); else render(); return; }
  const lt = S.meta.lastTags;
  S.ed = { isNew: true, file: f, item: { id: uid(), created: Date.now(), category: null, colours: [], warmth: null, dress: null, seasons: [], occasions: [], fabric: [], pattern: null, fit: [], length: null, rise: null, neckline: null, sleeve: null, depth: null, extras: [], notes: '', hidden: false }, guess: null, status: 'Reading photo…', mode: null, lastTags: lt };
  if (S.tab !== 'edit') go('edit'); else render();
  processPhoto();
}
async function processPhoto() {
  const ed = S.ed;
  try {
    ed.img = await ML.loadImage(ed.file, 1024);
    ed.status = 'Removing background…'; renderEditStatus(); drawStage();
    ed.mask = await ML.removeBackground(ed.img);
    if (S.ed !== ed) return;
    { const g = ML.autoGains(ed.img, ed.mask); if (g) { ed.rawImg = ed.img; ed.img = ML.applyGains(ed.img, g); ed.autoFix = true; } }
    ed.cut = ML.renderCutout(ed.img, ed.mask); drawStage();
    ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask);
    ed.status = 'Guessing the item type…'; render(); drawStage();
    ed.guess = await ML.guessType(ed.cut, ed.mask);
    if (S.ed !== ed) return;
    if (!ed.item.category && ed.guess.list[0]) ed.item.category = ed.guess.list[0].type;
    ed.status = ''; render(); autoRead(ed);
  } catch (err) {
    console.error(err);
    ed.status = 'Background removal could not run here (' + (err.message || err) + '). The full photo is used instead.';
    if (ed.img && !ed.mask) { ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1); ed.cut = ML.renderCutout(ed.img, ed.mask); ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask); }
    render();
  }
}
async function openItem(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  S.ed = { isNew: false, item: upgrade(structuredClone(it)), status: 'Loading…', mode: null };
  go('edit');
  const [orig, maskB] = await Promise.all([db.get('images', id + '_orig'), db.get('images', id + '_mask')]);
  const ed = S.ed;
  if (orig) {
    ed.img = await ML.loadImage(orig, 1024);
    if (maskB) {
      const m = await ML.loadImage(maskB, 1024), c = ML.canvas(ed.img.width, ed.img.height), x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(m, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height).data;
      ed.mask = new Float32Array(c.width * c.height); for (let p = 0; p < ed.mask.length; p++) ed.mask[p] = d[p * 4] / 255;
    } else ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1);
    ed.cut = ML.renderCutout(ed.img, ed.mask);
  }
  ed.status = ''; render();
}

const ADDABLE = new Set(['fabric', 'pattern', 'kind', 'neckline', 'sleeve', 'fit', 'extras', 'length']);
function chipRow(label, key, opts, { multi = false, range = false, values } = {}) {
  const it = S.ed.item, v = it[key];
  if (ADDABLE.has(key)) opts = [...opts, ...extraOpts(key)];
  const on = (o, i) => multi ? (v || []).includes(o) : range ? (v && i >= v[0] && i <= v[1]) : v === (values ? values[i] : o);
  const sg = S.ed.sugg?.[key];
  return `<div class="tagrow"><label>${label}</label><div class="chips">${opts.map((o, i) => `<button class="chip ${range ? 'range' : ''} ${on(o, i) ? 'on' : ''} ${sg === o && on(o, i) ? 'sug' : ''}" data-k="${key}" data-i="${i}" data-v="${esc(String(o))}" data-m="${multi ? 1 : range ? 2 : 0}">${esc(o)}${S.ed.guessTag?.[key] === i ? '<span class="tag">guess</span>' : ''}</button>`).join('')}${ADDABLE.has(key) ? `<button class="chip ghostchip" data-addopt="${key}">+ Add</button>` : ''}</div></div>`;
}
function addOption(key, done) {
  const names = { fabric: 'fabric', pattern: 'pattern', kind: 'accessory kind', neckline: 'neckline', sleeve: 'sleeve', fit: 'fit or styling', extras: 'tag', length: 'length', hair: 'hairstyle' };
  renameSheet(`New ${names[key] || 'option'}`, '', async v => {
    S.meta.extraOpts ||= {}; const l = S.meta.extraOpts[key] ||= [];
    if (!l.includes(v)) l.push(v); await saveMeta('extraOpts'); done();
  });
}
// Guess what a type works like from its name, so "Jeans" is never treated as a top.
function guessRole(name) {
  const n = (name || '').toLowerCase();
  const rules = [[/skirt|skort|sarong/, 'skirt'], [/coat|parka|puffer|trench|poncho/, 'coat'], [/jacket|blazer|\bvest|gilet|bomber|anorak/, 'jacket'],
    [/cardi|kimono|shacket|overshirt|shrug|bolero|duster/, 'cardigan'], [/jean|pant|trouser|legging|jogger|\bshorts\b|culotte|chino|slack|cargo|capri|overall|dungaree|bottoms?\b/, 'pants'],
    [/dress|romper|jumpsuit|playsuit|onesie|kaftan|caftan|gown/, 'dress'], [/sweater|jumper|hoodie|sweatshirt|pullover|knit|fleece/, 'sweater'],
    [/shoe|boot|sandal|sneaker|trainer|heel|loafer|\bflats?\b|mule|clog|slipper/, 'shoes'], [/bag|purse|tote|clutch|backpack|pouch/, 'bag'],
    [/\btops?\b|shirt|blouse|\btees?\b|t-shirt|\btanks?\b|cami|bodysuit|polo|bralette|\bbra\b/, 'top'], [/scarf|belt|\bhats?\b|\bcaps?\b|jewel|earring|necklace|bracelet|\brings?\b|watch|glove|sunglass|glasses|clip|headband|\bpins?\b|brooch/, 'accessory']];
  for (const [re, r] of rules) if (re.test(n)) return r;
  return null;
}
function typeSheet(done, existing = null) {
  let role = existing?.role || null, touched = !!existing;
  const chips = () => ROLES_FOR_TYPES.map(([k, n]) => `<button class="chip ${k === role ? 'on' : ''}" data-nr="${k}">${n}</button>`).join('');
  sheet(`<h2>${existing ? 'Edit type' : 'New item type'}</h2><div class="tagrow"><label for="ntName">Name</label><input type="text" id="ntName" value="${esc(existing?.name || '')}" placeholder="e.g. Jeans, Vest, Shawl, Overalls"></div>
    <div class="tagrow"><label>Works like <span class="small">· picked from the name; tap to change</span></label><div class="chips" id="ntRoles">${chips()}</div>
    <p class="small" style="margin-top:6px">This tells outfit suggestions, warmth and try-on how to use it. Jeans and shorts should be "Bottom, pants-like".</p></div>
    <div class="row">${existing ? '<button class="btn danger" id="ntD">Remove</button>' : ''}<span class="grow"></span><button class="btn" id="ntC">Cancel</button><button class="btn pri" id="ntS">${existing ? 'Save' : 'Add type'}</button></div>`, (el, close) => {
    const bind = () => el.querySelectorAll('[data-nr]').forEach(b => b.onclick = () => { role = b.dataset.nr; touched = true; el.querySelector('#ntRoles').innerHTML = chips(); bind(); });
    bind();
    el.querySelector('#ntName').oninput = e => { if (touched) return; const g = guessRole(e.target.value); if (g && g !== role) { role = g; el.querySelector('#ntRoles').innerHTML = chips(); bind(); } };
    el.querySelector('#ntC').onclick = close;
    el.querySelector('#ntD') && (el.querySelector('#ntD').onclick = async () => { if (S.items.some(i => i.category === existing.key)) { toast('Move its items to another type first'); return; } S.meta.cats = S.meta.cats.filter(x => x.key !== existing.key); await saveMeta('cats'); rebuildCats(); close(); done?.(); });
    el.querySelector('#ntS').onclick = async () => {
      const name = el.querySelector('#ntName').value.trim(); if (!name) { toast('Give it a name'); return; }
      if (!role) { toast('Pick what it works like'); return; }
      if (existing) { existing.name = name; existing.role = role; await saveMeta('cats'); rebuildCats(); close(); done?.(existing.key); return; }
      const key = 'c_' + uid(); S.meta.cats = [...(S.meta.cats || []), { key, name, role }];
      await saveMeta('cats'); rebuildCats(); close(); done?.(key);
    };
  });
}
const newTypeSheet = done => typeSheet(done);
function tapChip(b) {
  const it = S.ed.item, k = b.dataset.k, i = +b.dataset.i, m = +b.dataset.m;
  let opts = { warmth: WARMTH, dress: DRESS, seasons: SEASONS, occasions: S.meta.occasions, fabric: FABRIC, pattern: PATTERN, fit: fitOpts(roleOf(it.category)), weight: SHOEW, nlen: NLEN, length: LEN[roleOf(it.category)] || [], rise: RISE, neckline: NECK, sleeve: SLEEVE, depth: DEPTH, extras: extrasFor(roleOf(it.category)), kind: KINDS }[k];
  if (ADDABLE.has(k)) opts = [...opts, ...extraOpts(k)];
  if (S.ed.sugg) delete S.ed.sugg[k];
  if (k === 'category') { it.category = CATS[i][0]; it.length = null; render(); autoRead(S.ed); return; }
  if (m === 1) { const o = b.dataset.v ?? opts[i]; it[k] = (it[k] || []).includes(o) ? it[k].filter(x => x !== o) : [...(it[k] || []), o]; }
  else if (m === 2) {
    const r = it[k];
    if (!r) it[k] = [i, i];
    else if (r[0] === r[1] && r[0] === i) it[k] = null;
    else if (r[0] === r[1]) it[k] = [Math.min(r[0], i), Math.max(r[0], i)];
    else if (i < r[0] || i > r[1]) it[k] = [Math.min(r[0], i), Math.max(r[1], i)];
    else if (i === r[0]) it[k] = [r[0] + 1, r[1]];
    else if (i === r[1]) it[k] = [r[0], r[1] - 1];
    else it[k] = [i, i];
  } else { const o = opts[i]; it[k] = it[k] === o ? null : o; }
  const y = scrollY; renderEdit(true); scrollTo(0, y);
}

function scoreBlock(item) {
  const prof = profile();
  if (!prof) return `<div class="card"><b>Palette score</b><p class="small">Add your palette under "Colour &amp; me" and every item gets a score here.</p></div>`;
  const s = scoreItem(item, prof, contrast());
  if (!s) return `<div class="card"><b>Palette score</b><p class="small">No colours read yet.</p></div>`;
  return `<div class="card"><div class="split">
    <div><div class="small">Palette fit</div><div class="score ${klass(s.score)}"><b>${s.score}</b><span>${s.label}</span></div><div class="bar ${klass(s.score)}"><i style="width:${s.score}%"></i></div></div></div>
    ${s.colours.map(c => `<div class="sw"><span class="sq" style="background:${esc(c.hex)}"></span>${c.nearest ? `<span class="sq sm" title="nearest swatch" style="background:${esc(c.nearest)}"></span>` : ''}<div class="grow"><div>${esc(c.reason)}</div><div class="small">${Math.round(c.share * 100)}% of item · match ${c.dist} · character ${c.charScore} · ΔE ${c.dmin}</div></div><b class="${klass(c.score)}">${c.score}</b></div>`).join('')}
    ${s.faceNotes.map(n => `<p class="small" style="color:var(--mixed)">Near your face: ${esc(n)}</p>`).join('')}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">The small square is the closest swatch in your palette. "Match" is distance to that swatch; "character" compares lightness, brightness and warmth with your palette as a whole.</p></details></div>`;
}

function renderEditStatus() { const el = $('#edStatus'); if (el) el.textContent = S.ed?.status || ''; }
function renderEdit(keepStage) {
  const ed = S.ed; if (!ed) return setTab('closet');
  const it = ed.item, c = roleOf(it.category);
  $('#title').textContent = ed.isNew ? (S.qTotal > 1 ? `New item · ${S.qTotal - S.queue.length} of ${S.qTotal}` : 'New item') : (CATNAME[it.category] || 'Item');
  const g = ed.guess;
  const guessTxt = g ? (g.confident ? `Best guess: ${CATNAME[g.list[0].type]}${g.list[1] ? `, then ${CATNAME[g.list[1].type]}` : ''}` : `Not sure. Closest: ${g.list.slice(0, 2).map(l => CATNAME[l.type]).join(' or ')}`) : '';
  const stage = keepStage && $('#stage');
  const html = `
    <div id="stageWrap" class="${ed.mode || ed.adjOpen ? 'pinned' : ''}"></div>
    ${ed.editingAlt ? `<div class="card nudge altedit"><div class="grow"><b>Editing the second photo</b><p class="small">${esc(KIND[ed.altKind] || '')} version. Your changes apply to this photo only.</p></div><button class="btn sm pri" id="altDone">Done</button></div>` : ''}
    <div class="toolrow"><span class="toollbl">Photo</span><div class="tools">
      <button class="chip ${ed.mode === 'erase' ? 'on' : ''}" data-mode="erase">Erase</button>
      <button class="chip ${ed.mode === 'restore' ? 'on' : ''}" data-mode="restore">Restore</button>
      ${ed.img ? `<button class="chip" id="cropItem">Crop</button><button class="chip" id="rotItem">Rotate</button>` : ''}
      ${ed.src && !ed.editingAlt && (ed.src.box[0] > 0 || ed.src.box[1] > 0 || ed.src.box[2] < ed.src.im.width || ed.src.box[3] < ed.src.im.height) ? `<button class="chip" id="edMore">⤢ Show more</button>` : ''}
      ${ed.hist?.length ? `<button class="chip" id="edUndo">↶ Undo</button>` : ''}
      ${ed.img ? `<button class="chip ghostchip" id="moreTools">${S.moreTools ? 'Less ▴' : 'More ▾'}</button>` : ''}
      ${S.moreTools && ed.img ? `<span class="toolsmore">
        <button class="chip" id="redo">Redo cutout</button>
        ${it.category ? `<button class="chip" id="readTags">Read tags from photo</button>` : ''}
        ${!ed.isNew && !ed.editingAlt ? `<button class="chip" id="newPhoto">New photo</button>` : ''}</span>` : ''}
    </div></div>
    ${ed.mode === 'erase' || ed.mode === 'restore' ? `<div class="row brushrow"><span class="small">Brush</span>${[['s', 'S'], ['m', 'M'], ['l', 'L']].map(([k, n]) => `<button class="chip ${(S.brush || 'm') === k ? 'on' : ''}" data-brush="${k}">${n}</button>`).join('')}<button class="chip ${S.smartEdge !== false ? 'on' : ''}" id="smartEdge">Hug edges</button></div>
      <details class="tip"><summary>ⓘ How this works</summary><p class="small">Drag on the photo to ${ed.mode} areas (hangers, hands, background). With <b>Hug edges</b> on, the brush only changes the colour you start the stroke on, so it stops at the edge of the clothes: start on the background to erase it, or on the garment to bring it back. Turn it off to paint freely. Colours update when you lift your finger.</p></details>` : ''}
    <div class="toolrow"><span class="toollbl">Colour</span><div class="tools">
      <button class="chip ${ed.mode === 'pick' ? 'on' : ''}" data-mode="pick">Pick a colour</button>
      ${ed.img ? `<button class="chip ${ed.mode === 'wb' ? 'on' : ''}" data-mode="wb">Fix colour</button>
      <button class="chip ${ed.adjOpen ? 'on' : ''}" id="adjOpen">Adjust</button>
      ${!ed.autoFix && !ed.rawImg ? '<button class="chip" id="autoCol">Auto colour</button>' : ''}` : ''}
      ${ed.oldColours ? `<button class="chip" id="keepCols">Keep my old colours</button>` : ''}
    </div></div>
    ${ed.mode === 'wb' ? `<p class="small">Hold and drag onto something that should be <b>white or light grey</b> (a wall, a door, a white shirt). Lift your finger and the whole photo's colour is corrected from it. Tap Fix colour again to stop.</p>` : ed.mode === 'pick' ? `<p class="small">Hold and drag on the photo. A magnifier shows the exact spot, and the colour is taken when you lift your finger. To fix a colour that read wrong, tap it below first so the pick replaces it.</p>` : ''}
    ${adjustHTML(ed)}
    <div class="status" id="edStatus">${esc(ed.status)}</div>
    ${ed.img && ed.autoFix ? `<p class="small autofix">✓ Colours corrected for the lighting <button class="btn sm ghost" id="undoAuto">Undo</button></p>` : ed.img && ed.autoFix === false && ed.rawImg ? `<p class="small autofix">Lighting correction off <button class="btn sm ghost" id="redoAuto">Turn back on</button></p>` : ''}
    ${c === 'hair' ? '' : `<div class="tagrow"><label>${ed.mode === 'pick' ? 'Colours (tap one to replace it with your pick)' : 'Colours (tap to remove)'}</label><div class="row">${it.colours.map((col, i) => `<button class="chip ${ed.mode === 'pick' && ed.pickTarget === i ? 'on' : ''}" data-rmc="${i}"><i class="dot" style="background:${esc(col.hex)}"></i> ${esc(colourName(hexToLab(col.hex)))} ${Math.round(col.share * 100)}%</button>`).join('') || '<span class="small">Reading…</span>'}${it.colours.length ? '<button class="chip" id="reread">Re-read</button>' : ''}</div></div>`}
    ${c === 'hair' ? '' : scoreBlock(it)}
    ${ed.img ? itemPhotosHTML(ed) : ''}
    <div class="tagrow"><label for="iname">${c === 'hair' ? 'Style name' : 'Name (optional)'}</label><input type="text" id="iname" value="${esc(it.name || '')}" placeholder="${c === 'hair' ? 'e.g. Big curls down, Claw clip twist' : 'e.g. Rust silk blouse'}"></div>
    <div class="tagrow"><label>Your rating and favourite</label><div class="row">${rate10('ir', it.rating || 0)}<button class="chip ${it.fav ? 'on' : ''}" id="favT">${it.fav ? '♥ Favourite' : '♡ Favourite'}</button></div></div>
    ${ed.isNew && ed.lastTags ? `<button class="btn sm" id="copyLast">Same tags as last item</button>` : ''}
    <div class="tagrow"><label>Type ${guessTxt ? `<span class="pill">${esc(guessTxt)}</span>` : ''}</label><div class="chips">${CATS.map(([k, n], i) => `<button class="chip ${it.category === k ? 'on' : ''}" data-k="category" data-i="${i}" data-m="0">${esc(n)}</button>`).join('')}<button class="chip" id="newType">+ New type</button></div></div>
    ${ed.sugg && Object.keys(ed.sugg).length ? `<p class="suggnote">✦ Read from ${esc(ed.suggSrc || 'the photo')}: ${Object.entries(ed.sugg).map(([k, v]) => `${TAGNAME[k] || k} ${esc(v)}`).join(' · ')}. Dashed chips are suggestions; tap to change.</p>` : ''}
    ${c === 'accessory' ? chipRow('Kind (places it on the try-on view)', 'kind', KINDS) : ''}
    ${c === 'hair' ? '' : chipRow('Weather it works for: tap the warmest, then the coldest', 'warmth', WARMTH, { range: true })}
    ${c === 'hair' ? '' : `<details class="tip"><summary>ⓘ How this works</summary><p class="small">A tee you wear alone in summer and under sweaters in winter: tap Hot, then Cold. Mark it "Base layer" below too.</p></details>`}
    ${chipRow('Dressiness: tap both ends of the range', 'dress', DRESS, { range: true })}
    <p class="small" style="margin-top:-8px">A knit that goes casual or dressy depending on what it's with: tap Casual, then Dressy.</p>
    ${chipRow('Season', 'seasons', SEASONS, { multi: true })}
    ${chipRow('Occasions', 'occasions', S.meta.occasions, { multi: true })}
    ${c === 'hair' ? '' : `
    ${chipRow('Pattern', 'pattern', PATTERN)}
    ${!has(['shoes', 'bag', 'accessory'], c) ? chipRow('Fit and styling (pick any)', 'fit', fitOpts(c), { multi: true }) : ''}
    ${c === 'shoes' ? chipRow('Weight (how heavy they look)', 'weight', SHOEW) : ''}
    ${c === 'accessory' && S.ed.item.kind === 'Necklace' ? chipRow('Necklace length', 'nlen', NLEN) : ''}
    ${LEN[c] ? chipRow('Length', 'length', LEN[c]) : ''}
    ${has(['pants', 'skirt'], c) ? chipRow('Rise', 'rise', RISE) : ''}
    ${has(['top', 'sweater', 'dress'], c) ? chipRow('Neckline', 'neckline', NECK) + chipRow('Neckline depth (coverage)', 'depth', DEPTH) : ''}
    ${has(['top', 'sweater', 'cardigan', 'dress', 'jacket', 'coat'], c) ? chipRow('Sleeves', 'sleeve', SLEEVE) : ''}
    ${chipRow('Also', 'extras', extrasFor(c), { multi: true })}
    ${(OF.dualTop(it) || (OF.TOPS.has(c) && OF.isOverLayer(it))) && (ed.alt || (it.alt && !ed.altRemoved)) ? `<div class="tagrow"><label>Which photo to show <span class="small">· it has two ways of wearing</span></label>${[['top', 'Worn as a main top'], ['layer', 'Worn open, over another top']].map(([r, n]) => `<div class="row" style="gap:6px;margin:4px 0"><span class="small grow">${n}</span>${[['main', 'Main photo'], ['alt', 'Second photo']].map(([v, l]) => `<button class="chip ${((it.rolePhoto || {})[r] || (r === 'top' ? 'main' : 'alt')) === v ? 'on' : ''}" data-rp="${r}:${v}">${l}</button>`).join('')}</div>`).join('')}</div>` : ''}`}
    <div class="tagrow"><label for="notes">Notes</label><textarea id="notes" placeholder="Fit notes, where it's from, needs tailoring…">${esc(it.notes)}</textarea></div>
    ${!ed.isNew ? `<p class="small">${it.wornCount ? `Worn ${it.wornCount} time${it.wornCount > 1 ? 's' : ''}, last on ${esc(it.lastWorn)}` : 'Not logged as worn yet'} · in ${S.outfits.filter(o => o.base.includes(it.id) || Object.values(o.slots || {}).flat().includes(it.id)).length} saved outfits</p>` : ''}
    <div class="tagrow"><label>Status</label><div class="chips">${STATUS.map(([k, n]) => `<button class="chip ${(it.status || '') === k ? 'on' : ''}" data-st="${k}">${n}</button>`).join('')}</div></div>
    ${!ed.isNew && !['hair', 'accessory', 'bag'].includes(roleOf(it.category)) ? (() => { const g = goesWithAll().get(it.id); return g ? `<div class="card gw"><b>Goes with ${g.n} of ${g.of} ${['top', 'sweater'].includes(roleOf(it.category)) ? 'bottoms' : OF.BOTTOMS.has(roleOf(it.category)) ? 'tops' : 'pieces'}</b><span class="small"> · in ${g.saved} saved outfit${g.saved === 1 ? '' : 's'}</span>${g.of && g.n === 0 ? '<p class="small">Nothing in your closet pairs with it yet on colour and dressiness.</p>' : ''}</div>` : ''; })() : ''}
    ${!ed.isNew ? `<div class="tagrow"><label for="iprice">What it cost (optional)</label><input type="text" inputmode="decimal" id="iprice" value="${it.price ?? ''}" placeholder="e.g. 80">${it.price ? `<p class="small" style="margin-top:4px">$${(it.price / Math.max(1, it.wornCount || 0)).toFixed(2)} per wear so far (${it.wornCount || 0} wear${it.wornCount === 1 ? '' : 's'})</p>` : ''}</div>` : ''}
    <label class="switch"><span>Don't suggest in outfits<br><span class="small">Keeps it in your closet but out of combinations.</span></span><input type="checkbox" id="hiddenT" ${it.hidden ? 'checked' : ''}></label>
    ${!ed.isNew ? `<button class="btn pri" id="buildAround" style="margin-top:14px;width:100%">Build outfits around this</button><button class="btn danger" id="delItem" style="margin-top:14px">Delete item</button>` : ''}
    <div class="foot"><button class="btn" id="cancelEd">${ed.isNew ? 'Skip' : 'Back'}</button>${ed.isNew && !ed.onSaved ? `<button class="btn" id="saveEd">Save</button><button class="btn pri" id="saveNext">Save &amp; add next</button>` : `<button class="btn pri" id="saveEd">Save</button>`}</div>`;
  view.innerHTML = html;
  const wrap = $('#stageWrap');
  if (stage) wrap.append(stage); else { wrap.innerHTML = `<div class="stage" id="stage"><canvas id="cv"></canvas></div>`; drawStage(); bindStage(); }
  view.querySelectorAll('[data-k]').forEach(b => b.onclick = () => tapChip(b));
  view.querySelectorAll('[data-addopt]').forEach(b => b.onclick = () => addOption(b.dataset.addopt, () => { const y = scrollY; renderEdit(true); scrollTo(0, y); }));
  $('#newType').onclick = () => newTypeSheet(key => { it.category = key; it.length = null; const y = scrollY; renderEdit(true); scrollTo(0, y); });
  view.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { ed.mode = ed.mode === b.dataset.mode ? null : b.dataset.mode; if (ed.mode === 'wb') ed.wbBase ||= (ed.autoFix && ed.rawImg) ? ed.rawImg : ed.img; ed.pickTarget = null; renderEdit(true); $('#stageWrap').className = ed.mode || ed.adjOpen ? 'pinned' : ''; drawStage(); });
  view.querySelectorAll('[data-rmc]').forEach(b => b.onclick = () => {
    const i = +b.dataset.rmc;
    if (ed.mode === 'pick') { ed.pickTarget = ed.pickTarget === i ? null : i; renderEdit(true); return; }
    it.colours.splice(i, 1); norm(it.colours); renderEdit(true);
  });
  $('#reread') && ($('#reread').onclick = () => { if (ed.img) { it.colours = ML.coloursFromCutout(ed.img, ed.mask); renderEdit(true); } });
  $('#newPhoto') && ($('#newPhoto').onclick = () => sheet(`<h2>Replace the photo</h2><p class="small">Tags, ratings, notes and outfits stay as they are. The cutout and colours are read again from the new photo.</p><div style="display:grid;gap:10px;margin-top:10px"><button class="btn pri" id="npCam">Take a photo</button><button class="btn" id="npGal">Choose from gallery</button></div>`, (el, close) => {
    const go2 = async sel => { close(); const [f] = await pick(sel); if (!f) return;
      ed.oldColours = it.colours.map(c => ({ ...c })); ed.status = 'Reading photo…'; renderEdit(); 
      try { ed.wbBase = ed.wbK = ed.adj = null; ed.img = await ML.loadImage(f, 1024); ed.status = 'Removing background…'; renderEditStatus(); ed.mask = await ML.removeBackground(ed.img); }
      catch (e) { ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1); ed.status = 'Background removal could not run; using the full photo.'; }
      ed.cut = ML.renderCutout(ed.img, ed.mask); it.colours = ML.coloursFromCutout(ed.img, ed.mask); if (ed.status.startsWith('Removing')) ed.status = 'New photo in. Tap Save to keep it.'; renderEdit(); };
    el.querySelector('#npCam').onclick = () => go2('#camIn'); el.querySelector('#npGal').onclick = () => go2('#galIn');
  }));
  $('#keepCols') && ($('#keepCols').onclick = () => { it.colours = ed.oldColours; ed.oldColours = null; renderEdit(true); toast('Kept your earlier colours'); });
  $('#cropItem') && ($('#cropItem').onclick = () => itemCropSheet(ed));
  $('#moreTools') && ($('#moreTools').onclick = () => { S.moreTools = !S.moreTools; renderEdit(true); });
  view.querySelectorAll('[data-brush]').forEach(b => b.onclick = () => { S.brush = b.dataset.brush; renderEdit(true); });
  $('#smartEdge') && ($('#smartEdge').onclick = () => { S.smartEdge = S.smartEdge === false; renderEdit(true); });
  bindItemPhotos(ed);
  const swapImg = on => { snapshot(ed); ed.wbBase = ed.wbK = ed.adj = null; const t = ed.img; ed.img = ed.rawImg; ed.rawImg = t; ed.autoFix = on; ed.cut = ML.renderCutout(ed.img, ed.mask); if (!it.colours?.some(c => c.picked)) it.colours = ML.coloursFromCutout(ed.img, ed.mask); renderEdit(); };
  $('#undoAuto') && ($('#undoAuto').onclick = () => swapImg(false));
  $('#redoAuto') && ($('#redoAuto').onclick = () => swapImg(true));
  $('#autoCol') && ($('#autoCol').onclick = () => { snapshot(ed); ed.wbBase = ed.wbK = ed.adj = null; const g = ML.autoGains(ed.img, ed.mask); if (!g) { toast('No white or light-grey background to correct from. Try Fix colour on something white.'); return; } ed.rawImg = ed.img; ed.img = ML.applyGains(ed.img, g); ed.autoFix = true; ed.cut = ML.renderCutout(ed.img, ed.mask); if (!it.colours?.some(c => c.picked)) it.colours = ML.coloursFromCutout(ed.img, ed.mask); ed.status = 'Colours corrected. Tap Save to keep it.'; renderEdit(); });
  $('#rotItem') && ($('#rotItem').onclick = () => rotateSheet(ed.cut || ed.img, (turns, fine) => {
    snapshot(ed); ed.src = null; ed.wbBase = ed.wbK = ed.adj = null; const W = ed.img.width, H = ed.img.height; ed.mask = ed.mask ? rotateMask(ed.mask, W, H, turns, fine) : null; ed.img = rotateCanvas(ed.img, turns, fine);
    if (!ed.mask) ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1);
    ed.cut = ML.renderCutout(ed.img, ed.mask); ed.status = 'Rotated. Tap Save to keep it.'; renderEdit();
  }));
  view.querySelectorAll('[data-adj]').forEach(s => {
    let raf = 0;
    s.onpointerdown = () => snapshot(ed);
    s.oninput = () => { (ed.adj ||= { b: 0, w: 0, t: 0, s: 0 })[s.dataset.adj] = +s.value; if (!raf) raf = requestAnimationFrame(() => { raf = 0; redoWB(ed, true); drawStage(); }); };
    s.onchange = () => { redoWB(ed); const y = scrollY; renderEdit(true); scrollTo(0, y); drawStage(); };
  });
  $('#adjX') && ($('#adjX').onclick = () => { ed.adjOpen = false; const y = scrollY; renderEdit(true); scrollTo(0, y); });
  $('#adjReset') && ($('#adjReset').onclick = () => { snapshot(ed); ed.adj = { b: 0, w: 0, t: 0, s: 0 }; redoWB(ed); const y = scrollY; renderEdit(true); scrollTo(0, y); drawStage(); });
  $('#wbUndo') && ($('#wbUndo').onclick = () => { snapshot(ed); ed.img = ed.wbBase; ed.cut = ML.renderCutout(ed.img, ed.mask); if (!it.colours?.some(c => c.picked)) it.colours = ML.coloursFromCutout(ed.img, ed.mask); ed.wbK = null; ed.wbBase = null; ed.adj = null; ed.adjOpen = false; ed.status = 'Colour changes undone.'; renderEdit(true); drawStage(); });
  $('#adjOpen') && ($('#adjOpen').onclick = () => { ed.wbBase ||= ed.img; ed.adjOpen = !ed.adjOpen; renderEdit(true); });
  $('#edUndo') && ($('#edUndo').onclick = () => undoEdit(ed));
  $('#edMore') && ($('#edMore').onclick = () => showMore(ed));
  $('#altDone') && ($('#altDone').onclick = () => endAltEdit(ed));
  $('#altEdit') && ($('#altEdit').onclick = () => startAltEdit(ed));
  view.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { const [r, v] = b.dataset.rp.split(':'); (it.rolePhoto ||= {})[r] = v; const y = scrollY; renderEdit(true); scrollTo(0, y); });
  $('#readTags') && ($('#readTags').onclick = () => readTagsSheet(ed));
  $('#redo') && ($('#redo').onclick = async () => { snapshot(ed); ed.status = 'Removing background…'; renderEditStatus(); try { ed.mask = await ML.removeBackground(ed.img); ed.cut = ML.renderCutout(ed.img, ed.mask); it.colours = ML.coloursFromCutout(ed.img, ed.mask); ed.status = ''; } catch (e) { ed.status = 'Could not run: ' + e.message; } renderEdit(true); drawStage(); });
  $('#copyLast') && ($('#copyLast').onclick = () => { const lt = ed.lastTags; for (const k of ['warmth', 'dress', 'seasons', 'occasions', 'fabric', 'pattern', 'fit', 'extras']) if (lt[k] != null) it[k] = structuredClone(lt[k]);
    // Layering tags describe one piece, so they don't carry over.
    it.extras = (it.extras || []).filter(e => !e.startsWith('Layering piece') && !e.startsWith('Base layer')); upgrade(it); renderEdit(true); toast('Copied tags from the last item'); });
  $('#notes').oninput = e => it.notes = e.target.value;
  $('#iname').oninput = e => it.name = e.target.value;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { it.status = b.dataset.st || null; view.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#iprice') && ($('#iprice').oninput = e => { const v = parseFloat(e.target.value.replace(/[^0-9.]/g, '')); it.price = isNaN(v) ? null : v; });
  view.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => { const n = +b.dataset.ir; it.rating = it.rating === n ? null : n; const y = scrollY; renderEdit(true); scrollTo(0, y); });
  $('#favT').onclick = () => { it.fav = !it.fav; const y = scrollY; renderEdit(true); scrollTo(0, y); };
  $('#hiddenT').onchange = e => it.hidden = e.target.checked;
  $('#cancelEd').onclick = () => { if (ed.isNew && S.queue.length) nextInQueue(); else history.back(); };
  if (ed.fromPhoto) $('#cancelEd').textContent = 'Cancel';
  $('#saveEd').onclick = () => saveItem(false);
  $('#saveNext') && ($('#saveNext').onclick = () => saveItem(true));
  $('#buildAround') && ($('#buildAround').onclick = () => { S.around = it.id; S.ed = null; S.tab = 'outfits'; S.otab = 'today'; S.stack = []; history.back(); setTimeout(render, 50); });
  $('#delItem') && ($('#delItem').onclick = async () => { if (await ask('Delete this item?', 'It will be removed from this phone. This cannot be undone unless you have a backup.', 'Delete', 'Keep', true)) { for (const s of ['thumb', 'cut', 'orig', 'mask']) { await db.del('images', it.id + '_' + s); dropURL(it.id + '_' + s); } await db.del('items', it.id); S.items = S.items.filter(i => i.id !== it.id); history.back(); } });
}
function upgrade(it) {
  if (typeof it.fit === 'string') it.fit = [it.fit]; it.fit ||= [];
  it.extras = (it.extras || []).map(e => e === 'Layering piece' ? 'Layering piece (goes over)' : e);
  return it;
}
const norm = cs => { const t = cs.reduce((s, c) => s + c.share, 0) || 1; cs.forEach(c => c.share = Math.round(c.share / t * 100) / 100); };

function drawStage() {
  const ed = S.ed, cv = $('#cv'); if (!ed || !cv) return;
  const src = ed.mode === 'wb' ? (ed.wbBase || ed.img) : (ed.mode === 'pick' ? null : ed.cut) || ed.img || ed.cut; if (!src) { cv.width = 10; cv.height = 10; return; }
  if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
  const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  if (!ed.cut && ed.mode !== 'pick') x.globalAlpha = 0.5;
  x.drawImage(src, 0, 0); x.globalAlpha = 1;
}
// Colour dropper: hold and drag on a canvas; a magnifier follows your finger; the colour is taken on release.
// pxRadius = sampling radius in screen pixels (median of that small disc).
function dropper(cv, getImg, onPick, { active = () => true, pxRadius = 2 } = {}) {
  let loupe = null, down = false, last = null;
  cv.style.touchAction = 'none';
  const L = 150, ZOOM = 6;
  const geo = e => { const r = fitRect(cv); return { r, fx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const show = e => {
    const img = getImg(); if (!img) return;
    const { r, fx, fy } = geo(e), k = img.width / r.width;   // image px per screen px
    if (!loupe) {
      loupe = document.createElement('div');
      loupe.style.cssText = `position:fixed;z-index:40;pointer-events:none;width:${L}px;text-align:center`;
      loupe.innerHTML = `<canvas width="${L * 2}" height="${L * 2}" style="width:${L}px;height:${L}px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 12px rgba(0,0,0,.45);background:#888"></canvas><div style="margin-top:6px;display:inline-flex;gap:6px;align-items:center;background:var(--card);border-radius:99px;padding:4px 10px 4px 4px;font-size:13px;box-shadow:0 1px 6px rgba(0,0,0,.3)"><span class="sq sm"></span><span class="nm"></span></div>`;
      document.body.append(loupe);
    }
    let top = e.clientY - L - 70; if (top < 8) top = e.clientY + 50;
    loupe.style.left = Math.min(innerWidth - L - 8, Math.max(8, e.clientX - L / 2)) + 'px'; loupe.style.top = top + 'px';
    const c = loupe.querySelector('canvas'), x = c.getContext('2d'), src = (L / ZOOM) * k;
    x.imageSmoothingEnabled = false; x.fillStyle = '#888'; x.fillRect(0, 0, L * 2, L * 2);
    x.drawImage(img, fx * img.width - src / 2, fy * img.height - src / 2, src, src, 0, 0, L * 2, L * 2);
    const rr = Math.max(3, pxRadius * ZOOM * 2);
    x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(L, L, rr, 0, 7); x.stroke();
    x.strokeStyle = '#000'; x.lineWidth = 1.5; x.beginPath(); x.arc(L, L, rr + 2, 0, 7); x.stroke();
    x.beginPath(); x.moveTo(L, L - rr - 18); x.lineTo(L, L - rr - 4); x.moveTo(L, L + rr + 4); x.lineTo(L, L + rr + 18); x.moveTo(L - rr - 18, L); x.lineTo(L - rr - 4, L); x.moveTo(L + rr + 4, L); x.lineTo(L + rr + 18, L); x.stroke();
    const hex = labToHex(ML.sampleAt(img, fx, fy, (pxRadius * k) / Math.max(img.width, img.height)));
    loupe.querySelector('.sq').style.background = hex; loupe.querySelector('.nm').textContent = colourName(hexToLab(hex));
    last = { fx, fy, hex };
  };
  cv.addEventListener('pointerdown', e => { if (!active() || !getImg()) return; e.preventDefault(); down = true; cv.setPointerCapture(e.pointerId); show(e); });
  cv.addEventListener('pointermove', e => { if (down) show(e); });
  const end = e => { if (!down) return; down = false; loupe?.remove(); loupe = null; if (e.type === 'pointerup' && last) onPick(last.hex, last.fx, last.fy); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
}

function bindStage() {
  const cv = $('#cv'); let down = false;
  const pos = e => { const r = fitRect(cv); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  // Edge-hugging brush: only pixels close in colour to where the stroke started, and joined to the brush centre,
  // are changed, so a stroke on the background stops at the garment's edge (and the other way for restore).
  let ref = null, lab = null, raf = 0;
  const labOf = ed => { if (ed._lab && ed._labImg === ed.img) return ed._lab; const W = ed.img.width, H = ed.img.height, d = ed.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, L = new Float32Array(W * H * 3);
    for (let p = 0; p < W * H; p++) { const v = rgbToLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]); L[p * 3] = v[0]; L[p * 3 + 1] = v[1]; L[p * 3 + 2] = v[2]; } ed._lab = L; ed._labImg = ed.img; return L; };
  const sampleRef = (ed, cx, cy) => { const W = ed.img.width, H = ed.img.height, r = 3, acc = [0, 0, 0]; let n = 0;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) { const p = (y * W + x) * 3; acc[0] += lab[p]; acc[1] += lab[p + 1]; acc[2] += lab[p + 2]; n++; }
    return acc.map(v => v / n); };
  const paint = (fx, fy) => {
    const ed = S.ed, W = ed.img.width, H = ed.img.height, rad = Math.max(W, H) * ({ s: 0.018, m: 0.035, l: 0.065 }[S.brush || 'm']), cx = Math.round(fx * W), cy = Math.round(fy * H), v = ed.mode === 'erase' ? 0 : 1;
    if (S.smartEdge === false || !ref) {
      for (let y = Math.max(0, cy - rad | 0); y < Math.min(H, cy + rad); y++) for (let x = Math.max(0, cx - rad | 0); x < Math.min(W, cx + rad); x++) if ((x - cx) ** 2 + (y - cy) ** 2 < rad * rad) ed.mask[y * W + x] = v;
    } else {
      const tol = 16, seen = new Uint8Array((2 * rad + 3) ** 2 | 0), R = Math.ceil(rad), side = 2 * R + 1, q = [[cx, cy]];
      const near = p => { const dl = lab[p * 3] - ref[0], da = lab[p * 3 + 1] - ref[1], db = lab[p * 3 + 2] - ref[2]; return dl * dl * 0.5 + da * da + db * db < tol * tol; };
      while (q.length) { const [x, y] = q.pop(); if (x < 0 || y < 0 || x >= W || y >= H) continue; const lx = x - cx + R, ly = y - cy + R; if (lx < 0 || ly < 0 || lx >= side || ly >= side) continue;
        const k = ly * side + lx; if (seen[k]) continue; seen[k] = 1; if ((x - cx) ** 2 + (y - cy) ** 2 > rad * rad) continue; const p = y * W + x; if (!near(p)) continue;
        ed.mask[p] = v; q.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); }
    }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; ed.cut = ML.renderCutout(ed.img, ed.mask); drawStage(); });
  };
  cv.addEventListener('pointerdown', e => {
    const ed = S.ed; if (!ed?.img || !ed.mode) return;
    const [fx, fy] = pos(e);
    if (ed.mode === 'pick' || ed.mode === 'wb') return;
    down = true; cv.setPointerCapture(e.pointerId); snapshot(ed);
    if (S.smartEdge !== false) { lab = labOf(ed); ref = sampleRef(ed, Math.round(fx * ed.img.width), Math.round(fy * ed.img.height)); } else ref = null;
    paint(fx, fy);
  });
  cv.addEventListener('pointermove', e => { if (down) paint(...pos(e)); });
  const up = () => { if (!down) return; down = false; const ed = S.ed; ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask); renderEdit(true); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  dropper(cv, () => S.ed?.mode === 'wb' ? (S.ed.wbBase || S.ed.img) : S.ed?.img, hex => {
    const ed = S.ed;
    if (ed.mode === 'wb') { fixWhite(ed, hex); return; }
    const cs = ed.item.colours, t = ed.pickTarget;
    if (t != null && cs[t]) cs[t] = { hex, share: cs[t].share, picked: true };
    else { cs.push({ hex, share: 1 / (cs.length + 1), picked: true }); norm(cs); }
    ed.pickTarget = null; renderEdit(true); toast(t != null ? 'Colour replaced' : 'Colour added', 1400);
  }, { active: () => S.ed?.mode === 'pick' || S.ed?.mode === 'wb', pxRadius: 3 });
}
// ---------- Undo for photo edits, and editing the second photo ----------
function snapshot(ed) {
  if (!ed?.img) return;
  (ed.hist ||= []).push({ img: ed.img, mask: ed.mask?.slice(), colours: structuredClone(ed.item.colours || []), wbBase: ed.wbBase, wbK: ed.wbK, adj: ed.adj && { ...ed.adj }, autoFix: ed.autoFix, rawImg: ed.rawImg, src: ed.src && { ...ed.src, box: [...ed.src.box] } });
  if (ed.hist.length > 10) ed.hist.shift();
}
// Item cut from an outfit photo: widen the frame to include more of the photo, keeping your erase/restore edits.
function showMore(ed) {
  const s = ed.src, im = s.im, W = im.width, H = im.height, [x0, y0, x1, y1] = s.box;
  const g = Math.round(Math.max(x1 - x0, y1 - y0) * 0.2);
  const nx0 = Math.max(0, x0 - g), ny0 = Math.max(0, y0 - g), nx1 = Math.min(W, x1 + g), ny1 = Math.min(H, y1 + g), sw = nx1 - nx0, sh = ny1 - ny0;
  snapshot(ed);
  let crop = ML.canvas(sw, sh); crop.getContext('2d').drawImage(im, nx0, ny0, sw, sh, 0, 0, sw, sh);
  const raw = crop; if (s.g0) crop = ML.applyGains(crop, s.g0);
  const ow = x1 - x0, oh = y1 - y0, cur = ed.mask && ed.mask.length === ow * oh ? ed.mask : null, mask = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const gx = nx0 + x, gy = ny0 + y, ix = gx - x0, iy = gy - y0;
    mask[y * sw + x] = cur && ix >= 0 && iy >= 0 && ix < ow && iy < oh ? cur[iy * ow + ix] : s.mask[gy * W + gx]; }
  s.box = [nx0, ny0, nx1, ny1];
  Object.assign(ed, { img: crop, rawImg: s.g0 ? raw : null, autoFix: !!s.g0, mask, wbBase: null, wbK: null, adj: null, adjOpen: false, mode: null });
  ed.cut = ML.renderCutout(ed.img, ed.mask);
  if (!ed.item.colours?.some(c => c.picked)) ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask);
  ed.status = 'Showing more of the photo. Use Restore to bring back any part that was cut off, then Crop to trim.';
  renderEdit();
}
function undoEdit(ed) {
  const h = ed.hist?.pop(); if (!h) return;
  Object.assign(ed, { img: h.img, mask: h.mask, wbBase: h.wbBase, wbK: h.wbK, adj: h.adj, autoFix: h.autoFix, rawImg: h.rawImg, src: h.src });
  ed.item.colours = h.colours; ed.cut = ML.renderCutout(ed.img, ed.mask); ed.mode = null; ed.status = 'Undone.';
  const y = scrollY; renderEdit(); scrollTo(0, y);
}
async function loadAlt(ed) {
  if (ed.alt) return ed.alt;
  const it = ed.item, [o, m] = await Promise.all([db.get('images', it.id + '_alt_orig'), db.get('images', it.id + '_alt_mask')]); if (!o) return null;
  const img = await ML.loadImage(o, 1024), mc = ML.canvas(img.width, img.height), mx = mc.getContext('2d', { willReadFrequently: true }); const mask = new Float32Array(img.width * img.height).fill(1);
  if (m) { mx.drawImage(await ML.loadImage(m, 1024), 0, 0, img.width, img.height); const d = mx.getImageData(0, 0, img.width, img.height).data; for (let p = 0; p < mask.length; p++) mask[p] = d[p * 4] / 255; }
  return { img, mask, cut: ML.renderCutout(img, mask), kind: it.alt.kind };
}
async function startAltEdit(ed) {
  const alt = await loadAlt(ed); if (!alt) { toast('Could not open the second photo'); return; }
  ed.mainHold = { img: ed.img, mask: ed.mask, cut: ed.cut, colours: structuredClone(ed.item.colours || []), hist: ed.hist, wbBase: ed.wbBase, wbK: ed.wbK, adj: ed.adj, autoFix: ed.autoFix, rawImg: ed.rawImg, oldColours: ed.oldColours, sugg: ed.sugg };
  Object.assign(ed, { img: alt.img, mask: alt.mask, cut: alt.cut, hist: [], wbBase: null, wbK: null, adj: null, adjOpen: false, autoFix: null, rawImg: null, oldColours: null, mode: null, editingAlt: true, altKind: alt.kind });
  ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask);
  ed.status = ''; scrollTo(0, 0); renderEdit();
}
function endAltEdit(ed, quiet = false) {
  if (!ed.editingAlt || !ed.mainHold) return;
  const h = ed.mainHold;
  ed.alt = { img: ed.img, mask: ed.mask, cut: ML.renderCutout(ed.img, ed.mask), kind: ed.altKind }; ed.altRemoved = false;
  Object.assign(ed, { img: h.img, mask: h.mask, cut: h.cut, hist: h.hist, wbBase: h.wbBase, wbK: h.wbK, adj: h.adj, autoFix: h.autoFix, rawImg: h.rawImg, oldColours: h.oldColours, sugg: h.sugg, adjOpen: false, mode: null, editingAlt: false, mainHold: null });
  ed.item.colours = h.colours;
  if (!quiet) { ed.status = 'Second photo updated. Tap Save to keep it.'; renderEdit(); }
}

// White balance: make the tapped spot neutral, and correct the whole photo the same way.
function fixWhite(ed, hex) {
  snapshot(ed);
  const [r, g, b] = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
  const m = (r + g + b) / 3; if (m < 40) { toast('That spot is too dark; pick something white or light grey'); return; }
  // Make the spot neutral at its own brightness, then lift gently: a grey wall in shade isn't white, so no forcing it to white.
  const k = [m / Math.max(r, 1), m / Math.max(g, 1), m / Math.max(b, 1)];
  if (Math.max(...k) / Math.min(...k) > 2.2) { toast('That spot is too colourful to use; pick something white or grey'); return; }
    ed.wbBase ||= ed.img;
  const km = (k[0] + k[1] + k[2]) / 3, hi = ML.itemHighlight(ed.wbBase, ed.mask);
  // Brighten so the tapped spot reads as white, but stop once the piece's brightest parts reach near-white.
  const kn = k.map(v => v / km), lift = Math.max(1, Math.min(1.6, 240 / m, 245 / (Math.max(...kn) * hi)));
  ed.wbK = kn.map(v => v * lift); ed.adj = { b: 0, w: 0, t: 0, s: 0 }; ed.adjOpen = true;
  redoWB(ed); ed.mode = null; ed.status = 'Colour cast corrected. Use Brightness and Warmth below to match the piece, then Save.';
  renderEdit(); toast('Colour corrected', 1400); ed.autoFix = null;
}
function redoWB(ed, quick = false) {
  ed.wbBase ||= ed.img;
  const a = ed.adj ||= { b: 0, w: 0, t: 0, s: 0 }, k = ed.wbK || [1, 1, 1], f = 1 + a.b / 100;
  const g = [k[0] * f * (1 + a.w / 150), k[1] * f * (1 - a.t / 150), k[2] * f * (1 - a.w / 150)];
  ed.img = ML.applyAdjust(ed.wbBase, g, 1 + a.s / 100); ed.cut = ML.renderCutout(ed.img, ed.mask);
  if (!quick && !ed.item.colours?.some(c => c.picked)) ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask);
}
const ADJ = [['b', 'Brightness', 'Darker', 'Lighter', -40, 30], ['w', 'Warmth', 'Cooler', 'Warmer', -30, 30], ['t', 'Tint', 'Greener', 'Pinker', -30, 30], ['s', 'Colour strength', 'Muted', 'Vivid', -50, 50]];
function adjustHTML(ed) {
  if (!ed.img || !ed.adjOpen) return '';
  const a = ed.adj || {};
  return `<div class="card adjcard"><div class="row"><b class="grow">Adjust colour</b><button class="btn sm ghost" id="adjX">Done</button></div>
    <p class="small">Hold the item next to the screen in daylight and move these until they match.</p>
    ${ADJ.map(([k, n, lo, hi, mn, mx]) => `<div class="adjrow"><label for="adj_${k}">${n}</label><div class="adjs"><span class="small">${lo}</span><input type="range" id="adj_${k}" data-adj="${k}" min="${mn}" max="${mx}" step="2" value="${a[k] || 0}"><span class="small">${hi}</span></div></div>`).join('')}
    <div class="row" style="margin-top:6px"><button class="btn sm" id="adjReset">Reset sliders</button><button class="btn sm" id="wbUndo">Undo all colour changes</button></div></div>`;
}

async function saveItem(next) {
  const ed = S.ed, it = ed.item;
  if (ed.editingAlt) endAltEdit(ed, true);
  if (!it.category) { toast('Pick a type first'); return; }
  if (ed.isNew && !ed.dupOk) { const sim = similarOwned(it); if (sim.length) { const urls = await Promise.all(sim.slice(0, 3).map(s => imgURL(s.id + '_thumb')));
    sheet(`<h2>Already have one like this?</h2><p class="small">You own ${sim.length === 1 ? 'a piece' : sim.length + ' pieces'} of the same kind in nearly the same colour:</p><div class="row" style="gap:8px;margin:10px 0">${urls.map(u => `<img src="${u}" alt="" style="width:86px;height:110px;object-fit:contain;background:var(--tilebg);border-radius:12px">`).join('')}</div>
      <div class="row"><button class="btn" id="dupC">Don't add it</button><span class="grow"></span><button class="btn pri" id="dupS">Save anyway</button></div>`, (el, close) => {
      el.querySelector('#dupS').onclick = () => { close(); ed.dupOk = true; saveItem(next); };
      el.querySelector('#dupC').onclick = () => { close(); next && S.queue?.length ? nextInQueue() : history.back(); };
    }); return; } }
  if (ed.img) {
    const cut = ed.cut || ed.img;
    const tr = ML.trimmed(cut, ed.mask, 800), th = ML.trimmed(cut, ed.mask, 300);
    const mc = ML.canvas(ed.img.width, ed.img.height), mx = mc.getContext('2d'), md = mx.createImageData(mc.width, mc.height);
    for (let p = 0; p < ed.mask.length; p++) { const v = Math.round(ed.mask[p] * 255); md.data[p * 4] = md.data[p * 4 + 1] = md.data[p * 4 + 2] = v; md.data[p * 4 + 3] = 255; }
    mx.putImageData(md, 0, 0);
    const [bCut, bTh, bOrig, bMask] = await Promise.all([ML.toBlob(tr), ML.toBlob(th, 'image/webp', 0.8), ML.toBlob(ed.img, 'image/jpeg', 0.85), ML.toBlob(mc, 'image/png')]);
    await db.put('images', bCut, it.id + '_cut'); await db.put('images', bTh, it.id + '_thumb');
    await db.put('images', bOrig, it.id + '_orig'); await db.put('images', bMask, it.id + '_mask');
    ['cut', 'thumb'].forEach(s => dropURL(it.id + '_' + s));
    if (ed.alt) await saveAltPhoto(it, ed.alt);
    else if (ed.altRemoved && it.alt) { for (const s of ['alt_cut', 'alt_thumb', 'alt_orig', 'alt_mask']) { await db.del('images', it.id + '_' + s); dropURL(it.id + '_' + s); } delete it.alt; }
  }
  it.updated = Date.now(); S.model = null;
  await db.put('items', it);
  const i = S.items.findIndex(x => x.id === it.id); if (i >= 0) S.items[i] = it; else S.items.unshift(it);
  S.meta.lastTags = { warmth: it.warmth, dress: it.dress, seasons: it.seasons, occasions: it.occasions, fabric: it.fabric, pattern: it.pattern, fit: it.fit, extras: it.extras };
  saveMeta('lastTags');
  navigator.storage?.persist?.().catch(() => {});
  toast('Saved');
  if (ed.onSaved) { ed.onSaved(it); S.ed = null; history.back(); return; }
  if (ed.isNew && S.queue.length) return nextInQueue();
  if (ed.isNew && S.stack.length) S.stack[S.stack.length - 1] = 'closet';
  if (ed.isNew && next) { const f = await pick('#camIn'); if (f.length) { S.queue = f; S.qTotal = 1; nextInQueue(); } else history.back(); return; }
  history.back();
}

// ---------- Colour & me ----------
async function renderMe() {
  $('#title').textContent = 'Colour & me';
  const P = S.meta.palette, con = contrastLevel(S.meta.contrast), C = S.meta.contrast;
  const byRole = r => P.cards.filter(c => c.role === r);
  const cardHTML = c => `<div class="card"><div class="row"><b class="grow">${esc(c.name)}</b><span class="pill">${esc(Object.fromEntries(ROLES)[c.role])}</span></div>
    <div class="swgrid" style="margin-top:10px">${c.swatches.map((h, i) => `<button style="background:${esc(h)}" data-sw="${esc(c.id)}:${i}" aria-label="${esc(colourName(hexToLab(h)))}"></button>`).join('')}<button class="addsw" data-addsw="${esc(c.id)}" aria-label="Add swatch">+</button></div>
    <div class="chips" style="margin-top:10px">${ROLES.map(([k, n]) => `<button class="chip ${c.role === k ? 'on' : ''}" data-role="${esc(c.id)}:${k}">${n}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-ren="${esc(c.id)}">Rename</button><button class="btn sm ghost danger" data-delc="${esc(c.id)}">Remove group</button></div></div>`;
  view.innerHTML = `
    <div class="secthead"><h2>Your palette</h2><button class="btn sm" id="impPal">Read a palette file</button></div>
    <div class="tagrow"><label for="season">Season</label><input type="text" id="season" list="seasons12" value="${esc(S.meta.season || '')}" placeholder="e.g. Deep Autumn"><datalist id="seasons12">${SEASON12.map(s => `<option value="${s}">`).join('')}</datalist></div>
    ${P.cards.length ? '' : `<details class="tip"><summary>ⓘ How this works</summary><p class="small">Upload your palette image or PDF. The app finds each group of swatches and you tell it which is your main palette, neutrals, colours to use with caution and colours to avoid. You can add, fix or remove any swatch later.</p></details>`}
    ${['main', 'neutral', 'caution', 'avoid', 'skip'].flatMap(byRole).map(cardHTML).join('')}
    <div class="row"><button class="btn sm" id="newGroup">New empty group</button></div>
    ${P.cards.length ? `<label class="switch"><span>Score main palette and neutrals together<br><span class="small">Off: neutral-coloured items are compared only with your neutrals.</span></span><input type="checkbox" id="combine" ${P.combine !== false ? 'checked' : ''}></label>` : ''}

    <div class="secthead"><h2>Colour pairings</h2><button class="btn sm" id="addPair">Add</button></div>
    <div class="card">${(S.meta.pairs || []).length ? `<div class="row">${S.meta.pairs.map(([a, b], i) => `<button class="chip" data-rmpair="${i}"><i class="dot" style="background:${esc(a)}"></i><i class="dot" style="background:${esc(b)};margin-left:-4px"></i> ×</button>`).join('')}</div>` : '<details class="tip"><summary>ⓘ How this works</summary><p class="small">Add pairs from your palette that you know look good together (like the pairing ideas on your palette card). Outfits with them score higher.</p></details>'}
      <details class="tip"><summary>ⓘ How this works</summary><p class="small">Also built in: well-known pairs (navy + camel, rust + teal, olive + burgundy, plum + forest green…) and common clashes (two brights like red + pink, muddy brown + grey, navy + black). Denim counts as a neutral.</p></details></div>

    <div class="secthead"><h2>Contrast</h2><button class="btn sm" id="goCon">${C.skin ? 'Resample' : 'Sample from a photo'}</button></div>
    <div class="card">${C.skin ? `<div class="row">${[['skin', 'Skin'], ['hair', 'Hair'], ['eyes', 'Eyes']].map(([k, n]) => C[k] ? `<span class="row" style="gap:6px"><span class="sq sm" style="background:${esc(C[k])}"></span>${n}</span>` : '').join('')}</div>
      <p>Read from photo: <b>${con ? con.level : '–'}</b> <span class="small">(lightness gap ${con?.value ?? '–'})</span></p>` : '<p class="small">Tap your skin, hair and eyes on a photo of you to work out your contrast level.</p>'}
      <div class="chips">${[['', 'Use photo reading'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([k, n]) => `<button class="chip ${(C.override || '') === k ? 'on' : ''}" data-ov="${k}">${n}</button>`).join('')}</div>
      <details class="tip"><summary>ⓘ How this works</summary><p class="small">Contrast is the gap in lightness between your skin, hair and eyes. Photo lighting shifts it, so set it by hand if the reading looks off.</p></details></div>

    ${styleSettingsHTML()}

    <div class="secthead"><h2>What you rate highly</h2><button class="btn sm" id="anAll">Analyse all photos</button></div>
    <div class="card" id="insights"></div>

    <div class="secthead"><h2>Item types</h2><button class="btn sm" id="addType">Add</button></div>
    <div class="chips">${CATS.map(([k, n]) => `<button class="chip" data-ty="${esc(k)}">${esc(n)}${k.startsWith('c_') ? ` <span class="tag">like ${esc((CATNAME[ROLE[k]] || ROLE[k]).toLowerCase())}</span>` : ''}</button>`).join('')}</div>
    <p class="small">Tap one of your own types to rename or remove it. Built-in types stay.</p>

    <div class="secthead"><h2>Occasions</h2><button class="btn sm" id="addOcc">Add</button></div>
    <div class="chips">${S.meta.occasions.map((o, i) => `<button class="chip" data-occ="${i}">${esc(o)}</button>`).join('')}</div>
    <p class="small">Tap one to rename or remove it.</p>

    <h2>Backup</h2>
    <div class="card"><details class="tip"><summary>ⓘ How this works</summary><p class="small">Everything lives only on this phone. Save a backup file now and then (photos included), and keep it somewhere safe. Restoring replaces what's here.</p></details>
      ${inFrame ? `<p class="small" style="color:var(--mixed)">This test preview can't save files. Backup and restore work in the installed version.</p>` : ''}
      <div class="row"><button class="btn" id="bkSave">Save backup file</button><button class="btn" id="bkLoad">Restore from file</button></div>
      <p class="small" id="storeInfo"></p><p class="small">App version 74</p></div>
    <h2>Item colours</h2>
    <div class="card"><p class="small">Re-read the colours of every item with the newer colour reading and lighting correction. Colours you picked yourself with the dropper are kept.</p><button class="btn" id="rereadAll">Re-read all item colours</button><p class="small" id="rereadInfo"></p></div>

    <details class="card"><summary>What the on-device models can and can't do</summary>
      <p><b>Background removal</b> (U²-Net-p, 4.6 MB). Finds the main object in the photo. Works best on a hanger against a plain wall or door in even light. It can miss with white-on-white, sheer or lacy fabric, and it often keeps the hanger. Use Erase and Restore to fix it.</p>
      <p><b>Item-type guess</b> (MobileNetV2, 14 MB). A general image model that knows about 60 clothing and accessory classes, mapped to your ten types, plus a small shape hint. Good at dress vs pants vs shoes vs bag. Weaker at sweater vs top and jacket vs coat. It does not read cut, rise, neckline or sleeve length, so those are taps.</p>
      <p><b>Colours</b> are math, not a model: the cutout's pixels are grouped in CIELAB, and colours closer than ΔE 8 are merged. Accurate to the photo, so the light you shoot in matters.</p>
      <p><b>Palette reading</b> is also math: it finds flat, evenly spaced blocks of colour and groups the ones that sit together in a grid. It checks empty-looking slots in each row so a swatch close to the background colour isn't missed.</p>
      <p><b>Scores</b>: for each item colour, the distance (ΔE 2000) to your closest swatch, plus how its lightness, brightness and warmth sit against your palette's range. A colour near your avoid list is capped at 35; near caution, at 60.</p>
      <p class="small">Everything runs on this phone. Nothing is uploaded.</p></details>`;
  // bindings
  $('#impPal').onclick = importPalette;
  bindStyleSettings();
  $('#season').onchange = e => { S.meta.season = e.target.value.trim(); saveMeta('season'); };
  $('#combine') && ($('#combine').onchange = e => { P.combine = e.target.checked; saveMeta('palette'); });
  $('#newGroup').onclick = () => { P.cards.push({ id: uid(), name: 'New group', role: 'main', swatches: [] }); saveMeta('palette'); render(); };
  view.querySelectorAll('[data-role]').forEach(b => b.onclick = () => { const [id, r] = b.dataset.role.split(':'); P.cards.find(c => c.id === id).role = r; saveMeta('palette'); render(); });
  view.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => { const [id, i] = b.dataset.sw.split(':'); editSwatch(id, +i); });
  view.querySelectorAll('[data-addsw]').forEach(b => b.onclick = () => editSwatch(b.dataset.addsw, -1));
  view.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => renameSheet('Rename group', P.cards.find(c => c.id === b.dataset.ren).name, v => { P.cards.find(c => c.id === b.dataset.ren).name = v; saveMeta('palette'); render(); }));
  view.querySelectorAll('[data-delc]').forEach(b => b.onclick = async () => { if (await ask('Remove this group?', 'Its swatches will be removed from your palette.', 'Remove', 'Keep', true)) { P.cards = P.cards.filter(c => c.id !== b.dataset.delc); saveMeta('palette'); render(); } });
  $('#goCon').onclick = () => go('contrast');
  view.querySelectorAll('[data-rmpair]').forEach(b => b.onclick = async () => { S.meta.pairs.splice(+b.dataset.rmpair, 1); await saveMeta('pairs'); render(); });
  $('#addPair').onclick = () => {
    const all = [...new Set(S.meta.palette.cards.filter(c => c.role === 'main' || c.role === 'neutral').flatMap(c => c.swatches))];
    if (!all.length) { toast('Set up your palette first'); return; }
    const pickd = [];
    sheet(`<h2>Add a pairing</h2><p class="small">Tap two colours that go together.</p><div class="swgrid" style="margin-top:10px">${all.map(h => `<button style="background:${h}" data-ph="${h}" aria-label="${esc(colourName(hexToLab(h)))}"></button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><span class="small grow" id="pairSel">0 of 2 picked</span><button class="btn" id="pairC">Cancel</button><button class="btn pri" id="pairS" disabled>Save</button></div>`, (el, close) => {
      el.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => { const h = b.dataset.ph; const i = pickd.indexOf(h); if (i >= 0) pickd.splice(i, 1); else if (pickd.length < 2) pickd.push(h); el.querySelectorAll('[data-ph]').forEach(x => x.style.outline = pickd.includes(x.dataset.ph) ? '3px solid var(--acc)' : ''); el.querySelector('#pairSel').textContent = pickd.length ? pickd.map(h => colourName(hexToLab(h))).join(' + ') : '0 of 2 picked'; el.querySelector('#pairS').disabled = pickd.length !== 2; });
      el.querySelector('#pairC').onclick = close;
      el.querySelector('#pairS').onclick = async () => { S.meta.pairs = [...(S.meta.pairs || []), [...pickd]]; await saveMeta('pairs'); close(); render(); };
    });
  };
  view.querySelectorAll('[data-ov]').forEach(b => b.onclick = () => { S.meta.contrast.override = b.dataset.ov || null; saveMeta('contrast'); render(); });
  $('#addType').onclick = () => newTypeSheet(() => render());
  view.querySelectorAll('[data-ty]').forEach(b => b.onclick = () => { const k = b.dataset.ty; if (!k.startsWith('c_')) { toast('Built-in types can\'t be changed'); return; } const c = S.meta.cats.find(x => x.key === k);
    typeSheet(() => { S.model = null; render(); }, c); });
  $('#addOcc').onclick = () => renameSheet('New occasion', '', v => { S.meta.occasions.push(v); saveMeta('occasions'); render(); });
  view.querySelectorAll('[data-occ]').forEach(b => b.onclick = () => { const i = +b.dataset.occ; renameSheet('Rename occasion', S.meta.occasions[i], v => { const old = S.meta.occasions[i]; S.meta.occasions[i] = v; saveMeta('occasions'); renameOccInItems(old, v); render(); }, () => { S.meta.occasions.splice(i, 1); saveMeta('occasions'); render(); }); });
  { const m = model(), ins = LR.insights(m), hi = ins.filter(i => i.diff > 0), lo = ins.filter(i => i.diff < 0).reverse();
    $('#insights').innerHTML = m.n < LR.MIN_EXAMPLES ? `<p class="small">Rate ${LR.MIN_EXAMPLES - m.n} more photo${LR.MIN_EXAMPLES - m.n === 1 ? '' : 's'} or outfit${LR.MIN_EXAMPLES - m.n === 1 ? '' : 's'} and patterns start showing here. ${m.n} so far.</p>`
      : `<p class="small">From ${m.n} ratings, average ${(m.mean * 2).toFixed(1)} out of 10. Only patterns seen at least 3 times show up.</p>
        ${hi.length ? `<h3>You rate higher</h3>${hi.map(i => `<p>${esc(i.text)} <b class="great">+${i.diff}</b> <span class="small">(${i.n})</span></p>`).join('')}` : ''}
        ${lo.length ? `<h3>You rate lower</h3>${lo.map(i => `<p>${esc(i.text)} <b class="off">${i.diff}</b> <span class="small">(${i.n})</span></p>`).join('')}` : ''}
        ${!ins.length ? '<p class="small">No clear patterns yet.</p>' : ''}`; }
  $('#anAll').onclick = async () => {
    const todo = S.outfits.flatMap(o => (o.photos || []).map(p => ({ o, p })));
    if (!todo.length) { toast('No outfit photos yet'); return; }
    let i = 0; for (const { o, p } of todo) { toast(`Analysing photo ${++i} of ${todo.length}…`, 1500); try { await analysePhoto(p); } catch (e) { p.analysis = { error: e.message }; } await db.put('outfits', o); }
    S.model = null; toast('Done'); render();
  };
  $('#bkSave').onclick = saveBackup;
  $('#rereadAll').onclick = async () => {
    const info = $('#rereadInfo'), list = S.items.filter(i => roleOf(i.category) !== 'hair'); let n = 0, done = 0;
    for (const it of list) {
      done++; if (done % 3 === 0) info.textContent = `Reading ${done} of ${list.length}…`;
      if (it.colours?.some(c => c.picked)) continue;
      const bo = await db.get('images', it.id + '_orig'), bm = await db.get('images', it.id + '_mask'); if (!bo) continue;
      const img = await ML.loadImage(bo, 800), W = img.width, H = img.height; let mask = new Float32Array(W * H).fill(1);
      if (bm) { const mi = await ML.loadImage(bm, 800), mc = ML.canvas(W, H), mx = mc.getContext('2d', { willReadFrequently: true }); mx.drawImage(mi, 0, 0, W, H); const md = mx.getImageData(0, 0, W, H).data; for (let p = 0; p < W * H; p++) mask[p] = md[p * 4] / 255; }
      const g = ML.autoGains(img, mask), src = g ? ML.applyGains(img, g) : img;
      const cs = ML.coloursFromCutout(src, mask); if (!cs.length) continue;
      it.colours = cs; it.updated = Date.now(); await db.put('items', it); n++;
    }
    S.model = null; info.textContent = `Done: ${n} item${n === 1 ? '' : 's'} updated.`; toast('Colours re-read');
  };
  $('#bkLoad').onclick = loadBackup;
  storageInfo();
}
async function renameOccInItems(a, b) { for (const it of S.items) if (it.occasions?.includes(a)) { it.occasions = it.occasions.map(o => o === a ? b : o); await db.put('items', it); } }
function renameSheet(title, val, onSave, onDelete) {
  sheet(`<h2>${esc(title)}</h2><input type="text" id="rnv" value="${esc(val)}"><div class="row" style="margin-top:14px">${onDelete ? '<button class="btn danger" id="rnd">Remove</button>' : ''}<span class="grow"></span><button class="btn" id="rnc">Cancel</button><button class="btn pri" id="rns">Save</button></div>`, (el, close) => {
    const inp = el.querySelector('#rnv'); inp.focus();
    el.querySelector('#rnc').onclick = close;
    el.querySelector('#rns').onclick = () => { const v = inp.value.trim(); if (v) { close(); onSave(v); } };
    el.querySelector('#rnd') && (el.querySelector('#rnd').onclick = () => { close(); onDelete(); });
  });
}
async function storageInfo() {
  try { const e = await navigator.storage.estimate(), p = await navigator.storage.persisted?.(); $('#storeInfo').textContent = `${S.items.length} items · about ${Math.round(e.usage / 1e6)} MB used${p ? ' · storage is protected from automatic clearing' : ''}`; } catch { }
}

async function editSwatch(cardId, idx) {
  const P = S.meta.palette, card = P.cards.find(c => c.id === cardId);
  let hex = idx >= 0 ? card.swatches[idx] : '#808080';
  const src = card.src ? await db.get('images', card.src) : null;
  sheet(`<h2>${idx >= 0 ? 'Edit swatch' : 'Add a swatch'}</h2>
    <div class="row"><span class="sq" id="swPrev" style="width:64px;height:64px;background:${hex}"></span><div class="grow"><div id="swName">${esc(colourName(hexToLab(hex)))}</div><input type="text" id="swHex" value="${hex}" style="margin-top:6px"></div></div>
    <div class="row" style="margin-top:10px"><label class="btn sm">Colour wheel <input type="color" id="swCol" value="${hex}" style="width:30px;height:24px;border:0;padding:0;background:none"></label>
      <button class="btn sm" id="swPhoto">Pick from a photo</button></div>
    ${src ? `<p class="small" style="margin-top:10px">Or hold and drag on the palette file, and lift your finger on the colour you want:</p><div class="imgwrap"><canvas id="swSrc"></canvas></div>` : ''}
    <div class="tagrow"><label>Group</label><div class="chips">${P.cards.map(c => `<button class="chip ${c.id === cardId ? 'on' : ''}" data-mv="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div></div>
    <div class="row" style="margin-top:14px">${idx >= 0 ? '<button class="btn danger" id="swDel">Delete</button>' : ''}<span class="grow"></span><button class="btn" id="swCancel">Cancel</button><button class="btn pri" id="swSave">Save</button></div>`, async (el, close) => {
    let target = cardId;
    const set = h => { if (!/^#[0-9a-f]{6}$/i.test(h)) return; hex = h.toLowerCase(); el.querySelector('#swPrev').style.background = hex; el.querySelector('#swHex').value = hex; el.querySelector('#swCol').value = hex; el.querySelector('#swName').textContent = colourName(hexToLab(hex)); };
    el.querySelector('#swHex').onchange = e => set(e.target.value.trim().startsWith('#') ? e.target.value.trim() : '#' + e.target.value.trim());
    el.querySelector('#swCol').oninput = e => set(e.target.value);
    const tapPick = (cvs, img) => dropper(cvs, () => img, h => set(h), { pxRadius: 2 });
    if (src) { const im = await ML.loadImage(src, 1400), cv = el.querySelector('#swSrc'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').drawImage(im, 0, 0); tapPick(cv, im); }
    el.querySelector('#swPhoto').onclick = async () => { const [f] = await pick('#photoIn'); if (!f) return; const im = await ML.loadImage(f, 1400); let cv = el.querySelector('#swSrc'); if (!cv) { el.querySelector('.row').insertAdjacentHTML('afterend', '<p class="small" style="margin-top:10px">Hold and drag on the photo, and lift your finger on the colour you want:</p><div class="imgwrap"><canvas id="swSrc"></canvas></div>'); cv = el.querySelector('#swSrc'); } const c2 = cv.cloneNode(); cv.replaceWith(c2); c2.width = im.width; c2.height = im.height; c2.getContext('2d').drawImage(im, 0, 0); tapPick(c2, im); };
    el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { target = b.dataset.mv; el.querySelectorAll('[data-mv]').forEach(x => x.classList.toggle('on', x === b)); });
    el.querySelector('#swCancel').onclick = close;
    el.querySelector('#swDel') && (el.querySelector('#swDel').onclick = () => { card.swatches.splice(idx, 1); saveMeta('palette'); close(); render(); });
    el.querySelector('#swSave').onclick = () => {
      if (idx >= 0) card.swatches.splice(idx, 1);
      const t = P.cards.find(c => c.id === target);
      if (idx >= 0 && target === cardId) t.swatches.splice(idx, 0, hex); else t.swatches.push(hex);
      saveMeta('palette'); close(); render();
    };
  });
}

// Palette import → review screen
async function importPalette() {
  const [f] = await pick('#palIn'); if (!f) return;
  toast('Reading swatches…', 1500);
  let pages;
  try { pages = (f.type === 'application/pdf' ? await ML.pdfPages(f) : [await ML.loadImage(f, 2200)]).map(ML.trimBorders); }
  catch (e) { toast('Could not open that file: ' + e.message, 4000); return; }
  const found = pages.map(p => ({ img: p, groups: ML.extractSwatches(p) }));
  const all = found.flatMap((pg, pi) => pg.groups.map(g => ({ page: pi, g, swatches: g.swatches.map(s => labToHex(s.lab)) })));
  // First guesses: biggest group = main palette, next = neutrals, the rest wait for you.
  const order = [...all].sort((a, b) => b.swatches.length - a.swatches.length);
  all.forEach(a => a.role = 'skip');
  // Neutrals: the group with the least colour in it. Best colours: the biggest colourful groups.
  const chromaOf = g => g.g.swatches.reduce((s, w) => s + Math.hypot(w.lab[1], w.lab[2]), 0) / g.g.swatches.length;
  const neu = [...all].filter(g => g.swatches.length >= 3 && chromaOf(g) < 22).sort((a, b) => chromaOf(a) - chromaOf(b))[0];
  if (neu) neu.role = 'neutral';
  order.filter(g => g !== neu && g.swatches.length >= 6).slice(0, 2).forEach(g => g.role = 'main');
  if (!order.some(g => g.role === 'main') && order[0] && order[0] !== neu) order[0].role = 'main';
  S.review = { file: f, pages: found, groups: all, srcBlob: await ML.toBlob(pages[0], 'image/jpeg', 0.92) };
  go('palette-review');
}
const GCOL = ['#e0503a', '#2f7de1', '#2aa36b', '#c58a00', '#9b51e0', '#d1477f', '#1d9fb0', '#777'];
async function renderReview() {
  const R = S.review; if (!R) return setTab('me');
  $('#title').textContent = 'Check your palette';
  view.innerHTML = `<p class="small">Found ${R.groups.length} group${R.groups.length === 1 ? '' : 's'} of swatches. Tell the app what each group is; groups you don't need can stay as Other. A swatch the same colour as the card behind it (like cream on cream) can be missed: add it after saving with + and the dropper.</p>
    ${R.pages.map((pg, pi) => `<div class="imgwrap" style="margin:10px 0" data-page="${pi}"><canvas></canvas>${R.groups.filter(g => g.page === pi).map((g, gi) => g.g.swatches.map(s => `<span class="groupbox" style="border-color:${GCOL[R.groups.indexOf(g) % GCOL.length]};left:${s.box[0] * 100}%;top:${s.box[1] * 100}%;width:${s.box[2] * 100}%;height:${s.box[3] * 100}%"></span>`).join('')).join('')}</div>`).join('')}
    ${R.groups.map((g, i) => `<div class="card" style="border-left:5px solid ${GCOL[i % GCOL.length]}"><div class="row"><b class="grow">Group ${i + 1}</b><span class="small">${g.swatches.length} swatches</span></div>
      <div class="swgrid" style="margin:8px 0">${g.swatches.map((h, j) => `<button style="background:${h}" data-rx="${i}:${j}" aria-label="Remove ${esc(colourName(hexToLab(h)))}"></button>`).join('')}</div>
      <div class="chips">${ROLES.map(([k, n]) => `<button class="chip ${g.role === k ? 'on' : ''}" data-gr="${i}:${k}">${n}</button>`).join('')}</div></div>`).join('')}
    ${!R.groups.length ? `<p>No swatch grid was found. You can still add swatches by hand: save, then tap + in a group.</p>` : ''}
    <p class="small">Tap a swatch here to drop it if it read wrong.</p>
    <div class="foot"><button class="btn" id="rvCancel">Cancel</button><button class="btn pri" id="rvSave">Save palette</button></div>`;
  view.querySelectorAll('[data-page]').forEach(w => { const pg = R.pages[+w.dataset.page].img, cv = w.querySelector('canvas'); cv.width = pg.width; cv.height = pg.height; cv.getContext('2d').drawImage(pg, 0, 0); });
  view.querySelectorAll('[data-gr]').forEach(b => b.onclick = () => { const [i, r] = b.dataset.gr.split(':'); R.groups[+i].role = r; const y = scrollY; renderReview(); scrollTo(0, y); });
  view.querySelectorAll('[data-rx]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.rx.split(':').map(Number); R.groups[i].swatches.splice(j, 1); R.groups[i].g.swatches.splice(j, 1); const y = scrollY; renderReview(); scrollTo(0, y); });
  $('#rvCancel').onclick = () => { S.review = null; history.back(); };
  $('#rvSave').onclick = async () => {
    const P = S.meta.palette;
    const replace = P.cards.length ? await ask('Replace your current palette?', 'Replace swaps in these groups. Add keeps your current groups too.', 'Replace', 'Add to it') : true;
    if (replace) P.cards = [];
    const srcKey = 'pal_' + uid(); await db.put('images', R.srcBlob, srcKey);
    const names = { main: 'Best colours', neutral: 'Neutrals', caution: 'Use with caution', avoid: 'Avoid', skip: 'Other swatches' };
    R.groups.filter(g => g.swatches.length).forEach(g => P.cards.push({ id: uid(), name: names[g.role], role: g.role, swatches: g.swatches, src: srcKey }));
    await saveMeta('palette');
    S.meta.contrast.src = srcKey; await saveMeta('contrast');
    S.review = null; toast('Palette saved'); history.back();
  };
}

// Contrast sampler
async function renderContrast() {
  $('#title').textContent = 'Contrast';
  const C = S.meta.contrast;
  S.cmode ||= 'skin';
  const srcKey = C.photo || C.src;
  view.innerHTML = `<details class="tip"><summary>ⓘ How this works</summary><p class="small">Pick Skin, Hair or Eyes, then hold and drag on the photo. A magnifier shows the exact spot; lift your finger to take the colour. Choose an even, daylight photo without heavy filters. For skin, tap the cheek or forehead away from shine.</p></details>
    <div class="row" style="margin:8px 0"><button class="btn sm" id="cPhoto">Choose a photo of me</button>${C.src && C.photo ? '<button class="btn sm" id="cUsePal">Use palette file photo</button>' : ''}</div>
    <div class="chips" style="margin:8px 0">${[['skin', 'Skin'], ['hair', 'Hair'], ['eyes', 'Eyes']].map(([k, n]) => `<button class="chip ${S.cmode === k ? 'on' : ''}" data-cm="${k}">${C[k] ? `<i class="dot" style="background:${esc(C[k])}"></i> ` : ''}${n}</button>`).join('')}</div>
    <div class="imgwrap" id="cWrap">${srcKey ? `<canvas id="cCv"></canvas>` : '<p class="empty">Choose a photo to start.</p>'}</div>
    <div class="card" id="cRes"></div>
    <div class="foot"><button class="btn pri" id="cDone">Done</button></div>`;
  const showRes = () => { const r = contrastLevel(C); $('#cRes').innerHTML = r ? `<b>Contrast: ${r.level}</b> <span class="small">(lightness gap ${r.value})</span><p class="small">Under 25 reads as low, 25–45 medium, over 45 high.</p>` : '<span class="small">Sample skin and hair to see your level. Eyes are optional.</span>'; };
  showRes();
  view.querySelectorAll('[data-cm]').forEach(b => b.onclick = () => { S.cmode = b.dataset.cm; view.querySelectorAll('[data-cm]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#cPhoto').onclick = async () => { const [f] = await pickPhoto(); if (!f) return; const k = 'me_' + uid(); await db.put('images', f, k); C.photo = k; await saveMeta('contrast'); renderContrast(); };
  $('#cUsePal') && ($('#cUsePal').onclick = async () => { C.photo = null; await saveMeta('contrast'); renderContrast(); });
  $('#cDone').onclick = () => history.back();
  if (srcKey) {
    const b = await db.get('images', srcKey); if (!b) return;
    const im = ML.trimBorders(await ML.loadImage(b, 2000)), cv = $('#cCv'); cv.width = im.width; cv.height = im.height;
    const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
    const marks = () => { x.drawImage(im, 0, 0); for (const k of ['skin', 'hair', 'eyes']) { const p = C[k + 'At']; if (p && C.atSrc === srcKey) { x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(p[0] * im.width, p[1] * im.height, Math.max(6, im.width * 0.012), 0, 7); x.stroke(); } } };
    marks();
    dropper(cv, () => im, (hex, fx, fy) => {
      C[S.cmode] = hex; C[S.cmode + 'At'] = [fx, fy]; C.atSrc = srcKey; saveMeta('contrast');
      marks(); showRes();
      view.querySelectorAll('[data-cm]').forEach(bt => { if (bt.dataset.cm === S.cmode) bt.innerHTML = `<i class="dot" style="background:${C[S.cmode]}"></i> ${bt.textContent.trim()}`; });
      const nxt = { skin: 'hair', hair: 'eyes', eyes: 'eyes' }[S.cmode]; if (nxt !== S.cmode) { S.cmode = nxt; view.querySelectorAll('[data-cm]').forEach(bt => bt.classList.toggle('on', bt.dataset.cm === nxt)); }
    }, { pxRadius: 2 });
  }
}

// Backup
async function saveBackup() {
  toast('Preparing backup…', 1500);
  const blob = await exportAll(), d = new Date();
  const name = `wardrobe-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  const stamp = () => { S.meta.lastBackup = Date.now(); saveMeta('lastBackup'); };
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); stamp(); if (S.tab === 'closet') render(); return; } } catch (e) { if (e.name === 'AbortError') return; }
  stamp();
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  toast(`Saved ${name} (${Math.round(blob.size / 1e5) / 10} MB)`, 4000);
}
async function loadBackup() {
  const [f] = await pick('#bkIn'); if (!f) return;
  if (!(await ask('Restore this backup?', 'Everything currently in the app will be replaced with the backup.', 'Restore', 'Cancel', true))) return;
  try { const n = await importAll(f, p => { }); S.urls.forEach(u => URL.revokeObjectURL(u)); S.urls.clear(); await loadAll(); toast(`Restored ${n} items`); render(); }
  catch (e) { toast('Restore failed: ' + e.message, 5000); }
}

// ---------- Start ----------
// ---------- Pull down to refresh ----------
// Swipe down from the top of any page to reload it. On Today it also brings a new set of outfits.
(() => {
  let y0 = null, dy = 0, busy = false; const ind = document.createElement('div'); ind.id = 'ptr'; ind.textContent = '↻'; document.body.append(ind);
  const set = d => { ind.style.transform = `translate(-50%, ${Math.min(d, 90) - 50}px) rotate(${d * 3}deg)`; ind.style.opacity = Math.min(1, d / 70); ind.classList.toggle('ready', d >= 70); };
  addEventListener('touchstart', e => { if (busy || scrollY > 0 || document.querySelector('.sheet, .scrim') || e.target.closest('canvas, .slot, .chips.scroll, input, textarea, select')) { y0 = null; return; } y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
  addEventListener('touchmove', e => { if (y0 == null) return; dy = e.touches[0].clientY - y0; if (dy < 0 || scrollY > 0) { y0 = null; set(0); return; } set(dy * 0.6); }, { passive: true });
  addEventListener('touchend', async () => { if (y0 == null) return; y0 = null; const go = dy * 0.6 >= 70; dy = 0;
    if (!go) { set(0); return; }
    busy = true; ind.classList.add('spin');
    try {
      if (S.tab === 'outfits' && (S.otab || 'today') === 'today') { (S.fresh || []).forEach(f => S.seen?.set.add(OF.sig(f.base))); if (S.seen) S.seen.savedOff = (S.seen.savedOff || 0) + 4; }
      if (!['edit', 'fromphoto', 'pick', 'photo', 'palette-review'].includes(S.tab)) await loadAll();
      navigator.serviceWorker?.getRegistration?.().then(r => r?.update()).catch(() => {});
      await render();
    } finally { busy = false; ind.classList.remove('spin'); set(0); }
  });
})();

// ---------- Reading tags from photos: suggestions you confirm ----------
const TAGNAME = { length: 'Length', sleeve: 'Sleeves', fit: 'Fit', neckline: 'Neckline', depth: 'Neckline depth' };
const FITGROUP = ['Fitted', 'Relaxed', 'Oversized', 'Flowy', 'Wide / flared', 'Slim'];
const PIECE_OF = r => ['top', 'sweater', 'cardigan', 'jacket', 'coat'].includes(r) ? 'upper' : ['pants', 'skirt'].includes(r) ? 'lower' : r === 'dress' ? 'dress' : null;
async function readingFor(ed) {
  const role = roleOf(ed.item.category); if (!role || !PIECE_OF(role)) return null;
  if (ed.region?.lm) { const g = ed.region, r = readPiece(g.W, g.H, g.lm, g.mask, role); if (r) return { ...r, src: 'the outfit photo' }; }
  const wornImg = (ed.item.mainKind || 'hanger') === 'worn' ? ed.img : ed.alt?.kind === 'worn' ? ed.alt.img : null;
  if (wornImg) {
    try {
      const pose = await ML.detectPose(wornImg), f = findPieces(wornImg, pose, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair });
      const want = PIECE_OF(role), pc = f.pieces?.find(p => p.role === want) || f.pieces?.find(p => p.role === 'dress' && want !== 'shoes');
      if (pc) { const r = readPiece(wornImg.width, wornImg.height, pose.lm, pc.mask, role); if (r && Object.keys(r.tags).length) return { ...r, src: 'your on-me photo' }; }
    } catch (e) { console.warn(e); }
  }
  if ((ed.item.mainKind || 'hanger') === 'hanger' && ed.mask && ed.img) { const r = readHanger(ed.mask, ed.img.width, ed.img.height, role); if (r) return { ...r, src: 'its outline' }; }
  return null;
}
// What a reading would set, per tag, for this item's type.
function readingTags(it, r) {
  const role = roleOf(it.category), t = r?.tags || {}, out = {};
  if (t.length && (LEN[role] || []).includes(t.length)) out.length = t.length;
  if (t.sleeve && ['top', 'sweater', 'cardigan', 'dress', 'jacket', 'coat'].includes(role)) out.sleeve = t.sleeve;
  if (t.neckline && ['top', 'sweater', 'dress'].includes(role)) out.neckline = t.neckline;
  if (t.depth && ['top', 'sweater', 'dress'].includes(role)) out.depth = t.depth;
  const fv = t.fit || (t.flowy ? 'Flowy' : null); if (fv && fitOpts(role).includes(fv)) out.fit = fv;
  return out;
}
const tagIsEmpty = (it, k) => k === 'fit' ? !(it.fit || []).some(f => FITGROUP.includes(f)) : !it[k];
function setTag(it, k, v) { if (k === 'fit') it.fit = [...(it.fit || []).filter(f => !FITGROUP.includes(f)), v]; else it[k] = v; }
// Fill only empty tags; earlier suggestions you haven't touched are replaced.
function applyReading(ed, r) {
  const it = ed.item;
  for (const [k, v] of Object.entries(ed.sugg || {})) { if (k === 'fit') it.fit = (it.fit || []).filter(f => f !== v); else if (it[k] === v) it[k] = null; }
  const s = {};
  for (const [k, v] of Object.entries(readingTags(it, r))) if (tagIsEmpty(it, k)) { setTag(it, k, v); s[k] = v; }
  ed.sugg = s; ed.suggSrc = r?.src;
  return s;
}
async function autoRead(ed) {
  if (!ed?.item?.category || ed.noAutoRead) return;
  const r = await readingFor(ed); if (S.ed !== ed) return;
  const s = applyReading(ed, r);
  if (Object.keys(s).length && S.tab === 'edit') { const y = scrollY; renderEdit(true); scrollTo(0, y); }
}
async function readTagsSheet(ed) {
  toast('Reading the photo…', 1500);
  const r = await readingFor(ed), rows = Object.entries(readingTags(ed.item, r));
  if (!rows.length) { toast('Nothing clear to read from this photo. An on-me photo, full length, reads best.', 4000); return; }
  const cur = k => k === 'fit' ? (ed.item.fit || []).filter(f => FITGROUP.includes(f)).join(', ') : ed.item[k];
  sheet(`<h2>Read from ${esc(r.src)}</h2><p class="small">Tick what you want to use.</p>
    ${rows.map(([k, v]) => `<label class="switch"><span><b>${TAGNAME[k]}: ${esc(v)}</b>${cur(k) ? `<br><span class="small">now: ${esc(cur(k))}</span>` : ''}</span><input type="checkbox" data-rt="${k}" ${!cur(k) || cur(k) === v ? 'checked' : ''}></label>`).join('')}
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="rtC">Cancel</button><button class="btn pri" id="rtA">Use these</button></div>`, (el, close) => {
    el.querySelector('#rtC').onclick = close;
    el.querySelector('#rtA').onclick = () => {
      const s = { ...(ed.sugg || {}) };
      el.querySelectorAll('[data-rt]').forEach(c => { if (c.checked) { const v = rows.find(([k]) => k === c.dataset.rt)[1]; setTag(ed.item, c.dataset.rt, v); s[c.dataset.rt] = v; } });
      ed.sugg = s; ed.suggSrc = r.src; close(); const y = scrollY; renderEdit(true); scrollTo(0, y);
    };
  });
}

// ---------- Outfit check: style rules, palette and the photo's lines together ----------
function outfitCheckHTML(pieces, a) {
  pieces = pieces.filter(Boolean);
  if (!pieces.length) return `<div class="card"><b>Why this score</b><p class="small">Pick or add the pieces above to get a score.</p></div>`;
  const ctx = { ...ctxFor(todayCtx()), occ: OF.ANY, t: null };
  const r = OF.scoreOutfit(pieces, ctx), st = OF.styleRules(pieces, ctx.season, ctx.body, ctx.rules);
  const bad = new Set(st.minus), good = st.notes.filter(n => !bad.has(n));
  const palNote = r.reasons.find(x => /palette|near your face/.test(x));
  const palBad = palNote && /off your palette|scores low/.test(palNote);
  const plus = [...(palNote && !palBad ? [palNote] : []), ...good], minus = [...(palBad ? [palNote] : []), ...st.minus];
  const photo = a && !a.error ? [...(a.lines || []).map(l => l.label), ...(a.notes || [])] : [];
  const li = l => l.map(n => `<li>${esc(n[0].toUpperCase() + n.slice(1))}</li>`).join('');
  return `<div class="card ocheck"><b>Why this score</b> <span class="small">· ${r.score}</span>
    ${plus.length ? `<p class="ochd">What works</p><ul>${li(plus)}</ul>` : ''}
    ${minus.length ? `<p class="ochd">To think about</p><ul>${li(minus)}</ul>` : ''}
    ${!plus.length && !minus.length ? '<p class="small">No style notes yet. Tag length, rise and fit on the pieces for more.</p>' : ''}
    ${photo.length ? `<p class="ochd">From the photo</p><ul class="small">${li(photo)}</ul>` : ''}
    <p class="small">Uses your style rules on Colour & me${S.meta.body ? ' and your shape' : ''}. Tagged length, rise and fit on each piece make it sharper.</p></div>`;
}

// ---------- Style rules and shape settings (Colour & me) ----------
const BODYQ = [
  ['legTorso', 'Legs and torso', [['longLegs', 'Longer legs'], ['balanced', 'Balanced'], ['longTorso', 'Longer torso']]],
  ['shoulderHip', 'Shoulders and hips', [['shoulders', 'Shoulders wider'], ['balanced', 'About even'], ['hips', 'Hips wider']]],
  ['waist', 'Waist', [['defined', 'Defined'], ['some', 'Some'], ['straight', 'Straight']]],
  ['height', 'Height', [['petite', 'Petite (under 160 cm / 5\'3")'], ['average', 'Average'], ['tall', 'Tall (over 175 cm / 5\'9")']]],
  ['fitPref', 'Fit you like', [['fitted', 'Closer'], ['mix', 'One close, one loose'], ['relaxed', 'Relaxed']]],
];
const BODYM = [['highlight', 'Like to show', [['waist', 'Waist'], ['legs', 'Legs'], ['shoulders', 'Shoulders'], ['neck', 'Neck and collarbones']]],
  ['lowkey', 'Rather keep low-key', [['midsection', 'Midsection'], ['hips', 'Hips'], ['arms', 'Upper arms'], ['bust', 'Bust']]]];
function styleSettingsHTML() {
  const SR = S.meta.styleRules || {}, B = S.meta.body || {}, ms = B.meas || {};
  const lvl = k => SR[k] || OF.RULE_DEFAULTS[k] || 'on';
  return `<div class="secthead"><h2>Style rules</h2></div>
    <details class="card fold" id="srF" ${S.rulesOpen ? 'open' : ''}><summary><b>${OF.STYLE_RULES.length} rules</b> <span class="small">· ${OF.STYLE_RULES.filter(([k]) => lvl(k) === 'soft').length} sometimes, ${OF.STYLE_RULES.filter(([k]) => lvl(k) === 'off').length} off</span> <span class="ctxchg">Change ▾</span></summary>${OF.STYLE_RULES.map(([k, n, d]) => `<div class="srule"><b>${esc(n)}</b><p class="small">${esc(d)}</p><div class="chips">${[['on', 'Always'], ['soft', 'Sometimes'], ['off', 'Off']].map(([v, l]) => `<button class="chip ${lvl(k) === v ? 'on' : ''}" data-sr="${k}:${v}">${l}</button>`).join('')}</div></div>`).join('')}
      <details class="tip"><summary>ⓘ How this works</summary><p class="small">Each rule nudges the Styling score of every outfit and adds a note saying why. Always counts fully, Sometimes counts half, Off is ignored. They read the length, rise, fit, neckline and shoe weight tags on your pieces.</p></details></details>
    <div class="secthead"><h2>Your shape <span class="small">· optional</span></h2></div>
    <details class="card fold" id="bdF" ${S.bodyOpen ? 'open' : ''}><summary><b>${Object.keys(B).filter(k => !['meas', 'legSrc'].includes(k) && (Array.isArray(B[k]) ? B[k].length : B[k])).length ? 'Set' : 'Not set'}</b> <span class="small">· proportions, what you like to show</span> <span class="ctxchg">Change ▾</span></summary>${BODYQ.map(([k, n, opts]) => `<div class="tagrow"><label>${n}</label><div class="chips">${opts.map(([v, l]) => `<button class="chip ${B[k] === v ? 'on' : ''}" data-bq="${k}:${v}">${esc(l)}</button>`).join('')}</div></div>`).join('')}
      ${BODYM.map(([k, n, opts]) => `<div class="tagrow"><label>${n} <span class="small">· pick any</span></label><div class="chips">${opts.map(([v, l]) => `<button class="chip ${(B[k] || []).includes(v) ? 'on' : ''}" data-bm="${k}:${v}">${esc(l)}</button>`).join('')}</div></div>`).join('')}
      <div class="tagrow"><label>Necklines you like <span class="small">· pick any</span></label><div class="chips">${NECK.map(v => `<button class="chip ${(B.necklines || []).includes(v) ? 'on' : ''}" data-bn="${esc(v)}">${esc(v)}</button>`).join('')}</div></div>
      <details class="fold" ${S.measOpen ? 'open' : ''} id="measF"><summary>Fill from measurements or photos</summary>
        <div class="chips" style="margin:8px 0">${[['cm', 'cm'], ['in', 'inches']].map(([v, l]) => `<button class="chip ${(ms.unit || 'cm') === v ? 'on' : ''}" data-mu="${v}">${l}</button>`).join('')}</div>
        <div class="measg">${[['height', 'Height'], ['inseam', 'Inseam'], ['bust', 'Bust'], ['waist', 'Waist'], ['hip', 'Hips']].map(([k, n]) => `<label>${n}<input type="number" inputmode="decimal" data-ms="${k}" value="${ms[k] ?? ''}"></label>`).join('')}</div>
        <div class="row" style="margin-top:8px"><button class="btn sm" id="measFill">Fill from measurements</button><button class="btn sm" id="photoFill">Read from my photos</button></div>
        <p class="small" id="measOut">${esc(S.measMsg || '')}</p>
        <p class="small">Measurements you enter win over the photo reading. Everything above stays editable.</p></details>
      ${Object.keys(B).some(k => k !== 'meas') ? '<button class="btn sm ghost" id="bodyClr">Clear my shape</button>' : ''}
      <details class="tip"><summary>ⓘ How this works</summary><p class="small">Long-standing tailoring guidance, applied to you: interest goes on the narrower half, a higher waistline balances a longer torso, one colour top to bottom adds height, and what you like to show or keep low-key moves the score. Leave it empty and only the style rules count.</p></details></details>
    <div class="secthead"><h2>Check before you buy</h2></div>
    <div class="card"><p class="small">In Chrome, long-press a product photo and tap <b>Share → Wardrobe</b>, or share a screenshot. Or pick one here.</p>
      <div class="row"><button class="btn pri" id="ckPick">Check a product photo</button><button class="btn" id="ckOutfit">Check an outfit photo</button></div></div>`;
}
function bindStyleSettings() {
  const SR = () => (S.meta.styleRules ||= {}), B = () => (S.meta.body ||= {});
  const keep = fn => async () => { const y = scrollY; await fn(); render(); scrollTo(0, y); };
  view.querySelectorAll('[data-sr]').forEach(b => b.onclick = keep(async () => { const [k, v] = b.dataset.sr.split(':'); SR()[k] = v; await saveMeta('styleRules'); }));
  view.querySelectorAll('[data-bq]').forEach(b => b.onclick = keep(async () => { const [k, v] = b.dataset.bq.split(':'); B()[k] = B()[k] === v ? undefined : v; if (!B()[k]) delete B()[k]; await saveMeta('body'); }));
  view.querySelectorAll('[data-bm]').forEach(b => b.onclick = keep(async () => { const [k, v] = b.dataset.bm.split(':'); const l = B()[k] ||= []; B()[k] = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; await saveMeta('body'); }));
  view.querySelectorAll('[data-bn]').forEach(b => b.onclick = keep(async () => { const v = b.dataset.bn, l = B().necklines ||= []; B().necklines = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; await saveMeta('body'); }));
  $('#measF').ontoggle = e => { S.measOpen = e.target.open; };
  $('#srF').ontoggle = e => { S.rulesOpen = e.target.open; };
  $('#bdF').ontoggle = e => { S.bodyOpen = e.target.open; };
  view.querySelectorAll('[data-mu]').forEach(b => b.onclick = keep(async () => { (B().meas ||= {}).unit = b.dataset.mu; await saveMeta('body'); }));
  view.querySelectorAll('[data-ms]').forEach(i => i.onchange = async () => { const m = B().meas ||= {}; const v = parseFloat(i.value); if (isNaN(v)) delete m[i.dataset.ms]; else m[i.dataset.ms] = v; await saveMeta('body'); });
  $('#measFill').onclick = keep(async () => { S.measMsg = fillFromMeasurements(B()); await saveMeta('body'); });
  $('#photoFill').onclick = keep(async () => { S.measMsg = fillFromPhotos(B()); await saveMeta('body'); });
  $('#bodyClr') && ($('#bodyClr').onclick = keep(async () => { S.meta.body = { meas: S.meta.body.meas }; await saveMeta('body'); }));
  $('#ckPick').onclick = async () => { const [f] = await pickPhoto('Check a product photo'); if (f) startCheck(f); };
  $('#ckOutfit').onclick = async () => { const [f] = await pickPhoto('Check an outfit photo'); if (f) startFromPhoto(f); };
}
// Usual ratios: inseam about 45% of height; waist about 25 cm (10") under hips for a defined waist.
function fillFromMeasurements(B) {
  const m = B.meas || {}, k = (m.unit || 'cm') === 'in' ? 2.54 : 1, v = n => m[n] ? m[n] * k : null, got = [];
  const h = v('height'), ins = v('inseam'), bu = v('bust'), wa = v('waist'), hi = v('hip');
  if (h) { B.height = h < 160 ? 'petite' : h > 175 ? 'tall' : 'average'; got.push('height'); }
  if (h && ins) { const r = ins / h; B.legTorso = r > 0.47 ? 'longLegs' : r < 0.435 ? 'longTorso' : 'balanced'; B.legSrc = 'meas'; got.push(`legs and torso (inseam ${Math.round(r * 100)}% of height)`); }
  if (bu && hi) { B.shoulderHip = hi - bu > 5 ? 'hips' : bu - hi > 5 ? 'shoulders' : 'balanced'; got.push('shoulders and hips (bust vs hips)'); }
  if (wa && (bu || hi)) { const d = Math.max(bu || 0, hi || 0) - wa; B.waist = d >= 23 ? 'defined' : d >= 13 ? 'some' : 'straight'; got.push('waist'); }
  return got.length ? 'Filled: ' + got.join(', ') + '.' : 'Enter at least height, or two of bust, waist and hips.';
}
// From analysed photos: hip-to-ankle over shoulder-to-hip, using the body points the pose model finds.
function fillFromPhotos(B) {
  const rs = S.outfits.flatMap(o => o.photos || []).map(p => p.analysis).filter(a => a && !a.error && a.marks && !(a.est || []).length)
    .map(a => (a.marks.ank[1] - a.marks.hip[1]) / (a.marks.hip[1] - a.marks.sh[1])).filter(r => r > 0.8 && r < 2.6).sort((a, b) => a - b);
  if (rs.length < 2) return 'Need at least 2 analysed full-length photos with hips and ankles in view. Tap Analyse all photos above first.';
  const med = rs[rs.length >> 1];
  if (B.legSrc === 'meas') return `Photos read ${med.toFixed(2)} (leg to torso, from ${rs.length} photos). Kept your measurement instead.` + outlineFill(B);
  B.legTorso = med > 1.72 ? 'longLegs' : med < 1.52 ? 'longTorso' : 'balanced'; B.legSrc = 'photo';
  return `Read from ${rs.length} photos: leg is ${med.toFixed(2)}× the torso. Angled or close-up photos skew this, so change it if it looks wrong.` + outlineFill(B);
}

// Shoulders, waist and hips from your outline, only in photos where nothing you wear is tagged loose.
function outlineFill(B) {
  const M = byId(), LOOSE = ['Oversized', 'Relaxed', 'Flowy', 'Wide / flared'];
  const ws = S.outfits.filter(o => !outfitPieces(o, M).some(p => (p.fit || []).some(f => LOOSE.includes(f)) || ['coat', 'jacket'].includes(p.category)))
    .flatMap(o => o.photos || []).map(p => p.analysis?.w).filter(w => w && w.sh > 0.5 && w.hi > 0.5);
  if (ws.length < 2) return ' Shoulders, waist and hips need 2 or more analysed photos in close-fitting clothes (nothing tagged relaxed, oversized or flowy).';
  const med = k => ws.map(w => w[k]).sort((a, b) => a - b)[ws.length >> 1];
  const r = med('hi') / med('sh'), wr = med('wa') / Math.max(med('sh'), med('hi'));
  const msr = B.meas || {}, haveM = msr.bust && msr.hip, haveW = msr.waist && (msr.bust || msr.hip);
  if (!haveM) B.shoulderHip = r > 1.04 ? 'hips' : r < 0.94 ? 'shoulders' : 'balanced';
  if (!haveW) B.waist = wr < 0.78 ? 'defined' : wr < 0.88 ? 'some' : 'straight';
  return ` Outline from ${ws.length} photos: hips ${Math.round(r * 100)}% of shoulders, waist ${Math.round(wr * 100)}% of the wider of the two${haveM || haveW ? ' (your measurements kept where entered)' : ''}.`;
}

// ---------- Check before you buy: a product photo or screenshot ----------
async function startCheck(file) {
  S.ck = { file, status: 'Removing background…', cat: null };
  if (S.tab !== 'check') go('check'); else render();
  const ck = S.ck;
  try {
    ck.img = await ML.loadImage(file, 1024); renderCheck();
    ck.mask = await ML.removeBackground(ck.img);
    if (S.ck !== ck) return;
    ck.cut = ML.renderCutout(ck.img, ck.mask);
    ck.colours = ML.coloursFromCutout(ck.img, ck.mask);
    ck.status = 'Guessing the item type…'; renderCheck();
    const g = await ML.guessType(ck.cut, ck.mask); ck.cat = ck.cat || g.list[0]?.type || null;
    ck.status = '';
  } catch (e) { ck.status = 'Could not read this picture: ' + (e.message || e); }
  if (S.tab === 'check' && S.ck === ck) renderCheck();
}
const PARTNERS = { top: ['pants', 'skirt'], sweater: ['pants', 'skirt'], pants: ['top', 'sweater'], skirt: ['top', 'sweater'], dress: ['shoes', 'cardigan', 'jacket', 'coat'], cardigan: ['top', 'dress', 'sweater'], jacket: ['top', 'dress', 'sweater'], coat: ['top', 'dress', 'sweater'], shoes: ['pants', 'skirt', 'dress'], bag: ['top', 'dress', 'sweater', 'pants', 'skirt'], accessory: ['top', 'dress', 'sweater'] };
async function renderCheck() {
  const ck = S.ck; if (!ck) return history.back();
  $('#title').textContent = 'Check before you buy';
  const role = ck.cat ? roleOf(ck.cat) : null;
  const fake = { id: 'check', category: role, colours: ck.colours || [], dress: [0, 4] };
  const sc = ck.colours?.length ? scoreItem(fake, profile(), contrast()) : null;
  const live = Litems().filter(i => !i.hidden && i.category);
  let verdict = '';
  if (role && ck.colours?.length) {
    const partners = live.filter(i => (PARTNERS[role] || []).includes(roleOf(i.category)) && GP.pairs(fake, i));
    const main = hexToLab(ck.colours[0].hex);
    const dupes = live.filter(i => roleOf(i.category) === role && i.colours?.[0] && deltaE00(hexToLab(i.colours[0].hex), main) < 9);
    const an = ck.an ||= GP.analyseCloset(Litems(), { prof: profile(), contrast: contrast(), occasions: S.meta.occasions });
    const need = { top: 'top', sweater: 'top', pants: 'bottom', skirt: 'bottom', shoes: 'shoes' }[role];
    const gap = an.gaps.find(g => g.need && g.need === need);
    const idea = an.ideas.find(i => (i.cat === role || (i.cat === 'pants' && role === 'skirt')) && deltaE00(hexToLab(i.hex), main) < 14);
    const th = async l => (await Promise.all(l.slice(0, 8).map(async i => `<button class="sthumb" data-ckopen="${esc(i.id)}"><img src="${await imgURL(i.id + '_thumb')}" alt="${esc(i.name || '')}"></button>`))).join('');
    verdict = `<div class="card"><b>Goes with ${partners.length} piece${partners.length === 1 ? '' : 's'} you own</b>${partners.length ? `<div class="slot" style="margin-top:8px">${await th(partners)}</div>` : '<p class="small">Nothing you own pairs well with it by colour yet.</p>'}</div>
      <div class="card"><b>${idea ? 'Fills a gap' : gap ? 'Helps a gap' : 'Gaps'}</b><p class="small">${idea ? esc(idea.text) : gap ? esc(gap.text) : 'It doesn\'t fill one of your listed gaps.'}</p></div>
      <div class="card"><b>${dupes.length ? `Close to ${dupes.length} you already own` : 'Nothing like it in your closet'}</b>${dupes.length ? `<div class="slot" style="margin-top:8px">${await th(dupes)}</div>` : ''}</div>`;
  }
  view.innerHTML = `<div class="imgwrap ckimg"><canvas id="ckc"></canvas></div>
    ${ck.status ? `<p class="status">${esc(ck.status)}</p>` : ''}
    ${ck.colours?.length ? `<div class="card"><div class="row"><b class="grow">Palette fit</b>${sc ? `<b class="${klass(sc.score)}" style="font-size:22px">${sc.score}</b>` : ''}</div>
      ${sc ? `<p class="small">${esc(sc.label)}</p>` : '<p class="small">Set up your palette to get a score.</p>'}
      <div class="sw" style="flex-wrap:wrap;gap:8px;margin-top:6px">${(sc ? sc.colours : ck.colours).map(c => `<span class="row" style="gap:6px"><span class="sq sm" style="background:${esc(c.hex)}"></span><span class="small">${esc(c.name || colourName(hexToLab(c.hex)))}${c.score != null ? ` · ${c.score}` : ''}</span></span>`).join('')}</div>
      ${sc?.faceNotes?.length ? sc.faceNotes.map(n => `<p class="small" style="color:var(--mixed)">${esc(n)}</p>`).join('') : ''}</div>` : ''}
    ${ck.img && !ck.status ? `<div class="tagrow"><label>What is it? <span class="small">· tap to change</span></label><div class="chips">${CATS.filter(([k]) => k !== 'hair').map(([k, n]) => `<button class="chip ${ck.cat === k ? 'on' : ''}" data-ckcat="${esc(k)}">${esc(n)}</button>`).join('')}</div></div>` : ''}
    ${verdict}
    <details class="tip"><summary>ⓘ How this works</summary><p class="small">Shop photos are lit and edited, so colours can be off by a shade. Screens shift them too. Nothing is saved unless you tap Add.</p></details>
    <div class="foot"><button class="btn" id="ckX">Close</button><button class="btn pri grow" id="ckAdd" ${ck.img ? '' : 'disabled'}>Add to my closet</button></div>`;
  if (ck.img) { const cv = $('#ckc'), src = ck.cut || ck.img; cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0); }
  view.querySelectorAll('[data-ckcat]').forEach(b => b.onclick = () => { ck.cat = b.dataset.ckcat; const y = scrollY; renderCheck().then(() => scrollTo(0, y)); });
  view.querySelectorAll('[data-ckopen]').forEach(b => b.onclick = () => openItem(b.dataset.ckopen));
  $('#ckX').onclick = () => { S.ck = null; history.back(); };
  $('#ckAdd').onclick = () => { const f = ck.file, cat = ck.cat; S.ck = null; S.tab = 'closet'; S.stack = []; S.queue = [f]; nextInQueue(); if (cat && S.ed) S.ed.item.category ||= cat; };
}
// A photo shared from another app arrives through the service worker.
async function takeShared() {
  const q = new URLSearchParams(location.search).get('share'); if (!q) return;
  history.replaceState(null, '', location.pathname);
  if (q === 'link') { toast('A link alone can\'t be read here. Share the product photo or a screenshot instead.', 5000); return; }
  try {
    const c = await caches.open('share-inbox'), r = await c.match('shared-image'); if (!r) return;
    const b = await r.blob(); await c.delete('shared-image');
    startCheck(new File([b], 'shared.' + ((b.type.split('/')[1]) || 'jpg'), { type: b.type || 'image/jpeg' }));
  } catch (e) { toast('Could not open the shared picture'); }
}

(async () => {
  try { await loadAll(); } catch (e) { view.innerHTML = `<p>Storage is not available here: ${esc(e.message)}</p>`; return; }
  render();
  takeShared();
  if ('serviceWorker' in navigator && !inFrame && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // When a new version takes over, reload once so you're on it straight away.
    let reloaded = false; const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && hadController) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
})();
