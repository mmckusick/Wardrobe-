import { db, uid, exportAll, importAll } from './db.js';
import * as ML from './ml.js';
import { hexToLab, labToHex, colourName, paletteProfile, scoreItem, contrastLevel, rgbToHex } from './color.js';

// ---------- Vocabulary ----------
const CATS = [['top', 'Top'], ['sweater', 'Sweater'], ['pants', 'Pants'], ['skirt', 'Skirt'], ['dress', 'Dress'], ['jacket', 'Jacket'], ['coat', 'Coat'], ['shoes', 'Shoes'], ['bag', 'Bag'], ['accessory', 'Accessory']];
const CATNAME = Object.fromEntries(CATS);
const WARMTH = ['Hot days', 'Light', 'Mid', 'Warm', 'Cold weather'];
const DRESS = ['Home', 'Casual', 'Put-together', 'Dressy', 'Formal'];
const SEASONS = ['Spring', 'Summer', 'Fall', 'Winter'];
const DEFAULT_OCC = ['Cozy day', 'Regular casual', 'Daytime out', 'Work', 'Evening out', 'Spiritual events', 'Active indoor', 'Active outside', 'Professional event', 'Formal event', 'Date night', 'Beach', 'Summer casual'];
const FABRIC = ['Cotton', 'Linen', 'Wool', 'Cashmere', 'Silk', 'Denim', 'Knit', 'Jersey', 'Fleece', 'Leather', 'Suede', 'Velvet', 'Synthetic', 'Blend'];
const PATTERN = ['Solid', 'Stripe', 'Check / plaid', 'Floral', 'Print', 'Texture', 'Colour block'];
const FIT = ['Fitted', 'Relaxed', 'Oversized', 'Flowy'];
const LEN = {
  top: ['Cropped', 'Waist', 'Hip', 'Long'], sweater: ['Cropped', 'Waist', 'Hip', 'Long'], jacket: ['Cropped', 'Waist', 'Hip', 'Long'],
  skirt: ['Mini', 'Knee', 'Midi', 'Maxi'], dress: ['Mini', 'Knee', 'Midi', 'Maxi'], pants: ['Shorts', 'Cropped', 'Ankle', 'Full length'], coat: ['Hip', 'Knee', 'Long'],
};
const RISE = ['Low', 'Mid', 'High'];
const NECK = ['Crew', 'V-neck', 'Scoop', 'Square', 'Boat', 'High / turtle', 'Collar', 'Cowl', 'Off-shoulder', 'Sweetheart'];
const SLEEVE = ['Sleeveless', 'Short', 'Elbow', '3/4', 'Long'];
const DEPTH = ['High', 'Medium', 'Low'];
const EXTRAS = ['Moves well', 'Festival', 'Layering piece', 'Sheer'];
const ROLES = [['main', 'Main palette'], ['neutral', 'Neutrals'], ['caution', 'Use with caution'], ['avoid', 'Avoid'], ['skip', 'Skip']];
const SEASON12 = ['Bright Spring', 'True Spring', 'Light Spring', 'Light Summer', 'True Summer', 'Soft Summer', 'Soft Autumn', 'True Autumn', 'Deep Autumn', 'Deep Winter', 'True Winter', 'Bright Winter'];
const has = (cats, c) => cats.includes(c);

// ---------- State ----------
const S = { tab: 'closet', items: [], meta: {}, filter: 'all', sort: 'new', showHidden: false, urls: new Map(), ed: null, queue: [] };
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inFrame = (() => { try { return self !== top; } catch { return true; } })();

async function loadAll() {
  S.items = (await db.all('items')).sort((a, b) => b.created - a.created);
  for (const k of ['palette', 'contrast', 'occasions', 'lastTags', 'season']) S.meta[k] = await db.get('meta', k);
  S.meta.palette ||= { cards: [], combine: true };
  S.meta.occasions ||= [...DEFAULT_OCC];
  S.meta.contrast ||= {};
}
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
function pick(input) { return new Promise(res => { const el = $(input); el.value = ''; el.onchange = () => res([...el.files]); el.click(); }); }

// ---------- Navigation ----------
function setTab(t) {
  if (t === 'add') return startAdd();
  S.tab = t; S.ed = null; render();
}
$('#nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
addEventListener('popstate', () => { if (S.tab === 'edit' || S.tab === 'palette-review' || S.tab === 'contrast') { S.tab = S.prev || 'closet'; S.ed = null; render(); } });
function go(t) { S.prev = S.tab === 'edit' ? S.prev : S.tab; S.tab = t; history.pushState({ t }, ''); render(); }

function render() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#headx').innerHTML = '';
  scrollTo(0, 0);
  ({ closet: renderCloset, outfits: renderOutfits, me: renderMe, edit: renderEdit, 'palette-review': renderReview, contrast: renderContrast })[S.tab]();
}

// ---------- Closet ----------
async function renderCloset() {
  $('#title').textContent = 'Closet';
  const prof = profile(), con = contrast();
  const items = S.items.filter(i => S.showHidden || !i.hidden);
  const counts = {}; items.forEach(i => counts[i.category] = (counts[i.category] || 0) + 1);
  let list = S.filter === 'all' ? items : items.filter(i => i.category === S.filter);
  const sc = new Map(list.map(i => [i.id, scoreItem(i, prof, con)]));
  if (S.sort === 'fit') list = [...list].sort((a, b) => (sc.get(b.id)?.score ?? -1) - (sc.get(a.id)?.score ?? -1));
  if (S.sort === 'colour') list = [...list].sort((a, b) => hexToLab(a.colours?.[0]?.hex || '#888')[0] - hexToLab(b.colours?.[0]?.hex || '#888')[0]);
  const tile = i => { const s = sc.get(i.id); return `<button class="tile ${i.hidden ? 'hid' : ''}" data-id="${esc(i.id)}" aria-label="${esc(CATNAME[i.category] || 'Item')}"><img data-img="${esc(i.id)}_thumb" alt="">
    <span class="dots">${(i.colours || []).map(c => `<i class="dot" style="background:${esc(c.hex)}"></i>`).join('')}</span>
    ${s ? `<span class="badge ${klass(s.score)}">${s.score}</span>` : ''}</button>`; };
  let body;
  if (!S.items.length) body = `<div class="empty"><p>Your closet is empty.</p><p class="small">Tap + to add your first item. Set up your palette under "Colour &amp; me" to see palette scores.</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn pri" id="firstAdd">Add an item</button><button class="btn" id="goPal">Set up palette</button></div></div>`;
  else if (S.filter === 'all' && S.sort === 'new') body = CATS.filter(([k]) => counts[k]).map(([k, n]) => `<div class="secthead"><h2>${n}</h2><span class="small">${counts[k]}</span></div><div class="grid">${list.filter(i => i.category === k).map(tile).join('')}</div>`).join('')
    + (list.some(i => !CATNAME[i.category]) ? `<h2>Other</h2><div class="grid">${list.filter(i => !CATNAME[i.category]).map(tile).join('')}</div>` : '');
  else body = list.length ? `<div class="grid" style="margin-top:12px">${list.map(tile).join('')}</div>` : `<p class="empty">Nothing here yet.</p>`;
  view.innerHTML = `
    <div class="chips scroll"><button class="chip ${S.filter === 'all' ? 'on' : ''}" data-f="all">All ${items.length}</button>${CATS.filter(([k]) => counts[k]).map(([k, n]) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-f="${k}">${n} ${counts[k]}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><span class="small">Sort</span>${[['new', 'Newest'], ['fit', 'Palette fit'], ['colour', 'Light to dark']].map(([k, n]) => `<button class="chip ${S.sort === k ? 'on' : ''}" data-s="${k}">${n}</button>`).join('')}
    <button class="chip ${S.showHidden ? 'on' : ''}" id="hid">Show "don't suggest"</button></div>
    ${!prof && S.items.length ? `<p class="small" style="margin-top:10px">Add your palette under "Colour &amp; me" to see scores.</p>` : ''}
    ${body}`;
  view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { S.filter = b.dataset.f; render(); });
  view.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { S.sort = b.dataset.s; render(); });
  $('#hid') && ($('#hid').onclick = () => { S.showHidden = !S.showHidden; render(); });
  $('#firstAdd') && ($('#firstAdd').onclick = startAdd);
  $('#goPal') && ($('#goPal').onclick = () => setTab('me'));
  view.querySelectorAll('.tile').forEach(t => t.onclick = () => openItem(t.dataset.id));
  for (const im of view.querySelectorAll('img[data-img]')) im.src = await imgURL(im.dataset.img);
}

// ---------- Outfits (stage 2) ----------
function renderOutfits() {
  $('#title').textContent = 'Outfits';
  view.innerHTML = `<div class="card"><p><b>Coming in stage 2.</b></p><p class="small">Outfits will be grouped by these occasions, each with a base (a dress, or a top and bottom) and swap slots for layers, shoes, bags and accessories you approve. You'll tap in the weather and get combinations from your closet.</p></div>
  <h2>Your occasions</h2><div class="chips">${S.meta.occasions.map(o => `<span class="chip">${esc(o)}</span>`).join('')}</div>
  <p class="small" style="margin-top:10px">Edit these under "Colour &amp; me".</p>`;
}

// ---------- Add / edit item ----------
async function startAdd() {
  sheet(`<h2>Add clothes</h2><div style="display:grid;gap:10px"><button class="btn pri" id="aCam">Take a photo</button><button class="btn" id="aGal">Choose from gallery (several at once is fine)</button></div>
    <p class="small" style="margin-top:12px">Tip: a hanger against a plain wall or door gives the cleanest cutout.</p>`, (el, close) => {
    el.querySelector('#aCam').onclick = async () => { close(); const f = await pick('#camIn'); if (f.length) { S.queue = f; nextInQueue(); } };
    el.querySelector('#aGal').onclick = async () => { close(); const f = await pick('#galIn'); if (f.length) { S.queue = f; S.qTotal = f.length; nextInQueue(); } };
  });
  ML.warmUp().catch(() => {});
}
function nextInQueue() {
  const f = S.queue.shift(); if (!f) { S.tab = 'closet'; render(); return; }
  const lt = S.meta.lastTags;
  S.ed = { isNew: true, file: f, item: { id: uid(), created: Date.now(), category: null, colours: [], warmth: null, dress: null, seasons: [], occasions: [], fabric: [], pattern: null, fit: null, length: null, rise: null, neckline: null, sleeve: null, depth: null, extras: [], notes: '', hidden: false }, guess: null, status: 'Reading photo…', mode: null, lastTags: lt };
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
    ed.cut = ML.renderCutout(ed.img, ed.mask); drawStage();
    ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask);
    ed.status = 'Guessing the item type…'; render(); drawStage();
    ed.guess = await ML.guessType(ed.cut, ed.mask);
    if (S.ed !== ed) return;
    if (!ed.item.category && ed.guess.list[0]) ed.item.category = ed.guess.list[0].type;
    ed.status = ''; render();
  } catch (err) {
    console.error(err);
    ed.status = 'Background removal could not run here (' + (err.message || err) + '). The full photo is used instead.';
    if (ed.img && !ed.mask) { ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1); ed.cut = ML.renderCutout(ed.img, ed.mask); ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask); }
    render();
  }
}
async function openItem(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  S.ed = { isNew: false, item: structuredClone(it), status: 'Loading…', mode: null };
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

function chipRow(label, key, opts, { multi = false, range = false, values } = {}) {
  const it = S.ed.item, v = it[key];
  const on = (o, i) => multi ? (v || []).includes(o) : range ? (v && i >= v[0] && i <= v[1]) : v === (values ? values[i] : o);
  return `<div class="tagrow"><label>${label}</label><div class="chips">${opts.map((o, i) => `<button class="chip ${range ? 'range' : ''} ${on(o, i) ? 'on' : ''}" data-k="${key}" data-i="${i}" data-m="${multi ? 1 : range ? 2 : 0}">${esc(o)}${S.ed.guessTag?.[key] === i ? '<span class="tag">guess</span>' : ''}</button>`).join('')}</div></div>`;
}
function tapChip(b) {
  const it = S.ed.item, k = b.dataset.k, i = +b.dataset.i, m = +b.dataset.m;
  const opts = { warmth: WARMTH, dress: DRESS, seasons: SEASONS, occasions: S.meta.occasions, fabric: FABRIC, pattern: PATTERN, fit: FIT, length: LEN[it.category] || [], rise: RISE, neckline: NECK, sleeve: SLEEVE, depth: DEPTH, extras: EXTRAS }[k];
  if (k === 'category') { it.category = CATS[i][0]; it.length = null; render(); return; }
  if (m === 1) { const o = opts[i]; it[k] = (it[k] || []).includes(o) ? it[k].filter(x => x !== o) : [...(it[k] || []), o]; }
  else if (m === 2) {
    const r = it[k];
    if (!r) it[k] = [i, i];
    else if (r[0] === r[1] && r[0] === i) it[k] = null;
    else if (r[0] === r[1]) it[k] = [Math.min(r[0], i), Math.max(r[0], i)];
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
    <div><div class="small">Colour logic</div><div class="score ${klass(s.score)}"><b>${s.score}</b><span>${s.label}</span></div><div class="bar ${klass(s.score)}"><i style="width:${s.score}%"></i></div></div>
    <div><div class="small">From your ratings</div><div class="score"><b style="color:var(--mute)">–</b></div><p class="small">Starts once you rate outfits (stage 3).</p></div></div>
    ${s.colours.map(c => `<div class="sw"><span class="sq" style="background:${esc(c.hex)}"></span>${c.nearest ? `<span class="sq sm" title="nearest swatch" style="background:${esc(c.nearest)}"></span>` : ''}<div class="grow"><div>${esc(c.reason)}</div><div class="small">${Math.round(c.share * 100)}% of item · match ${c.dist} · character ${c.charScore} · ΔE ${c.dmin}</div></div><b class="${klass(c.score)}">${c.score}</b></div>`).join('')}
    ${s.faceNotes.map(n => `<p class="small" style="color:var(--mixed)">Near your face: ${esc(n)}</p>`).join('')}
    <p class="small">The small square is the closest swatch in your palette. "Match" is distance to that swatch; "character" compares lightness, brightness and warmth with your palette as a whole.</p></div>`;
}

function renderEditStatus() { const el = $('#edStatus'); if (el) el.textContent = S.ed?.status || ''; }
function renderEdit(keepStage) {
  const ed = S.ed; if (!ed) return setTab('closet');
  const it = ed.item, c = it.category;
  $('#title').textContent = ed.isNew ? (S.qTotal > 1 ? `New item · ${S.qTotal - S.queue.length} of ${S.qTotal}` : 'New item') : (CATNAME[c] || 'Item');
  const g = ed.guess;
  const guessTxt = g ? (g.confident ? `Best guess: ${CATNAME[g.list[0].type]}${g.list[1] ? `, then ${CATNAME[g.list[1].type]}` : ''}` : `Not sure. Closest: ${g.list.slice(0, 2).map(l => CATNAME[l.type]).join(' or ')}`) : '';
  const stage = keepStage && $('#stage');
  const html = `
    <div id="stageWrap"></div>
    <div class="tools">
      <button class="chip ${ed.mode === 'erase' ? 'on' : ''}" data-mode="erase">Erase</button>
      <button class="chip ${ed.mode === 'restore' ? 'on' : ''}" data-mode="restore">Restore</button>
      <button class="chip ${ed.mode === 'pick' ? 'on' : ''}" data-mode="pick">Pick a colour</button>
      ${ed.img ? `<button class="chip" id="redo">Redo cutout</button>` : ''}
    </div>
    <div class="status" id="edStatus">${esc(ed.status)}</div>
    ${ed.mode === 'erase' || ed.mode === 'restore' ? `<p class="small">Drag on the photo to ${ed.mode} areas (hangers, hands, background). Colours update when you lift your finger.</p>` : ed.mode === 'pick' ? `<p class="small">Tap the photo to add a colour.</p>` : ''}
    <div class="tagrow"><label>Colours (tap to remove)</label><div class="row">${it.colours.map((col, i) => `<button class="chip" data-rmc="${i}"><i class="dot" style="background:${esc(col.hex)}"></i> ${esc(colourName(hexToLab(col.hex)))} ${Math.round(col.share * 100)}%</button>`).join('') || '<span class="small">Reading…</span>'}${it.colours.length ? '<button class="chip" id="reread">Re-read</button>' : ''}</div></div>
    ${scoreBlock(it)}
    ${ed.isNew && ed.lastTags ? `<button class="btn sm" id="copyLast">Same tags as last item</button>` : ''}
    <div class="tagrow"><label>Type ${guessTxt ? `<span class="pill">${esc(guessTxt)}</span>` : ''}</label><div class="chips">${CATS.map(([k, n], i) => `<button class="chip ${c === k ? 'on' : ''}" data-k="category" data-i="${i}" data-m="0">${n}</button>`).join('')}</div></div>
    ${chipRow('Warmth (tap one, or two for a range)', 'warmth', WARMTH, { range: true })}
    ${chipRow('Dressiness (tap one, or two for a range)', 'dress', DRESS, { range: true })}
    ${chipRow('Season', 'seasons', SEASONS, { multi: true })}
    ${chipRow('Occasions', 'occasions', S.meta.occasions, { multi: true })}
    ${chipRow('Fabric', 'fabric', FABRIC, { multi: true })}
    ${chipRow('Pattern', 'pattern', PATTERN)}
    ${!has(['shoes', 'bag', 'accessory'], c) ? chipRow('Fit', 'fit', FIT) : ''}
    ${LEN[c] ? chipRow('Length', 'length', LEN[c]) : ''}
    ${has(['pants', 'skirt'], c) ? chipRow('Rise', 'rise', RISE) : ''}
    ${has(['top', 'sweater', 'dress'], c) ? chipRow('Neckline', 'neckline', NECK) + chipRow('Neckline depth (coverage)', 'depth', DEPTH) : ''}
    ${has(['top', 'sweater', 'dress', 'jacket', 'coat'], c) ? chipRow('Sleeves', 'sleeve', SLEEVE) : ''}
    ${chipRow('Also', 'extras', EXTRAS, { multi: true })}
    <div class="tagrow"><label for="notes">Notes</label><textarea id="notes" placeholder="Fit notes, where it's from, needs tailoring…">${esc(it.notes)}</textarea></div>
    <label class="switch"><span>Don't suggest in outfits<br><span class="small">Keeps it in your closet but out of combinations.</span></span><input type="checkbox" id="hiddenT" ${it.hidden ? 'checked' : ''}></label>
    ${!ed.isNew ? `<button class="btn danger" id="delItem" style="margin-top:14px">Delete item</button>` : ''}
    <div class="foot"><button class="btn" id="cancelEd">${ed.isNew ? 'Skip' : 'Back'}</button>${ed.isNew ? `<button class="btn" id="saveEd">Save</button><button class="btn pri" id="saveNext">Save &amp; add next</button>` : `<button class="btn pri" id="saveEd">Save</button>`}</div>`;
  view.innerHTML = html;
  const wrap = $('#stageWrap');
  if (stage) wrap.append(stage); else { wrap.innerHTML = `<div class="stage" id="stage"><canvas id="cv"></canvas></div>`; drawStage(); bindStage(); }
  view.querySelectorAll('[data-k]').forEach(b => b.onclick = () => tapChip(b));
  view.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { ed.mode = ed.mode === b.dataset.mode ? null : b.dataset.mode; renderEdit(true); });
  view.querySelectorAll('[data-rmc]').forEach(b => b.onclick = () => { it.colours.splice(+b.dataset.rmc, 1); norm(it.colours); renderEdit(true); });
  $('#reread') && ($('#reread').onclick = () => { if (ed.img) { it.colours = ML.coloursFromCutout(ed.img, ed.mask); renderEdit(true); } });
  $('#redo') && ($('#redo').onclick = async () => { ed.status = 'Removing background…'; renderEditStatus(); try { ed.mask = await ML.removeBackground(ed.img); ed.cut = ML.renderCutout(ed.img, ed.mask); it.colours = ML.coloursFromCutout(ed.img, ed.mask); ed.status = ''; } catch (e) { ed.status = 'Could not run: ' + e.message; } renderEdit(true); drawStage(); });
  $('#copyLast') && ($('#copyLast').onclick = () => { const lt = ed.lastTags; for (const k of ['warmth', 'dress', 'seasons', 'occasions', 'fabric', 'pattern', 'fit', 'extras']) if (lt[k] != null) it[k] = structuredClone(lt[k]); renderEdit(true); toast('Copied tags from the last item'); });
  $('#notes').oninput = e => it.notes = e.target.value;
  $('#hiddenT').onchange = e => it.hidden = e.target.checked;
  $('#cancelEd').onclick = () => { if (ed.isNew && S.queue.length) nextInQueue(); else history.back(); };
  $('#saveEd').onclick = () => saveItem(false);
  $('#saveNext') && ($('#saveNext').onclick = () => saveItem(true));
  $('#delItem') && ($('#delItem').onclick = async () => { if (await ask('Delete this item?', 'It will be removed from this phone. This cannot be undone unless you have a backup.', 'Delete', 'Keep', true)) { for (const s of ['thumb', 'cut', 'orig', 'mask']) { await db.del('images', it.id + '_' + s); dropURL(it.id + '_' + s); } await db.del('items', it.id); S.items = S.items.filter(i => i.id !== it.id); history.back(); } });
}
const norm = cs => { const t = cs.reduce((s, c) => s + c.share, 0) || 1; cs.forEach(c => c.share = Math.round(c.share / t * 100) / 100); };

function drawStage() {
  const ed = S.ed, cv = $('#cv'); if (!ed || !cv) return;
  const src = ed.cut || ed.img; if (!src) { cv.width = 10; cv.height = 10; return; }
  if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
  const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  if (!ed.cut) x.globalAlpha = 0.5;
  x.drawImage(src, 0, 0); x.globalAlpha = 1;
}
function bindStage() {
  const cv = $('#cv'); let down = false;
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const paint = (fx, fy) => {
    const ed = S.ed, W = ed.img.width, H = ed.img.height, rad = Math.max(W, H) * 0.035, cx = fx * W, cy = fy * H, v = ed.mode === 'erase' ? 0 : 1;
    for (let y = Math.max(0, cy - rad | 0); y < Math.min(H, cy + rad); y++) for (let x = Math.max(0, cx - rad | 0); x < Math.min(W, cx + rad); x++) if ((x - cx) ** 2 + (y - cy) ** 2 < rad * rad) ed.mask[y * W + x] = v;
    ed.cut = ML.renderCutout(ed.img, ed.mask); drawStage();
  };
  cv.addEventListener('pointerdown', e => {
    const ed = S.ed; if (!ed?.img || !ed.mode) return;
    const [fx, fy] = pos(e);
    if (ed.mode === 'pick') { const lab = ML.sampleAt(ed.img, fx, fy, 0.015); ed.item.colours.push({ hex: labToHex(lab), share: 1 / (ed.item.colours.length + 1) }); norm(ed.item.colours); renderEdit(true); return; }
    down = true; cv.setPointerCapture(e.pointerId); paint(fx, fy);
  });
  cv.addEventListener('pointermove', e => { if (down) paint(...pos(e)); });
  const up = () => { if (!down) return; down = false; const ed = S.ed; ed.item.colours = ML.coloursFromCutout(ed.img, ed.mask); renderEdit(true); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}

async function saveItem(next) {
  const ed = S.ed, it = ed.item;
  if (!it.category) { toast('Pick a type first'); return; }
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
  }
  it.updated = Date.now();
  await db.put('items', it);
  const i = S.items.findIndex(x => x.id === it.id); if (i >= 0) S.items[i] = it; else S.items.unshift(it);
  S.meta.lastTags = { warmth: it.warmth, dress: it.dress, seasons: it.seasons, occasions: it.occasions, fabric: it.fabric, pattern: it.pattern, fit: it.fit, extras: it.extras };
  saveMeta('lastTags');
  navigator.storage?.persist?.().catch(() => {});
  toast('Saved');
  if (ed.isNew && S.queue.length) return nextInQueue();
  if (ed.isNew) S.prev = 'closet';
  if (ed.isNew && next) { S.ed = null; const f = await pick('#camIn'); if (f.length) { S.queue = f; S.qTotal = 1; nextInQueue(); } else { S.tab = 'closet'; render(); } return; }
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
    ${P.cards.length ? '' : `<p class="small">Upload your palette image or PDF. The app finds each group of swatches and you tell it which is your main palette, neutrals, colours to use with caution and colours to avoid. You can add, fix or remove any swatch later.</p>`}
    ${['main', 'neutral', 'caution', 'avoid', 'skip'].flatMap(byRole).map(cardHTML).join('')}
    <div class="row"><button class="btn sm" id="newGroup">New empty group</button></div>
    ${P.cards.length ? `<label class="switch"><span>Score main palette and neutrals together<br><span class="small">Off: neutral-coloured items are compared only with your neutrals.</span></span><input type="checkbox" id="combine" ${P.combine !== false ? 'checked' : ''}></label>` : ''}

    <div class="secthead"><h2>Contrast</h2><button class="btn sm" id="goCon">${C.skin ? 'Resample' : 'Sample from a photo'}</button></div>
    <div class="card">${C.skin ? `<div class="row">${[['skin', 'Skin'], ['hair', 'Hair'], ['eyes', 'Eyes']].map(([k, n]) => C[k] ? `<span class="row" style="gap:6px"><span class="sq sm" style="background:${esc(C[k])}"></span>${n}</span>` : '').join('')}</div>
      <p>Read from photo: <b>${con ? con.level : '–'}</b> <span class="small">(lightness gap ${con?.value ?? '–'})</span></p>` : '<p class="small">Tap your skin, hair and eyes on a photo of you to work out your contrast level.</p>'}
      <div class="chips">${[['', 'Use photo reading'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([k, n]) => `<button class="chip ${(C.override || '') === k ? 'on' : ''}" data-ov="${k}">${n}</button>`).join('')}</div>
      <p class="small">Contrast is the gap in lightness between your skin, hair and eyes. Photo lighting shifts it, so set it by hand if the reading looks off.</p></div>

    <div class="secthead"><h2>Occasions</h2><button class="btn sm" id="addOcc">Add</button></div>
    <div class="chips">${S.meta.occasions.map((o, i) => `<button class="chip" data-occ="${i}">${esc(o)}</button>`).join('')}</div>
    <p class="small">Tap one to rename or remove it.</p>

    <h2>Backup</h2>
    <div class="card"><p class="small">Everything lives only on this phone. Save a backup file now and then (photos included), and keep it somewhere safe. Restoring replaces what's here.</p>
      ${inFrame ? `<p class="small" style="color:var(--mixed)">This test preview can't save files. Backup and restore work in the installed version.</p>` : ''}
      <div class="row"><button class="btn" id="bkSave">Save backup file</button><button class="btn" id="bkLoad">Restore from file</button></div>
      <p class="small" id="storeInfo"></p></div>

    <details class="card"><summary>What the on-device models can and can't do</summary>
      <p><b>Background removal</b> (U²-Net-p, 4.6 MB). Finds the main object in the photo. Works best on a hanger against a plain wall or door in even light. It can miss with white-on-white, sheer or lacy fabric, and it often keeps the hanger. Use Erase and Restore to fix it.</p>
      <p><b>Item-type guess</b> (MobileNetV2, 14 MB). A general image model that knows about 60 clothing and accessory classes, mapped to your ten types, plus a small shape hint. Good at dress vs pants vs shoes vs bag. Weaker at sweater vs top and jacket vs coat. It does not read cut, rise, neckline or sleeve length, so those are taps.</p>
      <p><b>Colours</b> are math, not a model: the cutout's pixels are grouped in CIELAB, and colours closer than ΔE 8 are merged. Accurate to the photo, so the light you shoot in matters.</p>
      <p><b>Palette reading</b> is also math: it finds flat, evenly spaced blocks of colour and groups the ones that sit together in a grid. It checks empty-looking slots in each row so a swatch close to the background colour isn't missed.</p>
      <p><b>Scores</b>: for each item colour, the distance (ΔE 2000) to your closest swatch, plus how its lightness, brightness and warmth sit against your palette's range. A colour near your avoid list is capped at 35; near caution, at 60.</p>
      <p class="small">Everything runs on this phone. Nothing is uploaded.</p></details>`;
  // bindings
  $('#impPal').onclick = importPalette;
  $('#season').onchange = e => { S.meta.season = e.target.value.trim(); saveMeta('season'); };
  $('#combine') && ($('#combine').onchange = e => { P.combine = e.target.checked; saveMeta('palette'); });
  $('#newGroup').onclick = () => { P.cards.push({ id: uid(), name: 'New group', role: 'main', swatches: [] }); saveMeta('palette'); render(); };
  view.querySelectorAll('[data-role]').forEach(b => b.onclick = () => { const [id, r] = b.dataset.role.split(':'); P.cards.find(c => c.id === id).role = r; saveMeta('palette'); render(); });
  view.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => { const [id, i] = b.dataset.sw.split(':'); editSwatch(id, +i); });
  view.querySelectorAll('[data-addsw]').forEach(b => b.onclick = () => editSwatch(b.dataset.addsw, -1));
  view.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => renameSheet('Rename group', P.cards.find(c => c.id === b.dataset.ren).name, v => { P.cards.find(c => c.id === b.dataset.ren).name = v; saveMeta('palette'); render(); }));
  view.querySelectorAll('[data-delc]').forEach(b => b.onclick = async () => { if (await ask('Remove this group?', 'Its swatches will be removed from your palette.', 'Remove', 'Keep', true)) { P.cards = P.cards.filter(c => c.id !== b.dataset.delc); saveMeta('palette'); render(); } });
  $('#goCon').onclick = () => go('contrast');
  view.querySelectorAll('[data-ov]').forEach(b => b.onclick = () => { S.meta.contrast.override = b.dataset.ov || null; saveMeta('contrast'); render(); });
  $('#addOcc').onclick = () => renameSheet('New occasion', '', v => { S.meta.occasions.push(v); saveMeta('occasions'); render(); });
  view.querySelectorAll('[data-occ]').forEach(b => b.onclick = () => { const i = +b.dataset.occ; renameSheet('Rename occasion', S.meta.occasions[i], v => { const old = S.meta.occasions[i]; S.meta.occasions[i] = v; saveMeta('occasions'); renameOccInItems(old, v); render(); }, () => { S.meta.occasions.splice(i, 1); saveMeta('occasions'); render(); }); });
  $('#bkSave').onclick = saveBackup;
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
    ${src ? `<p class="small" style="margin-top:10px">Or tap the palette file:</p><div class="imgwrap"><canvas id="swSrc"></canvas></div>` : ''}
    <div class="tagrow"><label>Group</label><div class="chips">${P.cards.map(c => `<button class="chip ${c.id === cardId ? 'on' : ''}" data-mv="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div></div>
    <div class="row" style="margin-top:14px">${idx >= 0 ? '<button class="btn danger" id="swDel">Delete</button>' : ''}<span class="grow"></span><button class="btn" id="swCancel">Cancel</button><button class="btn pri" id="swSave">Save</button></div>`, async (el, close) => {
    let target = cardId;
    const set = h => { if (!/^#[0-9a-f]{6}$/i.test(h)) return; hex = h.toLowerCase(); el.querySelector('#swPrev').style.background = hex; el.querySelector('#swHex').value = hex; el.querySelector('#swCol').value = hex; el.querySelector('#swName').textContent = colourName(hexToLab(hex)); };
    el.querySelector('#swHex').onchange = e => set(e.target.value.trim().startsWith('#') ? e.target.value.trim() : '#' + e.target.value.trim());
    el.querySelector('#swCol').oninput = e => set(e.target.value);
    const tapPick = (cvs, img) => cvs.addEventListener('click', e => { const r = cvs.getBoundingClientRect(); set(labToHex(ML.sampleAt(img, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, 0.006))); });
    if (src) { const im = await ML.loadImage(src, 1400), cv = el.querySelector('#swSrc'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').drawImage(im, 0, 0); tapPick(cv, im); }
    el.querySelector('#swPhoto').onclick = async () => { const [f] = await pick('#photoIn'); if (!f) return; const im = await ML.loadImage(f, 1400); let cv = el.querySelector('#swSrc'); if (!cv) { el.querySelector('.row').insertAdjacentHTML('afterend', '<p class="small" style="margin-top:10px">Tap the photo:</p><div class="imgwrap"><canvas id="swSrc"></canvas></div>'); cv = el.querySelector('#swSrc'); } const c2 = cv.cloneNode(); cv.replaceWith(c2); c2.width = im.width; c2.height = im.height; c2.getContext('2d').drawImage(im, 0, 0); tapPick(c2, im); };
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
  if (order[0]) order[0].role = 'main';
  if (order[1] && order[1].swatches.length >= 3) order[1].role = 'neutral';
  S.review = { file: f, pages: found, groups: all, srcBlob: await ML.toBlob(pages[0], 'image/jpeg', 0.92) };
  go('palette-review');
}
const GCOL = ['#e0503a', '#2f7de1', '#2aa36b', '#c58a00', '#9b51e0', '#d1477f', '#1d9fb0', '#777'];
async function renderReview() {
  const R = S.review; if (!R) return setTab('me');
  $('#title').textContent = 'Check your palette';
  view.innerHTML = `<p class="small">Found ${R.groups.length} group${R.groups.length === 1 ? '' : 's'} of swatches. Tell the app what each group is. You can fix single swatches after saving.</p>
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
  view.innerHTML = `<p class="small">Pick Skin, Hair or Eyes, then tap that spot on the photo. Choose an even, daylight photo without heavy filters. For skin, tap the cheek or forehead away from shine.</p>
    <div class="row" style="margin:8px 0"><button class="btn sm" id="cPhoto">Choose a photo of me</button>${C.src && C.photo ? '<button class="btn sm" id="cUsePal">Use palette file photo</button>' : ''}</div>
    <div class="chips" style="margin:8px 0">${[['skin', 'Skin'], ['hair', 'Hair'], ['eyes', 'Eyes']].map(([k, n]) => `<button class="chip ${S.cmode === k ? 'on' : ''}" data-cm="${k}">${C[k] ? `<i class="dot" style="background:${esc(C[k])}"></i> ` : ''}${n}</button>`).join('')}</div>
    ${srcKey ? `<div class="row" style="margin-bottom:6px"><span class="small grow">Zoom in for small spots like eyes.</span>${[1, 2.5, 4].map(z => `<button class="chip ${(S.czoom || 1) === z ? 'on' : ''}" data-z="${z}">${z === 1 ? 'Fit' : z + '×'}</button>`).join('')}</div>` : ''}
    <div class="imgwrap" id="cWrap" style="overflow:auto;max-height:62vh">${srcKey ? `<canvas id="cCv" style="width:${(S.czoom || 1) * 100}%;max-width:none"></canvas>` : '<p class="empty">Choose a photo to start.</p>'}</div>
    <div class="card" id="cRes"></div>
    <div class="foot"><button class="btn pri" id="cDone">Done</button></div>`;
  const showRes = () => { const r = contrastLevel(C); $('#cRes').innerHTML = r ? `<b>Contrast: ${r.level}</b> <span class="small">(lightness gap ${r.value})</span><p class="small">Under 25 reads as low, 25–45 medium, over 45 high.</p>` : '<span class="small">Sample skin and hair to see your level. Eyes are optional.</span>'; };
  showRes();
  view.querySelectorAll('[data-cm]').forEach(b => b.onclick = () => { S.cmode = b.dataset.cm; view.querySelectorAll('[data-cm]').forEach(x => x.classList.toggle('on', x === b)); });
  view.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { S.czoom = +b.dataset.z; renderContrast(); });
  $('#cPhoto').onclick = async () => { const [f] = await pick('#photoIn'); if (!f) return; const k = 'me_' + uid(); await db.put('images', f, k); C.photo = k; await saveMeta('contrast'); renderContrast(); };
  $('#cUsePal') && ($('#cUsePal').onclick = async () => { C.photo = null; await saveMeta('contrast'); renderContrast(); });
  $('#cDone').onclick = () => history.back();
  if (srcKey) {
    const b = await db.get('images', srcKey); if (!b) return;
    const im = ML.trimBorders(await ML.loadImage(b, 2000)), cv = $('#cCv'); cv.width = im.width; cv.height = im.height;
    const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
    const marks = () => { x.drawImage(im, 0, 0); for (const k of ['skin', 'hair', 'eyes']) { const p = C[k + 'At']; if (p && C.atSrc === srcKey) { x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(p[0] * im.width, p[1] * im.height, Math.max(6, im.width * 0.012), 0, 7); x.stroke(); } } };
    marks();
    cv.onclick = e => {
      const r = cv.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      const lab = ML.sampleAt(im, fx, fy, S.cmode === 'eyes' ? 0.003 : 0.008);
      C[S.cmode] = labToHex(lab); C[S.cmode + 'At'] = [fx, fy]; C.atSrc = srcKey; saveMeta('contrast');
      marks(); showRes();
      view.querySelectorAll('[data-cm]').forEach(bt => { if (bt.dataset.cm === S.cmode) bt.innerHTML = `<i class="dot" style="background:${C[S.cmode]}"></i> ${bt.textContent.trim()}`; });
      const nxt = { skin: 'hair', hair: 'eyes', eyes: 'eyes' }[S.cmode]; if (nxt !== S.cmode) { S.cmode = nxt; view.querySelectorAll('[data-cm]').forEach(bt => bt.classList.toggle('on', bt.dataset.cm === nxt)); }
    };
  }
}

// Backup
async function saveBackup() {
  toast('Preparing backup…', 1500);
  const blob = await exportAll(), d = new Date();
  const name = `wardrobe-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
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
(async () => {
  try { await loadAll(); } catch (e) { view.innerHTML = `<p>Storage is not available here: ${esc(e.message)}</p>`; return; }
  render();
  if ('serviceWorker' in navigator && !inFrame && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
