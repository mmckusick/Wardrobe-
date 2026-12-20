// Local storage: IndexedDB on this phone only. Stores: items, images (blobs), meta (palette, settings).
const DB = 'wardrobe', VER = 2;
let dbp;
function open() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('images')) d.createObjectStore('images');
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      if (!d.objectStoreNames.contains('outfits')) d.createObjectStore('outfits', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('wears')) d.createObjectStore('wears', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (store, mode, fn) => {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
};
export const db = {
  get: (store, key) => tx(store, 'readonly', s => s.get(key)),
  put: (store, val, key) => tx(store, 'readwrite', s => key === undefined ? s.put(val) : s.put(val, key)),
  del: (store, key) => tx(store, 'readwrite', s => s.delete(key)),
  all: store => tx(store, 'readonly', s => s.getAll()),
  keys: store => tx(store, 'readonly', s => s.getAllKeys()),
  clear: store => tx(store, 'readwrite', s => s.clear()),
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const blobToData = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
const dataToBlob = async u => (await fetch(u)).blob();

// One-file backup: JSON with images embedded as data URLs.
export async function exportAll() {
  const [items, outfits, wears, metaKeys, imgKeys] = await Promise.all([db.all('items'), db.all('outfits'), db.all('wears'), db.keys('meta'), db.keys('images')]);
  const meta = {}; for (const k of metaKeys) meta[k] = await db.get('meta', k);
  const images = {};
  for (const k of imgKeys) { const v = await db.get('images', k); images[k] = v instanceof Blob ? await blobToData(v) : v; }
  return new Blob([JSON.stringify({ app: 'wardrobe', version: 2, exported: new Date().toString(), items, outfits, wears, meta, images })], { type: 'application/json' });
}
export async function importAll(file, onProgress) {
  const data = JSON.parse(await file.text());
  if (data.app !== 'wardrobe') throw new Error('This file is not a wardrobe backup.');
  await Promise.all(['items', 'images', 'meta', 'outfits', 'wears'].map(s => db.clear(s)));
  for (const it of data.items) await db.put('items', it);
  for (const o of data.outfits || []) await db.put('outfits', o);
  for (const w of data.wears || []) await db.put('wears', w);
  for (const [k, v] of Object.entries(data.meta)) await db.put('meta', v, k);
  const ks = Object.keys(data.images); let i = 0;
  for (const k of ks) { const v = data.images[k]; await db.put('images', typeof v === 'string' && v.startsWith('data:') ? await dataToBlob(v) : v, k); onProgress?.(++i / ks.length); }
  return data.items.length;
}
