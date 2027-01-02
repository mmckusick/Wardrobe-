// db.js
var DB = "wardrobe";
var VER = 2;
var dbp;
function open() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains("items")) d.createObjectStore("items", { keyPath: "id" });
      if (!d.objectStoreNames.contains("images")) d.createObjectStore("images");
      if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta");
      if (!d.objectStoreNames.contains("outfits")) d.createObjectStore("outfits", { keyPath: "id" });
      if (!d.objectStoreNames.contains("wears")) d.createObjectStore("wears", { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
var tx = async (store, mode, fn) => {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r) r.onsuccess = () => {
      out = r.result;
    };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
};
var db = {
  get: (store, key2) => tx(store, "readonly", (s) => s.get(key2)),
  put: (store, val, key2) => tx(store, "readwrite", (s) => key2 === void 0 ? s.put(val) : s.put(val, key2)),
  del: (store, key2) => tx(store, "readwrite", (s) => s.delete(key2)),
  all: (store) => tx(store, "readonly", (s) => s.getAll()),
  keys: (store) => tx(store, "readonly", (s) => s.getAllKeys()),
  clear: (store) => tx(store, "readwrite", (s) => s.clear())
};
var uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
var blobToData = (b) => new Promise((r) => {
  const f2 = new FileReader();
  f2.onload = () => r(f2.result);
  f2.readAsDataURL(b);
});
var dataToBlob = async (u) => (await fetch(u)).blob();
async function exportAll() {
  const [items, outfits, wears, metaKeys, imgKeys] = await Promise.all([db.all("items"), db.all("outfits"), db.all("wears"), db.keys("meta"), db.keys("images")]);
  const meta = {};
  for (const k of metaKeys) meta[k] = await db.get("meta", k);
  const images = {};
  for (const k of imgKeys) {
    const v = await db.get("images", k);
    images[k] = v instanceof Blob ? await blobToData(v) : v;
  }
  return new Blob([JSON.stringify({ app: "wardrobe", version: 2, exported: (/* @__PURE__ */ new Date()).toString(), items, outfits, wears, meta, images })], { type: "application/json" });
}
async function importAll(file, onProgress) {
  const data = JSON.parse(await file.text());
  if (data.app !== "wardrobe") throw new Error("This file is not a wardrobe backup.");
  await Promise.all(["items", "images", "meta", "outfits", "wears"].map((s) => db.clear(s)));
  for (const it of data.items) await db.put("items", it);
  for (const o of data.outfits || []) await db.put("outfits", o);
  for (const w of data.wears || []) await db.put("wears", w);
  for (const [k, v] of Object.entries(data.meta)) await db.put("meta", v, k);
  const ks = Object.keys(data.images);
  let i = 0;
  for (const k of ks) {
    const v = data.images[k];
    await db.put("images", typeof v === "string" && v.startsWith("data:") ? await dataToBlob(v) : v, k);
    onProgress?.(++i / ks.length);
  }
  return data.items.length;
}

// color.js
var srgbToLin = (c) => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
var LIN = new Float32Array(256).map((_, i) => srgbToLin(i));
var f = (t) => t > 8856e-6 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
function rgbToLab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function labToRgb(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => t ** 3 > 8856e-6 ? t ** 3 : (t - 16 / 116) / 7.787;
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
  let R = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let G = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let B = x * 0.0557 + y * -0.204 + z * 1.057;
  const g = (c) => {
    c = c <= 31308e-7 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255)));
  };
  return [g(R), g(G), g(B)];
}
var hexToRgb = (h) => {
  h = h.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
var rgbToHex = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
var hexToLab = (h) => rgbToLab(...hexToRgb(h));
var labToHex = (lab) => rgbToHex(...labToRgb(...lab));
function deltaE00([L1, a1, b1], [L2, a2, b2]) {
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  let hp1 = Math.atan2(b1, ap1) * deg;
  if (hp1 < 0) hp1 += 360;
  let hp2 = Math.atan2(b2, ap2) * deg;
  if (hp2 < 0) hp2 += 360;
  const dL = L2 - L1, dC = Cp2 - Cp1;
  let dh = 0;
  if (Cp1 * Cp2 !== 0) {
    dh = hp2 - hp1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * rad / 2);
  const Lb = (L1 + L2) / 2, Cpb = (Cp1 + Cp2) / 2;
  let hb = hp1 + hp2;
  if (Cp1 * Cp2 !== 0) {
    hb = Math.abs(hp1 - hp2) > 180 ? (hp1 + hp2 + (hp1 + hp2 < 360 ? 360 : -360)) / 2 : (hp1 + hp2) / 2;
  }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dTh = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpb ** 7 / (Cpb ** 7 + 25 ** 7));
  const Sl = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2);
  const Sc = 1 + 0.045 * Cpb, Sh = 1 + 0.015 * Cpb * T;
  const Rt = -Math.sin(2 * dTh * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}
var chroma = ([, a, b]) => Math.hypot(a, b);
var hue = ([, a, b]) => {
  let h = Math.atan2(b, a) * 180 / Math.PI;
  return h < 0 ? h + 360 : h;
};
var temperature = ([, a, b]) => {
  const C = Math.hypot(a, b);
  const p = a * Math.cos(80 * Math.PI / 180) + b * Math.sin(80 * Math.PI / 180);
  return Math.max(-1, Math.min(1, p / Math.max(C, 12)));
};
function colourName(lab) {
  const [L] = lab, C = chroma(lab), h = hue(lab), b = lab[2];
  if (C >= 2.5 && C < 12 && h >= 200 && h < 300 && L > 35) return L > 78 ? C < 5 ? "pale blue-grey" : "pale blue" : L > 62 ? "light blue" : L > 48 ? "denim blue" : "dark denim";
  if (C < 9) {
    if (L > 92) return "white";
    if (L > 82) return b > 4 ? "cream" : "off-white";
    if (L > 62) return b > 5 ? "beige" : "light grey";
    if (L > 42) return b > 5 ? "taupe" : "grey";
    if (L > 22) return b > 4 ? "dark brown" : "charcoal";
    return "black";
  }
  let n;
  if (h >= 345 || h < 25) n = L > 68 ? "pink" : L < 35 ? "burgundy" : C > 50 ? "red" : "rose";
  else if (h < 50) n = L < 32 ? "burgundy" : C < 30 && L < 55 ? "brown" : L > 62 ? C < 35 ? "peach" : "coral" : h < 45 && C > 58 ? "red" : L < 52 ? "rust" : "terracotta";
  else if (h < 75) n = L < 45 && C < 45 ? "brown" : C < 35 ? L > 72 ? "tan" : "camel" : C > 55 ? "orange" : "cognac";
  else if (h < 95) n = C < 25 ? L > 86 ? "cream" : L > 70 ? "beige" : "khaki" : L < 50 ? "olive" : C > 55 ? L > 85 ? "yellow" : "mustard" : "gold";
  else if (h < 118) n = L < 60 ? "olive" : C < 25 ? L > 85 ? "cream" : "khaki" : L > 85 ? "yellow" : "chartreuse";
  else if (h < 165) n = L < 38 ? "forest green" : L > 78 ? "mint" : C < 25 ? "sage" : "green";
  else if (h < 215) n = L > 75 ? "aqua" : L < 25 ? "deep teal" : "teal";
  else if (h < 300) n = h > 280 && L < 35 && lab[1] > 6 ? "indigo" : L < 30 ? "navy" : L > 75 ? C < 22 ? "light blue" : "sky blue" : C < 22 && L > 60 ? "light blue" : C < 22 ? h < 280 && L > 40 ? "denim blue" : "slate blue" : "blue";
  else if (h < 312 && L < 30) n = "navy";
  else n = L > 70 ? C < 30 ? "lavender" : "orchid" : L < 35 ? "plum" : h > 328 && C > 50 ? "magenta" : C < 25 ? "mauve" : "purple";
  const basic = ["pink", "red", "green", "teal", "blue", "purple", "orange", "yellow", "brown"];
  if (L > 78 && basic.includes(n)) return "light " + n;
  if (C < 20 && basic.includes(n)) return "muted " + n;
  if (C > 62 && L > 35 && !["magenta", "mustard", "red", "orange", "rust"].includes(n)) return "bright " + n;
  if (L > 78 && basic.includes(n)) return "light " + n;
  if (L < 30 && basic.includes(n)) return "deep " + n;
  return n;
}
function kmeans(pts, k = 6, iters = 12) {
  const n = pts.length / 3;
  if (!n) return [];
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
      if (d < d2[i]) d2[i] = d;
      sum += d2[i];
    }
    let r = (c * 7919 + 104729) % 1e3 / 1e3 * sum;
    for (idx = 0; idx < n - 1 && (r -= d2[idx]) > 0; idx++) ;
  }
  const asg = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (pts[i * 3] - cent[c][0]) ** 2 + (pts[i * 3 + 1] - cent[c][1]) ** 2 + (pts[i * 3 + 2] - cent[c][2]) ** 2;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      asg[i] = best;
      const A = acc[best];
      A[0] += pts[i * 3];
      A[1] += pts[i * 3 + 1];
      A[2] += pts[i * 3 + 2];
      A[3]++;
    }
    acc.forEach((A, c) => {
      if (A[3]) cent[c] = [A[0] / A[3], A[1] / A[3], A[2] / A[3]];
    });
    if (it === iters - 1) return cent.map((lab, c) => ({ lab, share: acc[c][3] / n })).filter((x) => x.share > 0).sort((x, y) => y.share - x.share);
  }
}
function mainColours(pts) {
  let cl = kmeans(pts, 7, 12);
  const out = [];
  for (const c of cl) {
    const m = out.find((o) => deltaE00(o.lab, c.lab) < 8);
    if (m) {
      const s = m.share + c.share;
      m.lab = m.lab.map((v, i) => (v * m.share + c.lab[i] * c.share) / s);
      m.share = s;
    } else out.push({ lab: [...c.lab], share: c.share });
  }
  out.sort((a, b) => b.share - a.share);
  const kept = out.filter((o) => o.share >= 0.06).slice(0, 3);
  const tot = kept.reduce((s, o) => s + o.share, 0) || 1;
  return kept.map((o) => ({ hex: labToHex(o.lab), share: Math.round(o.share / tot * 100) / 100 }));
}
var mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
var quant = (a, q) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};
function paletteProfile(palette) {
  const every = palette.cards.flatMap((c) => c.swatches.map((hex) => ({ hex, lab: hexToLab(hex), role: c.role })));
  const all = every.filter((s) => s.role === "main" || s.role === "neutral");
  const avoid = every.filter((s) => s.role === "avoid"), caution = every.filter((s) => s.role === "caution");
  const main = all.filter((s) => s.role === "main");
  const neutrals = all.filter((s) => s.role === "neutral");
  const base2 = main.length ? main : all;
  if (!base2.length) return null;
  const Ls = all.map((s) => s.lab[0]), Cs = base2.map((s) => chroma(s.lab)), Ts = base2.filter((s) => chroma(s.lab) > 12).map((s) => temperature(s.lab));
  return {
    all,
    main,
    neutrals,
    avoid,
    caution,
    combine: palette.combine !== false,
    L: [quant(Ls, 0.1), quant(Ls, 0.9)],
    C: [quant(Cs, 0.1), quant(Cs, 0.9)],
    T: Ts.length ? mean(Ts) : 0,
    Tspread: Ts.length ? Math.max(0.25, quant(Ts, 0.9) - quant(Ts, 0.1)) : 2
  };
}
var NEAR_FACE = ["top", "sweater", "dress", "jacket", "coat", "accessory"];
function scoreColour(hex, prof, contrast2) {
  const lab = hexToLab(hex), C = chroma(lab), L = lab[0], T = temperature(lab);
  const neutral = C < 9;
  let pool = prof.all;
  if (!prof.combine) pool = neutral && prof.neutrals.length ? prof.neutrals : prof.main.length ? prof.main : prof.all;
  let best = null, dmin = Infinity;
  for (const s of pool) {
    const d = deltaE00(lab, s.lab);
    if (d < dmin) {
      dmin = d;
      best = s;
    }
  }
  const dist = Math.max(0, Math.min(100, 100 - Math.max(0, dmin - 3) * 4.5));
  const out = (v, [lo, hi]) => v < lo ? v - lo : v > hi ? v - hi : 0;
  const dL = out(L, prof.L), dC = neutral ? 0 : out(C, prof.C);
  const dT = neutral ? 0 : prof.Tspread < 1.2 ? T - prof.T : 0;
  const devs = { L: dL / 18, C: dC / 16, T: Math.abs(dT) > prof.Tspread / 2 ? (Math.abs(dT) - prof.Tspread / 2) / 0.5 * Math.sign(dT) : 0 };
  if (dmin < 4) {
    devs.L = devs.C = devs.T = 0;
  }
  const charScore = Math.max(0, Math.min(100, 100 - 22 * (Math.abs(devs.L) + Math.abs(devs.C) + Math.abs(devs.T))));
  const w = neutral && prof.neutrals.length ? 0.85 : 0.65;
  let score = Math.round(w * dist + (1 - w) * charScore);
  const near = (list) => {
    let m = Infinity, h = null;
    for (const s of list) {
      const d = deltaE00(lab, s.lab);
      if (d < m) {
        m = d;
        h = s.hex;
      }
    }
    return { d: m, hex: h };
  };
  const av = near(prof.avoid), ca = near(prof.caution);
  let flag = "";
  if (av.d < 7 && av.d < dmin) {
    score = Math.min(score, 35);
    flag = "close to a colour on your avoid list";
  } else if (ca.d < 7 && ca.d < dmin) {
    score = Math.min(score, 60);
    flag = "close to your use-with-caution colours";
  }
  const name = colourName(lab);
  const bits = [];
  if (flag) bits.push(flag);
  if (dmin < 4) bits.push("matches one of your swatches");
  else if (dmin < 7) {
    bits.push("close to your palette");
    devs.L = devs.C = devs.T = 0;
  } else if (dmin < 13) bits.push("near your palette");
  if (devs.C > 0.4) bits.push("brighter than your palette");
  else if (devs.C < -0.4) bits.push("more muted than your palette");
  if (devs.L > 0.4) bits.push("lighter than your palette");
  else if (devs.L < -0.4) bits.push("darker than your palette");
  if (devs.T > 0.3) bits.push("warmer than your palette");
  else if (devs.T < -0.3) bits.push("cooler than your palette");
  if (!bits.length) bits.push(dmin < 18 ? "in your range, though no swatch is very close" : "far from your swatches");
  let faceNote = "";
  if (devs.C > 0.8) faceNote = "may be too bright next to your face";
  else if (contrast2 === "low" && (L < 22 || L > 94)) faceNote = "strong next to your face for low contrast";
  else if (contrast2 === "high" && C < 15 && L > 40 && L < 75) faceNote = "may look washed out next to your face";
  return { hex, name, score, flag, flagHex: flag ? av.d < 7 && av.d < dmin ? av.hex : ca.hex : null, dist: Math.round(dist), charScore: Math.round(charScore), dmin: Math.round(dmin * 10) / 10, nearest: best?.hex, reason: `${name}, ${bits.join(", ")}`, faceNote };
}
function scoreItem(item, prof, contrast2) {
  if (!prof || !item.colours?.length) return null;
  const cs = item.colours.map((c) => ({ ...scoreColour(c.hex, prof, contrast2), share: c.share }));
  const tot = cs.reduce((s, c) => s + c.share, 0) || 1;
  const score = Math.round(cs.reduce((s, c) => s + c.score * c.share, 0) / tot);
  const nearFace = NEAR_FACE.includes(item.category);
  const faceNotes = nearFace ? cs.filter((c) => c.faceNote && c.share > 0.25).map((c) => `${c.name}: ${c.faceNote}`) : [];
  return { score, colours: cs, faceNotes, label: score >= 80 ? "Great fit" : score >= 65 ? "Good fit" : score >= 50 ? "Mixed" : "Off-palette" };
}
function contrastLevel(s) {
  if (!s?.skin || !s?.hair) return null;
  const Ls = hexToLab(s.skin)[0], Lh = hexToLab(s.hair)[0];
  let v = Math.abs(Ls - Lh);
  if (s.eyes) v = Math.max(v, 0.7 * Math.abs(Ls - hexToLab(s.eyes)[0]));
  return { value: Math.round(v), level: v < 25 ? "low" : v < 45 ? "medium" : "high" };
}

// ml.js
var ortP = null;
var segP = null;
var clsP = null;
var base = new URL("./", import.meta.url).href;
function ort() {
  if (!ortP) ortP = import("./ort.wasm.min.mjs").then((o) => {
    o.env.wasm.wasmPaths = base;
    o.env.wasm.numThreads = 1;
    o.env.wasm.proxy = false;
    return o;
  });
  return ortP;
}
async function session(file) {
  const o = await ort();
  return o.InferenceSession.create(base + file, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
}
function warmUp() {
  segP ||= session("u2netp.onnx");
  clsP ||= session("mobilenetv2.onnx");
  return Promise.all([segP, clsP]);
}
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
async function loadImage(file, max = 1024) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * s), Math.round(bmp.height * s));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}
async function removeBackground(img) {
  segP ||= session("u2netp.onnx");
  const [o, sess] = await Promise.all([ort(), segP]);
  const S2 = 320, c = canvas(S2, S2), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, S2, S2);
  const d = x.getImageData(0, 0, S2, S2).data;
  let mx = 1;
  for (let i = 0; i < d.length; i += 4) mx = Math.max(mx, d[i], d[i + 1], d[i + 2]);
  const mean2 = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const t = new Float32Array(3 * S2 * S2);
  for (let p = 0; p < S2 * S2; p++) for (let k = 0; k < 3; k++) t[k * S2 * S2 + p] = (d[p * 4 + k] / mx - mean2[k]) / std[k];
  const inName = sess.inputNames[0];
  const res = await sess.run({ [inName]: new o.Tensor("float32", t, [1, 3, S2, S2]) });
  const out = res[sess.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (const v of out) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const m = canvas(S2, S2), mx2 = m.getContext("2d"), md = mx2.createImageData(S2, S2);
  for (let p = 0; p < S2 * S2; p++) {
    const v = Math.round((out[p] - lo) / (hi - lo || 1) * 255);
    md.data[p * 4] = md.data[p * 4 + 1] = md.data[p * 4 + 2] = v;
    md.data[p * 4 + 3] = 255;
  }
  mx2.putImageData(md, 0, 0);
  const W = img.width, H = img.height, big = canvas(W, H), bx = big.getContext("2d", { willReadFrequently: true });
  bx.imageSmoothingQuality = "high";
  bx.drawImage(m, 0, 0, W, H);
  const bd = bx.getImageData(0, 0, W, H).data, mask = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const v = bd[p * 4] / 255;
    mask[p] = Math.max(0, Math.min(1, (v - 0.15) / 0.55));
  }
  return mask;
}
function renderCutout(img, mask) {
  const W = img.width, H = img.height, c = canvas(W, H), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, W, H);
  for (let p = 0; p < W * H; p++) id.data[p * 4 + 3] = Math.round(id.data[p * 4 + 3] * mask[p]);
  x.putImageData(id, 0, 0);
  return c;
}
function bbox(mask, W, H, thr = 0.5) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > thr) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return { x: 0, y: 0, w: W, h: H };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function trimmed(cut, mask, max = 800, pad = 0.04) {
  const b = bbox(mask, cut.width, cut.height);
  const p = Math.round(Math.max(b.w, b.h) * pad);
  const sx = Math.max(0, b.x - p), sy = Math.max(0, b.y - p), sw = Math.min(cut.width - sx, b.w + 2 * p), sh = Math.min(cut.height - sy, b.h + 2 * p);
  const s = Math.min(1, max / Math.max(sw, sh));
  const c = canvas(Math.max(1, Math.round(sw * s)), Math.max(1, Math.round(sh * s)));
  c.getContext("2d").drawImage(cut, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
function coloursFromCutout(img, mask) {
  const W = img.width, H = img.height;
  const d = img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const r = Math.max(2, Math.round(Math.min(W, H) * 0.015)), inside = (p) => mask[p] > 0.85;
  const idx = [];
  for (let y = r; y < H - r; y++) for (let x = r; x < W - r; x++) {
    const p = y * W + x;
    if (inside(p) && inside(p - r) && inside(p + r) && inside(p - r * W) && inside(p + r * W)) idx.push(p);
  }
  if (idx.length < 200) {
    for (let p = 0; p < W * H; p++) if (mask[p] > 0.85) idx.push(p);
  }
  const step = Math.max(1, Math.floor(idx.length / 8e3));
  const pts = [];
  for (let i = 0; i < idx.length; i += step) {
    const p = idx[i] * 4;
    pts.push(...rgbToLab(d[p], d[p + 1], d[p + 2]));
  }
  return fabricColours(new Float32Array(pts));
}
function fabricColours(pts) {
  const n = pts.length / 3;
  if (!n) return [];
  const f2 = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    f2[i * 3] = pts[i * 3] * 0.45;
    f2[i * 3 + 1] = pts[i * 3 + 1];
    f2[i * 3 + 2] = pts[i * 3 + 2];
  }
  const assign = kmeansAssign(f2, 6, 14);
  const groups = [];
  for (let c = 0; c < assign.k; c++) {
    const mem = [];
    for (let i = 0; i < n; i++) if (assign.lab[i] === c) mem.push(i);
    if (mem.length < n * 0.03) continue;
    const Ls = mem.map((i) => pts[i * 3]).sort((a, b) => a - b), q = (t) => Ls[Math.min(Ls.length - 1, Math.floor(t * Ls.length))];
    const lo = q(0.7), hi = q(0.97), mlo = q(0.3), mhi = q(0.85);
    let sL = 0, m = 0, sa = 0, sb = 0, k = 0;
    for (const i of mem) {
      const L = pts[i * 3];
      if (L >= lo && L <= hi) {
        sL += L;
        m++;
      }
      if (L >= mlo && L <= mhi) {
        sa += pts[i * 3 + 1];
        sb += pts[i * 3 + 2];
        k++;
      }
    }
    if (!m || !k) continue;
    groups.push({ lab: [sL / m, sa / k, sb / k], share: mem.length / n });
  }
  const C = (l) => Math.hypot(l[1], l[2]), Hh = (l) => (Math.atan2(l[2], l[1]) * 180 / Math.PI + 360) % 360;
  const sameColour = (A, B) => {
    if (deltaE00(A, B) < 9) return true;
    const ca = C(A), cb = C(B);
    if (ca < 8 && cb < 8) return Math.abs(A[0] - B[0]) < 24;
    if (ca < 8 || cb < 8) return false;
    let dh = Math.abs(Hh(A) - Hh(B));
    dh = Math.min(dh, 360 - dh);
    return dh < 16 && Math.max(ca, cb) / Math.min(ca, cb) < 1.6 && Math.abs(A[0] - B[0]) < 22;
  };
  groups.sort((a, b) => b.share - a.share);
  const out = [];
  for (const g of groups) {
    const m = out.find((o) => sameColour(o.lab, g.lab));
    if (m) {
      if (g.lab[0] > m.lab[0] && g.share > m.share * 0.5) m.lab = m.lab.map((v, i) => (v * m.share + g.lab[i] * g.share) / (m.share + g.share));
      m.share += g.share;
    } else out.push({ ...g });
  }
  out.sort((a, b) => b.share - a.share);
  const kept = out.filter((o) => o.share >= 0.07).slice(0, 3), tot = kept.reduce((s, o) => s + o.share, 0) || 1;
  return kept.map((o) => ({ hex: labToHex(o.lab), share: Math.round(o.share / tot * 100) / 100 }));
}
function kmeansAssign(f2, k, iters) {
  const n = f2.length / 3;
  k = Math.min(k, n);
  const cent = [], d2 = new Float32Array(n).fill(Infinity);
  let idx = Math.floor(n / 2);
  for (let c = 0; c < k; c++) {
    cent.push([f2[idx * 3], f2[idx * 3 + 1], f2[idx * 3 + 2]]);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const dd = (f2[i * 3] - cent[c][0]) ** 2 + (f2[i * 3 + 1] - cent[c][1]) ** 2 + (f2[i * 3 + 2] - cent[c][2]) ** 2;
      if (dd < d2[i]) d2[i] = dd;
      sum += d2[i];
    }
    let t = sum * ((c * 0.618 + 0.37) % 1);
    idx = 0;
    for (let i = 0; i < n; i++) {
      t -= d2[i];
      if (t <= 0) {
        idx = i;
        break;
      }
    }
  }
  const lab = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const dd = (f2[i * 3] - cent[c][0]) ** 2 + (f2[i * 3 + 1] - cent[c][1]) ** 2 + (f2[i * 3 + 2] - cent[c][2]) ** 2;
        if (dd < bd) {
          bd = dd;
          best = c;
        }
      }
      lab[i] = best;
    }
    const s = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const S2 = s[lab[i]];
      S2[0] += f2[i * 3];
      S2[1] += f2[i * 3 + 1];
      S2[2] += f2[i * 3 + 2];
      S2[3]++;
    }
    s.forEach((S2, c) => {
      if (S2[3]) cent[c] = [S2[0] / S2[3], S2[1] / S2[3], S2[2] / S2[3]];
    });
  }
  return { lab, k };
}
function autoGains(img, mask) {
  const W = img.width, H = img.height, d = img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const ys = [], step = Math.max(1, Math.floor(W * H / 6e4));
  for (let p = 0; p < W * H; p += step) if (!mask || mask[p] < 0.2) ys.push([0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2], p]);
  if (ys.length < 300) return null;
  ys.sort((a, b) => b[0] - a[0]);
  const mean2 = (list) => {
    const r = [0, 0, 0];
    for (const [, p] of list) for (let k = 0; k < 3; k++) r[k] += d[p * 4 + k];
    return r.map((v) => v / list.length);
  };
  const itemHi = (() => {
    if (!mask) return 200;
    const v = [];
    for (let p = 0; p < W * H; p += step) if (mask[p] > 0.5) v.push(Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]));
    v.sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length * 0.95)] : 200;
  })();
  const finish = (ref2, target, cap, maxTint) => {
    const g = ref2.map((v) => target / Math.max(v, 1));
    const gm = (g[0] + g[1] + g[2]) / 3;
    g.forEach((v, k) => g[k] = v / gm);
    const lift = Math.max(1, Math.min(cap, gm, 245 / (Math.max(...g) * itemHi)));
    g.forEach((v, k) => g[k] = v * lift);
    const lo = Math.min(...g), hi = Math.max(...g);
    if (hi / lo > maxTint) return null;
    if (Math.abs(g[0] - 1) < 0.04 && Math.abs(g[1] - 1) < 0.04 && Math.abs(g[2] - 1) < 0.04) return null;
    return g;
  };
  const top2 = ys.slice(Math.floor(ys.length * 5e-3), Math.max(20, Math.floor(ys.length * 0.04)));
  const ref = mean2(top2), lab = rgbToLab(...ref.map(Math.round)), C = Math.hypot(lab[1], lab[2]);
  if (lab[0] >= 50 && C <= 14) {
    const g = finish(ref, 228, 1.4, 1.3);
    if (g) return g;
  }
  const mid = ys.slice(Math.floor(ys.length * 0.2), Math.floor(ys.length * 0.8)), mref = mean2(mid), mlab = rgbToLab(...mref.map(Math.round)), mC = Math.hypot(mlab[1], mlab[2]);
  if (mlab[0] >= 25 && mC <= 8) {
    const avg = (mref[0] + mref[1] + mref[2]) / 3;
    const g = finish(mref, Math.min(avg * 1.25, 215), 1.3, 1.2);
    if (g) return g;
  }
  if (itemHi < 175) {
    const l = Math.min(1.3, 235 / itemHi);
    if (l > 1.04) return [l, l, l];
  }
  return null;
}
function applyGains(img, g) {
  const c = canvas(img.width, img.height), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height), p = id.data;
  for (let i = 0; i < p.length; i += 4) {
    p[i] = Math.min(255, p[i] * g[0]);
    p[i + 1] = Math.min(255, p[i + 1] * g[1]);
    p[i + 2] = Math.min(255, p[i + 2] * g[2]);
  }
  x.putImageData(id, 0, 0);
  return c;
}
var MAP = {
  610: "top",
  459: "top",
  638: "top",
  639: "top",
  887: "top",
  445: "top",
  474: "cardigan",
  841: "sweater",
  911: "sweater",
  608: "pants",
  842: "pants",
  697: "pants",
  655: "skirt",
  689: "skirt",
  601: "skirt",
  775: "skirt",
  578: "dress",
  399: "dress",
  614: "dress",
  400: "dress",
  617: "jacket",
  652: "jacket",
  834: "jacket",
  465: "jacket",
  869: "coat",
  568: "coat",
  501: "coat",
  735: "coat",
  514: "shoes",
  502: "shoes",
  630: "shoes",
  770: "shoes",
  774: "shoes",
  806: "shoes",
  748: "bag",
  414: "bag",
  636: "bag",
  893: "bag",
  728: "bag",
  824: "accessory",
  552: "accessory",
  679: "accessory",
  836: "accessory",
  837: "accessory",
  457: "accessory",
  906: "accessory",
  658: "accessory",
  452: "accessory",
  515: "accessory",
  808: "accessory",
  464: "accessory",
  531: "accessory",
  879: "accessory"
};
async function guessType(cutout, mask) {
  clsP ||= session("mobilenetv2.onnx");
  const [o, sess] = await Promise.all([ort(), clsP]);
  const b = bbox(mask, cutout.width, cutout.height);
  const S2 = 224, c = canvas(S2, S2), x = c.getContext("2d", { willReadFrequently: true });
  x.fillStyle = "#fff";
  x.fillRect(0, 0, S2, S2);
  const s = 0.9 * S2 / Math.max(b.w, b.h), w = b.w * s, h = b.h * s;
  x.drawImage(cutout, b.x, b.y, b.w, b.h, (S2 - w) / 2, (S2 - h) / 2, w, h);
  const d = x.getImageData(0, 0, S2, S2).data;
  const mean2 = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225], t = new Float32Array(3 * S2 * S2);
  for (let p = 0; p < S2 * S2; p++) for (let k = 0; k < 3; k++) t[k * S2 * S2 + p] = (d[p * 4 + k] / 255 - mean2[k]) / std[k];
  const res = await sess.run({ [sess.inputNames[0]]: new o.Tensor("float32", t, [1, 3, S2, S2]) });
  const logits = res[sess.outputNames[0]].data;
  let mx = -Infinity;
  for (const v of logits) mx = Math.max(mx, v);
  let sum = 0;
  const pr = Array.from(logits, (v) => {
    const e = Math.exp(v - mx);
    sum += e;
    return e;
  });
  const by = {};
  let clothing = 0;
  for (const [i, t2] of Object.entries(MAP)) {
    const p = pr[i] / sum;
    by[t2] = (by[t2] || 0) + p;
    clothing += p;
  }
  const ar = b.h / b.w;
  const shape = { pants: ar > 1.6 ? 1.4 : 1, dress: ar > 1.5 ? 1.3 : 1, coat: ar > 1.3 ? 1.2 : 1, shoes: ar < 0.9 ? 1.4 : 0.8, bag: ar < 1.2 ? 1.2 : 0.9 };
  if (by.cardigan) {
    const others = Object.entries(by).filter(([t2]) => t2 !== "cardigan").reduce((s2, [, p]) => s2 + p, 0);
    if (by.cardigan < 0.55 * (by.cardigan + others) || by.cardigan < 0.35) {
      by.sweater = (by.sweater || 0) + by.cardigan * 0.6;
      by.top = (by.top || 0) + by.cardigan * 0.4;
      delete by.cardigan;
    }
  }
  const list = Object.entries(by).map(([type, p]) => ({ type, p: p * (shape[type] || 1) }));
  const tot = list.reduce((s2, l) => s2 + l.p, 0) || 1;
  list.forEach((l) => l.p /= tot);
  list.sort((a, b2) => b2.p - a.p);
  return { list, confident: clothing > 0.15 && list[0]?.p > 0.45 };
}
function extractSwatches(img) {
  const S2 = Math.min(1, 1400 / Math.max(img.width, img.height));
  const W = Math.round(img.width * S2), H = Math.round(img.height * S2);
  const c = canvas(W, H), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, W, H);
  const data = x.getImageData(0, 0, W, H).data;
  let groups = findSwatchGroups(data, W, H);
  const discs = findDiscGroups(data, W, H);
  const count = (gs) => gs.reduce((n, g) => n + g.swatches.length, 0);
  if (count(discs) > count(groups)) groups = discs;
  groups.forEach((g) => g.swatches.forEach((s) => {
    s.box = [s.x0 / W, s.y0 / H, (s.x1 - s.x0 + 1) / W, (s.y1 - s.y0 + 1) / H];
  }));
  return groups;
}
function findSwatchGroups(d, W, H) {
  const N = W * H, lab = new Float32Array(N * 3);
  for (let p = 0; p < N; p++) lab.set(rgbToLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]), p * 3);
  const lbl = new Int32Array(N).fill(-1), q = new Int32Array(N), regions = [];
  for (let s0 = 0; s0 < N; s0++) {
    if (lbl[s0] >= 0) continue;
    const id = regions.length;
    let qh = 0, qt = 0;
    q[qt++] = s0;
    lbl[s0] = id;
    let sL = 0, sa = 0, sb = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, border = 0;
    while (qh < qt) {
      const p = q[qh++], px = p % W, py = p / W | 0;
      sL += lab[p * 3];
      sa += lab[p * 3 + 1];
      sb += lab[p * 3 + 2];
      n++;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
      if (px === 0 || py === 0 || px === W - 1 || py === H - 1) border++;
      const mL = sL / n, ma = sa / n, mb = sb / n;
      for (let k = 0; k < 4; k++) {
        let nb;
        if (k === 0) {
          if (px === 0) continue;
          nb = p - 1;
        } else if (k === 1) {
          if (px === W - 1) continue;
          nb = p + 1;
        } else if (k === 2) {
          if (py === 0) continue;
          nb = p - W;
        } else {
          if (py === H - 1) continue;
          nb = p + W;
        }
        if (lbl[nb] >= 0) continue;
        const dl = lab[nb * 3] - mL, da = lab[nb * 3 + 1] - ma, db2 = lab[nb * 3 + 2] - mb;
        const dn = Math.abs(lab[nb * 3] - lab[p * 3]) + Math.abs(lab[nb * 3 + 1] - lab[p * 3 + 1]) + Math.abs(lab[nb * 3 + 2] - lab[p * 3 + 2]);
        if (dl * dl + da * da + db2 * db2 < 64 && dn < 7) {
          lbl[nb] = id;
          q[qt++] = nb;
        }
      }
    }
    regions.push({ n, lab: [sL / n, sa / n, sb / n], x0, y0, x1, y1, border });
  }
  const minA = Math.max(60, N * 6e-4), maxA = N * 0.02;
  const sw = regions.filter((r) => {
    const bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1, ar = bw / bh;
    return r.n >= minA && r.n <= maxA && r.border === 0 && ar > 0.4 && ar < 2.5 && r.n / (bw * bh) > 0.86;
  });
  const par = sw.map((_, i) => i), find = (i) => par[i] === i ? i : par[i] = find(par[i]);
  for (let i = 0; i < sw.length; i++) for (let j = i + 1; j < sw.length; j++) {
    const a = sw[i], b = sw[j];
    const aw = a.x1 - a.x0, ah = a.y1 - a.y0, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    if (Math.max(aw * ah, bw * bh) / Math.max(1, Math.min(aw * ah, bw * bh)) > 2.2) continue;
    const gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
    const ovY = -gy / Math.min(ah, bh), ovX = -gx / Math.min(aw, bw);
    const m = Math.min(aw, ah, bw, bh);
    if (ovY > 0.5 && gx < 0.6 * m || ovX > 0.5 && gy < 0.45 * m) par[find(i)] = find(j);
  }
  const map = /* @__PURE__ */ new Map();
  sw.forEach((r, i) => {
    const k = find(i);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  });
  const all = [...map.values()];
  const singles = all.filter((g) => g.length === 1).map((g) => g[0]);
  const stats = (x0, y0, x1, y1) => {
    let n = 0;
    const m = [0, 0, 0], q2 = [0, 0, 0];
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
      const p = (y * W + x) * 3;
      for (let k = 0; k < 3; k++) {
        m[k] += lab[p + k];
        q2[k] += lab[p + k] ** 2;
      }
      n++;
    }
    if (!n) return null;
    const mean2 = m.map((v) => v / n), sd = q2.map((v, k) => Math.sqrt(Math.max(0, v / n - mean2[k] ** 2)));
    return { mean: mean2, sd };
  };
  const de2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const groups0 = all.filter((g) => g.length >= 2);
  for (const g of groups0) {
    const rows = [];
    for (const r of g.sort((a, b) => a.y0 - b.y0)) {
      const row = rows.find((rw) => Math.abs(rw[0].y0 - r.y0) < (r.y1 - r.y0) * 0.5);
      row ? row.push(r) : rows.push([r]);
    }
    for (const row of rows) {
      if (row.length < 2) continue;
      row.sort((a, b) => a.x0 - b.x0);
      const dxs = row.slice(1).map((r, i) => r.x0 - row[i].x0).sort((a, b) => a - b);
      const pitch = dxs[dxs.length >> 1];
      const w = Math.round(row.reduce((s, r) => s + r.x1 - r.x0, 0) / row.length);
      const y0 = Math.round(row.reduce((s, r) => s + r.y0, 0) / row.length), y1 = Math.round(row.reduce((s, r) => s + r.y1, 0) / row.length);
      const gutterBg = (xa, xb) => stats(Math.round((xa + xb) / 2) - 1, y0 + Math.round((y1 - y0) * 0.2), Math.round((xa + xb) / 2) + 1, y1 - Math.round((y1 - y0) * 0.2));
      const g2 = pitch - w;
      const taken = groups0.filter((o) => o !== g).flat();
      const trySlot = (sx) => {
        if (sx < 2 || sx + w >= W - 2) return "stop";
        if (taken.some((t) => t.x0 < sx + w && t.x1 > sx && t.y0 < y1 && t.y1 > y0)) return "stop";
        const hit = singles.find((sg) => !sg.used && Math.abs(sg.x0 - sx) < pitch * 0.35 && Math.abs(sg.y0 - y0) < (y1 - y0) * 0.4);
        if (hit) {
          hit.used = true;
          return hit;
        }
        const ix = Math.round(w * 0.2), iy = Math.round((y1 - y0) * 0.2);
        const st = stats(sx + ix, y0 + iy, sx + w - ix, y1 - iy);
        const lx = Math.round(sx - g2 / 2), rx = Math.round(sx + w + g2 / 2);
        const bl = stats(lx - 1, y0 + iy, lx + 1, y1 - iy), br = stats(rx - 1, y0 + iy, rx + 1, y1 - iy);
        if (!st || !bl || !br || st.sd[0] > 4) return null;
        if (de2(st.mean, bl.mean) < 2.5 || de2(st.mean, br.mean) < 2.5) return null;
        const vg = Math.max(3, Math.round(g2 / 2)), ba = stats(sx + ix, y0 - vg - 1, sx + w - ix, y0 - vg + 1), bb = stats(sx + ix, y1 + vg - 1, sx + w - ix, y1 + vg + 1);
        if (ba && bb && de2(st.mean, ba.mean) < 2.5 && de2(st.mean, bb.mean) < 2.5) return null;
        return { n: 0, lab: st.mean, x0: sx, y0, x1: sx + w, y1, border: 0, filled: true };
      };
      const added = [];
      for (let i = 1; i < row.length; i++) {
        const gap = row[i].x0 - row[i - 1].x0;
        for (let k = 1; gap > pitch * (k + 0.5); k++) {
          const s2 = trySlot(row[i - 1].x0 + Math.round(pitch * k));
          if (s2 && s2 !== "stop") added.push(s2);
        }
      }
      for (const dir of [1, -1]) {
        let edge = dir > 0 ? row[row.length - 1] : row[0], misses = 0;
        for (let k = 1; k <= 4 && misses < 2; k++) {
          const s2 = trySlot(edge.x0 + dir * Math.round(pitch * k));
          if (s2 === "stop") break;
          if (s2) {
            added.push(s2);
            edge = s2;
            k = 0;
            misses = 0;
          } else misses++;
        }
      }
      g.push(...added);
    }
  }
  const groups = groups0.map((g) => {
    const rowH = Math.min(...g.map((r) => r.y1 - r.y0)) * 0.5;
    g.sort((a, b) => Math.abs(a.y0 - b.y0) > rowH ? a.y0 - b.y0 : a.x0 - b.x0);
    const y = Math.min(...g.map((r) => r.y0)), x = Math.min(...g.map((r) => r.x0));
    return { y, x, swatches: g };
  });
  groups.sort((a, b) => Math.abs(a.y - b.y) > H * 0.02 ? a.y - b.y : a.x - b.x);
  return groups;
}
function findDiscGroups(d, W, H) {
  const N = W * H, lab = new Float32Array(N * 3);
  for (let p = 0; p < N; p++) lab.set(rgbToLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]), p * 3);
  const bins = /* @__PURE__ */ new Map(), key2 = (p) => `${Math.round(lab[p * 3] / 4)},${Math.round(lab[p * 3 + 1] / 4)},${Math.round(lab[p * 3 + 2] / 4)}`;
  for (let p = 0; p < N; p += 2) {
    const k = key2(p);
    bins.set(k, (bins.get(k) || 0) + 2);
  }
  const bg = [...bins].filter(([, n]) => n > N * 0.012).map(([k]) => k.split(",").map((v) => +v * 4));
  if (!bg.length) return [];
  const isBg = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const L = lab[p * 3], A = lab[p * 3 + 1], B = lab[p * 3 + 2];
    for (const c of bg) if ((L - c[0]) ** 2 + (A - c[1]) ** 2 + (B - c[2]) ** 2 < 49) {
      isBg[p] = 1;
      break;
    }
  }
  const lbl = new Int32Array(N).fill(-1), q = new Int32Array(N), comps = [];
  for (let s0 = 0; s0 < N; s0++) {
    if (lbl[s0] >= 0) continue;
    const id = comps.length, b = isBg[s0];
    let qh = 0, qt = 0;
    q[qt++] = s0;
    lbl[s0] = id;
    let n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (qh < qt) {
      const p = q[qh++], px = p % W, py = p / W | 0;
      n++;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy || b && dx && dy) continue;
        const nx = px + dx, ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nb = ny * W + nx;
        if (lbl[nb] >= 0 || isBg[nb] !== b) continue;
        lbl[nb] = id;
        q[qt++] = nb;
      }
    }
    comps.push({ id, bg: b, n, x0, y0, x1, y1 });
  }
  const minS = Math.max(18, Math.min(W, H) * 0.02), maxS = Math.max(W, H) * 0.14, sw = [];
  for (const c of comps) {
    if (c.bg) continue;
    const w = c.x1 - c.x0 + 1, h = c.y1 - c.y0 + 1, ar = w / h, fill = c.n / (w * h);
    if (w < minS || h < minS || w > maxS || h > maxS) continue;
    const round = ar > 0.75 && ar < 1.33 && fill > 0.68 && fill < 0.9, rect = ar > 0.45 && ar < 2.2 && fill >= 0.9;
    if (!round && !rect) continue;
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, rx = w * 0.3, ry = h * 0.3, Ls = [], As = [], Bs = [];
    for (let y = Math.round(cy - ry); y <= cy + ry; y++) for (let x = Math.round(cx - rx); x <= cx + rx; x++) {
      const p = y * W + x;
      if (lbl[p] !== c.id) continue;
      Ls.push(lab[p * 3]);
      As.push(lab[p * 3 + 1]);
      Bs.push(lab[p * 3 + 2]);
    }
    if (Ls.length < 20) continue;
    const med = (a) => a.sort((m2, n) => m2 - n)[a.length >> 1];
    const votes = /* @__PURE__ */ new Map(), m = Math.max(3, Math.round(Math.min(w, h) * 0.12));
    for (const [x, y] of [[c.x0 - m, cy], [c.x1 + m, cy], [cx, c.y0 - m], [cx, c.y1 + m], [c.x0 - m, c.y0 - m], [c.x1 + m, c.y1 + m], [c.x0 - m, c.y1 + m], [c.x1 + m, c.y0 - m]]) {
      const X = Math.round(x), Y = Math.round(y);
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const l = lbl[Y * W + X];
      if (comps[l].bg) votes.set(l, (votes.get(l) || 0) + 1);
    }
    const panel = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
    sw.push({ n: c.n, lab: [med(Ls), med(As), med(Bs)], x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, border: 0, panel, size: Math.sqrt(w * h) });
  }
  const ovY = (a, b) => (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)) / Math.min(a.y1 - a.y0, b.y1 - b.y0);
  const ovX = (a, b) => (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) / Math.min(a.x1 - a.x0, b.x1 - b.x0);
  const same = (a, b) => Math.max(a.size, b.size) / Math.min(a.size, b.size) < 1.35;
  const right = sw.map((a) => {
    let best = null;
    for (const b of sw) if (b !== a && same(a, b) && ovY(a, b) > 0.5 && b.x0 > a.x0) {
      const g = b.x0 - a.x1;
      if (!best || g < best.g) best = { b, g };
    }
    return best;
  });
  const below = sw.map((a) => {
    let best = null;
    for (const b of sw) if (b !== a && same(a, b) && ovX(a, b) > 0.4 && b.y0 > a.y0) {
      const g = b.y0 - a.y1;
      if (!best || g < best.g) best = { b, g };
    }
    return best;
  });
  const medOf = (v) => {
    v = v.filter((x) => x != null).sort((m, n) => m - n);
    return v.length ? v[v.length >> 1] : null;
  };
  const par = sw.map((_, i) => i), find = (i) => par[i] === i ? i : par[i] = find(par[i]), idx = new Map(sw.map((s, i) => [s, i]));
  sw.forEach((a, i) => {
    const r = right[i], dn = below[i];
    if (r) {
      const hs = sw.filter((s) => same(s, a)).map((s, k) => right[idx.get(s)]?.g);
      const m = medOf(hs) ?? a.size * 0.2;
      if (r.g <= Math.max(m * 1.7, m + a.size * 0.12)) par[find(i)] = find(idx.get(r.b));
    }
    if (dn) {
      const vs = sw.filter((s) => same(s, a)).map((s) => below[idx.get(s)]?.g);
      const m = medOf(vs) ?? a.size * 0.6;
      if (dn.g <= Math.max(m * 1.5, m + a.size * 0.15)) par[find(i)] = find(idx.get(dn.b));
    }
  });
  const byG = /* @__PURE__ */ new Map();
  sw.forEach((s, i) => {
    const k = find(i);
    if (!byG.has(k)) byG.set(k, []);
    byG.get(k).push(s);
  });
  const groups = [];
  for (const items of byG.values()) {
    if (items.length < 2) continue;
    const spread = Math.max(...items.map((a) => Math.max(...items.map((b) => Math.hypot(a.lab[0] - b.lab[0], a.lab[1] - b.lab[1], a.lab[2] - b.lab[2])))));
    if (spread < 8) continue;
    const rowH = Math.min(...items.map((r) => r.y1 - r.y0)) * 0.5;
    items.sort((a, b) => Math.abs(a.y0 - b.y0) > rowH ? a.y0 - b.y0 : a.x0 - b.x0);
    groups.push({ y: Math.min(...items.map((r) => r.y0)), x: Math.min(...items.map((r) => r.x0)), swatches: items });
  }
  groups.sort((a, b) => Math.abs(a.y - b.y) > H * 0.02 ? a.y - b.y : a.x - b.x);
  return groups;
}
function sampleAt(img, fx, fy, rFrac = 0.012) {
  const x = img.getContext("2d", { willReadFrequently: true });
  const r = Math.max(2, Math.round(Math.max(img.width, img.height) * rFrac));
  const cx = Math.round(fx * img.width), cy = Math.round(fy * img.height);
  const sx = Math.max(0, cx - r), sy = Math.max(0, cy - r), w = Math.min(img.width - sx, 2 * r + 1), h = Math.min(img.height - sy, 2 * r + 1);
  const d = x.getImageData(sx, sy, w, h).data;
  const L = [], A = [], B = [];
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    if ((sx + xx - cx) ** 2 + (sy + yy - cy) ** 2 > r * r) continue;
    const p = (yy * w + xx) * 4, l = rgbToLab(d[p], d[p + 1], d[p + 2]);
    L.push(l[0]);
    A.push(l[1]);
    B.push(l[2]);
  }
  const med = (a) => a.sort((m, n) => m - n)[a.length >> 1] ?? 0;
  return [med(L), med(A), med(B)];
}
async function pdfPages(file) {
  const pdfjs = await import("./pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const pg = await doc.getPage(i), vp0 = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: 1200 / Math.max(vp0.width, vp0.height) });
    const c = canvas(Math.round(vp.width), Math.round(vp.height));
    const cx = c.getContext("2d");
    cx.fillStyle = "#fff";
    cx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: cx, viewport: vp }).promise;
    pages.push(c);
  }
  return pages;
}
var toBlob = (c, type = "image/webp", q = 0.85) => new Promise((r) => c.toBlob(r, type, q));
function trimBorders(img) {
  const W = img.width, H = img.height, d = img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const bc = [d[0], d[1], d[2]], off = (p) => Math.abs(d[p] - bc[0]) + Math.abs(d[p + 1] - bc[1]) + Math.abs(d[p + 2] - bc[2]) > 40;
  const rowBusy = (y) => {
    let n = 0;
    for (let x = 0; x < W; x += 2) if (off((y * W + x) * 4)) n++;
    return n / (W / 2) > 0.3;
  };
  const colBusy = (x, y02, y12) => {
    let n = 0;
    for (let y = y02; y < y12; y += 2) if (off((y * W + x) * 4)) n++;
    return n / ((y12 - y02) / 2) > 0.3;
  };
  let y0 = 0, y1 = H - 1;
  while (y0 < H - 1 && !rowBusy(y0)) y0++;
  while (y1 > y0 && !rowBusy(y1)) y1--;
  let x0 = 0, x1 = W - 1;
  while (x0 < W - 1 && !colBusy(x0, y0, y1)) x0++;
  while (x1 > x0 && !colBusy(x1, y0, y1)) x1--;
  if (x1 - x0 < W * 0.2 || y1 - y0 < H * 0.1 || x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1) return img;
  const c = canvas(x1 - x0 + 1, y1 - y0 + 1);
  c.getContext("2d").drawImage(img, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}
var poseP = null;
var poseBusy = Promise.resolve();
function poseModel() {
  poseP ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = base + "pose.js";
    s.onload = async () => {
      try {
        const p = new window.Pose({ locateFile: (f2) => base + f2 });
        p.setOptions({ modelComplexity: 1, enableSegmentation: true, smoothLandmarks: false, smoothSegmentation: false, selfieMode: false, minDetectionConfidence: 0.4 });
        await p.initialize();
        res(p);
      } catch (e) {
        rej(e);
      }
    };
    s.onerror = () => rej(new Error("pose model files missing"));
    document.head.append(s);
  });
  return poseP;
}
function detectPose(img) {
  const run = async () => {
    const p = await poseModel();
    const r = await new Promise((res, rej) => {
      p.onResults(res);
      p.send({ image: img }).catch(rej);
    });
    if (!r.poseLandmarks) return { lm: null, mask: null };
    const W = img.width, H = img.height, mc = canvas(W, H), mx = mc.getContext("2d", { willReadFrequently: true });
    let mask = null;
    if (r.segmentationMask) {
      mx.drawImage(r.segmentationMask, 0, 0, W, H);
      const d = mx.getImageData(0, 0, W, H).data;
      mask = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) mask[i] = Math.max(d[i * 4], d[i * 4 + 3] === 255 ? 0 : d[i * 4 + 3]) / 255;
    }
    return { lm: r.poseLandmarks.map((l) => ({ x: l.x, y: l.y, v: l.visibility ?? 1 })), mask };
  };
  const job = poseBusy.then(run, run);
  poseBusy = job.catch(() => {
  });
  return job;
}
function itemHighlight(img, mask) {
  const W = img.width, H = img.height, d = img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data, step = Math.max(1, Math.floor(W * H / 6e4)), v = [];
  for (let p = 0; p < W * H; p += step) if (!mask || mask[p] > 0.5) v.push(Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]));
  v.sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length * 0.95)] : 200;
}
function applyAdjust(img, g, sat = 1) {
  const c = canvas(img.width, img.height), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height), p = id.data;
  for (let i = 0; i < p.length; i += 4) {
    let r = p[i] * g[0], gg = p[i + 1] * g[1], b = p[i + 2] * g[2];
    if (sat !== 1) {
      const y = 0.3 * r + 0.59 * gg + 0.11 * b;
      r = y + (r - y) * sat;
      gg = y + (gg - y) * sat;
      b = y + (b - y) * sat;
    }
    p[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    p[i + 1] = gg < 0 ? 0 : gg > 255 ? 255 : gg;
    p[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  x.putImageData(id, 0, 0);
  return c;
}

// pairs.js
function family(lab) {
  const C = chroma(lab), L = lab[0], h = hue(lab);
  if (h > 225 && h < 300 && L > 28 && L < 60 && C > 12 && C < 40) return "denim";
  const n = colourName(lab).replace(/^(muted|bright|light|deep) /, "");
  const map = { "off-white": "white", "light grey": "grey", "slate blue": "blue", "sky blue": "blue", "powder blue": "blue", "deep teal": "teal", "forest green": "forest", "dark brown": "brown", "cognac": "brown", "tan": "camel", "taupe": "grey", "peach": "coral", "orchid": "lavender", "mauve": "plum", "magenta": "pink", "rose": "pink", "chartreuse": "olive", "aqua": "teal", "terracotta": "rust", "gold": "mustard", "khaki": "camel", "indigo": "plum", "beige": "cream", "sage": "green", "charcoal": "black" };
  return map[n] || n;
}
var GOOD = [
  ["navy", "camel"],
  ["navy", "rust"],
  ["navy", "burgundy"],
  ["navy", "mustard"],
  ["navy", "cream"],
  ["navy", "white"],
  ["navy", "coral"],
  ["navy", "red"],
  ["navy", "pink"],
  ["navy", "green"],
  ["rust", "teal"],
  ["rust", "olive"],
  ["rust", "cream"],
  ["rust", "denim"],
  ["rust", "forest"],
  ["rust", "brown"],
  ["olive", "burgundy"],
  ["olive", "mustard"],
  ["olive", "cream"],
  ["olive", "camel"],
  ["olive", "pink"],
  ["olive", "brown"],
  ["olive", "plum"],
  ["burgundy", "forest"],
  ["burgundy", "camel"],
  ["burgundy", "grey"],
  ["burgundy", "pink"],
  ["burgundy", "denim"],
  ["burgundy", "mustard"],
  ["plum", "forest"],
  ["plum", "mustard"],
  ["plum", "green"],
  ["plum", "grey"],
  ["plum", "teal"],
  ["teal", "mustard"],
  ["teal", "camel"],
  ["teal", "coral"],
  ["teal", "brown"],
  ["teal", "cream"],
  ["teal", "burgundy"],
  ["forest", "camel"],
  ["forest", "cream"],
  ["forest", "mustard"],
  ["forest", "brown"],
  ["brown", "blue"],
  ["brown", "cream"],
  ["brown", "pink"],
  ["brown", "denim"],
  ["mustard", "grey"],
  ["mustard", "denim"],
  ["mustard", "brown"],
  ["black", "camel"],
  ["black", "cream"],
  ["black", "white"],
  ["denim", "white"],
  ["denim", "cream"],
  ["denim", "camel"],
  ["navy", "grey"],
  ["grey", "mustard"],
  ["camel", "white"],
  ["camel", "cream"],
  ["lavender", "olive"],
  ["coral", "cream"],
  ["pink", "navy"],
  ["blue", "rust"],
  ["green", "camel"],
  ["plum", "camel"],
  ["teal", "pink"],
  ["red", "denim"],
  ["red", "camel"],
  ["coral", "denim"],
  ["pink", "grey"],
  ["lavender", "grey"],
  ["lavender", "green"],
  ["blue", "camel"],
  ["green", "pink"]
];
var CLASH = [
  ["red", "pink", "bright"],
  ["orange", "pink", "bright"],
  ["red", "orange", "bright"],
  ["red", "green", "bright"],
  ["purple", "orange", "bright"],
  ["brown", "grey", "muddy"],
  ["navy", "black", "close"],
  ["brown", "black", "close"],
  ["mustard", "pink", "bright"],
  ["olive", "teal", "muddy"]
];
var key = (a, b) => [a, b].sort().join("|");
var GOODSET = new Set(GOOD.map(([a, b]) => key(a, b)));
var CLASHMAP = new Map(CLASH.map(([a, b, k]) => [key(a, b), k]));
function pairRule(A, B, own = []) {
  for (const [x, y] of own) {
    const lx = hexToLab(x), ly = hexToLab(y);
    if (deltaE00(A, lx) < 10 && deltaE00(B, ly) < 10 || deltaE00(A, ly) < 10 && deltaE00(B, lx) < 10) return { score: 97, why: "one of your pairings" };
  }
  const fa = family(A), fb = family(B);
  if (fa === fb) return null;
  const k = key(fa, fb);
  if (GOODSET.has(k)) return { score: 93, why: `classic pair: ${fa} and ${fb}` };
  const c = CLASHMAP.get(k);
  if (c === "bright" && chroma(A) > 45 && chroma(B) > 45) return { score: 38, why: `${fa} and ${fb} both bright: often seen as clashing` };
  if (c === "muddy") return { score: 55, why: `${fa} and ${fb} can look muddy together` };
  if (c === "close" && Math.abs(A[0] - B[0]) < 12) return { score: 60, why: `${fa} and ${fb} so close they can look mismatched` };
  if (fa === "denim" || fb === "denim") return { score: 88, why: "denim works as a neutral" };
  return null;
}
function metal(item) {
  const fab = (item.fabric || []).join(" ").toLowerCase(), nm = (item.name || "").toLowerCase() + " " + (item.notes || "").toLowerCase();
  if (/rose ?gold/.test(fab + nm)) return "rose gold";
  if (/gold|brass/.test(fab + nm)) return "gold";
  if (/silver|steel|platinum|white gold/.test(fab + nm)) return "silver";
  const c = item.colours?.[0]?.hex;
  if (!c) return null;
  const lab = hexToLab(c), C = chroma(lab), h = hue(lab);
  if (C > 25 && h > 60 && h < 100 && lab[0] > 45) return "gold";
  if (C < 8 && lab[0] > 55) return "silver";
  return null;
}

// outfits.js
var WEATHER = [["hot", "Hot", "24\xB0+"], ["warm", "Warm", "18\u201324\xB0"], ["mild", "Mild", "12\u201318\xB0"], ["cool", "Cool", "5\u201312\xB0"], ["cold", "Cold", "under 5\xB0"]];
var SEASON_FOR = [["Summer"], ["Summer", "Spring"], ["Spring", "Fall"], ["Fall", "Winter", "Spring"], ["Winter"]];
var RULES = {
  "Cozy day": { range: [0, 1], noShoes: true, noOuter: true },
  "Regular casual": { range: [1, 2] },
  "Daytime out": { range: [1, 3] },
  "Work": { range: [1, 3], coverage: true },
  "Evening out": { range: [2, 4] },
  "Spiritual events": { range: [1, 4], moves: true },
  "Active indoor": { range: [0, 1], noOuter: true },
  "Active outside": { range: [0, 1] },
  "Professional event": { range: [3, 4], coverage: true },
  "Formal event": { range: [3, 4] },
  "Date night": { range: [2, 4] },
  "Beach": { range: [0, 2] },
  "Summer casual": { range: [1, 2] }
};
var seasonsFor = (t) => SEASON_FOR[t];
var ANY = "*";
var anyT = (t) => t == null || t < 0;
var rule = (occ) => occ === ANY ? { range: [0, 4] } : RULES[occ] || (/festival|dress[- ]?up|costume|rave/i.test(occ || "") ? { range: [0, 4] } : { range: [1, 3] });
var AREA = { dress: 1, top: 0.55, sweater: 0.55, cardigan: 0.45, pants: 0.45, skirt: 0.45, jacket: 0.5, coat: 0.6, shoes: 0.12, bag: 0.1, accessory: 0.05 };
var NEAR_FACE2 = /* @__PURE__ */ new Set(["top", "sweater", "cardigan", "dress", "jacket", "coat"]);
var wr = (it) => it.warmth || [0, 4];
var dr = (it) => it.dress || [0, 4];
var isOverLayer = (it) => (it.extras || []).some((e) => e.startsWith("Layering piece"));
var isBaseLayer = (it) => (it.extras || []).some((e) => e.startsWith("Base layer"));
var moves = (it) => (it.extras || []).includes("Moves well");
function coverageOK(it) {
  if (it.depth === "Low") return false;
  if ((it.extras || []).includes("Sheer")) return false;
  if (["Mini", "Shorts"].includes(it.length)) return false;
  return true;
}
function seasonOK(it, t, sn) {
  if (sn === ANY || !sn && anyT(t)) return true;
  return !it.seasons?.length || (sn ? it.seasons.includes(sn) : it.seasons.some((s) => SEASON_FOR[t].includes(s)));
}
function warmthFit(it, t) {
  if (anyT(t)) return "ok";
  const [lo, hi] = wr(it);
  if (lo - t >= 2) return false;
  if (t <= hi) return "ok";
  if (isBaseLayer(it) || t - hi <= 2) return "layer";
  return false;
}
function dressOK(it, range) {
  const [a, b] = dr(it);
  return !(b < range[0] || a > range[1]);
}
var occTagOK = (it, occ) => !occ || occ === ANY || !it.occasions?.length || it.occasions.includes(occ);
function eligible(items, occ, t, rain, sn) {
  const R = rule(occ);
  return items.filter((it) => !it.hidden && !it.status && it.category && (!festOnly(it) || festOcc(occ)) && occTagOK(it, occ) && warmthFit(it, t) !== false && dressOK(it, R.range) && (!R.coverage || coverageOK(it)) && seasonOK(it, t, sn));
}
var hueDiff = (A, B) => {
  let d = Math.abs(hue(A) - hue(B));
  return d > 180 ? 360 - d : d;
};
function pairHarmony(A, B, own) {
  const known = pairRule(A, B, own);
  if (known) return [known.score, known.why];
  const ca = chroma(A), cb = chroma(B), dL = Math.abs(A[0] - B[0]), dE = deltaE00(A, B);
  const muted = Math.min(ca, cb), bright = Math.max(ca, cb);
  if (ca < 12 || cb < 12) {
    if (ca < 12 && cb < 12) return dE < 6 ? [86, "matching neutrals"] : dL < 10 ? [74, "neutrals too close to read as a choice"] : [90, "layered neutrals"];
    const col = ca < 12 ? B : A, neu = ca < 12 ? A : B, tc = temperature(col), tn = chroma(neu) < 4 ? 0 : temperature(neu);
    if (tn * tc < -0.15) return [82, `${tn > 0 ? "warm" : "cool"} neutral with a ${tc > 0 ? "warm" : "cool"} colour`];
    if (chroma(col) > 60 && neu[0] > 25 && neu[0] < 70 && chroma(neu) > 5) return [84, "clear colour against a dusty neutral"];
    return [92, "grounded by a neutral"];
  }
  if (dE < 4) return [90, "matching colour"];
  const dh = hueDiff(A, B);
  if (dE < 10 && dL < 12) return [62, "almost the same colour; reads like a near-miss"];
  if (dh < 15) return dL >= 15 ? [94, "tonal: light and deep of one colour"] : [84, "same colour family"];
  if (bright > 55 && muted < 25 && muted > 12 && Math.min(A[0], B[0]) < 45) return [66, "a clear colour next to a muddy one"];
  if (dh < 40) return [91, "analogous: neighbours on the colour wheel"];
  if (dh < 75) return dL >= 20 || muted < 30 ? [80, "close hues with enough contrast"] : [68, "close hues that blur together"];
  if (dh >= 105 && dh <= 135) return muted < 35 ? [82, "triad, softened"] : [60, "triad, both strong"];
  if (dh >= 140) {
    if (muted < 35 || dL >= 25) return [88, dh >= 165 ? "complementary, softened" : "split complementary"];
    if (dL < 15) return [40, "strong complements at the same depth: they vibrate"];
    return [68, "strong complementary"];
  }
  if (temperature(A) * temperature(B) < -0.2 && muted > 30) return [58, "warm and cool colours competing"];
  return bright > 40 && muted > 40 ? [50, "hues that compete"] : [72, "contrasting hues"];
}
function colourList(pieces) {
  return pieces.flatMap((p) => (p.colours || []).map((c) => ({ lab: hexToLab(c.hex), hex: c.hex, w: (AREA[p.category] || 0.2) * c.share, piece: p.id, cat: p.category })));
}
function harmony(pieces, own = []) {
  const cs = colourList(pieces);
  let sum = 0, wsum = 0, best = null, worst = null;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    if (cs[i].piece === cs[j].piece) continue;
    const [h, why] = pairHarmony(cs[i].lab, cs[j].lab, own), w = cs[i].w * cs[j].w;
    sum += h * w;
    wsum += w;
    if (!best || w > best.w) best = { w, h, why, a: cs[i], b: cs[j] };
    if (h < 70 && (!worst || h * (1 - w) < worst.h * (1 - worst.w))) worst = { w, h, why, a: cs[i], b: cs[j] };
  }
  let score = wsum ? sum / wsum : 85;
  const notes = [];
  const chroms = cs.filter((c) => chroma(c.lab) >= 12 && c.w > 0.04);
  const fams = new Set(chroms.map((c) => Math.round(hue(c.lab) / 40) % 9));
  const hasNeutral = cs.some((c) => chroma(c.lab) < 12 && c.w > 0.1);
  if (fams.size > 3) {
    score -= 10;
    notes.push("more than three colours");
  } else if (fams.size === 3 && !hasNeutral) {
    score -= 5;
    notes.push("three colours and no neutral to rest the eye");
  }
  const groups = /* @__PURE__ */ new Map();
  for (const c of cs) {
    const k = chroma(c.lab) < 12 ? "n" + Math.round(c.lab[0] / 25) : "h" + Math.round(hue(c.lab) / 40) % 9;
    groups.set(k, (groups.get(k) || 0) + c.w);
  }
  const tot = [...groups.values()].reduce((a, b) => a + b, 0) || 1, shares = [...groups.values()].map((v) => v / tot).sort((a, b) => b - a);
  if (shares[0] >= 0.5 && groups.size >= 2 && shares[0] - shares[1] >= 0.15) {
    score += 3;
    notes.push("one colour leads, the rest support it");
  } else if (shares.length >= 2 && shares[0] - shares[1] < 0.08 && chroms.length >= 2 && fams.size >= 2) {
    score -= 4;
    notes.push("two colours in equal amounts compete");
  }
  if (chroms.length >= 2) {
    const Cs = chroms.map((c) => chroma(c.lab)), Ts = chroms.map((c) => temperature(c.lab));
    if (Math.max(...Cs) - Math.min(...Cs) < 20) {
      score += 3;
      notes.push("even intensity across the colours");
    } else if (Math.max(...Cs) > 60 && Math.min(...Cs) < 25) {
      score -= 4;
      notes.push("very clear and very dusty colours mixed");
    }
    if (Ts.every((t) => t > 0.2) || Ts.every((t) => t < -0.2)) {
      score += 2;
      notes.push(Ts[0] > 0 ? "all warm colours" : "all cool colours");
    } else if (chroms.length >= 3 && Ts.some((t) => t > 0.4) && Ts.some((t) => t < -0.4) && !hasNeutral) {
      score -= 4;
      notes.push("warm and cool mixed without a neutral between them");
    }
  }
  const small = cs.filter((c) => ["shoes", "bag", "accessory"].includes(c.cat)), big = cs.filter((c) => !["shoes", "bag", "accessory"].includes(c.cat));
  if (small.some((s) => big.some((b) => deltaE00(s.lab, b.lab) < 10))) {
    score += 2;
  }
  const fmt = (x) => x.why.startsWith("classic") || x.why.startsWith("one of your") ? `${colourName(x.a.lab)} with ${colourName(x.b.lab)}: ${x.why.replace(/^classic pair: .*/, "a classic pair")}` : `${colourName(x.a.lab)} and ${colourName(x.b.lab)}: ${x.why}`;
  const lead = worst && worst.h < 62 ? worst : best;
  const shownNote = lead === worst ? notes.find((n) => !/leads|even|all warm|all cool/.test(n)) : notes[0];
  const reason = [lead ? fmt(lead) : "", shownNote || ""].filter(Boolean).join(" \xB7 ");
  return { score: Math.round(Math.max(0, Math.min(100, score))), reason, notes };
}
function styleRules(pieces, season = "", body = null, rules = {}) {
  const notes = [];
  let score = 82;
  const B = body || {};
  const top2 = pieces.find((p) => p.category === "top") || pieces.find((p) => p.category === "sweater");
  const bottom = pieces.find((p) => p.category === "pants" || p.category === "skirt");
  const fit = (p) => p?.fit || [];
  const tucked = top2 && fit(top2).some((f2) => f2 === "Tucked in" || f2 === "Half-tucked");
  const minus = [];
  {
    const g = generalRules(pieces, rules);
    score += g.delta;
    notes.push(...g.notes);
    minus.push(...g.minus);
  }
  const near = pieces.filter((p) => ["top", "sweater", "cardigan", "dress", "jacket", "coat"].includes(p.category) && p.colours?.length);
  const Ls = near.map((p) => hexToLab(p.colours[0].hex)[0]), Cs = near.map((p) => chroma(hexToLab(p.colours[0].hex)));
  const sea = season.toLowerCase();
  if (near.length) {
    if (sea.includes("deep") && Ls.every((L) => L > 75)) {
      score -= 8;
      notes.push("only light colours near your face; Deep palettes favour some depth there");
    }
    if (sea.includes("light") && Ls.every((L) => L < 30)) {
      score -= 8;
      notes.push("only dark colours near your face; Light palettes favour lighter ones there");
    }
    if (sea.includes("soft") && Cs.some((c) => c > 60)) {
      score -= 6;
      notes.push("a very bright colour near your face; Soft palettes favour muted ones");
    }
    if (sea.includes("bright") && Cs.every((c) => c < 20)) {
      score -= 6;
      notes.push("only muted colours near your face; Bright palettes favour clear ones");
    }
  }
  const bd = bodyRules(pieces, B);
  score += bd.delta;
  notes.push(...bd.notes);
  minus.push(...bd.minus);
  for (const n of notes) if (/^only |a very bright/.test(n)) minus.push(n);
  return { score: Math.max(0, Math.min(100, Math.round(score))), notes, minus };
}
var STYLE_RULES = [
  ["balance", "Balance volume", "Loose on one half, closer on the other."],
  ["split", "Avoid the 50/50 split", "A tuck or shorter top puts the line near one-third / two-thirds."],
  ["wideTop", "Wide legs want a short or tucked top", "Show the waist above wide or flared pants."],
  ["longLayer", "Long layers over slim shapes", "Long cardigans and dusters over slim bottoms, not wide legs."],
  ["cropLayer", "Cropped layers with high waists and midis", "A layer that ends at the waist sits on high rises, midis and dresses."],
  ["midi", "Midi skirts like a defined waist", "Tucked or fitted top with a midi."],
  ["hem", "Hems at narrow points", "Knee or ankle hems; mid-calf hems hit the widest part of the calf."],
  ["column", "Colour column plus open layer", "Top and bottom in one colour family under an open layer."],
  ["shoeWeight", "Match shoe weight to the leg", "Chunky shoes with wide legs, slimmer shoes with slim legs."],
  ["statement", "One statement piece", "One bold pattern; keep the rest quieter."],
  ["belt", "Belt the long, loose pieces", "A belt gives shape to long cardigans and loose tops or dresses."],
  ["necklace", "Neckline and necklace together", "Pendant with a V, longer chain with a crew, short or none with a high neck."]
];
var RULE_DEFAULTS = { shoeWeight: "soft", statement: "soft", belt: "soft", necklace: "soft" };
var WIDE = ["Wide / flared", "Relaxed", "Oversized", "Flowy"];
var SLIM = ["Slim", "Fitted"];
function generalRules(pieces, rules = {}) {
  let d = 0;
  const notes = [], minus = [];
  const w = (k) => {
    const v = rules[k] || RULE_DEFAULTS[k] || "on";
    return v === "off" ? 0 : v === "soft" ? 0.5 : 1;
  };
  const add = (k, v, why) => {
    const m = w(k);
    if (!m) return;
    d += v * m;
    if (why) {
      notes.push(why);
      if (v < 0) minus.push(why);
    }
  };
  const fit = (p) => p?.fit || [], has2 = (p, l) => fit(p).some((f2) => l.includes(f2));
  const top2 = pieces.find((p) => p.category === "top") || pieces.find((p) => p.category === "sweater");
  const bottom = pieces.find((p) => p.category === "pants" || p.category === "skirt"), dress = pieces.find((p) => p.category === "dress");
  const layer = pieces.find((p) => ["cardigan", "jacket", "coat"].includes(p.category) || p !== top2 && isOverLayer(p));
  const shoes = pieces.find((p) => p.category === "shoes");
  const tucked = top2 && has2(top2, ["Tucked in", "Half-tucked"]), belted = pieces.some((p) => fit(p).includes("Belted"));
  const loose = (p) => has2(p, ["Oversized", "Relaxed", "Flowy"]), wide = (p) => p && has2(p, WIDE), slim = (p) => p && has2(p, SLIM) && !has2(p, ["Wide / flared"]);
  const shortTop = top2 && (tucked || ["Cropped", "Waist"].includes(top2.length));
  const longTop = top2 && ["Hip", "Long"].includes(top2.length) && !tucked;
  const lenOf = bottom?.length || dress?.length;
  if (top2 && bottom) {
    if (loose(top2) && wide(bottom) && !tucked && !belted) add("balance", -8, "volume on both halves; one closer piece gives shape");
    else if (loose(top2) && slim(bottom)) add("balance", 5, "loose top over a slim bottom keeps balance");
    else if ((has2(top2, ["Fitted"]) || tucked) && wide(bottom)) add("balance", 5, "closer top over a fuller bottom keeps balance");
    if (longTop && ["Full length", "Ankle", "Maxi", "Midi"].includes(bottom.length)) add("split", -8, "top and bottom split near the middle; a tuck or half-tuck gives a 1/3 \u2013 2/3 line");
    else if (shortTop) add("split", 3, null);
    if (bottom.category === "pants" && wide(bottom)) {
      if (shortTop) add("wideTop", 5, "the waist shows above the wide legs");
      else if (longTop) add("wideTop", -7, "a long untucked top over wide legs shortens the leg");
    }
    if (bottom.category === "skirt" && bottom.length === "Midi") {
      if (shortTop || has2(top2, ["Fitted"])) add("midi", 5, "a defined waist with the midi");
      else if (loose(top2)) add("midi", -6, "an untucked loose top over a midi hides the waist");
    }
  }
  if (layer) {
    if (["Long", "Knee"].includes(layer.length)) {
      if (slim(bottom) || bottom?.category === "skirt" && !wide(bottom)) add("longLayer", 5, "a long layer over a slim shape");
      else if (wide(bottom)) add("longLayer", -6, "a long layer over wide legs adds bulk all the way down");
    }
    if (["Cropped", "Waist"].includes(layer.length)) {
      if (bottom?.rise === "High" || lenOf === "Midi" || dress) add("cropLayer", 5, "the cropped layer ends at the waist");
      else if (longTop) add("cropLayer", -5, "a long top sticks out under the cropped layer");
    }
  }
  if (lenOf === "Mid-calf") {
    const boots = shoes && /boot/i.test((shoes.name || "") + " " + (shoes.kind || ""));
    if (!boots) add("hem", -5, "mid-calf hems hit the widest part of the calf; boots that meet the hem help");
  } else if (["Knee", "Ankle"].includes(lenOf)) add("hem", 2, null);
  const lab = (p) => p?.colours?.[0]?.hex ? hexToLab(p.colours[0].hex) : null;
  if (top2 && bottom && lab(top2) && lab(bottom) && deltaE00(lab(top2), lab(bottom)) < 15) add("column", layer ? 6 : 3, layer ? "one colour top to bottom under an open layer draws a long line" : "one colour top to bottom draws a long line");
  if (shoes && shoes.weight && (bottom || dress)) {
    const b = bottom || dress;
    if (wide(b) && shoes.weight === "Slim / delicate") add("shoeWeight", -6, "delicate shoes look lost under wide legs");
    else if (wide(b) && shoes.weight === "Chunky") add("shoeWeight", 4, "chunky shoes carry the wide legs");
    else if (slim(b) && shoes.weight === "Chunky" && b.category === "pants") add("shoeWeight", -3, "chunky shoes under slim pants can look heavy");
    else if (slim(b) && shoes.weight !== "Chunky") add("shoeWeight", 2, null);
  }
  const pat = pieces.filter((p) => p.pattern && !["Solid", "Texture"].includes(p.pattern) && !["shoes", "bag", "accessory", "hair"].includes(p.category));
  if (pat.length >= 2) add("statement", -8, "two patterns; keep one of them quieter");
  else if (pat.length === 1) add("statement", 2, null);
  const longLoose = [layer, top2, dress].filter(Boolean).some((p) => ["Long", "Knee"].includes(p.length) && p.category === "cardigan" || loose(p) && p !== top2 || p === top2 && loose(top2) && !tucked || p === dress && loose(dress));
  if (belted && longLoose) add("belt", 5, "the belt gives the loose piece a waist");
  else if (longLoose && !belted && w("belt") === 1) add("belt", -2, "a belt could give the loose piece a waist");
  const neck = (top2 || dress)?.neckline, nk = pieces.find((p) => p.category === "accessory" && p.kind === "Necklace");
  if (neck && nk?.nlen) {
    const ok = { "V-neck": ["Pendant", "Long chain"], "Scoop": ["Pendant", "Short / choker"], "Crew": ["Long chain"], "High / turtle": ["Long chain"], "Boat": ["Short / choker", "Long chain"], "Square": ["Short / choker", "Pendant"], "Sweetheart": ["Short / choker", "Pendant"], "Off-shoulder": ["Short / choker"], "Collar": [], "Cowl": [] }[neck];
    if (ok) {
      if (ok.includes(nk.nlen)) add("necklace", 4, `the ${nk.nlen.toLowerCase()} suits the ${neck.toLowerCase()} neckline`);
      else add("necklace", -4, `a ${nk.nlen.toLowerCase()} fights the ${neck.toLowerCase()} neckline`);
    }
  }
  return { delta: d, notes, minus };
}
function bodyRules(pieces, B) {
  if (!B || !Object.keys(B).length) return { delta: 0, notes: [], minus: [] };
  let d = 0;
  const notes = [], minus = [], add = (v, why) => {
    d += v;
    if (why) {
      notes.push(why);
      if (v < 0) minus.push(why);
    }
  };
  const top2 = pieces.find((p) => p.category === "top") || pieces.find((p) => p.category === "sweater");
  const bottom = pieces.find((p) => p.category === "pants" || p.category === "skirt"), dress = pieces.find((p) => p.category === "dress");
  const layer = pieces.find((p) => ["cardigan", "jacket", "coat"].includes(p.category) || p !== top2 && isOverLayer(p));
  const fit = (p) => p?.fit || [], loose = (p) => fit(p).some((f2) => ["Oversized", "Relaxed", "Flowy"].includes(f2));
  const tucked = top2 && fit(top2).some((f2) => f2 === "Tucked in" || f2 === "Half-tucked"), belted = pieces.some((p) => fit(p).includes("Belted"));
  const lab = (p) => p?.colours?.[0]?.hex ? hexToLab(p.colours[0].hex) : null, Lt = lab(top2 || dress), Lb = lab(bottom);
  const waistUp = tucked || ["Cropped", "Waist"].includes(top2?.length) || bottom?.rise === "High";
  const upper = top2 || dress, neck = upper?.neckline;
  if (top2 && bottom) {
    if (B.legTorso === "longTorso") {
      if (waistUp) add(5, "a higher waistline balances a longer torso");
      if (bottom.rise === "Low") add(-6, "a low rise lengthens the torso further");
    }
    if (B.legTorso === "longLegs" && ["Hip", "Long"].includes(top2.length) && !tucked) add(2, "a longer top suits your longer legs");
  }
  const brighter = (a, b) => a && b && (chroma(a) - chroma(b) > 15 || a[0] - b[0] > 20);
  if (B.shoulderHip === "shoulders") {
    if (bottom && (loose(bottom) || bottom.pattern && !["Solid", "Texture"].includes(bottom.pattern) || brighter(Lb, Lt))) add(4, "interest below balances broader shoulders");
    if (["Boat", "Off-shoulder"].includes(neck)) add(-4, "a wide neckline widens the shoulders more");
    if (["V-neck", "Scoop"].includes(neck)) add(3, "a V or scoop narrows the shoulder line");
  }
  if (B.shoulderHip === "hips") {
    if (upper && (brighter(Lt, Lb) || ["Boat", "Square", "Off-shoulder"].includes(neck) || upper.pattern && !["Solid", "Texture"].includes(upper.pattern))) add(4, "interest up top balances wider hips");
    if (bottom && Lb && Lb[0] > 70 && fit(bottom).includes("Fitted")) add(-4, "a pale, close bottom draws the eye to the hips");
    if (Lt && Lb && Lb[0] < Lt[0] - 15) add(2, "a darker bottom than top keeps the balance");
  }
  if (B.waist === "defined") {
    if (tucked || belted || dress && fit(dress).includes("Fitted")) add(4, "shows your waist");
    else if (top2 && bottom && loose(top2) && loose(bottom)) add(-4, "hides your waist under volume on both halves");
  }
  if (B.waist === "straight" && top2 && bottom && (loose(top2) || fit(top2).includes("Relaxed")) && !belted) add(2, "a straighter cut follows your lines");
  const tonal = Lt && Lb && deltaE00(Lt, Lb) < 15;
  if (B.height === "petite") {
    if (tonal || dress) add(4, "one colour top to bottom adds height");
    if (["Midi"].includes(bottom?.length || dress?.length) && !pieces.some((p) => p.category === "shoes" && /heel|platform|wedge/i.test((p.name || "") + " " + (p.notes || "")))) add(-3, "midi length can shorten you; a heel or slit helps");
    if (top2 && bottom && fit(top2).includes("Oversized") && loose(bottom)) add(-4, "lots of volume can swamp a smaller frame");
  }
  if (B.height === "tall" && (["Maxi", "Full length"].includes(bottom?.length || dress?.length) || layer?.length === "Long")) add(2, "long lines suit your height");
  if (layer && (B.lowkey || []).includes("midsection")) add(3, "the open layer draws a vertical line over the middle");
  const hi = B.highlight || [], lo = B.lowkey || [];
  if (hi.includes("waist") && (tucked || belted)) add(3, "highlights your waist");
  if (hi.includes("legs") && (["Shorts", "Mini", "Knee"].includes(bottom?.length || dress?.length) || fit(bottom).includes("Fitted"))) add(3, "shows your legs");
  if (hi.includes("shoulders") && (["Boat", "Off-shoulder", "Square"].includes(neck) || upper?.sleeve === "Sleeveless")) add(3, "shows your shoulders");
  if (hi.includes("neck") && ["V-neck", "Scoop", "Square", "Sweetheart"].includes(neck)) add(3, "opens up the neck and collarbones");
  if (lo.includes("midsection")) {
    if (top2?.length === "Cropped") add(-6, "a cropped top shows the midsection");
    if (tucked && Lt && Lb && deltaE00(Lt, Lb) > 35) add(-3, "strong contrast at the waist draws the eye there");
  }
  if (lo.includes("hips") && bottom && Lb && Lb[0] > 70 && fit(bottom).includes("Fitted")) add(-4, "a light, close bottom draws attention to the hips");
  if (lo.includes("arms") && upper?.sleeve === "Sleeveless" && !layer) add(-5, "sleeveless with no layer shows the arms");
  if (lo.includes("bust")) {
    if (["High / turtle"].includes(neck)) add(-2, "a high neck makes the bust look larger");
    if (["V-neck", "Scoop"].includes(neck)) add(2, "a V or scoop breaks up the bust line");
  }
  if (B.fitPref === "fitted" && pieces.some((p) => fit(p).includes("Fitted"))) add(2, null);
  if (B.fitPref === "mix" && top2 && bottom && loose(top2) !== loose(bottom)) add(3, "one fitted and one relaxed piece, how you like it");
  if (B.fitPref === "relaxed" && top2 && loose(top2)) add(2, null);
  if ((B.necklines || []).length && neck) {
    if (B.necklines.includes(neck)) add(4, `a ${neck.toLowerCase()} neckline, one you like`);
    else add(-1, null);
  }
  return { delta: Math.max(-20, Math.min(15, d)), notes, minus };
}
var NEAR_FACE_KINDS = /* @__PURE__ */ new Set(["Earrings", "Necklace", "Scarf", "Hat", "Glasses", "Hair accessory"]);
function accentScore(acc, outfit, ctx) {
  const reasons = [];
  let score = 75;
  const main = outfit.filter((p) => p && !["bag", "accessory", "shoes", "hair"].includes(p.category));
  const col = acc.colours?.[0]?.hex ? hexToLab(acc.colours[0].hex) : null;
  const outCols = main.flatMap((p) => (p.colours || []).filter((c) => c.share >= 0.15).map((c) => ({ lab: hexToLab(c.hex), w: (AREA[p.category] || 0.3) * c.share })));
  const m = acc.category === "accessory" ? metal(acc) : null;
  if (col && outCols.length) {
    const echo = outCols.find((c) => deltaE00(col, c.lab) < 12);
    if (echo) {
      score = 92;
      reasons.push(`repeats the ${colourName(echo.lab)} in the outfit`);
    } else {
      let best = null, worst = null;
      for (const c of [...outCols].sort((a, b) => b.w - a.w).slice(0, 3)) {
        const k = pairRule(col, c.lab, ctx.ownPairs || []);
        const v = k ? k.score : pairHarmony(col, c.lab, ctx.ownPairs || [])[0];
        const why = k ? k.why : null;
        if (!best || v > best.v) best = { v, why, c };
        if (!worst || v < worst.v) worst = { v, why, c };
      }
      score = Math.round(best.v * 0.6 + worst.v * 0.4);
      if (worst.v < 60 && worst.why) reasons.push(worst.why);
      else if (best.why && !m) reasons.push(best.why.replace(/^classic pair: (\w+) and (\w+)$/, (x, a, b) => `${a} is a classic with the outfit's ${b}`).replace(/^classic pair: /, ""));
    }
  }
  if (m) {
    score = Math.max(score, 84);
    const T = ctx.prof?.T ?? 0, sea = (ctx.season || "").toLowerCase();
    const warm = T > 0.08 || /autumn|spring/.test(sea), cool = T < -0.08 || /winter|summer/.test(sea) && !warm;
    if (m === "gold" && warm) {
      score += 8;
      reasons.push("gold suits your warm palette");
    } else if (m === "silver" && warm) {
      score -= 6;
      reasons.push("silver is cooler than your palette");
    } else if (m === "silver" && cool) {
      score += 8;
      reasons.push("silver suits your cool palette");
    } else if (m === "gold" && cool) {
      score -= 6;
      reasons.push("gold is warmer than your palette");
    } else reasons.push(`${m} works with most colours`);
  }
  if (NEAR_FACE_KINDS.has(acc.kind) && ctx.prof && !m) {
    const s = scoreItem(acc, ctx.prof, ctx.contrast);
    if (s) {
      score = Math.round(score * 0.6 + s.score * 0.4);
      if (s.score < 55) reasons.push("near your face and off your palette");
    }
  }
  let lo = 0, hi = 4;
  for (const p of main) {
    const [a, b] = dr(p);
    lo = Math.max(lo, a);
    hi = Math.min(hi, b);
  }
  const [al, ah] = dr(acc);
  if (lo <= hi && (ah < lo || al > hi)) {
    score -= 18;
    reasons.push(ah < lo ? "more casual than the outfit" : "dressier than the outfit");
  }
  if (ctx.occ && ctx.occ !== ANY && acc.occasions?.length && !acc.occasions.includes(ctx.occ)) score -= 10;
  if (acc.rating) score += (acc.rating / 2 - 3) * 3;
  if (acc.fav) score += 4;
  const d = ctx.worn?.get(acc.id);
  if (d == null || d > 14) {
    score += 4;
    if (d != null && acc.category === "accessory") reasons.push("not worn in a while");
  }
  if (acc.kind === "Necklace" && acc.nlen) {
    const g = generalRules([...outfit.filter((p) => p && p.category !== "accessory"), acc], ctx.rules || {});
    const nk = g.notes.find((n) => n.includes("neckline"));
    if (nk) {
      score += g.minus.includes(nk) ? -10 : 8;
      reasons.push(nk);
    }
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}
var pickAccents = (cands, outfit, ctx, n) => cands.map((c) => ({ c, ...accentScore(c, outfit, ctx) })).sort((a, b) => b.score - a.score).slice(0, n);
function scoreOutfit(pieces, ctx) {
  const { occ, t, prof, contrast: contrast2 } = ctx;
  pieces = pieces.filter((p) => p && p.category !== "hair");
  const R = rule(occ), reasons = [];
  const main0 = pieces.filter((p) => !["bag", "accessory", "shoes"].includes(p.category));
  const H = harmony(main0.length >= 2 ? main0 : pieces, ctx.ownPairs || []);
  if (H.reason) reasons.push(H.reason);
  let ps = 0, pw = 0, faceLow = null;
  for (const p of pieces) {
    const s = scoreItem(p, prof, contrast2);
    if (!s) continue;
    const w = (AREA[p.category] || 0.2) * (NEAR_FACE2.has(p.category) ? 1.3 : 1);
    ps += s.score * w;
    pw += w;
    if (NEAR_FACE2.has(p.category) && s.score < 50 && (!faceLow || s.score < faceLow.score)) faceLow = { score: s.score, name: s.colours[0]?.name };
  }
  const palette = pw ? Math.round(ps / pw) : null;
  if (palette != null) reasons.push(palette >= 80 ? "close to your palette" : palette >= 65 ? "mostly in your palette" : "some colours off your palette");
  if (faceLow) reasons.push(`${faceLow.name} near your face scores low`);
  const main = pieces.filter((p) => !["bag", "accessory"].includes(p.category));
  let lo = 0, hi = 4;
  for (const p of main) {
    const [a, b] = dr(p);
    lo = Math.max(lo, a);
    hi = Math.min(hi, b);
  }
  let dress, dressOff = occ && occ !== ANY && lo > hi;
  if (lo > hi) {
    dress = 45;
    reasons.push("pieces sit at different dressiness levels");
  } else {
    const gap = hi < R.range[0] ? R.range[0] - hi : lo > R.range[1] ? lo - R.range[1] : 0;
    dress = Math.max(0, 100 - gap * 30);
    if (gap && occ && occ !== ANY) dressOff = true;
    if (occ && occ !== ANY) reasons.push(gap ? `${gap > 0 && hi < R.range[0] ? "more casual" : "dressier"} than ${occ} usually calls for` : `dressiness fits ${occ}`);
  }
  const tagged = main.filter((p) => p.occasions?.length);
  if (occ && tagged.length) dress = Math.min(100, dress + 10 * tagged.filter((p) => p.occasions.includes(occ)).length / tagged.length - 4);
  if (R.moves) {
    if (main.every(moves)) {
      dress = Math.min(100, dress + 6);
      reasons.push("everything moves well");
    }
  }
  const Ls = main.filter((p) => AREA[p.category] >= 0.4 && p.colours?.length).map((p) => hexToLab(p.colours[0].hex)[0]);
  let contrastScore = null;
  if (Ls.length >= 2 && contrast2) {
    const d = Math.max(...Ls) - Math.min(...Ls);
    const [a, b] = { low: [0, 30], medium: [20, 55], high: [40, 100] }[contrast2];
    contrastScore = Math.max(0, Math.round(100 - 2 * (d < a ? a - d : d > b ? d - b : 0)));
    const lvl = d < 25 ? "low" : d < 45 ? "medium" : "high";
    reasons.push(contrastScore >= 80 ? `${lvl} light\u2013dark contrast suits you` : `${lvl} light\u2013dark contrast; yours is ${contrast2}`);
  }
  if (t != null) {
    const outer = pieces.filter((p) => ["cardigan", "jacket", "coat"].includes(p.category) || isOverLayer(p));
    if (outer.length && main.some((p) => warmthFit(p, t) === "layer")) reasons.push(`${outer.map((o) => o.category).join(" + ")} over lighter pieces for ${WEATHER[t][1].toLowerCase()} weather`);
  }
  const st = styleRules(pieces, ctx.season || "", ctx.body, ctx.rules || {});
  reasons.push(...st.notes);
  const parts = { harmony: H.score, palette, dress: Math.round(dress), contrast: contrastScore, style: st.score };
  const ws = [[H.score, 0.3], [palette, 0.3], [contrastScore, 0.2], [st.score, 0.2]].filter(([v]) => v != null);
  const score = Math.round(ws.reduce((s, [v, w]) => s + v * w, 0) / ws.reduce((s, [, w]) => s + w, 0));
  return { score, parts, reasons, dressOff };
}
var BOTTOMS = /* @__PURE__ */ new Set(["pants", "skirt"]);
var festOnly = (p) => (p?.extras || []).includes("Festival only");
var festOK = () => true;
var festOcc = (occ) => /festival|dress[- ]?up|costume|rave/i.test(occ || "");
var oneBottom = (ps) => ps.filter((p) => p && BOTTOMS.has(p.category)).length <= 1;
var TOPS = /* @__PURE__ */ new Set(["top", "sweater"]);
var dualTop = (p) => p?.category === "cardigan" && (p.extras || []).includes("Also worn as a main top");
var asMainTop = (p) => p && (TOPS.has(p.category) || dualTop(p));
var oneTop = (ps) => ps.filter((p) => p && asMainTop(p) && !isOverLayer(p)).length <= 1;
var sig = (ids) => [...ids].sort().join("+");
var outfitSig = (o) => sig(o.base);
function needsOuter(t) {
  return t >= 3;
}
function pickBest(cands, base2, ctx, n = 4) {
  return cands.map((c) => ({ c, s: scoreOutfit([...base2, c], ctx).score })).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.c);
}
function dressBase(base2, pool, ctx) {
  const { occ, t, rain, snow } = ctx, R = rule(occ);
  const has2 = (id) => base2.some((b) => b.id === id);
  const layersNeeded = base2.some((b) => warmthFit(b, t) === "layer") || needsOuter(t) || (rain || snow) && t >= 2;
  const topIsSweater = base2.some((b) => b.category === "sweater");
  const overOK = (p) => p.category === "jacket" || p.category === "coat" || (p.category === "cardigan" || isOverLayer(p)) && !topIsSweater;
  const soft = (p) => p.category !== "jacket" && p.category !== "coat";
  const layerC = pool.filter((p) => overOK(p) && !has2(p.id) && festOK([...base2, p]) && (!R.noOuter || soft(p)) && (layersNeeded ? wr(p)[1] >= Math.min(t, 4) - 1 : true));
  let layerOpts = pickBest(layerC.filter((p) => t < 4 || !soft(p) || layerC.every(soft)), base2, ctx, 6);
  if (rain || snow) layerOpts.sort((a, b) => soft(a) - soft(b));
  if (snow && !R.noOuter) layerOpts.sort((a, b) => (b.category === "coat") - (a.category === "coat"));
  if (t >= 4 && !R.noOuter) layerOpts.sort((a, b) => (b.category === "coat") - (a.category === "coat"));
  const optLayer = !layersNeeded && (t >= 1 || anyT(t)) ? layerOpts.find(soft) || null : null;
  const F = ctx.force || {};
  if (F.layer) layerOpts = [F.layer, ...layerOpts.filter((p) => p.id !== F.layer.id)];
  const layer = F.layer || (layersNeeded ? layerOpts[0] || null : null);
  const withLayer = layer ? [...base2, layer] : base2;
  if (layersNeeded && !layer && base2.some((b) => warmthFit(b, t) === "layer")) return null;
  const shoeTxt = (p) => (p.fabric || []).join(" ") + " " + (p.name || "") + " " + (p.notes || "") + " " + (p.kind || "");
  let shoeC = pool.filter((p) => p.category === "shoes" && festOK([...base2, p]) && !((rain || snow) && /suede/i.test(shoeTxt(p))) && !(snow && /sandal|flip|slide|espadrille|open.?toe/i.test(shoeTxt(p))));
  const shoeS = pickAccents(shoeC, withLayer, ctx, R.noShoes ? 3 : 6), shoeOpts = shoeS.map((x) => x.c);
  if (snow) shoeOpts.sort((a, b) => /boot/i.test(shoeTxt(b)) - /boot/i.test(shoeTxt(a)));
  if (F.shoes) shoeOpts.unshift(F.shoes);
  const shoes = F.shoes || (R.noShoes ? null : shoeOpts[0] || null);
  const dressed = shoes ? [...withLayer, shoes] : withLayer;
  const bagS = R.noShoes ? [] : pickAccents(pool.filter((p) => p.category === "bag"), dressed, ctx, 3), bagOpts = bagS.map((x) => x.c);
  const accS = pickAccents(pool.filter((p) => p.category === "accessory"), dressed, ctx, 8), accOpts = accS.map((x) => x.c);
  const accChosen = [], kinds = /* @__PURE__ */ new Set(), notes = [];
  for (const x of accS) {
    if (accChosen.length >= 2 || x.score < 78) break;
    const k = x.c.kind || "Other";
    if (kinds.has(k)) continue;
    if (k === "Scarf" && t < 2) continue;
    kinds.add(k);
    accChosen.push(x.c);
    notes.push(`${(x.c.name || x.c.kind || "accessory").toLowerCase()}: ${x.reasons.slice(0, 2).join(", ") || "goes with it"}`);
  }
  if (shoeS[0] && shoes && shoeS[0].reasons[0]) notes.unshift(`shoes: ${shoeS[0].reasons[0]}`);
  const bag = F.bag || (bagS[0] && bagS[0].score >= 75 ? bagS[0].c : null);
  if (F.acc && !accChosen.some((a) => a.id === F.acc.id)) {
    accChosen.unshift(F.acc);
    if (accChosen.length > 2) accChosen.pop();
  }
  const hairOpts2 = pool.filter((p) => p.category === "hair" && (!p.occasions?.length || p.occasions.includes(occ))).sort((a, b) => (b.fav ? 4 : 0) + (b.rating || 6) - ((a.fav ? 4 : 0) + (a.rating || 6))).slice(0, 4);
  const hair = F.hair || (hairOpts2[0] && ((hairOpts2[0].rating || 0) >= 8 || hairOpts2[0].fav) ? hairOpts2[0] : null);
  return { layer, optLayer, shoes, hair, bag, acc: accChosen, notes, options: { layer: layerOpts.map((p) => p.id), shoes: shoeOpts.map((p) => p.id), bag: bagOpts.map((p) => p.id), acc: accOpts.map((p) => p.id), hair: hairOpts2.map((p) => p.id) } };
}
function newCombos(items, ctx, skip, worn, max = 5) {
  const pool = eligible(items, ctx.occ, ctx.t, ctx.rain, ctx.seasonNow);
  const must = ctx.must ? items.find((i) => i.id === ctx.must) : null;
  if (must && !pool.includes(must)) pool.push(must);
  let tops = pool.filter(asMainTop);
  let bottoms = pool.filter((p) => p.category === "pants" || p.category === "skirt");
  let dresses = pool.filter((p) => p.category === "dress");
  ctx = { ...ctx, force: {} };
  if (must) {
    const c = must.category;
    if (c === "top" || c === "sweater") {
      tops = [must];
      dresses = [];
    } else if (c === "cardigan" && dualTop(must)) {
      tops = [must];
      dresses = [];
    } else if (c === "cardigan") {
      ctx.force.layer = must;
      tops = tops.filter((p) => p.category !== "sweater");
    } else if (c === "pants" || c === "skirt") {
      bottoms = [must];
      dresses = [];
    } else if (c === "dress") {
      dresses = [must];
      tops = [];
    } else if (c === "jacket" || c === "coat") ctx.force.layer = must;
    else if (c === "shoes") ctx.force.shoes = must;
    else if (c === "bag") ctx.force.bag = must;
    else if (c === "accessory") ctx.force.acc = must;
    else if (c === "hair") ctx.force.hair = must;
  }
  const bases = [...dresses.map((d) => [d])];
  for (const a of tops) for (const b of bottoms) if (!BOTTOMS.has(a.category) && festOK([a, b])) bases.push([a, b]);
  const quick = bases.filter((b) => must || !skip.has(sig(b.map((p) => p.id)))).map((b) => {
    let s = scoreOutfit(b, ctx).score;
    if (!ctx.best) for (const p of b) {
      const d = worn.get(p.id);
      if (d != null && d < 7) s -= 6;
    }
    return { b, s };
  }).sort((x, y) => y.s - x.s).slice(0, ctx.best ? Math.max(120, max * 2) : 40);
  const out = [], uses = /* @__PURE__ */ new Map();
  let cardis = 0;
  for (const { b } of quick) {
    if (out.length >= max) break;
    if (!ctx.best && b.some((p) => p !== must && (uses.get(p.id) || 0) >= 2)) continue;
    const d = dressBase(b, pool, ctx);
    if (!d) continue;
    let pieces = [...b, d.layer, d.shoes].filter(Boolean);
    let sc = scoreOutfit(pieces, ctx), added = false;
    if (sc.dressOff) continue;
    if (!d.layer && d.optLayer && cardis < Math.ceil(max / 2)) {
      const p2 = [...pieces, d.optLayer], s2 = scoreOutfit(p2, ctx);
      if (s2.score >= sc.score - 3) {
        d.layer = d.optLayer;
        pieces = p2;
        sc = s2;
        added = true;
        cardis++;
        sc.reasons = [`${(d.optLayer.name || (d.optLayer.catLabel || d.optLayer.category)).toLowerCase()} added over it (optional)`, ...sc.reasons];
      }
    }
    out.push({ base: b.map((p) => p.id), layer: d.layer?.id || null, layerOptional: added, shoes: d.shoes?.id || null, hair: d.hair?.id || null, bag: d.bag?.id || null, acc: d.acc.map((a) => a.id), accNotes: d.notes, options: d.options, ...sc });
    b.forEach((p) => uses.set(p.id, (uses.get(p.id) || 0) + 1));
  }
  return out.sort((x, y) => y.score - x.score);
}
function weatherFit(o, byId2) {
  const base2 = o.base.map((id) => byId2.get(id)).filter(Boolean);
  if (!base2.length) return [];
  const layers = [o.chosen?.layer, ...o.slots?.layer || []].map((id) => byId2.get(id)).filter(Boolean);
  const out = [];
  for (let t = 0; t <= 4; t++) {
    if (base2.some((p) => warmthFit(p, t) === false)) continue;
    const needs = needsOuter(t) || base2.some((p) => warmthFit(p, t) === "layer");
    if (needs && !layers.some((l) => wr(l)[1] >= t - 1)) continue;
    out.push(t);
  }
  return out;
}
function rankSaved(outfits, byId2, ctx, lastWornOutfit) {
  const R = rule(ctx.occ);
  return outfits.filter((o) => !o.rejected).map((o) => {
    const base2 = o.base.map((id) => byId2.get(id)).filter(Boolean);
    if (!base2.length || base2.some((p) => p.hidden || p.status) || !oneBottom(base2) || !oneTop(base2)) return null;
    if (!festOcc(ctx.occ) && base2.some(festOnly)) return null;
    if (ctx.occ !== ANY && o.occasions?.length && !o.occasions.includes(ctx.occ)) return null;
    if (!o.occasions?.length && base2.some((p) => !occTagOK(p, ctx.occ))) return null;
    if (!anyT(ctx.t) && o.weather?.length && !o.weather.includes(ctx.t)) return null;
    if (base2.some((p) => warmthFit(p, ctx.t) === false)) return null;
    const chosen = ["layer", "shoes", "bag"].map((k) => byId2.get(o.chosen?.[k])).filter((p) => p && !p.status && (festOcc(ctx.occ) || !festOnly(p))).concat((o.chosen?.acc || []).map((id) => byId2.get(id)).filter((p) => p && !p.status));
    let layer = chosen.find((p) => !o.base.includes(p.id) && (["cardigan", "jacket", "coat"].includes(p.category) || isOverLayer(p)));
    const extra = [];
    if (!layer && (needsOuter(ctx.t) || base2.some((p) => warmthFit(p, ctx.t) === "layer"))) {
      const opt = (o.slots?.layer || []).map((id) => byId2.get(id)).filter((p) => p && wr(p)[1] >= ctx.t - 1);
      if (opt[0]) {
        layer = opt[0];
        extra.push(opt[0]);
      } else if (base2.some((p) => warmthFit(p, ctx.t) === "layer")) return null;
    }
    const pieces = [...base2, ...chosen, ...extra];
    const sc = scoreOutfit(pieces, ctx);
    if (sc.dressOff && !o.occasions?.length) return null;
    let rank2 = sc.score + (o.rating ? (o.rating / 2 - 3) * 6 : 0);
    const d = lastWornOutfit.get(o.id);
    if (d != null && d < 7) rank2 -= 30;
    if (!o.occasions?.length) rank2 -= 5;
    if (o.seasons?.length && ctx.seasonNow !== ANY && !(anyT(ctx.t) && !ctx.seasonNow) && !(ctx.seasonNow ? o.seasons.includes(ctx.seasonNow) : o.seasons.some((s) => SEASON_FOR[ctx.t].includes(s)))) rank2 -= 20;
    return { o, rank: rank2, todayLayer: extra[0]?.id || null, ...sc };
  }).filter(Boolean).sort((a, b) => b.rank - a.rank);
}
function buildCapsule(items, size, season, compatible, scoreOf) {
  const core = items.filter((it) => !it.hidden && !it.status && ["top", "sweater", "pants", "skirt", "dress", "jacket", "coat", "shoes"].includes(it.category) && (!it.seasons?.length || !season || it.seasons.includes(season)));
  const isTop = (p) => p.category === "top" || p.category === "sweater", isBot = (p) => p.category === "pants" || p.category === "skirt";
  const chosen = [], cold = season === "Winter" || season === "Fall";
  const outfitsIn = (set) => {
    let n = 0;
    const T = set.filter(isTop), B = set.filter(isBot);
    for (const t of T) for (const b of B) if (compatible(t, b)) n++;
    return n + set.filter((p) => p.category === "dress").length;
  };
  while (chosen.length < size) {
    let best = null;
    for (const c of core) {
      if (chosen.includes(c)) continue;
      let g;
      if (isTop(c)) g = chosen.filter(isBot).filter((b) => compatible(c, b)).length + 0.4;
      else if (isBot(c)) g = chosen.filter(isTop).filter((t) => compatible(t, c)).length + 0.4;
      else if (c.category === "dress") g = 1.2;
      else if (c.category === "shoes") g = chosen.some((p) => p.category === "shoes") ? 0.3 : 2.5;
      else g = chosen.some((p) => ["jacket", "coat"].includes(p.category)) ? 0.4 : cold ? 2.5 : 0.8;
      g += (scoreOf(c) - 50) / 100 + (c.fav ? 0.3 : 0) + ((c.rating || 6) / 2 - 3) * 0.15;
      if (!best || g > best.g) best = { c, g };
    }
    if (!best) break;
    chosen.push(best.c);
  }
  return { pieces: chosen, outfits: outfitsIn(chosen) };
}

// learn.js
var fam = (hex) => colourName(hexToLab(hex)).replace(/^(muted|bright|light|deep) /, "");
var lightBucket = (hex) => {
  const L = hexToLab(hex)[0];
  return L < 30 ? "dark" : L < 65 ? "mid-tone" : "light";
};
function features(pieces, analysis, hair) {
  const f2 = /* @__PURE__ */ new Set();
  if (hair) {
    f2.add(`hair|${hair}`);
    const nk = analysis?.neckline || { High: "high", Medium: "medium", Low: "low" }[pieces.find((p) => p.depth)?.depth];
    if (nk) f2.add(`hairneck|${hair}|${nk}`);
  }
  for (const p of pieces) {
    const c = p.category;
    if (!c) continue;
    if (c === "hair") {
      f2.add(`hair|${p.name || "hairstyle"}`);
      continue;
    }
    const cl = p.catLabel || c;
    for (const x of p.fit || []) f2.add(`fit|${cl}|${x}`);
    if (p.length) f2.add(`length|${cl}|${p.length}`);
    if (p.rise) f2.add(`rise|${cl}|${p.rise}`);
    if (p.neckline) f2.add(`neck|${p.neckline}`);
    if (p.sleeve) f2.add(`sleeve|${p.sleeve}`);
    if (p.pattern && p.pattern !== "Solid") f2.add(`pattern|${p.pattern}`);
    const main = p.colours?.[0]?.hex;
    if (main && !["shoes", "bag", "accessory"].includes(c)) {
      f2.add(`colour|${fam(main)}`);
      f2.add(`tone|${lightBucket(main)}`);
      if (chroma(hexToLab(main)) > 45) f2.add("tone|saturated");
      else if (chroma(hexToLab(main)) < 20) f2.add("tone|muted");
    }
  }
  if (analysis && !analysis.error) {
    if (analysis.face?.hex) f2.add(`face|${fam(analysis.face.hex)}`);
    if (analysis.neckline) f2.add(`necklineSeen|${analysis.neckline}`);
    if (analysis.split != null) f2.add(`split|${analysis.split < 0.42 ? "third" : analysis.split < 0.56 ? "even" : "long top"}`);
    if (analysis.waistLine) f2.add(`waist|${analysis.waistLine}`);
    if (analysis.hemLine) f2.add(`hem|${analysis.hemLine}`);
  }
  return [...f2];
}
function label(key2) {
  const [k, a, b] = key2.split("|");
  switch (k) {
    case "fit":
      return `${b.toLowerCase()} ${a}s`;
    case "length": {
      const x = b.toLowerCase();
      if (x === "shorts") return "shorts";
      if (["cropped", "mini", "midi", "maxi", "full length"].includes(x)) return `${x.replace(" ", "-")} ${a}s`;
      return `${x}-length ${a}s`;
    }
    case "rise":
      return `${b.toLowerCase()}-rise ${a}`;
    case "neck":
      return `${a.toLowerCase()} necklines`;
    case "sleeve":
      return `${a.toLowerCase()} sleeves`;
    case "pattern":
      return `${a.toLowerCase()} patterns`;
    case "colour":
      return `${a} pieces`;
    case "tone":
      return `${a} colours`;
    case "face":
      return `${a} right under your face`;
    case "necklineSeen":
      return `${a} necklines (from photos)`;
    case "split":
      return a === "third" ? "a 1/3 \u2013 2/3 top/bottom split" : a === "even" ? "an even top/bottom split" : "longer tops";
    case "waist":
      return `waistlines ${a}`;
    case "hem":
      return `hems ${a}`;
    case "hair":
      return `hair ${a.toLowerCase()}`;
    case "hairneck":
      return `hair ${a.toLowerCase()} with ${b} necklines`;
  }
  return key2;
}
function train(examples2) {
  if (!examples2.length) return { n: 0, mean: null, eff: /* @__PURE__ */ new Map() };
  const mean2 = examples2.reduce((s, e) => s + e.rating, 0) / examples2.length;
  const acc = /* @__PURE__ */ new Map();
  for (const e of examples2) for (const f2 of e.feats) {
    const a = acc.get(f2) || { s: 0, n: 0 };
    a.s += e.rating - mean2;
    a.n++;
    acc.set(f2, a);
  }
  const eff = new Map([...acc].map(([f2, a]) => [f2, { e: a.s / (a.n + 3), n: a.n, raw: a.s / a.n }]));
  return { n: examples2.length, mean: mean2, eff };
}
var MIN_EXAMPLES = 5;
function predict(model2, feats) {
  if (!model2 || model2.n < MIN_EXAMPLES) return null;
  let s = 0, used = 0;
  for (const f2 of feats) {
    const x = model2.eff.get(f2);
    if (x && x.n >= 2) {
      s += x.e;
      used++;
    }
  }
  if (!used) return { score: 50, used: 0 };
  return { score: Math.max(0, Math.min(100, Math.round(50 + 18 * s / Math.sqrt(used)))), used };
}
function insights(model2) {
  if (!model2 || model2.n < MIN_EXAMPLES) return [];
  return [...model2.eff].filter(([, x]) => x.n >= 3 && Math.abs(x.raw) >= 0.35).map(([f2, x]) => ({ f: f2, text: label(f2), diff: Math.round(x.raw * 20) / 10, n: x.n })).sort((a, b) => b.diff - a.diff);
}

// analysis.js
var P = { nose: 0, mouthL: 9, mouthR: 10, shL: 11, shR: 12, hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankL: 27, ankR: 28, heelL: 29, heelR: 30 };
var de = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
var deW = (a, b) => Math.hypot(0.5 * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
var skinLike = (l) => {
  if (!l) return false;
  const [L, A, B] = l, h = Math.atan2(B, A) * 180 / Math.PI;
  return L > 20 && L < 93 && A > 1 && B > 4 && A < 40 && B < 45 && h > 15 && h < 85;
};
function skinRef(lm, W, H, labAt, person, stored) {
  const pt = (i) => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const sw = Math.hypot(pt(11).x - pt(12).x, pt(11).y - pt(12).y), r = Math.max(2, Math.round(sw * 0.035));
  const patch = (cx, cy) => {
    const s = [];
    for (let y = Math.round(cy) - r; y <= cy + r; y++) for (let x = Math.round(cx) - r; x <= cx + r; x++) if (x >= 0 && y >= 0 && x < W && y < H && person(x, y)) s.push(labAt(x, y));
    if (!s.length) return null;
    s.sort((a, b) => a[0] - b[0]);
    return s[s.length >> 1];
  };
  const c = [], mo = [pt(9), pt(10)], sh = [pt(11), pt(12)];
  if ((mo[0].ok || mo[1].ok) && sh[0].ok && sh[1].ok) {
    const my = (mo[0].y + mo[1].y) / 2, sy = (sh[0].y + sh[1].y) / 2;
    c.push(patch((sh[0].x + sh[1].x) / 2, my + (sy - my) * 0.45));
  }
  for (const [eye, m] of [[2, 9], [5, 10]]) {
    const e = pt(eye), q = pt(m);
    if (e.ok && q.ok) c.push(patch(e.x + (q.x - e.x) * 0.15, e.y + (q.y - e.y) * 0.55));
  }
  const ok = c.filter(skinLike);
  if (ok.length) {
    const s = ok[0];
    return stored && skinLike(stored) && de(s, stored) > 35 ? stored : s;
  }
  return skinLike(stored) ? stored : null;
}
function analyse(img, pose, { skinHex, hairHex, prof, contrast: contrast2 }) {
  const W = img.width, H = img.height, lm = pose.lm, mask = pose.mask;
  if (!lm) return { error: "Couldn't find a person in this photo." };
  const pt = (i) => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const mid = (a, b) => {
    const A = pt(a), B = pt(b);
    return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, ok: A.ok && B.ok, one: A.ok || B.ok, A, B };
  };
  const sh = mid(P.shL, P.shR);
  if (!sh.ok) return { error: "Couldn't find both shoulders. Try a photo with your shoulders in view." };
  const sw = Math.hypot(sh.A.x - sh.B.x, sh.A.y - sh.B.y);
  const est = [];
  let hip = mid(P.hipL, P.hipR);
  if (!hip.ok) {
    hip = { x: sh.x, y: sh.y + 1.25 * sw };
    est.push("hips");
  }
  const torso = hip.y - sh.y;
  let knee = mid(P.kneeL, P.kneeR);
  if (!knee.ok) {
    knee = { x: hip.x, y: hip.y + 1.05 * torso };
    est.push("knees");
  }
  let ank = mid(P.ankL, P.ankR);
  if (!ank.ok) {
    ank = { x: knee.x, y: knee.y + 1 * (knee.y - hip.y) };
    est.push("ankles");
  }
  const data = img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const labAt = (x, y) => {
    const p = (y * W + x) * 4;
    return rgbToLab(data[p], data[p + 1], data[p + 2]);
  };
  const person = (x, y) => !mask || mask[y * W + x] > 0.5;
  const mouth = mid(P.mouthL, P.mouthR);
  const stored = skinHex ? hexToLab(skinHex) : null;
  const skin = skinRef(lm, W, H, labAt, person, stored);
  const hair = hairHex ? hexToLab(hairHex) : null;
  const isSkin = (l) => skin && de(l, skin) < 18;
  const isHair = (l) => hair && de(l, hair) < 12;
  const fz = { x0: Math.round(sh.x - 0.42 * sw), x1: Math.round(sh.x + 0.42 * sw), y0: Math.round(sh.y - 0.12 * sw), y1: Math.round(sh.y + 0.42 * sw) };
  const pts = [];
  const step = Math.max(1, Math.round(sw / 80));
  for (let y = Math.max(0, fz.y0); y < Math.min(H, fz.y1); y += step) for (let x = Math.max(0, fz.x0); x < Math.min(W, fz.x1); x += step) {
    if (!person(x, y)) continue;
    const l = labAt(x, y);
    if (isSkin(l) || isHair(l)) continue;
    pts.push(...l);
  }
  let face = null;
  if (pts.length / 3 > 30) {
    const cs = mainColours(new Float32Array(pts));
    if (cs[0]) {
      face = { hex: cs[0].hex, share: cs[0].share };
      if (prof) Object.assign(face, scoreColour(cs[0].hex, prof, contrast2));
      else face.name = colourName(hexToLab(cs[0].hex));
    }
  }
  const yTop = Math.max(0, Math.round(sh.y - 0.35 * sw)), yBot = Math.min(H - 1, Math.round(ank.y + 0.05 * sw));
  const half = Math.max(2, Math.round(0.12 * sw)), rows = [];
  for (let y = yTop; y <= yBot; y++) {
    const cx = Math.round(sh.x + (hip.x - sh.x) * Math.min(1, Math.max(0, (y - sh.y) / torso)));
    let L = 0, A = 0, B = 0, n = 0, sk = 0;
    for (let x = cx - half; x <= cx + half; x += 1) {
      if (x < 0 || x >= W || !person(x, y)) continue;
      const l = labAt(x, y);
      L += l[0];
      A += l[1];
      B += l[2];
      n++;
      if (isSkin(l)) sk++;
    }
    rows.push(n > half * 0.6 ? { y, lab: [L / n, A / n, B / n], skin: sk / n > 0.5 } : { y, lab: null, skin: false });
  }
  const K = Math.max(4, Math.round(sw * 0.05)), cand = [];
  const avg = (a, b) => {
    let s = [0, 0, 0], n = 0, sk = 0;
    for (let i = a; i < b; i++) {
      const r = rows[i];
      if (r?.lab) {
        s[0] += r.lab[0];
        s[1] += r.lab[1];
        s[2] += r.lab[2];
        n++;
        sk += r.skin;
      }
    }
    return n ? { lab: s.map((v) => v / n), skin: sk / n > 0.5 } : null;
  };
  for (let i = K; i < rows.length - K; i++) {
    const a = avg(i - K, i), b = avg(i, i + K);
    if (!a || !b) continue;
    const d = de(a.lab, b.lab);
    if (d > 13 || a.skin !== b.skin) cand.push({ i, y: rows[i].y, d: d + (a.skin !== b.skin ? 20 : 0), from: a.skin ? "skin" : "cloth", to: b.skin ? "skin" : "cloth" });
  }
  const edges = [];
  for (const c of cand.sort((a, b) => b.d - a.d)) if (!edges.some((e) => Math.abs(e.y - c.y) < 0.1 * sw)) edges.push(c);
  edges.sort((a, b) => a.y - b.y);
  const where = (y) => {
    const t = (y - sh.y) / torso;
    if (t < 0.42) return "under the bust";
    if (t < 0.8) return "at your natural waist";
    if (t < 0.97) return "at your high hip";
    if (t < 1.15) return "at your hip";
    const u = (y - hip.y) / (knee.y - hip.y);
    if (u < 0.35) return "at your upper thigh";
    if (u < 0.7) return "at mid-thigh";
    if (u < 0.92) return "just above the knee";
    if (u < 1.1) return "at the knee";
    const v = (y - knee.y) / (ank.y - knee.y);
    if (v < 0.3) return "just below the knee";
    if (v < 0.6) return "at mid-calf";
    if (v < 0.9) return "at the lower calf";
    return "at the ankle";
  };
  const lines = [];
  const neck = edges.find((e) => e.from === "skin" && e.to === "cloth" && e.y < sh.y + 0.9 * sw);
  let neckline = null;
  if (neck) {
    const dpt = (neck.y - sh.y) / sw;
    neckline = dpt < 0.08 ? "high" : dpt < 0.32 ? "medium" : "low";
    lines.push({ y: neck.y, kind: "neck", label: `Neckline: ${neckline}` });
  } else if (rows.slice(0, Math.round(0.4 * sw)).every((r) => !r.skin)) {
    neckline = "high";
  }
  const lower = edges.filter((e) => e.y > sh.y + 0.45 * sw && e.y < ank.y - 0.05 * sw && e !== neck);
  let topHem = null;
  for (const e of lower) {
    const pos = where(e.y);
    let label2;
    if (e.from === "cloth" && e.to === "skin") label2 = `Hem ${pos}`;
    else if (e.from === "skin" && e.to === "cloth") label2 = `Shoes or socks start ${pos}`;
    else label2 = `Colour change ${pos}`;
    if (!topHem && e.from === "cloth" && e.y < knee.y) {
      topHem = e;
      label2 = `Top ends ${pos}`;
    }
    lines.push({ y: e.y, kind: e.to === "skin" ? "hem" : "waist", label: label2 });
  }
  const full = ank.y - sh.y;
  const split = topHem && !est.includes("ankles") ? Math.round((topHem.y - sh.y) / full * 100) / 100 : null;
  const notes = [];
  if (split != null) notes.push(split < 0.42 ? `Top takes about ${Math.round(split * 100)}% of your shoulder-to-ankle length: close to a 1/3 \u2013 2/3 split` : split < 0.56 ? `Top and bottom split near the middle (${Math.round(split * 100)}%)` : `Longer top: ${Math.round(split * 100)}% of your shoulder-to-ankle length`);
  if (est.length) notes.push(`Couldn't see your ${est.length > 1 ? est.slice(0, -1).join(", ") + " and " + est.at(-1) : est[0]}, so those positions are estimated`);
  if (!mouth.one) notes.push("Your face is hidden (mirror selfie?), so the face colour check uses the area under your chin");
  return {
    v: 2,
    W,
    H,
    face,
    neckline,
    split,
    notes,
    est,
    w: bodyWidths(lm, mask, W, H),
    lm: lm.map((l) => [Math.round(l.x * 1e3) / 1e3, Math.round(l.y * 1e3) / 1e3, Math.round(l.v * 100) / 100]),
    lines: lines.map((l) => ({ ...l, fy: l.y / H })),
    zone: [fz.x0 / W, fz.y0 / H, (fz.x1 - fz.x0) / W, (fz.y1 - fz.y0) / H],
    marks: { sh: [sh.x / W, sh.y / H], hip: [hip.x / W, hip.y / H], knee: [knee.x / W, knee.y / H], ank: [ank.x / W, ank.y / H] },
    waistLine: lower.find((e) => where(e.y).match(/waist|hip/)) ? where(lower.find((e) => where(e.y).match(/waist|hip/)).y) : null,
    hemLine: [...lower].reverse().find((e) => e.from === "cloth") ? where([...lower].reverse().find((e) => e.from === "cloth").y) : null
  };
}
function findPieces(img, pose, { skinHex, hairHex } = {}) {
  const W = img.width, H = img.height, lm = pose.lm, M = pose.mask;
  if (!lm) return { error: "Couldn't find a person in this photo." };
  const pt = (i) => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const shL = pt(11), shR = pt(12);
  if (!shL.ok || !shR.ok) return { error: "Couldn't find both shoulders." };
  const sh = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2 }, sw = Math.hypot(shL.x - shR.x, shL.y - shR.y);
  const hp = [pt(23), pt(24)], hip = hp[0].ok && hp[1].ok ? { x: (hp[0].x + hp[1].x) / 2, y: (hp[0].y + hp[1].y) / 2 } : { x: sh.x, y: sh.y + 1.25 * sw };
  const ak = [pt(27), pt(28)], ankOK = ak[0].ok && ak[1].ok;
  const ank = ankOK ? { x: (ak[0].x + ak[1].x) / 2, y: (ak[0].y + ak[1].y) / 2 } : { x: hip.x, y: Math.min(H - 1, hip.y + 2.1 * (hip.y - sh.y)) };
  const data = img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const lab = new Float32Array(W * H * 3);
  for (let p = 0; p < W * H; p++) lab.set(rgbToLab(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]), p * 3);
  const L = (p) => [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]];
  const skin = skinRef(lm, W, H, (x, y) => L(y * W + x), (x, y) => !M || M[y * W + x] > 0.5, skinHex ? hexToLab(skinHex) : null);
  const hairs = hairHex ? [hexToLab(hairHex)] : [];
  for (const e of [pt(7), pt(8)]) {
    if (!e.ok) continue;
    for (const dx of [-0.3, 0.3]) {
      const x = Math.round(e.x + dx * sw), y = Math.round(e.y + 0.15 * sw);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const q = y * W + x;
      if (M && M[q] < 0.5) continue;
      const l = L(q);
      if (skin && de(l, skin) < 18) continue;
      hairs.push(l);
    }
  }
  const hair = hairs.length ? hairs : null;
  const isHair = (l) => hair && hair.some((h) => de(l, h) < 11);
  const cloth = (p) => (!M || M[p] > 0.5) && !(skin && deW(L(p), skin) < 13) && !isHair(L(p));
  const rowCol = (y) => {
    const cx = Math.round(sh.x + (hip.x - sh.x) * Math.min(1, Math.max(0, (y - sh.y) / (hip.y - sh.y))));
    const s = [0, 0, 0];
    let n = 0;
    for (let x = cx - Math.round(0.12 * sw); x <= cx + Math.round(0.12 * sw); x++) {
      if (x < 0 || x >= W) continue;
      const p = y * W + x;
      if (!cloth(p)) continue;
      const l = L(p);
      s[0] += l[0];
      s[1] += l[1];
      s[2] += l[2];
      n++;
    }
    return n > 3 ? s.map((v) => v / n) : null;
  };
  const y0 = Math.round(sh.y + 0.45 * sw), y1 = Math.round(Math.min(ank.y, hip.y + 1.2 * (hip.y - sh.y))), K = Math.max(4, Math.round(sw * 0.06));
  let split = null, best = 0;
  for (let y = y0 + K; y < y1 - K; y += 2) {
    const a = [], b = [];
    for (let k = 1; k <= K; k += 2) {
      const u = rowCol(y - k), d2 = rowCol(y + k);
      if (u) a.push(u);
      if (d2) b.push(d2);
    }
    if (a.length < 2 || b.length < 2) continue;
    const m = (arr) => arr.reduce((s, v) => s.map((x, i) => x + v[i]), [0, 0, 0]).map((x) => x / arr.length);
    const d = de(m(a), m(b));
    if (d > best) {
      best = d;
      split = y;
    }
  }
  const twoPiece = best > 14;
  const top2 = Math.round(sh.y - 0.15 * sw), footTop = Math.round(ank.y - 0.12 * sw), bottomEnd = ankOK ? footTop : H - 1;
  const xs = [Math.max(0, Math.round(sh.x - 1.1 * sw)), Math.min(W - 1, Math.round(sh.x + 1.1 * sw))];
  const region = (yA, yB, xA = xs[0], xB = xs[1], extra = () => true) => {
    const raw = new Uint8Array(W * H);
    yA = Math.max(0, yA);
    yB = Math.min(H - 1, yB);
    for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) {
      const p = y * W + x;
      if (cloth(p) && extra(x, y)) raw[p] = 1;
    }
    const I = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += raw[y * W + x];
        I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row;
      }
    }
    const R = 3, sum = (x0, y02, x1, y12) => I[(y12 + 1) * (W + 1) + x1 + 1] - I[y02 * (W + 1) + x1 + 1] - I[(y12 + 1) * (W + 1) + x0] + I[y02 * (W + 1) + x0];
    const mask = new Uint8Array(W * H);
    let n = 0, bx0 = W, by0 = H, bx1 = 0, by1 = 0;
    for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) {
      const c = sum(Math.max(0, x - R), Math.max(0, y - R), Math.min(W - 1, x + R), Math.min(H - 1, y + R));
      if (c >= 26 && (!M || M[y * W + x] > 0.3)) {
        const p = y * W + x;
        mask[p] = 1;
        n++;
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
    if (n < Math.max(300, Math.min(sw * sw * 0.03, W * H * 0.01))) return null;
    const pts = [];
    const step = Math.max(1, Math.round(Math.sqrt(n / 4e3)));
    for (let y = by0; y <= by1; y += step) for (let x = bx0; x <= bx1; x += step) if (mask[y * W + x]) pts.push(...L(y * W + x));
    return { mask, box: [bx0, by0, bx1, by1], colours: mainColours(new Float32Array(pts)) };
  };
  const out = [];
  if (twoPiece) {
    const ux = [Math.max(0, Math.round(Math.min(shL.x, shR.x) - 0.3 * sw)), Math.min(W - 1, Math.round(Math.max(shL.x, shR.x) + 0.3 * sw))];
    const u = region(top2, split, ux[0], ux[1]), d = region(split, bottomEnd);
    if (u) out.push({ role: "upper", label: "Top", ...u });
    if (d) out.push({ role: "lower", label: "Bottom", ...d });
  } else {
    const ux = [Math.max(0, Math.round(Math.min(shL.x, shR.x) - 0.3 * sw)), Math.min(W - 1, Math.round(Math.max(shL.x, shR.x) + 0.3 * sw))];
    const all = region(top2, bottomEnd, ux[0], ux[1]);
    if (all) out.push({ role: "dress", label: "Dress or one-piece (or a top and bottom in one colour)", ...all });
  }
  if (ankOK) {
    const fy1 = Math.min(H - 1, Math.round(ank.y + 0.35 * sw)), fx0 = Math.max(0, Math.round(Math.min(ak[0].x, ak[1].x) - 0.35 * sw)), fx1 = Math.min(W - 1, Math.round(Math.max(ak[0].x, ak[1].x) + 0.35 * sw));
    const f2 = region(footTop, fy1, fx0, fx1);
    if (f2) out.push({ role: "shoes", label: "Shoes", ...f2 });
  }
  return { pieces: out, W, H, sw, lab, cloth };
}
function pieceAt(img, found, fx, fy) {
  const W = img.width, H = img.height, { lab } = found;
  const sx = Math.round(fx * W), sy = Math.round(fy * H), s0 = sy * W + sx;
  const L = (p) => [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]];
  const mask = new Uint8Array(W * H), q = [s0];
  mask[s0] = 1;
  let m = L(s0), n = 1, bx0 = sx, by0 = sy, bx1 = sx, by1 = sy;
  const cap = W * H * 0.35;
  while (q.length && n < cap) {
    const p = q.pop(), x = p % W, y = p / W | 0;
    for (const nb of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (nb < 0 || mask[nb]) continue;
      const l = L(nb);
      if (deW(l, m) > 12 || deW(l, L(p)) > 6) continue;
      mask[nb] = 1;
      q.push(nb);
      n++;
      m = m.map((v, i) => v + (l[i] - v) / n);
      const xx = nb % W, yy = nb / W | 0;
      if (xx < bx0) bx0 = xx;
      if (xx > bx1) bx1 = xx;
      if (yy < by0) by0 = yy;
      if (yy > by1) by1 = yy;
    }
  }
  if (n < 60) return null;
  return { role: "any", label: "Piece you tapped", mask, box: [bx0, by0, bx1, by1], colours: [{ hex: labToHex(m), share: 1 }] };
}
var ARM = { L: [11, 13, 15], R: [12, 14, 16] };
var at = (mask, W, H, x, y) => {
  x = Math.round(x);
  y = Math.round(y);
  return x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] > 0.5;
};
function runAt(mask, W, H, cx, y) {
  y = Math.round(y);
  if (y < 0 || y >= H) return null;
  let l = Math.round(cx), r = Math.round(cx);
  if (!at(mask, W, H, cx, y)) {
    let f2 = -1;
    for (let d = 1; d < W * 0.08; d++) {
      if (at(mask, W, H, cx - d, y)) {
        f2 = cx - d;
        break;
      }
      if (at(mask, W, H, cx + d, y)) {
        f2 = cx + d;
        break;
      }
    }
    if (f2 < 0) return null;
    l = r = Math.round(f2);
  }
  let gap = 0;
  while (l > 0 && (at(mask, W, H, l - 1, y) || gap < 2 && at(mask, W, H, l - 2, y))) l--;
  while (r < W - 1 && (at(mask, W, H, r + 1, y) || at(mask, W, H, r + 2, y))) r++;
  return { l, r, left: cx - l, right: r - cx, w: r - l };
}
function bodyPts(lm, W, H) {
  const pt = (i) => ({ x: lm[i].x * W, y: lm[i].y * H, ok: lm[i].v > 0.5 && lm[i].y > 0 && lm[i].y < 1 });
  const mid = (a, b) => {
    const A = pt(a), B = pt(b);
    return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, ok: A.ok && B.ok };
  };
  const sh = mid(11, 12), hip = mid(23, 24), knee = mid(25, 26), ank = mid(27, 28);
  const sw = Math.hypot(pt(11).x - pt(12).x, pt(11).y - pt(12).y);
  return { pt, sh, hip, knee, ank, sw, t: hip.y - sh.y };
}
function armNear(B, side, y, edgeX, W) {
  return ARM[side].slice(1).some((i) => {
    const p = B.pt(i);
    return p.ok && Math.abs(p.y - y) < B.t * 0.3 && Math.abs(p.x - edgeX) < W * 0.05;
  });
}
function readPiece(W, H, lm, mask, role) {
  if (!lm) return null;
  const B = bodyPts(lm, W, H);
  if (!B.sh.ok || !B.hip.ok || B.t <= 0) return null;
  const out = {}, why = {};
  const rows = [];
  let y0 = H, y1 = -1;
  const cxAt = (y) => B.sh.x + (B.hip.x - B.sh.x) * Math.max(0, Math.min(1.5, (y - B.sh.y) / B.t));
  for (let y = 0; y < H; y++) {
    const r = runAt(mask, W, H, cxAt(y), y);
    if (r && r.w > B.sw * 0.25) {
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (y1 < 0) return null;
  const upper = ["top", "sweater", "cardigan", "jacket", "coat", "dress"].includes(role);
  const legLen = B.ank.ok ? B.ank.y - B.hip.y : 2 * B.t;
  if (["top", "sweater", "cardigan", "jacket"].includes(role)) {
    const r = (y1 - B.sh.y) / B.t;
    out.length = r < 0.62 ? "Cropped" : r < 0.86 ? "Waist" : r < 1.2 ? "Hip" : "Long";
  }
  if (role === "coat") {
    const p = (y1 - B.hip.y) / legLen;
    out.length = p < 0.25 ? "Hip" : p < 0.65 ? "Knee" : "Long";
  }
  if ((role === "pants" || role === "skirt" || role === "dress") && B.ank.ok) {
    const p = (y1 - B.hip.y) / legLen;
    out.length = role === "pants" ? p < 0.35 ? "Shorts" : p < 0.84 ? "Cropped" : p < 0.96 ? "Ankle" : "Full length" : p < 0.38 ? "Mini" : p < 0.6 ? "Knee" : p < 0.76 ? "Mid-calf" : p < 0.9 ? "Midi" : "Maxi";
  }
  if (upper) {
    let best = -1;
    for (const s of ["L", "R"]) {
      const [a, b, c] = ARM[s].map(B.pt);
      if (!a.ok || !b.ok) continue;
      const pts = [[a, b, 0.25], [a, b, 0.5], [a, b, 0.75], [a, b, 1], ...c.ok ? [[b, c, 0.35], [b, c, 0.65], [b, c, 0.92]] : []];
      let reach = 0;
      pts.forEach(([p, q, f2], i) => {
        const x = p.x + (q.x - p.x) * f2, y = p.y + (q.y - p.y) * f2;
        let hit = 0;
        for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) hit += at(mask, W, H, x + dx, y + dy);
        if (hit >= 3 && reach === i) reach = i + 1;
      });
      best = Math.max(best, reach);
    }
    if (best >= 0) {
      const s = best <= 0 ? "Sleeveless" : best <= 2 ? "Short" : best <= 4 ? "Elbow" : best <= 6 ? "3/4" : "Long";
      out.sleeve = s;
    }
  }
  const halfW = (y) => {
    const r = runAt(mask, W, H, cxAt(y), y);
    if (!r) return null;
    const okL = !armNear(B, "L", y, r.l, W) && !armNear(B, "R", y, r.l, W), okR = !armNear(B, "R", y, r.r, W) && !armNear(B, "L", y, r.r, W);
    return okL && okR ? r.w / 2 : okL ? r.left : okR ? r.right : null;
  };
  if (["top", "sweater", "cardigan", "jacket", "coat", "dress"].includes(role)) {
    const ws = [0.55, 0.65, 0.75].map((f2) => halfW(B.sh.y + f2 * B.t)).filter((v) => v != null);
    if (ws.length) {
      const r = 2 * Math.min(...ws) / B.sw;
      out.fit = r < 1.05 ? "Fitted" : r < 1.3 ? "Relaxed" : "Oversized";
      why.fit = Math.round(r * 100) / 100;
    }
  }
  if (role === "pants" && B.ank.ok) {
    const y = B.hip.y + 0.85 * legLen, rs = [];
    for (const k of [25, 26]) {
      const kp = B.pt(k), ap = B.pt(k + 2);
      if (!kp.ok || !ap.ok) continue;
      const r = runAt(mask, W, H, kp.x + (ap.x - kp.x) * 0.7, y);
      if (r) rs.push(r.w);
    }
    if (rs.length) {
      const r = Math.min(...rs) / legLen;
      out.fit = r > 0.26 ? "Wide / flared" : r < 0.18 ? "Slim" : null;
      why.leg = Math.round(r * 100) / 100;
    }
  }
  if (role === "skirt" || role === "dress") {
    const top2 = halfW(Math.max(y0, B.hip.y)), bot = halfW(y1 - 0.05 * (y1 - y0));
    if (top2 && bot && y1 - B.hip.y > B.t * 0.4) {
      const r = bot / top2;
      if (role === "skirt") out.fit = r > 1.4 ? "Wide / flared" : r < 1.1 ? "Slim" : null;
      else if (r > 1.4) out.flowy = true;
    }
  }
  if (["top", "sweater", "dress"].includes(role)) {
    let ty = null;
    for (let y = Math.round(B.sh.y - 0.3 * B.t); y < B.sh.y + 0.5 * B.t; y++) if (at(mask, W, H, B.sh.x, y)) {
      ty = y;
      break;
    }
    if (ty != null) {
      const d = (ty - B.sh.y) / B.t;
      out.depth = d < 0.06 ? "High" : d < 0.2 ? "Medium" : "Low";
      const open2 = (y) => {
        let l = B.sh.x, r = B.sh.x;
        while (l > B.sh.x - B.sw && !at(mask, W, H, l, y)) l--;
        while (r < B.sh.x + B.sw && !at(mask, W, H, r, y)) r++;
        return r - l;
      };
      if (d < -0.08) out.neckline = "High / turtle";
      else if (d < 0.08) out.neckline = open2(B.sh.y - 0.02 * B.t) > 0.7 * B.sw ? "Boat" : "Crew";
      else {
        const wTop = open2(B.sh.y + 0.01 * B.t), wMid = open2(B.sh.y + (ty - B.sh.y) * 0.55);
        const r = wMid / Math.max(1, wTop);
        out.neckline = r < 0.62 ? "V-neck" : r > 0.9 ? "Square" : "Scoop";
      }
    }
  }
  return { tags: out, why };
}
function readHanger(mask, W, H, role) {
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > 0.5) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const h = y1 - y0, out = {};
  const runs = (y) => {
    y = Math.round(y);
    const r = [];
    let s = -1;
    for (let x = x0; x <= x1 + 1; x++) {
      const on = x <= x1 && mask[y * W + x] > 0.5;
      if (on && s < 0) s = x;
      if (!on && s >= 0) {
        if (x - s > 2) r.push(x - s);
        s = -1;
      }
    }
    return r;
  };
  const width = (y) => runs(y).reduce((a, b) => a + b, 0) + 0, span = (y) => {
    const r = runs(y);
    return r.length ? r : null;
  };
  if (role === "pants") {
    const w0 = width(y0 + 0.08 * h), aspect = h / Math.max(1, w0);
    if (aspect < 1.1) out.length = "Shorts";
    else if (aspect < 2.1) out.length = "Cropped";
    const leg = span(y0 + 0.88 * h);
    if (leg && leg.length >= 2 && h > 0) {
      const r = Math.min(...leg.slice(0, 2)) / h;
      out.fit = r > 0.22 ? "Wide / flared" : r < 0.15 ? "Slim" : null;
    }
  }
  if (role === "skirt") {
    const top2 = width(y0 + 0.15 * h), bot = width(y0 + 0.9 * h), aspect = h / Math.max(1, top2);
    out.length = aspect < 1.35 ? "Mini" : aspect < 1.95 ? "Knee" : aspect < 2.6 ? "Midi" : "Maxi";
    const r = bot / Math.max(1, top2);
    out.fit = r > 1.5 ? "Wide / flared" : r < 1.15 ? "Slim" : null;
  }
  if (role === "top" || role === "sweater") {
    const mid = span(y0 + 0.6 * h);
    if (mid && mid.length >= 3) out.sleeve = "Long";
    if (mid && mid.length === 1) {
      const a = h / mid[0];
      out.length = a < 0.85 ? "Cropped" : a < 1.1 ? "Waist" : a < 1.45 ? "Hip" : "Long";
    }
  }
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return { tags: out, why: {} };
}
function bodyWidths(lm, mask, W, H) {
  if (!lm || !mask) return null;
  const B = bodyPts(lm, W, H);
  if (!B.sh.ok || !B.hip.ok || B.t <= 0) return null;
  const cx = (y) => B.sh.x + (B.hip.x - B.sh.x) * Math.max(0, Math.min(1.4, (y - B.sh.y) / B.t));
  const half = (y) => {
    const r = runAt(mask, W, H, cx(y), y);
    if (!r) return null;
    const nl = armNear(B, "L", y, r.l, W) || armNear(B, "R", y, r.l, W), nr = armNear(B, "R", y, r.r, W) || armNear(B, "L", y, r.r, W);
    if (nl && nr) return null;
    return 2 * (nl ? r.right : nr ? r.left : r.w / 2);
  };
  const shw = half(B.sh.y + 0.08 * B.t);
  let wa = null;
  for (let f2 = 0.4; f2 <= 0.95; f2 += 0.05) {
    const v = half(B.sh.y + f2 * B.t);
    if (v != null && (wa == null || v < wa)) wa = v;
  }
  let hi = null;
  for (let f2 = 0.95; f2 <= 1.35; f2 += 0.05) {
    const v = half(B.sh.y + f2 * B.t);
    if (v != null && (hi == null || v > hi)) hi = v;
  }
  if (!shw || !wa || !hi) return null;
  return { sh: shw / B.sw, wa: wa / B.sw, hi: hi / B.sw };
}
function combineMasks(pose, cut, W, H) {
  if (!pose || !cut) return pose || cut;
  let nCut = 0;
  for (let p = 0; p < W * H; p++) if (cut[p] > 0.5) nCut++;
  if (nCut < W * H * 0.04 || nCut > W * H * 0.92) return pose;
  const R = Math.max(4, Math.round(W * 0.03)), I = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += pose[y * W + x] > 0.3 ? 1 : 0;
      I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row;
    }
  }
  const near = (x, y) => {
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(W - 1, x + R), y1 = Math.min(H - 1, y + R);
    return I[(y1 + 1) * (W + 1) + x1 + 1] - I[y0 * (W + 1) + x1 + 1] - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0] > 0;
  };
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    out[p] = cut[p] > 0.5 && near(x, y) || pose[p] > 0.9 ? 1 : 0;
  }
  return out;
}

// gaps.js
var TOP = ["top", "sweater"];
var BOTTOM = ["pants", "skirt"];
var dr2 = (it) => it.dress || [0, 4];
var wr2 = (it) => it.warmth || [0, 4];
var overlap = (a, b) => !(a[1] < b[0] || b[1] < a[0]);
function pairs(a, b) {
  if (!overlap(dr2(a), dr2(b))) return false;
  if (!a.colours?.length || !b.colours?.length) return true;
  return harmony([a, b]).score >= 72;
}
function analyseCloset(items, ctx) {
  const live = items.filter((i) => !i.hidden && i.category);
  const by = (c) => live.filter((i) => c.includes(i.category));
  const tops = by(TOP), bottoms = by(BOTTOM), dresses = by(["dress"]), layers = [...by(["jacket", "coat", "cardigan"]), ...live.filter((i) => !["jacket", "coat", "cardigan"].includes(i.category) && (i.extras || []).some((e) => e.startsWith("Layering piece")))], shoes = by(["shoes"]), coats = by(["coat"]);
  const gaps = [];
  if (tops.length && bottoms.length) {
    const ratio = tops.length / bottoms.length;
    if (ratio > 3) gaps.push({ kind: "balance", text: `${tops.length} tops to ${bottoms.length} bottoms. More bottoms would multiply your outfits fastest.`, need: "bottom" });
    else if (ratio < 1.2) gaps.push({ kind: "balance", text: `${tops.length} tops to ${bottoms.length} bottoms. Usually 2\u20133 tops per bottom gives the most combinations.`, need: "top" });
  } else if (!bottoms.length && tops.length) gaps.push({ kind: "balance", text: "No pants or skirts yet.", need: "bottom" });
  else if (!tops.length && bottoms.length) gaps.push({ kind: "balance", text: "No tops yet.", need: "top" });
  if (!shoes.length) gaps.push({ kind: "shoes", text: "No shoes added yet.", need: "shoes" });
  else if (shoes.length < 3) gaps.push({ kind: "shoes", text: `Only ${shoes.length} pair${shoes.length > 1 ? "s" : ""} of shoes.` });
  if (!layers.length) gaps.push({ kind: "layers", text: "No cardigans, jackets or coats yet.", need: "jacket" });
  if (!coats.length) gaps.push({ kind: "warmth", text: "No coat for cold days.", need: "coat" });
  const warmth = [0, 1, 2, 3, 4].map((t) => {
    const ok = (i) => {
      const [lo, hi] = wr2(i);
      return lo - t < 2 && (t <= hi || t - hi <= 2);
    };
    const n = dresses.filter(ok).length + tops.filter(ok).length * bottoms.filter(ok).length;
    return n;
  });
  ["hot", "warm", "mild", "cool", "cold"].forEach((w, t) => {
    if (warmth[t] < 3 && live.length >= 6) gaps.push({ kind: "warmth", text: `Few base outfits for ${w} weather (${warmth[t]}).` });
  });
  const occ = ctx.occasions.map((o) => {
    const R = rule(o);
    const ok = (i) => overlap(dr2(i), R.range) && (!i.occasions?.length || i.occasions.includes(o));
    const n = dresses.filter(ok).length + tops.filter(ok).length * bottoms.filter(ok).length;
    return { o, n };
  });
  for (const x of occ) if (x.n < 2 && live.length >= 6) gaps.push({ kind: "occasion", text: `Hardly anything for ${x.o} (${x.n} base outfit${x.n === 1 ? "" : "s"}).` });
  const partnersOf = (it) => {
    if (TOP.includes(it.category)) return bottoms.filter((b) => pairs(it, b)).length;
    if (BOTTOM.includes(it.category)) return tops.filter((t) => pairs(it, t)).length;
    if (it.category === "dress") return shoes.filter((s) => pairs(it, s)).length + layers.filter((l) => pairs(it, l)).length;
    if (["jacket", "coat"].includes(it.category)) return [...tops, ...dresses].filter((t) => pairs(it, t)).length;
    if (it.category === "shoes") return [...bottoms, ...dresses].filter((b) => pairs(it, b)).length;
    return null;
  };
  const counts = live.map((it) => ({ it, n: partnersOf(it) })).filter((x) => x.n != null);
  const orphans = counts.filter((x) => x.n <= 1).sort((a, b) => a.n - b.n);
  const sw = ctx.prof ? [...ctx.prof.main, ...ctx.prof.neutrals] : [];
  const ideas = [];
  const kinds = [["top", "top", tops.length ? bottoms : []], ["pants", "bottom", tops], ["skirt", "skirt", tops], ["jacket", "jacket", [...tops, ...dresses]], ["shoes", "pair of shoes", [...bottoms, ...dresses]]];
  for (const [cat, word, partners] of kinds) {
    if (!partners.length) continue;
    for (const s of sw) {
      const fake = { id: "x", category: cat, colours: [{ hex: s.hex, share: 1 }], dress: [1, 3] };
      const good = partners.filter((p) => pairs(fake, p));
      if (!good.length) continue;
      const already = live.filter((i) => (cat === "skirt" || cat === "pants" ? BOTTOM : [cat]).includes(i.category) && i.colours?.[0] && Math.hypot(...hexToLab(i.colours[0].hex).map((v, k) => v - hexToLab(s.hex)[k])) < 12).length;
      const name = colourName(hexToLab(s.hex));
      ideas.push({ cat, word, hex: s.hex, name, n: good.length - already * 2, raw: good.length, owned: already, text: `A ${name} ${word} would pair with ${good.length} piece${good.length === 1 ? "" : "s"} you own${already ? ` (you have ${already} close to this already)` : ""}` });
    }
  }
  ideas.sort((a, b) => b.n - a.n);
  const seen = /* @__PURE__ */ new Set(), top2 = [];
  for (const i of ideas) {
    const k = i.cat + i.name;
    if (seen.has(k) || i.n <= 0) continue;
    seen.add(k);
    top2.push(i);
    if (top2.length >= 6) break;
  }
  const low = live.filter((it) => it.category !== "hair").map((it) => ({ it, s: scoreItem(it, ctx.prof, ctx.contrast) })).filter((x) => x.s && x.s.score < 55).sort((a, b) => a.s.score - b.s.score);
  return { gaps, warmth, occ, orphans, ideas: top2, low, counts: { tops: tops.length, bottoms: bottoms.length, dresses: dresses.length, layers: layers.length, shoes: shoes.length } };
}

// board.js
var FIG = { W: 600, H: 1e3 };
var LEN_Y = { Mini: 0.58, Knee: 0.68, Midi: 0.79, Maxi: 0.93 };
function figBox(it) {
  const c = it.category, L = it.length, k = it.kind;
  switch (c) {
    case "top":
    case "sweater":
    case "cardigan":
      return [0.3, 0.15, 0.7, L === "Cropped" ? 0.42 : L === "Long" ? 0.58 : L === "Waist" ? 0.46 : 0.51];
    case "dress":
      return [0.27, 0.15, 0.73, LEN_Y[L] || 0.72];
    case "pants":
      return [0.33, 0.44, 0.67, L === "Shorts" ? 0.62 : L === "Cropped" ? 0.86 : 0.95];
    case "skirt":
      return [0.3, 0.44, 0.7, LEN_Y[L] || 0.7];
    case "jacket":
      return [0.25, 0.14, 0.75, L === "Cropped" ? 0.44 : L === "Long" ? 0.7 : 0.57];
    case "coat":
      return [0.24, 0.14, 0.76, L === "Hip" ? 0.57 : L === "Knee" ? 0.73 : 0.86];
    case "shoes":
      return [0.31, 0.9, 0.69, 0.995];
    case "bag":
      return [0.72, 0.4, 0.95, 0.63];
    case "hair":
      return [0.33, -5e-3, 0.67, 0.17];
  }
  return {
    Earrings: "ears",
    Necklace: [0.42, 0.15, 0.58, 0.29],
    Scarf: [0.35, 0.12, 0.65, 0.4],
    Belt: [0.33, 0.425, 0.67, 0.47],
    Hat: [0.37, 0, 0.63, 0.085],
    Glasses: [0.43, 0.065, 0.57, 0.11],
    Bracelet: [0.17, 0.48, 0.26, 0.54],
    Watch: [0.17, 0.48, 0.26, 0.54],
    "Hair accessory": [0.45, 0.015, 0.55, 0.06]
  }[k] || [0.76, 0.66, 0.92, 0.8];
}
var ORDER = ["hair", "pants", "skirt", "shoes", "top", "dress", "sweater", "cardigan", "Belt", "jacket", "coat", "Scarf", "Necklace", "Earrings", "Hat", "Glasses", "Hair accessory", "bag", "Bracelet", "Watch", "accessory"];
var rank = (it) => {
  const i = ORDER.indexOf(it.category === "accessory" ? it.kind || "accessory" : it.category);
  return i < 0 ? 99 : i;
};
var CUR = null;
var lastPlaced = [];
function put(x, img, sx, sy, sw0, sh0, X, Y, w, h) {
  const a = CUR?.adj, W = x.canvas.width;
  if (a) {
    const s = a.s || 1, cx = X + w / 2 + (a.dx || 0) * W, cy = Y + h / 2 + (a.dy || 0) * W;
    w *= s;
    h *= s;
    X = cx - w / 2;
    Y = cy - h / 2;
  }
  x.drawImage(img, sx, sy, sw0, sh0, X, Y, w, h);
  if (CUR) CUR.rects.push([X, Y, w, h]);
}
function contain(x, img, [x0, y0, x1, y1], align = "top") {
  const bw = x1 - x0, bh = y1 - y0, s = Math.min(bw / img.width, bh / img.height);
  const w = img.width * s, h = img.height * s;
  put(x, img, 0, 0, img.width, img.height, x0 + (bw - w) / 2, align === "top" ? y0 : y0 + (bh - h) / 2, w, h);
}
function begin(p) {
  CUR = { id: p.id, adj: p.adj, rects: [] };
}
function end() {
  if (CUR?.rects.length) {
    const r = CUR.rects, x0 = Math.min(...r.map((q) => q[0])), y0 = Math.min(...r.map((q) => q[1])), x1 = Math.max(...r.map((q) => q[0] + q[2])), y1 = Math.max(...r.map((q) => q[1] + q[3]));
    lastPlaced.push({ id: CUR.id, rect: [x0, y0, x1 - x0, y1 - y0] });
  }
  CUR = null;
}
function earrings(x, img, pts, size) {
  const pair = img.width / img.height > 1.2;
  pts.forEach((p, i) => {
    const sx = pair ? i ? img.width / 2 : 0 : 0, sw = pair ? img.width / 2 : img.width;
    const s = size / Math.max(sw, img.height), w = sw * s, h = img.height * s;
    put(x, img, sx, 0, sw, img.height, p.x - w / 2, p.y, w, h);
  });
}
function drawFigure(x) {
  const { W, H } = FIG, dark = document.documentElement.dataset.theme === "dark" || document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches;
  x.fillStyle = dark ? "#33383a" : "#e6e2db";
  x.beginPath();
  x.arc(W * 0.5, H * 0.075, W * 0.065, 0, 7);
  x.fill();
  x.fillRect(W * 0.47, H * 0.12, W * 0.06, H * 0.04);
  x.beginPath();
  x.moveTo(W * 0.33, H * 0.16);
  x.lineTo(W * 0.67, H * 0.16);
  x.lineTo(W * 0.63, H * 0.45);
  x.lineTo(W * 0.37, H * 0.45);
  x.closePath();
  x.fill();
  x.beginPath();
  x.moveTo(W * 0.33, H * 0.165);
  x.lineTo(W * 0.27, H * 0.33);
  x.lineTo(W * 0.22, H * 0.52);
  x.lineTo(W * 0.25, H * 0.525);
  x.lineTo(W * 0.31, H * 0.34);
  x.closePath();
  x.fill();
  x.beginPath();
  x.moveTo(W * 0.67, H * 0.165);
  x.lineTo(W * 0.73, H * 0.33);
  x.lineTo(W * 0.78, H * 0.52);
  x.lineTo(W * 0.75, H * 0.525);
  x.lineTo(W * 0.69, H * 0.34);
  x.closePath();
  x.fill();
  x.beginPath();
  x.moveTo(W * 0.37, H * 0.44);
  x.lineTo(W * 0.63, H * 0.44);
  x.lineTo(W * 0.62, H * 0.93);
  x.lineTo(W * 0.53, H * 0.93);
  x.lineTo(W * 0.5, H * 0.55);
  x.lineTo(W * 0.47, H * 0.93);
  x.lineTo(W * 0.38, H * 0.93);
  x.closePath();
  x.fill();
}
function renderFigure(cv, pieces) {
  const { W, H } = FIG;
  cv.width = W;
  cv.height = H;
  const x = cv.getContext("2d");
  x.clearRect(0, 0, W, H);
  drawFigure(x);
  const rk = (p) => p.layer && !["jacket", "coat"].includes(p.item.category) ? ORDER.indexOf("cardigan") + 0.5 : rank(p.item);
  lastPlaced = [];
  for (const p of [...pieces].sort((a, b) => rk(a) - rk(b))) {
    const { item, img } = p, b = figBox(item);
    begin(p);
    if (b === "ears") earrings(x, img, [{ x: W * 0.437, y: H * 0.085 }, { x: W * 0.563, y: H * 0.085 }], W * 0.06);
    else contain(x, img, [b[0] * W, b[1] * H, b[2] * W, b[3] * H], ["bag", "accessory", "hair"].includes(item.category) && item.kind !== "Scarf" ? "center" : "top");
    end();
  }
}
function renderOnPhoto(cv, photo, a, pieces) {
  const W = photo.width, H = photo.height;
  cv.width = W;
  cv.height = H;
  const x = cv.getContext("2d");
  x.drawImage(photo, 0, 0);
  if (!a?.lm) return "no-landmarks";
  const P2 = (i) => ({ x: a.lm[i][0] * W, y: a.lm[i][1] * H, ok: a.lm[i][2] > 0.5 && a.lm[i][1] > 0 && a.lm[i][1] < 1 });
  const shL = P2(11), shR = P2(12);
  if (!shL.ok || !shR.ok) return "no-shoulders";
  const sh = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2 }, sw = Math.hypot(shL.x - shR.x, shL.y - shR.y);
  const hipL = P2(23), hipR = P2(24), hip = hipL.ok && hipR.ok ? { x: (hipL.x + hipR.x) / 2, y: (hipL.y + hipR.y) / 2 } : { x: sh.x, y: sh.y + 1.25 * sw };
  const kn = P2(25).ok && P2(26).ok ? (P2(25).y + P2(26).y) / 2 : hip.y + 1.05 * (hip.y - sh.y);
  const mouth = P2(9).ok ? P2(9) : null, eyes = P2(2).ok && P2(5).ok ? { x: (P2(2).x + P2(5).x) / 2, y: (P2(2).y + P2(5).y) / 2 } : null;
  const neckY = mouth ? (mouth.y + sh.y) / 2 + 0.05 * sw : sh.y - 0.2 * sw;
  const box = (cx, y0, w, h) => [cx - w / 2, y0, cx + w / 2, y0 + h];
  const skipped = [];
  const rk = (p) => p.layer && !["jacket", "coat"].includes(p.item.category) ? ORDER.indexOf("cardigan") + 0.5 : rank(p.item);
  lastPlaced = [];
  for (const pc of [...pieces].sort((p, q) => rk(p) - rk(q))) {
    const { item, img } = pc, c = item.category, k = item.kind;
    end();
    begin(pc);
    if (c === "hair") continue;
    if (c === "jacket" || c === "sweater" || c === "cardigan") contain(x, img, box(sh.x, sh.y - 0.18 * sw, 1.55 * sw, hip.y - sh.y + (item.length === "Cropped" ? -0.2 : 0.25) * sw));
    else if (c === "coat") contain(x, img, box(sh.x, sh.y - 0.18 * sw, 1.6 * sw, (item.length === "Hip" ? hip.y + 0.2 * sw : kn + 0.1 * sw) - sh.y + 0.18 * sw));
    else if (c === "bag") {
      const sx = Math.max(hipL.x || 0, hipR.x || 0, sh.x + 0.5 * sw);
      contain(x, img, box(sx + 0.2 * sw, hip.y - 0.35 * sw, 0.65 * sw, 0.65 * sw), "center");
    } else if (c === "shoes") {
      const aL = P2(27), aR = P2(28);
      if (aL.ok && aR.ok) contain(x, img, box((aL.x + aR.x) / 2, Math.min(aL.y, aR.y) - 0.05 * sw, 0.8 * sw, 0.35 * sw));
      else skipped.push("shoes");
    } else if (k === "Earrings") {
      const eL = P2(7), eR = P2(8);
      if (eL.ok || eR.ok) earrings(x, img, [eL, eR].filter((e) => e.ok).map((e) => ({ x: e.x, y: e.y + 0.14 * sw })), 0.24 * sw);
      else skipped.push("earrings");
    } else if (k === "Necklace") contain(x, img, box(sh.x, neckY, 0.5 * sw, sh.y + 0.4 * sw - neckY));
    else if (k === "Scarf") contain(x, img, box(sh.x, neckY - 0.05 * sw, 0.85 * sw, sh.y + 0.8 * sw - neckY));
    else if (k === "Belt") contain(x, img, box(hip.x, sh.y + 0.62 * (hip.y - sh.y), 0.95 * sw, 0.15 * sw), "center");
    else if (k === "Hat" && eyes) contain(x, img, box(eyes.x, eyes.y - 0.75 * sw, 0.8 * sw, 0.5 * sw), "center");
    else if (k === "Glasses" && eyes) contain(x, img, box(eyes.x, eyes.y - 0.1 * sw, 0.5 * sw, 0.2 * sw), "center");
    else if ((k === "Bracelet" || k === "Watch") && (P2(15).ok || P2(16).ok)) {
      const w = P2(15).ok ? P2(15) : P2(16);
      contain(x, img, box(w.x, w.y - 0.1 * sw, 0.22 * sw, 0.2 * sw), "center");
    } else skipped.push((k || CAT_WORD[c] || c).toLowerCase());
  }
  end();
  return skipped;
}
var CAT_WORD = { accessory: "accessory" };

// app.js
var BUILTIN = [["top", "Top"], ["sweater", "Sweater"], ["cardigan", "Cardigan"], ["pants", "Pants"], ["skirt", "Skirt"], ["dress", "Dress"], ["romper", "Romper / jumpsuit"], ["jacket", "Jacket"], ["coat", "Coat"], ["shoes", "Shoes"], ["bag", "Bag"], ["accessory", "Accessory"], ["hair", "Hairstyle"]];
var BUILTIN_ROLE = { romper: "dress" };
var ROLES_FOR_TYPES = [["top", "Top"], ["sweater", "Warm top (like a sweater, worn on its own)"], ["cardigan", "Layer over a top or dress (like a cardigan)"], ["pants", "Bottom, pants-like"], ["skirt", "Bottom, skirt-like"], ["dress", "One-piece (dress, jumpsuit)"], ["jacket", "Outer layer (jacket)"], ["coat", "Warm outer layer (coat)"], ["shoes", "Shoes"], ["bag", "Bag"], ["accessory", "Accessory"]];
var CATS = [];
var CATNAME = {};
var ROLE = {};
function rebuildCats() {
  CATS.length = 0;
  for (const k in CATNAME) delete CATNAME[k];
  for (const k in ROLE) delete ROLE[k];
  for (const [k, n] of BUILTIN) {
    CATS.push([k, n]);
    CATNAME[k] = n;
    ROLE[k] = BUILTIN_ROLE[k] || k;
  }
  for (const c of S.meta.cats || []) {
    CATS.push([c.key, c.name]);
    CATNAME[c.key] = c.name;
    ROLE[c.key] = c.role;
  }
}
var roleOf = (k) => ROLE[k] || k;
var LI = (i) => {
  if (!i) return i;
  const r = roleOf(i.category);
  return r === i.category ? i : { ...i, category: r, realCat: i.category, catLabel: (CATNAME[i.category] || r).toLowerCase() };
};
var Litems = () => S.items.map(LI);
var extraOpts = (k) => S.meta.extraOpts?.[k] || [];
var WARMTH = ["Hot 24\xB0+", "Warm 18\u201324\xB0", "Mild 12\u201318\xB0", "Cool 5\u201312\xB0", "Cold under 5\xB0"];
var DRESS = ["Home", "Casual", "Put-together", "Dressy", "Formal"];
var SEASONS = ["Spring", "Summer", "Fall", "Winter"];
var DEFAULT_OCC = ["Cozy day", "Regular casual", "Daytime out", "Work", "Evening out", "Spiritual events", "Active indoor", "Active outside", "Professional event", "Formal event", "Date night", "Beach", "Summer casual", "Festival / dress up"];
var FABRIC = ["Cotton", "Linen", "Wool", "Cashmere", "Silk", "Denim", "Knit", "Jersey", "Fleece", "Leather", "Suede", "Velvet", "Synthetic", "Blend"];
var PATTERN = ["Solid", "Stripe", "Check / plaid", "Floral", "Print", "Texture", "Colour block"];
var FIT = ["Fitted", "Relaxed", "Oversized", "Flowy", "Tucked in", "Half-tucked", "Belted"];
var LEN = {
  top: ["Cropped", "Waist", "Hip", "Long"],
  cardigan: ["Cropped", "Waist", "Hip", "Long"],
  sweater: ["Cropped", "Waist", "Hip", "Long"],
  jacket: ["Cropped", "Waist", "Hip", "Long"],
  skirt: ["Mini", "Knee", "Mid-calf", "Midi", "Maxi"],
  dress: ["Mini", "Knee", "Mid-calf", "Midi", "Maxi"],
  pants: ["Shorts", "Cropped", "Ankle", "Full length"],
  coat: ["Hip", "Knee", "Long"]
};
var RISE = ["Low", "Mid", "High"];
var FITB = [...FIT, "Wide / flared", "Slim"];
var fitOpts = (c) => ["pants", "skirt"].includes(c) ? FITB : FIT;
var SHOEW = ["Chunky", "Medium", "Slim / delicate"];
var NLEN = ["Short / choker", "Pendant", "Long chain"];
var NECK = ["Crew", "V-neck", "Scoop", "Square", "Boat", "High / turtle", "Collar", "Cowl", "Off-shoulder", "Sweetheart"];
var SLEEVE = ["Sleeveless", "Short", "Elbow", "3/4", "Long"];
var DEPTH = ["High", "Medium", "Low"];
var HAIR_BASE = ["Down", "Half up", "Ponytail", "Low bun", "High bun", "Braid", "Clipped back", "Up-do", "Covered / hat"];
var hairOpts = () => [...HAIR_BASE, ...extraOpts("hair")];
var KINDS = ["Earrings", "Necklace", "Bracelet", "Watch", "Ring", "Scarf", "Belt", "Hat", "Glasses", "Hair accessory", "Other"];
var EXTRAS = ["Moves well", "Festival", "Festival only", "Base layer (goes under)", "Layering piece (goes over)", "Also worn as a main top", "Sheer"];
var extrasFor = (c) => EXTRAS.filter((e) => e !== "Also worn as a main top" || c === "cardigan").filter((e) => e !== "Layering piece (goes over)" || c !== "cardigan");
var ROLES = [["main", "Main palette"], ["neutral", "Neutrals"], ["caution", "Use with caution"], ["avoid", "Avoid"], ["skip", "Skip"]];
var SEASON12 = ["Bright Spring", "True Spring", "Light Spring", "Light Summer", "True Summer", "Soft Summer", "Soft Autumn", "True Autumn", "Deep Autumn", "Deep Winter", "True Winter", "Bright Winter"];
var has = (cats, c) => cats.includes(c);
var S = { stack: [], outfits: [], wears: [], tab: "closet", items: [], meta: {}, filter: "all", sort: "new", showHidden: false, urls: /* @__PURE__ */ new Map(), ed: null, queue: [] };
var $ = (s) => document.querySelector(s);
var view = $("#view");
var esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var inFrame = (() => {
  try {
    return self !== top;
  } catch {
    return true;
  }
})();
async function loadAll() {
  S.items = (await db.all("items")).sort((a, b) => b.created - a.created);
  for (const k of ["palette", "contrast", "occasions", "lastTags", "season"]) S.meta[k] = await db.get("meta", k);
  S.meta.palette ||= { cards: [], combine: true };
  S.meta.occasions ||= [...DEFAULT_OCC];
  if (!S.meta.occasions.some((n) => /festival|dress[- ]?up|costume|rave/i.test(n))) {
    S.meta.occasions.push("Festival / dress up");
    db.put("meta", S.meta.occasions, "occasions").catch(() => {
    });
  }
  S.meta.contrast ||= {};
  for (const k of ["cats", "extraOpts", "pairs", "plan", "trip", "lastBackup"]) S.meta[k] = await db.get("meta", k);
  {
    const fixed = [];
    for (const c of S.meta.cats || []) {
      const g = guessRole(c.name);
      if (g && g !== c.role && (c.role === "top" || ["pants", "skirt"].includes(g))) {
        c.role = g;
        fixed.push(c.name);
      }
    }
    if (fixed.length) {
      await saveMeta("cats");
      setTimeout(() => toast(`Fixed how ${fixed.join(", ")} ${fixed.length > 1 ? "work" : "works"} in outfits`, 3500), 800);
    }
  }
  rebuildCats();
  for (const k of ["today", "rejected", "skipToday", "rejectedLooks", "guideDone", "body", "styleRules", "washDays", "twins"]) S.meta[k] = await db.get("meta", k);
  S.outfits = (await db.all("outfits")).sort((a, b) => b.created - a.created);
  if (!await db.get("meta", "looks1")) {
    const bySig = /* @__PURE__ */ new Map();
    for (const o of [...S.outfits].sort((a, b) => a.created - b.created)) {
      if (!o.base?.length) continue;
      const k = sig(o.base);
      if (!bySig.has(k)) bySig.set(k, o);
      else if (!o.parent) {
        o.parent = bySig.get(k).id;
        await db.put("outfits", o);
      }
    }
    await db.put("meta", true, "looks1");
  }
  if (!await db.get("meta", "looks2") && false) {
    const wears = await db.all("wears");
    for (const o of [...S.outfits]) {
      if (o.parent || !o.base?.length) continue;
      const ex = [o.chosen?.layer, o.chosen?.shoes, o.chosen?.bag, o.chosen?.hair, ...o.chosen?.acc || []].filter(Boolean);
      if (!ex.length) continue;
      const lk = { ...structuredClone(o), id: uid(), parent: o.id, name: "Look 1", created: (o.created || Date.now()) + 1 };
      await db.put("outfits", lk);
      S.outfits.push(lk);
      for (const w of wears) if (w.outfitId === o.id) {
        w.outfitId = lk.id;
        await db.put("wears", w);
      }
      Object.assign(o, { chosen: { layer: null, shoes: null, bag: null, acc: [], hair: null }, photos: [], rating: null, coverKey: null, cover: 0 });
      delete o.coverKey;
      await db.put("outfits", o);
    }
    S.outfits.sort((a, b) => b.created - a.created);
    await db.put("meta", true, "looks2");
  }
  if (!await db.get("meta", "looks4")) {
    const wears = await db.all("wears");
    for (const k of [...S.outfits]) {
      if (!k.parent || k.name !== "Look 1") continue;
      const b = S.outfits.find((x) => x.id === k.parent);
      if (!b || (k.created || 0) - (b.created || 0) !== 1) continue;
      b.photos = [...b.photos || [], ...k.photos || []];
      if (k.rating && !b.rating) b.rating = k.rating;
      if (k.coverKey && !b.coverKey) {
        b.coverKey = k.coverKey;
        b.cover = k.cover;
      }
      if (k.notes && !b.notes) b.notes = k.notes;
      for (const s of ["layer", "shoes", "bag", "acc", "hair"]) b.slots[s] = [.../* @__PURE__ */ new Set([...b.slots?.[s] || [], ...k.slots?.[s] || []])];
      await db.put("outfits", b);
      await db.del("outfits", k.id);
      S.outfits = S.outfits.filter((x) => x !== k);
      for (const w of wears) if (w.outfitId === k.id) {
        w.outfitId = b.id;
        await db.put("wears", w);
      }
    }
    for (const b of S.outfits) {
      if (b.parent) continue;
      const ex = [b.chosen?.layer, b.chosen?.shoes, b.chosen?.bag, b.chosen?.hair, ...b.chosen?.acc || []].filter(Boolean);
      if (!ex.length) continue;
      for (const s of ["layer", "shoes", "bag", "hair"]) if (b.chosen[s]) b.slots[s] = [.../* @__PURE__ */ new Set([...b.slots?.[s] || [], b.chosen[s]])];
      b.slots.acc = [.../* @__PURE__ */ new Set([...b.slots?.acc || [], ...b.chosen.acc || []])];
      b.chosen = { layer: null, shoes: null, bag: null, acc: [], hair: null };
      await db.put("outfits", b);
    }
    await db.put("meta", true, "looks4");
    await db.put("meta", true, "looks3");
  }
  if (!await db.get("meta", "looks3")) {
    const wears = await db.all("wears");
    for (const k of [...S.outfits]) {
      if (!k.parent) continue;
      const b = S.outfits.find((x) => x.id === k.parent);
      if (!b) {
        delete k.parent;
        await db.put("outfits", k);
        continue;
      }
      if ([k.chosen?.layer, k.chosen?.shoes, k.chosen?.bag, k.chosen?.hair, ...k.chosen?.acc || []].some(Boolean)) continue;
      b.photos = [...b.photos || [], ...k.photos || []];
      if (!b.rating && k.rating) b.rating = k.rating;
      if (!b.coverKey && k.coverKey) b.coverKey = k.coverKey;
      await db.put("outfits", b);
      await db.del("outfits", k.id);
      S.outfits = S.outfits.filter((x) => x !== k);
      for (const w of wears) if (w.outfitId === k.id) {
        w.outfitId = b.id;
        await db.put("wears", w);
      }
    }
    await db.put("meta", true, "looks3");
  }
  S.wears = await db.all("wears");
  if (!await db.get("meta", "r10")) {
    for (const it of S.items) if (it.rating) {
      it.rating = Math.min(10, it.rating * 2);
      await db.put("items", it);
    }
    for (const o of S.outfits) {
      let ch = false;
      if (o.rating) {
        o.rating = Math.min(10, o.rating * 2);
        ch = true;
      }
      for (const p of o.photos || []) if (p.rating) {
        p.rating = Math.min(10, p.rating * 2);
        ch = true;
      }
      if (ch) await db.put("outfits", o);
    }
    await db.put("meta", true, "r10");
  }
}
var R10 = (n) => n ? `${n}/10` : "";
var rate10 = (attr, v) => `<div class="r10">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-${attr}="${n}" class="${v === n ? "on" : v >= n ? "in" : ""}" aria-label="${n} out of 10">${n}</button>`).join("")}</div>`;
var saveMeta = (k) => db.put("meta", S.meta[k], k);
var profile = () => paletteProfile(S.meta.palette);
var contrast = () => S.meta.contrast.override || contrastLevel(S.meta.contrast)?.level || null;
var klass = (s) => s >= 80 ? "great" : s >= 65 ? "good" : s >= 50 ? "mixed" : "off";
async function imgURL(key2) {
  if (S.urls.has(key2)) return S.urls.get(key2);
  const b = await db.get("images", key2);
  if (!b) return "";
  const u = URL.createObjectURL(b);
  S.urls.set(key2, u);
  return u;
}
function dropURL(key2) {
  const u = S.urls.get(key2);
  if (u) {
    URL.revokeObjectURL(u);
    S.urls.delete(key2);
  }
}
function toast(msg, ms = 2600) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}
function sheet(html, onMount) {
  const sc = document.createElement("div");
  sc.className = "scrim";
  sc.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
  sc.addEventListener("click", (e) => {
    if (e.target === sc) sc.remove();
  });
  document.body.append(sc);
  onMount?.(sc.firstElementChild, () => sc.remove());
  return sc;
}
function ask(title, body, yes = "OK", no = "Cancel", danger = false) {
  return new Promise((res) => sheet(
    `<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row" style="margin-top:16px"><button class="btn grow" data-n>${esc(no)}</button><button class="btn grow ${danger ? "danger" : "pri"}" data-y>${esc(yes)}</button></div>`,
    (el, close) => {
      el.querySelector("[data-y]").onclick = () => {
        close();
        res(true);
      };
      el.querySelector("[data-n]").onclick = () => {
        close();
        res(false);
      };
    }
  ));
}
function choose(title, opts) {
  return new Promise((res) => sheet(
    `<h2>${esc(title)}</h2><div style="display:grid;gap:10px;margin-top:12px">${opts.map(([k, l, d]) => `<button class="btn" data-ch="${esc(k)}" style="text-align:left;flex-direction:column;align-items:flex-start"><b>${esc(l)}</b>${d ? `<span class="small">${esc(d)}</span>` : ""}</button>`).join("")}<button class="btn ghost" data-ch="">Cancel</button></div>`,
    (el, close) => el.querySelectorAll("[data-ch]").forEach((b) => b.onclick = () => {
      close();
      res(b.dataset.ch || null);
    }),
    () => res(null)
  ));
}
function pick(input) {
  return new Promise((res) => {
    const el = $(input);
    el.value = "";
    el.onchange = () => res([...el.files]);
    el.click();
  });
}
function pickPhoto(title = "Add a photo") {
  return new Promise((res) => sheet(`<h2>${esc(title)}</h2><div class="row" style="margin-top:10px"><button class="btn pri grow" id="ppCam">\u{1F4F7} Take a photo</button><button class="btn grow" id="ppGal">\u{1F5BC} From my photos</button></div>`, (el, close) => {
    el.querySelector("#ppCam").onclick = () => {
      close();
      pick("#camIn").then(res);
    };
    el.querySelector("#ppGal").onclick = () => {
      close();
      pick("#photoIn").then(res);
    };
  }));
}
function setTab(t) {
  if (t === "add") return startAdd();
  S.tab = t;
  S.ed = null;
  S.stack = [];
  render();
}
$("#nav").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) setTab(b.dataset.tab);
});
addEventListener("popstate", () => {
  if (S.stack.length) {
    const from = S.tab;
    S.tab = S.stack.pop();
    if (from === "edit") S.ed = null;
    if (from === "pick") S.pk = null;
    if (from === "outfit") S.od = null;
    if (from === "photo") S.pv = null;
    if (from === "tryon") S.tb = null;
    render();
  }
});
function go(t) {
  if (S.replaceNav) {
    S.replaceNav = false;
    S.tab = t;
    history.replaceState({ t }, "");
    render();
    return;
  }
  S.stack.push(S.tab);
  S.tab = t;
  history.pushState({ t }, "");
  render();
}
function fitRect(cv) {
  const r = cv.getBoundingClientRect();
  if (!cv.width || !cv.height) return r;
  const s = Math.min(r.width / cv.width, r.height / cv.height), w = cv.width * s, h = cv.height * s, left = r.left + (r.width - w) / 2, top2 = r.top + (r.height - h) / 2;
  return { left, top: top2, width: w, height: h, right: left + w, bottom: top2 + h, x: left, y: top2 };
}
var MAIN_TABS = ["closet", "outfits", "me"];
function goBack() {
  const before = S.tab;
  if (S.stack.length) {
    history.back();
    setTimeout(() => {
      if (S.tab === before && S.stack.length) {
        S.tab = S.stack.pop();
        render();
      }
    }, 350);
  } else setTab({ outfit: "outfits", olist: "outfits", photo: "outfits", tryon: "outfits", fromphoto: "outfits", check: "me", contrast: "me", "palette-review": "me" }[S.tab] || "closet");
}
function render() {
  {
    const hb = $("#hback");
    if (hb) {
      hb.hidden = MAIN_TABS.includes(S.tab);
      hb.onclick = goBack;
    }
  }
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
  $("#headx").innerHTML = "";
  scrollTo(0, 0);
  ({ closet: renderCloset, outfits: renderOutfits, me: renderMe, edit: renderEdit, "palette-review": renderReview, contrast: renderContrast, outfit: renderOutfit, pick: renderPick, photo: renderPhoto, tryon: renderTryon, fromphoto: renderFromPhoto, check: renderCheck, passed: renderPassed, tagcheck: renderTagCheck, twins: renderTwins, olist: () => renderOutfits(true) })[S.tab]();
}
function favNudge() {
  const c = todayCtx(), pool = eligible(Litems(), c.occ, c.t, c.rain, c.seasonNow).filter((p) => !["hair", "accessory", "bag"].includes(p.category));
  const ids = new Set(pool.map((p) => p.id));
  const favs = S.items.filter((i) => ids.has(i.id) && favI(i) && !i.status && !i.hidden).map((i) => ({ i, d: i.lastWorn ? daysSince(i.lastWorn) : daysSince(new Date(i.created || Date.now()).toISOString().slice(0, 10)) })).filter((x) => x.d != null && x.d >= 30).sort((a, b) => b.d - a.d).slice(0, 2);
  if (!favs.length) return "";
  return `<div class="card nudge favn"><div class="grow"><b>Haven't worn in a while</b><div class="row" style="margin-top:6px">${favs.map(({ i, d }) => `<button class="fnbtn" data-fn="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt=""><span class="small">${i.lastWorn ? `${d} days` : "not worn yet"}<br><b>Build around it</b></span></button>`).join("")}</div></div></div>`;
}
function storeSheet() {
  const sel = /* @__PURE__ */ new Set();
  const list = S.items.filter((i) => !i.status || i.status === "stored");
  sheet(`<h2>Store a season</h2><p class="small">Pick what's going into storage. Stored pieces leave the closet view and suggestions until you bring them back.</p>
    <div class="chips" style="margin:8px 0">${SEASONS.map((s) => `<button class="chip" data-ss="${s}">All ${s.toLowerCase()} pieces</button>`).join("")}</div>
    <div class="grid" id="stGrid"></div><div class="row" style="margin-top:12px"><span class="small grow" id="stN">0 picked</span><button class="btn" id="stC">Cancel</button><button class="btn pri" id="stS">Store</button></div>`, async (el, close) => {
    const g = el.querySelector("#stGrid"), upd = () => {
      g.querySelectorAll("[data-sid]").forEach((b) => b.classList.toggle("sel", sel.has(b.dataset.sid)));
      el.querySelector("#stN").textContent = `${sel.size} picked`;
    };
    g.innerHTML = list.filter((i) => i.status !== "stored").map((i) => `<button class="tile" data-sid="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt=""></button>`).join("");
    g.querySelectorAll("[data-sid]").forEach((b) => b.onclick = () => {
      sel.has(b.dataset.sid) ? sel.delete(b.dataset.sid) : sel.add(b.dataset.sid);
      upd();
    });
    el.querySelectorAll("[data-ss]").forEach((b) => b.onclick = () => {
      for (const i of list) if (i.status !== "stored" && i.seasons?.length && i.seasons.every((s) => s === b.dataset.ss || b.dataset.ss === "Summer" && s === "Spring" || b.dataset.ss === "Winter" && s === "Fall")) sel.add(i.id);
      upd();
    });
    el.querySelector("#stC").onclick = close;
    el.querySelector("#stS").onclick = async () => {
      for (const id of sel) {
        const it = S.items.find((i) => i.id === id);
        it.status = "stored";
        await db.put("items", it);
      }
      close();
      toast(`${sel.size} stored`);
      render();
    };
    for (const im of g.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
  });
}
function bringBackSheet() {
  const list = S.items.filter((i) => i.status === "stored"), sel = /* @__PURE__ */ new Set();
  sheet(`<h2>Bring back from storage</h2><div class="chips" style="margin:8px 0"><button class="chip" data-bb="all">Everything</button>${SEASONS.map((s) => `<button class="chip" data-bb="${s}">${s} pieces</button>`).join("")}</div>
    <div class="grid" id="bbGrid">${list.map((i) => `<button class="tile" data-bid="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt=""></button>`).join("")}</div>
    <div class="row" style="margin-top:12px"><span class="small grow" id="bbN">0 picked</span><button class="btn" id="bbC">Cancel</button><button class="btn pri" id="bbS">Bring back</button></div>`, async (el, close) => {
    const upd = () => {
      el.querySelectorAll("[data-bid]").forEach((b) => b.classList.toggle("sel", sel.has(b.dataset.bid)));
      el.querySelector("#bbN").textContent = `${sel.size} picked`;
    };
    el.querySelectorAll("[data-bid]").forEach((b) => b.onclick = () => {
      sel.has(b.dataset.bid) ? sel.delete(b.dataset.bid) : sel.add(b.dataset.bid);
      upd();
    });
    el.querySelectorAll("[data-bb]").forEach((b) => b.onclick = () => {
      for (const i of list) if (b.dataset.bb === "all" || !i.seasons?.length || i.seasons.includes(b.dataset.bb)) sel.add(i.id);
      upd();
    });
    el.querySelector("#bbC").onclick = close;
    el.querySelector("#bbS").onclick = async () => {
      for (const id of sel) {
        const it = S.items.find((i) => i.id === id);
        it.status = null;
        await db.put("items", it);
      }
      close();
      toast(`${sel.size} back in the closet`);
      render();
    };
    for (const im of el.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
  });
}
function goesWithAll() {
  if (S._gw && S._gwKey === S.items.length + ":" + S.outfits.length + ":" + S.items.reduce((s, i) => s + (i.updated || 0), 0)) return S._gw;
  const L = Litems().filter((i) => !i.hidden), M = /* @__PURE__ */ new Map();
  const tops = L.filter((i) => ["top", "sweater"].includes(i.category)), bots = L.filter((i) => BOTTOMS.has(i.category)), dresses = L.filter((i) => i.category === "dress");
  const layers = L.filter((i) => ["cardigan", "jacket", "coat"].includes(i.category)), shoes = L.filter((i) => i.category === "shoes");
  const mains = [...tops, ...dresses];
  const partners = (i) => {
    if (["top", "sweater"].includes(i.category)) return bots;
    if (BOTTOMS.has(i.category)) return tops;
    if (i.category === "dress") return [...shoes, ...layers];
    if (["cardigan", "jacket", "coat", "shoes"].includes(i.category)) return mains;
    return [];
  };
  for (const i of L) {
    if (["hair", "accessory", "bag"].includes(i.category)) continue;
    const n = partners(i).filter((p) => p.id !== i.id && pairs(i, p)).length;
    const saved = S.outfits.filter((o) => o.base.includes(i.id) || Object.values(o.chosen || {}).flat().includes(i.id)).length;
    M.set(i.id, { n, saved, of: partners(i).length });
  }
  S._gw = M;
  S._gwKey = S.items.length + ":" + S.outfits.length + ":" + S.items.reduce((s, i) => s + (i.updated || 0), 0);
  return M;
}
function similarOwned(it) {
  const h = it.colours?.[0]?.hex;
  if (!h) return [];
  const r = roleOf(it.category), lab = hexToLab(h);
  return S.items.filter((o) => o.id !== it.id && roleOf(o.category) === r && o.colours?.[0]?.hex && deltaE00(lab, hexToLab(o.colours[0].hex)) < 7);
}
async function wearColoursHTML() {
  const P2 = S.meta.palette;
  const sw = (P2?.cards || []).filter((c) => c.role === "main" || c.role === "neutral").flatMap((c) => c.swatches);
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), ws = S.wears.filter((w) => w.date >= since);
  if (!sw.length || ws.length < 3) return `<details class="tip"><summary>\u24D8 Colours you wear</summary><p class="small">${!sw.length ? "Add your palette under Colour & me to see which of its colours you wear." : "Log a few more wears and a chart of the colours you wear most shows here."}</p></details>`;
  const M = byId(), labs = sw.map(hexToLab), tally = new Array(sw.length).fill(0);
  let off = 0, tot = 0;
  const AREA2 = { dress: 1, top: 0.6, sweater: 0.6, pants: 0.5, skirt: 0.45, cardigan: 0.45, jacket: 0.5, coat: 0.7, shoes: 0.12 };
  for (const w of ws) for (const id of w.items) {
    const p = M.get(id);
    if (!p || !AREA2[p.category]) continue;
    for (const c of p.colours || []) {
      const l = hexToLab(c.hex), a = AREA2[p.category] * (c.share || 1);
      let bi = -1, bd = 1e9;
      labs.forEach((s, i) => {
        const d = deltaE00(l, s);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      tot += a;
      if (bd < 14) tally[bi] += a;
      else off += a;
    }
  }
  const rows = sw.map((h, i) => ({ h, v: tally[i] })).filter((r) => r.v > 0).sort((a, b) => b.v - a.v).slice(0, 8), max = rows[0]?.v || 1;
  const never = sw.filter((h, i) => !tally[i]);
  return `<div class="card"><h3 style="margin:0 0 8px">Colours you wear <span class="small">\xB7 last 90 days, ${ws.length} wears</span></h3>
    ${rows.map((r) => `<div class="wbar"><i class="dot" style="background:${r.h}"></i><span class="small wname">${esc(colourName(hexToLab(r.h)))}</span><span class="wtrack"><span style="width:${Math.round(r.v / max * 100)}%;background:${r.h}"></span></span><span class="small">${Math.round(r.v / tot * 100)}%</span></div>`).join("")}
    ${off / (tot || 1) > 0.05 ? `<p class="small" style="margin-top:6px">${Math.round(off / tot * 100)}% was in colours outside your palette.</p>` : ""}
    ${never.length ? `<p class="small" style="margin-top:8px">Not worn lately:</p><div class="row" style="flex-wrap:wrap;gap:4px">${never.slice(0, 16).map((h) => `<i class="dot big" style="background:${h}" title="${esc(colourName(hexToLab(h)))}"></i>`).join("")}</div>` : ""}</div>`;
}
async function compareSheet(first) {
  const M = byId(), ctx = ctxFor(todayCtx());
  const pool = S.outfits.filter((o) => o.id !== first.o?.id);
  const colFor = async (x) => {
    const ids = x.o ? outfitPieces(x.o, M).map((p) => p.id) : x.ids;
    const pcs = ids.map((id) => M.get(id)).filter(Boolean);
    const r = scoreOutfit(pcs, ctx);
    return `<div class="cmpcol">${await collage(ids, x.o ? coverOf(x.o) : null)}<div class="ometa"><span class="grow">${esc(x.name)}</span><b class="${klass(r.score)}">${r.score}</b></div>
      ${[["Harmony", r.parts.harmony], ["Palette", r.parts.palette], ["Contrast", r.parts.contrast], ["Styling", r.parts.style]].map(([n, v]) => `<div class="cmprow"><span class="small grow">${n}</span><b class="${klass(v)}">${v}</b></div>`).join("")}
      <p class="small" style="margin-top:6px">${esc((r.reasons || [])[0] || "")}</p>${x.o ? `<button class="btn sm" data-cw="${esc(x.o.id)}" style="width:100%;margin-top:6px">Wearing this</button>` : ""}</div>`;
  };
  const show = async (second) => sheet(`<h2>Side by side</h2><div class="cmp">${await colFor(first)}${await colFor(second)}</div>`, (el, close) => {
    el.querySelectorAll("[data-cw]").forEach((b) => b.onclick = () => {
      const o = S.outfits.find((x) => x.id === b.dataset.cw);
      close();
      logWear(o, outfitPieces(o, M).map((p) => p.id));
    });
  });
  if (!pool.length) {
    toast("Save another outfit to compare");
    return;
  }
  sheet(`<h2>Compare with\u2026</h2><div class="grid" id="cmpG">${pool.map((o) => `<button class="tile" data-cmp="${esc(o.id)}"><img data-img="${esc(coverOf(o) || o.base[0] + "_thumb")}" alt=""><span class="iname">${esc(o.name || (o.occasions || []).join(", ") || "Outfit")}</span></button>`).join("")}</div>`, async (el, close) => {
    el.querySelectorAll("[data-cmp]").forEach((b) => b.onclick = () => {
      const o = S.outfits.find((x) => x.id === b.dataset.cmp);
      close();
      show({ o, name: o.name || (o.occasions || []).join(", ") || "Saved outfit" });
    });
    for (const im of el.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
  });
}
var KIND = { hanger: "On a hanger / flat", worn: "On me" };
var otherKind = (k) => k === "worn" ? "hanger" : "worn";
function itemPhotosHTML(ed) {
  if (ed.editingAlt) return "";
  const it = ed.item, mk = it.mainKind || "hanger", has2 = ed.alt || it.alt && !ed.altRemoved;
  const altSrc = ed.alt ? ed.alt.cut.toDataURL("image/png") : "";
  return `<div class="tagrow"><label>Photos of this item <span class="small">\xB7 the main one shows in your closet; "On me" is used when trying outfits on</span></label>
    <div class="row iph">
      <div class="iphc main"><div class="iphimg">${ed.cut ? `<img src="${ed.cut.toDataURL("image/png")}" alt="">` : ""}</div><span class="small"><b>Main</b></span>
        <div class="chips">${["hanger", "worn"].map((k) => `<button class="chip ${mk === k ? "on" : ""}" data-mk="${k}">${KIND[k]}</button>`).join("")}</div></div>
      ${has2 ? `<div class="iphc"><div class="iphimg"><img ${altSrc ? `src="${altSrc}"` : `data-altimg="${esc(it.id)}_alt_thumb"`} alt=""></div><span class="small">${KIND[ed.alt?.kind || it.alt.kind]}</span>
        <div class="row"><button class="btn sm" id="altEdit">Edit</button><button class="btn sm" id="altMain">Make main</button><button class="btn sm ghost" id="altDel">Remove</button></div></div>` : `<button class="iphc iphadd" id="altAdd"><span>+</span><span class="small">Add ${otherKind(mk) === "worn" ? "an on-me" : "a hanger"} version</span></button>`}
    </div></div>`;
}
async function cutoutFrom(file) {
  let img = await loadImage(file, 1024);
  const mask = await removeBackground(img);
  const g = autoGains(img, mask);
  if (g) img = applyGains(img, g);
  return { img, mask, cut: renderCutout(img, mask) };
}
function bindItemPhotos(ed) {
  const it = ed.item;
  view.querySelectorAll("[data-altimg]").forEach(async (im) => im.src = await imgURL(im.dataset.altimg));
  view.querySelectorAll("[data-mk]").forEach((b) => b.onclick = () => {
    it.mainKind = b.dataset.mk;
    if (ed.alt) ed.alt.kind = otherKind(it.mainKind);
    else if (it.alt) it.alt.kind = otherKind(it.mainKind);
    renderEdit(true);
  });
  $("#altAdd") && ($("#altAdd").onclick = async () => {
    const [f2] = await pickPhoto(otherKind(it.mainKind || "hanger") === "worn" ? "Photo of you wearing it" : "Photo on a hanger or laid flat");
    if (!f2) return;
    ed.status = "Removing background\u2026";
    renderEditStatus();
    try {
      ed.alt = { ...await cutoutFrom(f2), kind: otherKind(it.mainKind || "hanger") };
      ed.altRemoved = false;
      ed.status = "Second photo added. Use Crop or Erase on it after making it main, if needed. Tap Save to keep it.";
    } catch (e) {
      ed.status = "Could not read that photo: " + e.message;
    }
    renderEdit(true);
  });
  $("#altDel") && ($("#altDel").onclick = () => {
    ed.alt = null;
    ed.altRemoved = true;
    renderEdit(true);
  });
  $("#altMain") && ($("#altMain").onclick = async () => {
    const alt = await loadAlt(ed);
    if (!alt) return;
    const old = { img: ed.img, mask: ed.mask, cut: ed.cut, kind: it.mainKind || "hanger" };
    ed.wbBase = ed.wbK = ed.adj = null;
    ed.img = alt.img;
    ed.mask = alt.mask;
    ed.cut = alt.cut;
    it.mainKind = alt.kind;
    ed.alt = old;
    ed.altRemoved = false;
    ed.hist = [];
    ed.status = "Swapped. Tap Save to keep it.";
    renderEdit();
  });
}
async function saveAltPhoto(it, alt) {
  const tr = trimmed(alt.cut, alt.mask, 800), th = trimmed(alt.cut, alt.mask, 300);
  const mc = canvas(alt.img.width, alt.img.height), mx = mc.getContext("2d"), md = mx.createImageData(mc.width, mc.height);
  for (let p = 0; p < alt.mask.length; p++) {
    const v = Math.round(alt.mask[p] * 255);
    md.data[p * 4] = md.data[p * 4 + 1] = md.data[p * 4 + 2] = v;
    md.data[p * 4 + 3] = 255;
  }
  mx.putImageData(md, 0, 0);
  const [bc, bt, bo, bm] = await Promise.all([toBlob(tr), toBlob(th, "image/webp", 0.8), toBlob(alt.img, "image/jpeg", 0.85), toBlob(mc, "image/png")]);
  await db.put("images", bc, it.id + "_alt_cut");
  await db.put("images", bt, it.id + "_alt_thumb");
  await db.put("images", bo, it.id + "_alt_orig");
  await db.put("images", bm, it.id + "_alt_mask");
  ["alt_cut", "alt_thumb"].forEach((s) => dropURL(it.id + "_" + s));
  it.alt = { kind: alt.kind };
}
var tryKey = (it) => !it ? null : it.mainKind === "worn" || it.alt?.kind !== "worn" ? it.id + "_cut" : it.id + "_alt_cut";
async function lookIdeasHTML(o) {
  const M = byId(), bp = o.base.map((id) => M.get(id)).filter(Boolean);
  if (bp.length !== o.base.length) return "";
  const festBase = bp.some(festOnly) || (o.occasions || []).some(festOcc);
  const occs = festBase ? S.meta.occasions.filter(festOcc).slice(0, 3) : [...new Set([...o.occasions || [], todayCtx().occ, "Evening out", "Daytime out"].filter((x) => x && x !== ANY && S.meta.occasions.includes(x) && !festOcc(x)))].slice(0, 3);
  const temps = [.../* @__PURE__ */ new Set([...o.weather?.length ? o.weather : [1, 3]])].slice(0, 3);
  const known = new Set(looksOf(o).map(extrasSig)), seen = /* @__PURE__ */ new Set(), ideas = [], gaps = { shoes: [], layer: [] };
  for (const occ of occs) for (const t of temps) {
    const ctx = { ...ctxFor({ occ, t, rain: false, seasonNow: ANY }), force: {} }, pool = eligible(Litems(), occ, t, false, ANY);
    const d = dressBase(bp, pool, ctx);
    if (!d) continue;
    const lay = d.layer || d.optLayer, chosen = { layer: lay?.id || null, shoes: d.shoes?.id || null, bag: d.bag?.id || null, acc: d.acc.map((p) => p.id), hair: d.hair?.id || null };
    if (!d.shoes) gaps.shoes.push(occ);
    if (t >= 3 && !lay) gaps.layer.push(occ);
    const sg = extrasSig({ chosen });
    if (!sg || known.has(sg) || seen.has(sg)) continue;
    seen.add(sg);
    const pcs = [...bp, lay, d.shoes, d.bag, ...d.acc].filter(Boolean), sc = scoreOutfit(pcs, ctx);
    const L = learnedFor(pcs), rank2 = sc.score + (L ? 0.4 * (L.score - 50) : 0) + itemPref(pcs);
    const wx = WEATHER[t]?.[1].toLowerCase();
    ideas.push({ chosen, occ, t, score: sc.score, rank: rank2, notes: d.notes || [], reasons: sc.reasons, label: `${occ}${wx ? ", " + wx : ""}`, added: [lay, d.shoes, d.bag, ...d.acc, d.hair].filter(Boolean) });
  }
  ideas.sort((a, b) => b.rank - a.rank);
  ideas.length = Math.min(ideas.length, 4);
  if (S.od) S.od.ideas = ideas;
  const neutrals = (S.meta.palette?.cards || []).filter((c) => c.role === "neutral").flatMap((c) => c.swatches);
  const bestNeutral = (cat) => {
    let best = null;
    for (const h of neutrals) {
      const sc = harmony([...bp, { id: "_", category: cat, colours: [{ hex: h, share: 1 }] }]).score;
      if (!best || sc > best.sc) best = { h, sc };
    }
    return best ? colourName(hexToLab(best.h)) : "neutral";
  };
  const hint = gaps.shoes.length ? `None of your shoes fit this outfit for ${[...new Set(gaps.shoes)].join(" or ")}. A pair in ${bestNeutral("shoes")} would go with it.` : gaps.layer.length ? `Nothing in your closet layers over this outfit for cool days. A cardigan or jacket in ${bestNeutral("cardigan")} would.` : "";
  const hintHTML = hint ? `<p class="small hintline">\u{1F4A1} ${esc(hint)}</p>` : "";
  if (!ideas.length) return `<div class="tagrow"><label>Ideas for a styled look</label><p class="small">No new ideas right now. Add shoes, layers or jewellery to your closet, or tag them for this outfit's occasions.</p>${hintHTML}</div>`;
  const cards = await Promise.all(ideas.map(async (x, i) => `<div class="card idea"><div class="row"><span class="grow small"><b>${esc(x.label)}</b></span><b class="${klass(x.score)}">${x.score}</b></div>
    ${await lookPic(o, x.added.map((p) => p.id))}
    <p class="small">+ ${esc(x.added.map((p) => p.name ? p.name.toLowerCase() : `${p.colours?.[0]?.hex ? colourName(hexToLab(p.colours[0].hex)) + " " : ""}${(p.kind || CATNAME[p.realCat || p.category] || p.category).toLowerCase()}`).join(", "))}</p>
    ${x.notes.length ? `<p class="small">${esc(x.notes[0])}</p>` : ""}
    <div class="ideabtns"><button class="btn sm pri" data-idea="${i}" data-act="save">Save as look</button><button class="btn sm" data-idea="${i}" data-act="try">Try extras</button></div></div>`));
  return `<div class="tagrow"><label>Ideas for a styled look <span class="small">\xB7 picked for its occasions and weather, using your palette, colour pairings and what you rate highly</span></label><div class="ideagrid">${cards.join("")}</div>${hintHTML}</div>`;
}
function guideHTML() {
  if (S.meta.guideDone) return "";
  const pal = (S.meta.palette?.cards || []).some((c) => c.swatches?.length), n = S.items.length, outfits = S.outfits.length > 0;
  if (pal && n >= 5 && outfits) return "";
  const step = (ok, k, t, d) => `<button class="gstep ${ok ? "done" : ""}" data-gstep="${k}"><span class="gnum">${ok ? "\u2713" : ""}</span><span class="grow"><b>${t}</b><span class="small">${d}</span></span><span class="ctxchg">\u203A</span></button>`;
  return `<div class="card guide"><div class="row"><b class="grow">Getting started</b><button class="btn sm ghost" id="guideX" aria-label="Hide getting started">Hide</button></div>
    ${step(pal, "pal", "Add your colour palette", "Upload your palette picture or PDF under Colour & me")}
    ${step(n >= 5, "add", `Add 5 pieces${n && n < 5 ? ` (${n} so far)` : ""}`, "Tops, bottoms, a dress, shoes: a photo each is enough")}
    ${step(outfits, "out", "See your outfits", "Today suggests outfits; save the ones you like")}</div>`;
}
var washSince = (i) => i.since || (i.lastWorn ? (/* @__PURE__ */ new Date(i.lastWorn + "T20:00")).getTime() : null);
var washDays = () => S.meta.washDays || 7;
var washOld = () => washDays() < 0 ? [] : S.items.filter((i) => i.status === "laundry" && washSince(i) && Date.now() - washSince(i) >= washDays() * 864e5);
var itemName = (i) => i.name || CATNAME[i.realCat || i.category] || i.category;
async function washSheet() {
  const old = washOld(), sel = new Set(old.map((i) => i.id));
  const rows = await Promise.all(old.map(async (i) => `<button class="tcrow on" data-wp="${esc(i.id)}"><img src="${await imgURL(i.id + "_thumb")}" alt=""><span class="grow"><b>${esc(itemName(i))}</b><span class="small">In the wash ${Math.floor((Date.now() - washSince(i)) / 864e5)} days</span></span><span class="tick">\u2713</span></button>`));
  sheet(`<h2>${old.length ? "Which ones are clean?" : "Laundry reminder"}</h2><p class="small">${old.length ? "Ticked pieces go back in the closet. Untick any still waiting." : "How long a piece can sit in the wash before the app asks whether it's clean."}</p>
    <div class="tagrow"><label>Ask me after</label><div class="chips">${[3, 5, 7, 10, 14].map((d) => `<button class="chip ${washDays() === d ? "on" : ""}" data-wd="${d}">${d} days</button>`).join("")}<button class="chip ${S.meta.washDays === -1 ? "on" : ""}" data-wd="-1">Never</button></div></div><div class="tclist">${rows.join("")}</div>
    <div class="row" style="margin-top:12px"><span class="grow"></span>${old.length ? '<button class="btn" id="wpX">Not yet</button><button class="btn pri" id="wpOk">Back in the closet</button>' : '<button class="btn pri" id="wpX">Done</button>'}</div>`, (el, close) => {
    el.querySelectorAll("[data-wp]").forEach((b) => b.onclick = () => {
      const id = b.dataset.wp;
      sel.has(id) ? sel.delete(id) : sel.add(id);
      b.classList.toggle("on", sel.has(id));
    });
    el.querySelectorAll("[data-wd]").forEach((b) => b.onclick = async () => {
      S.meta.washDays = +b.dataset.wd;
      await saveMeta("washDays");
      el.querySelectorAll("[data-wd]").forEach((x) => x.classList.toggle("on", x === b));
    });
    el.querySelector("#wpX").onclick = async () => {
      for (const i of old) {
        i.since = Date.now();
        await db.put("items", i);
      }
      close();
      render();
    };
    el.querySelector("#wpOk") && (el.querySelector("#wpOk").onclick = async () => {
      for (const i of old) {
        if (sel.has(i.id)) {
          i.status = null;
          i.since = null;
        } else i.since = Date.now();
        await db.put("items", i);
      }
      close();
      toast(`${sel.size} back in the closet`);
      render();
    });
  });
}
async function renderCloset() {
  $("#title").textContent = "Closet";
  S.ctab ||= "pieces";
  const chead = `<div class="chips" style="margin-bottom:8px">${[["pieces", "Pieces"], ["gaps", "What's missing"]].map(([k, n]) => `<button class="chip ${S.ctab === k ? "on" : ""}" data-ct="${k}">${n}</button>`).join("")}</div>`;
  if (S.ctab === "gaps") return renderGaps(chead);
  const prof = profile(), con = contrast();
  const stored = S.items.filter((i) => i.status === "stored");
  const items = S.items.filter((i) => (S.showHidden || !i.hidden) && (S.showStored || i.status !== "stored"));
  const counts = {};
  items.forEach((i) => counts[i.category] = (counts[i.category] || 0) + 1);
  S.group ||= "type";
  const fs = S.fSeason, fo = S.fOcc;
  let list = (S.filter === "all" ? items : S.filter === "__layer" ? items.filter((i) => isOverLayer(i)) : items.filter((i) => i.category === S.filter)).filter((i) => !fs || (fs === "-" ? !i.seasons?.length : i.seasons?.includes(fs))).filter((i) => !fo || (fo === "-" ? !i.occasions?.length : i.occasions?.includes(fo)));
  const sc = new Map(list.map((i) => [i.id, roleOf(i.category) === "hair" ? null : scoreItem(LI(i), prof, con)]));
  if (S.sort === "fit") list = [...list].sort((a, b) => (sc.get(b.id)?.score ?? -1) - (sc.get(a.id)?.score ?? -1));
  if (S.sort === "mine") list = [...list].sort((a, b) => (favI(b) ? 10 : 0) + (b.rating || 0) - ((favI(a) ? 10 : 0) + (a.rating || 0)));
  if (S.sort === "cpw") list = [...list].sort((a, b) => (b.price ? b.price / Math.max(1, b.wornCount || 0) : -1) - (a.price ? a.price / Math.max(1, a.wornCount || 0) : -1));
  if (S.sort === "worn") list = [...list].sort((a, b) => (a.wornCount || 0) - (b.wornCount || 0) || (a.lastWorn || "").localeCompare(b.lastWorn || ""));
  const favFirst = (a, b) => (favI(b) ? 1 : 0) - (favI(a) ? 1 : 0) || (b.rating || 0) - (a.rating || 0) || (b.created || 0) - (a.created || 0);
  if (S.sort === "recent") list = [...list].sort((a, b) => (b.created || 0) - (a.created || 0));
  if (S.sort === "vers") {
    const gw = goesWithAll();
    list = [...list].sort((a, b) => (gw.get(b.id)?.n ?? -1) - (gw.get(a.id)?.n ?? -1));
  }
  if (S.sort === "colour") list = [...list].sort((a, b) => hexToLab(a.colours?.[0]?.hex || "#888")[0] - hexToLab(b.colours?.[0]?.hex || "#888")[0]);
  const tile = (i) => {
    const s = sc.get(i.id);
    return `<button class="tile ${i.hidden ? "hid" : ""}" data-id="${esc(i.id)}" aria-label="${esc(CATNAME[i.category] || "Item")}"><img data-img="${esc(i.id)}_thumb" alt="">
    <span class="dots">${(i.colours || []).map((c) => `<i class="dot" style="background:${esc(c.hex)}"></i>`).join("")}</span>
    ${s ? `<span class="badge ${klass(s.score)}">${s.score}</span>` : ""}${i.name ? `<span class="iname">${esc(i.name)}</span>` : ""}${favI(i) ? '<span class="heart">\u2665</span>' : ""}${i.rating ? `<span class="istars">${i.rating}/10</span>` : ""}${i.status ? `<span class="stag">${STATUS_SHORT[i.status]}</span>` : ""}</button>`;
  };
  let body;
  if (!S.items.length) body = `<div class="empty"><p>Your closet is empty.</p><p class="small">Tap + to add your first item. Set up your palette under "Colour &amp; me" to see palette scores.</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn pri" id="firstAdd">Add an item</button><button class="btn" id="goPal">Set up palette</button></div></div>`;
  else if (S.group === "season") body = [...SEASONS.map((x) => [x, list.filter((i) => i.seasons?.includes(x))]), ["No season set", list.filter((i) => !i.seasons?.length)]].filter(([, l]) => l.length).map(([n, l]) => `<div class="secthead"><h2>${n}</h2><span class="small">${l.length}</span></div><div class="grid">${l.map(tile).join("")}</div>`).join("") || '<p class="empty">Nothing matches.</p>';
  else if (S.group === "occ") body = [...S.meta.occasions.map((x) => [x, list.filter((i) => i.occasions?.includes(x))]), ["No occasion set", list.filter((i) => !i.occasions?.length)]].filter(([, l]) => l.length).map(([n, l]) => `<div class="secthead"><h2>${esc(n)}</h2><span class="small">${l.length}</span></div><div class="grid">${l.map(tile).join("")}</div>`).join("") || '<p class="empty">Nothing matches.</p>';
  else if (S.filter === "all" && S.sort === "new") body = CATS.filter(([k]) => counts[k]).map(([k, n]) => `<div class="secthead"><h2>${n}</h2><span class="small">${counts[k]}</span></div><div class="grid">${list.filter((i) => i.category === k).sort(favFirst).map(tile).join("")}</div>`).join("") + (list.some((i) => !CATNAME[i.category]) ? `<h2>Other</h2><div class="grid">${list.filter((i) => !CATNAME[i.category]).map(tile).join("")}</div>` : "");
  else body = list.length ? `<div class="grid" style="margin-top:12px">${list.map(tile).join("")}</div>` : `<p class="empty">Nothing here yet.</p>`;
  const away = S.items.filter((i) => i.status && i.status !== "stored"), wash = away.filter((i) => i.status === "laundry");
  view.innerHTML = `${chead}${backupNudge()}
    ${(() => {
    if (!away.length) return "";
    const old = washOld();
    const parts = ["laundry", "cleaner", "repair"].map((k) => [k, away.filter((i) => i.status === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${STATUS.find((x) => x[0] === k)[1].toLowerCase()}`).join(" \xB7 ");
    return `<div class="card nudge"><div class="grow"><b>${away.length} away</b><p class="small">${parts}. Not suggested until they're back.${old.length ? ` <b>${old.length === 1 ? esc(itemName(old[0])) + " has" : old.length + " have"} been in the wash ${washDays()}+ days. Clean yet?</b>` : ""}</p></div>${wash.length ? `<div style="display:grid;gap:6px">${old.length ? '<button class="btn sm pri" id="washPick">Check</button>' : ""}<button class="btn sm" id="allBack">Wash is done</button><button class="btn sm ghost" id="washSet">Reminder</button></div>` : ""}</div>`;
  })()}
    ${guideHTML()}
    ${(() => {
    const n = S.items.length >= 3 ? tagQueue().length : 0;
    return n ? `<button class="card nudge tcnudge" id="tcOpen"><div class="grow" style="text-align:left"><b>Tag check</b><p class="small">${n} piece${n === 1 ? "" : "s"} could use a tag or two for better suggestions.</p></div><span aria-hidden="true">\u203A</span></button>` : "";
  })()}
    ${stored.length ? `<div class="card nudge"><div class="grow"><b>${stored.length} stored for the season</b><p class="small">Hidden from the closet and suggestions.</p></div><button class="btn sm" id="showStored">${S.showStored ? "Hide them" : "Show"}</button><button class="btn sm" id="bringBack">Bring back\u2026</button></div>` : ""}
    <div class="chips scroll"><button class="chip ${S.filter === "all" ? "on" : ""}" data-f="all">All ${items.length}</button>${CATS.filter(([k]) => counts[k]).map(([k, n]) => `<button class="chip ${S.filter === k ? "on" : ""}" data-f="${k}">${n} ${counts[k]}</button>`).join("")}${items.some((i) => isOverLayer(i) && !["cardigan", "jacket", "coat"].includes(roleOf(i.category))) ? `<button class="chip ${S.filter === "__layer" ? "on" : ""}" data-f="__layer">Tagged to go over ${items.filter((i) => isOverLayer(i)).length}</button>` : ""}</div>
    <details class="cf" ${S.cfOpen ? "open" : ""}><summary>Sort &amp; filter \u25BE <span class="small">\xB7 ${esc([{ new: "By type, favourites first", recent: "Newest added", mine: "Favourites & rating", fit: "Palette fit", colour: "Light to dark", worn: "Least worn", cpw: "Cost per wear", vers: "Goes with most" }[S.sort || "new"], S.group !== "type" ? "by " + (S.group === "occ" ? "occasion" : "season") : "", fs ? fs === "-" ? "no season" : fs : "", fo ? fo === "-" ? "no occasion" : fo : "", S.showHidden ? "incl. hidden" : ""].filter(Boolean).join(" \xB7 "))}</span></summary>
    <div class="row" style="margin-top:4px"><span class="small">Sort</span>${[["new", "By type"], ["recent", "Newest added"], ["mine", "Favourites & rating"], ["fit", "Palette fit"], ["vers", "Goes with most"], ["colour", "Light to dark"], ["worn", "Least worn"], ["cpw", "Cost per wear"]].map(([k, n]) => `<button class="chip ${S.sort === k ? "on" : ""}" data-s="${k}">${n}</button>`).join("")}
    <button class="chip ${S.showHidden ? "on" : ""}" id="hid">Show "don't suggest"</button><button class="chip" id="storeSeason">Store a season\u2026</button></div>
    <div class="row" style="margin-top:8px"><span class="small">Group by</span>${[["type", "Type"], ["season", "Season"], ["occ", "Occasion"]].map(([k, n]) => `<button class="chip ${S.group === k ? "on" : ""}" data-gb="${k}">${n}</button>`).join("")}</div>
    <div class="chips scroll" style="margin-top:8px"><span class="small" style="align-self:center;flex:none">Season</span>${[["", "Any"], ...SEASONS.map((x) => [x, x]), ["-", "Not set"]].map(([k, n]) => `<button class="chip ${(fs || "") === k ? "on" : ""}" data-fs="${k}">${n}</button>`).join("")}</div>
    <div class="chips scroll" style="margin-top:6px"><span class="small" style="align-self:center;flex:none">Occasion</span>${[["", "Any"], ...S.meta.occasions.map((x) => [x, x]), ["-", "Not set"]].map(([k, n]) => `<button class="chip ${(fo || "") === k ? "on" : ""}" data-fo="${esc(k)}">${esc(n)}</button>`).join("")}</div>
    </details>
    ${fs || fo ? `<p class="small" style="margin-top:6px">${list.length} item${list.length === 1 ? "" : "s"} match. Items only show under a season or occasion once tagged with it.</p>` : ""}
    ${!prof && S.items.length ? `<p class="small" style="margin-top:10px">Add your palette under "Colour &amp; me" to see scores.</p>` : ""}
    ${body}`;
  view.querySelectorAll("[data-ct]").forEach((b) => b.onclick = () => {
    S.ctab = b.dataset.ct;
    render();
  });
  $("#nudgeBk") && ($("#nudgeBk").onclick = saveBackup);
  $("#guideX") && ($("#guideX").onclick = () => {
    S.meta.guideDone = true;
    saveMeta("guideDone");
    render();
  });
  $("#tcOpen") && ($("#tcOpen").onclick = () => go("tagcheck"));
  view.querySelectorAll("[data-gstep]").forEach((b) => b.onclick = () => {
    const s = b.dataset.gstep;
    if (s === "pal") {
      S.tab = "me";
      S.stack = [];
      render();
    } else if (s === "add") startAdd();
    else {
      S.tab = "outfits";
      S.otab = "today";
      S.stack = [];
      render();
    }
  });
  $("#showStored") && ($("#showStored").onclick = () => {
    S.showStored = !S.showStored;
    render();
  });
  $("#bringBack") && ($("#bringBack").onclick = () => bringBackSheet());
  $("#storeSeason") && ($("#storeSeason").onclick = () => storeSheet());
  $("#washPick") && ($("#washPick").onclick = () => washSheet());
  $("#washSet") && ($("#washSet").onclick = () => washSheet());
  $("#allBack") && ($("#allBack").onclick = async () => {
    for (const it of wash) {
      it.status = null;
      await db.put("items", it);
    }
    toast("Back in the closet");
    render();
  });
  view.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => {
    S.filter = b.dataset.f;
    render();
  });
  view.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => {
    S.sort = b.dataset.s;
    render();
  });
  view.querySelector("details.cf").ontoggle = (e) => {
    S.cfOpen = e.target.open;
  };
  view.querySelectorAll("[data-gb]").forEach((b) => b.onclick = () => {
    S.group = b.dataset.gb;
    render();
  });
  view.querySelectorAll("[data-fs]").forEach((b) => b.onclick = () => {
    S.fSeason = b.dataset.fs || null;
    render();
  });
  view.querySelectorAll("[data-fo]").forEach((b) => b.onclick = () => {
    S.fOcc = b.dataset.fo || null;
    render();
  });
  $("#hid") && ($("#hid").onclick = () => {
    S.showHidden = !S.showHidden;
    render();
  });
  $("#firstAdd") && ($("#firstAdd").onclick = startAdd);
  $("#goPal") && ($("#goPal").onclick = () => setTab("me"));
  view.querySelectorAll(".tile").forEach((t) => t.onclick = () => openItem(t.dataset.id));
  for (const im of view.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
}
var SLOTS = [["layer", "Layer / cardigan / jacket", ["cardigan", "jacket", "coat"]], ["shoes", "Shoes", ["shoes"]], ["bag", "Bag", ["bag"]], ["acc", "Jewellery & accessories", ["accessory"]], ["hair", "Hairstyle", ["hair"]]];
var BASE_CATS = ["top", "sweater", "pants", "skirt", "dress"];
var inBase = (it) => !!it && (BASE_CATS.includes(it.category) || dualTop(it));
var todayStr = () => {
  const d = /* @__PURE__ */ new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
var daysSince = (ds) => Math.round((new Date(todayStr()) - new Date(ds)) / 864e5);
function wornMaps() {
  const items = /* @__PURE__ */ new Map(), outfits = /* @__PURE__ */ new Map(), count = /* @__PURE__ */ new Map();
  for (const w of S.wears) {
    const d = daysSince(w.date);
    for (const id of w.items) {
      if (!items.has(id) || d < items.get(id)) items.set(id, d);
      count.set(id, (count.get(id) || 0) + 1);
    }
    if (w.outfitId && (!outfits.has(w.outfitId) || d < outfits.get(w.outfitId))) outfits.set(w.outfitId, d);
  }
  return { items, outfits, count };
}
var seasonByDate = () => ["Winter", "Winter", "Spring", "Spring", "Spring", "Summer", "Summer", "Summer", "Fall", "Fall", "Fall", "Winter"][(/* @__PURE__ */ new Date()).getMonth()];
function todayCtx() {
  const c = S.meta.today || {};
  const now = /* @__PURE__ */ new Date(), wd = now.getDay(), h = now.getHours();
  const has2 = (o) => S.meta.occasions.includes(o);
  const guessOcc = wd >= 1 && wd <= 5 && h < 16 && has2("Work") ? "Work" : has2("Regular casual") ? "Regular casual" : S.meta.occasions[0];
  const sameDay = c.date === todayStr();
  const occ = sameDay && c.occ ? c.occ : guessOcc, occs = sameDay && c.occs?.length > 1 ? c.occs.filter((x) => S.meta.occasions.includes(x)) : [occ];
  return { date: todayStr(), occ: occs[0] || occ, occs: occs.length ? occs : [occ], guessed: !(sameDay && c.occ), t: c.ts?.length > 1 ? c.ts[0] : c.t ?? [3, 3, 3, 3, 2, 1, 1, 1, 2, 3, 3, 3][now.getMonth()], ts: c.ts?.length > 1 ? c.ts : null, rain: c.rain ?? false, snow: c.snow ?? false, season: c.seasons?.length > 1 ? c.seasons[0] : c.season || null, seasons: c.seasons?.length > 1 ? c.seasons : null, seasonNow: c.seasons?.length > 1 ? c.seasons[0] : c.season || seasonByDate() };
}
var ctxFor = (c) => ({ occ: c.occ, t: c.t, rain: c.rain, snow: !!c.snow, seasonNow: c.seasonNow || seasonByDate(), prof: profile(), contrast: contrast(), season: S.meta.season || "", ownPairs: S.meta.pairs || [], worn: wornMaps().items, body: S.meta.body || null, rules: S.meta.styleRules || {} });
var byId = () => new Map(S.items.map((i) => [i.id, LI(i)]));
var outfitPieces = (o, M = byId()) => [...o.base, o.chosen?.layer, o.chosen?.shoes, o.chosen?.bag, o.chosen?.hair, ...o.chosen?.acc || []].filter(Boolean).map((id) => M.get(id)).filter(Boolean);
var itemPref = (pieces) => {
  const ps = pieces.filter(Boolean);
  if (!ps.length) return 0;
  return ps.reduce((s, p) => s + (p.rating ? (p.rating / 2 - 3) * 3 : 0) + (favI(p) ? 4 : 0), 0) / Math.sqrt(ps.length);
};
function examples() {
  const M = byId(), ex = [];
  for (const o of S.outfits) {
    const pcs = outfitPieces(o, M);
    if (o.rating) ex.push({ rating: o.rating / 2, feats: features(pcs, null, o.hair) });
  }
  for (const it of S.items) if (it.rating) ex.push({ rating: it.rating / 2, feats: features([LI(it)], null) });
  for (const w of S.wears || []) if (wearRate(w)) {
    const pcs = w.items.map((id) => M.get(id)).filter(Boolean);
    if (pcs.length) ex.push({ rating: wearRate(w) / 2, feats: features(pcs, null) });
  }
  return ex;
}
var model = () => S.model ||= train(examples());
function hairTip(o, pieces) {
  const m = model();
  if (m.n < MIN_EXAMPLES) return "";
  const nk = o?.photos?.find((p) => p.analysis?.neckline)?.analysis.neckline || { High: "high", Medium: "medium", Low: "low" }[pieces.find((p) => p.depth)?.depth];
  const pick2 = (pre) => [...m.eff].filter(([f2, x]) => f2.startsWith(pre) && x.n >= 2 && x.raw > 0.3).sort((a, b) => b[1].raw - a[1].raw)[0];
  const best = nk && pick2(`hairneck|`) && [...m.eff].filter(([f2, x]) => f2.startsWith("hairneck|") && f2.endsWith("|" + nk) && x.n >= 2 && x.raw > 0.3).sort((a, b) => b[1].raw - a[1].raw)[0] || pick2("hair|");
  if (!best) return "";
  const [, h, n] = best[0].split("|");
  return `Hair: you rate ${h.toLowerCase()} highest${n ? ` with ${n} necklines` : ""} (+${Math.round(best[1].raw * 20) / 10} out of 10, ${best[1].n} ratings)`;
}
function learnedFor(pieces, analysisObj) {
  return predict(model(), features(pieces, analysisObj));
}
var likely10 = (L, m) => Math.max(1, Math.min(10, Math.round(m.mean * 2 + (L.score - 50) / 9)));
var learnedHTML = (L, m = model()) => L && L.used ? `<span class="likely">Likely rating <b>${likely10(L, m)}/10</b> \xB7 a guess from ${m.n} of your ratings</span>` : "";
async function autoLearnShape() {
  const B = S.meta.body ||= {};
  if (B.learnOff) return;
  const before = JSON.stringify(B);
  fillFromPhotos(B, true);
  if (JSON.stringify(B) !== before) await saveMeta("body");
}
function ratingLessons() {
  const M = byId(), val = (o) => o.rating || feltOf(o)?.avg, rated = S.outfits.filter((o) => !o.hidden && val(o));
  if (rated.length < 6) return null;
  const avg = rated.reduce((s, o) => s + val(o), 0) / rated.length, by = /* @__PURE__ */ new Map();
  for (const o of rated) {
    const ps = outfitPieces(o, M), f2 = /* @__PURE__ */ new Set();
    for (const p of ps) {
      if (["top", "sweater", "dress"].includes(p.category) && p.neckline) f2.add("n:" + p.neckline);
      for (const x of p.fit || []) if (FITGROUP.includes(x) && !["shoes", "accessory", "bag"].includes(p.category)) f2.add("f:" + x);
    }
    for (const k of f2) {
      const e = by.get(k) || { n: 0, s: 0 };
      e.n++;
      e.s += val(o);
      by.set(k, e);
    }
  }
  const out = [...by].filter(([, e]) => e.n >= 3).map(([k, e]) => ({ k, kind: k[0], v: k.slice(2), d: e.s / e.n - avg, n: e.n }));
  return { avg, up: out.filter((x) => x.d >= 1).sort((a, b) => b.d - a.d), down: out.filter((x) => x.d <= -1).sort((a, b) => a.d - b.d), n: rated.length };
}
async function analysePhoto(p) {
  const b = await db.get("images", p.key);
  if (!b) return;
  const img = await loadImage(b, 1200);
  const pose = await detectPose(img);
  p.analysis = analyse(img, pose, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair, prof: profile(), contrast: contrast() });
  S.model = null;
}
var baseCover = (o) => coverOf(o) || looksOf(o).map(coverOf).find(Boolean) || null;
var coverOf = (o) => o?.coverKey || o?.photos?.[o.cover || 0]?.key || o?.photos?.[0]?.key || null;
async function collage(ids, photoKey) {
  const order = ["coat", "jacket", "cardigan", "sweater", "top", "dress", "pants", "skirt", "shoes", "bag", "accessory"];
  const M = byId(), ps = ids.map((id) => M.get(id)).filter(Boolean).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  const photo = photoKey ? await imgURL(photoKey) : "";
  if (photo) return `<div class="collage"><img class="cover" src="${photo}" alt="Photo of you in this outfit"></div>`;
  const MAIN = /* @__PURE__ */ new Set(["sweater", "top", "dress", "pants", "skirt"]);
  const tops = ps.filter((p) => ["top", "sweater"].includes(p.category));
  const isMain = (p) => MAIN.has(p.category) && !(isOverLayer(p) && tops.length > 1) || dualTop(p) && !tops.length;
  const mains = ps.filter(isMain), extras = ps.filter((p) => !isMain(p));
  const keyFor = (p) => {
    const dual = dualTop(p) || TOPS.has(p.category) && isOverLayer(p);
    if (!dual || !p.alt) return p.id + "_thumb";
    const role = isMain(p) ? "top" : "layer", v = (p.rolePhoto || {})[role] || (role === "top" ? "main" : "alt");
    return p.id + (v === "alt" ? "_alt_thumb" : "_thumb");
  };
  const th = await Promise.all(ps.map((p) => imgURL(keyFor(p))));
  const img = (p, style = "") => `<img src="${th[ps.indexOf(p)]}" alt="${esc(CATNAME[p.realCat || p.category])}"${style ? ` style="${style}"` : ""}>`;
  if (!extras.length && mains.length >= 2 && mains.length <= 3) return `<div class="collage cg"><div class="pcs st"><div class="stm">${mains.map((p) => img(p)).join("")}</div></div></div>`;
  if (!extras.length || !mains.length || mains.length > 3) {
    const n = ps.length, cols2 = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4, rows = Math.max(1, Math.ceil(n / cols2));
    return `<div class="collage cg"><div class="pcs g" style="grid-template-columns:repeat(${cols2},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr))">${ps.map((p, i) => img(p, n === 3 && i === 0 ? "grid-row:span 2" : "")).join("")}</div></div>`;
  }
  const ec = extras.length > 4 ? 2 : 1, cols = Array.from({ length: ec }, (_, c) => extras.filter((_2, i) => i % ec === c));
  return `<div class="collage cg"><div class="pcs st"><div class="stm">${mains.map((p) => img(p)).join("")}</div>${cols.map((col) => `<div class="ste">${col.map((p) => img(p)).join("")}</div>`).join("")}</div></div>`;
}
var partsHTML = (r) => `<div class="parts">${[["Harmony", r.parts.harmony], ["Palette", r.parts.palette], ["Contrast", r.parts.contrast], ["Styling", r.parts.style]].filter(([, v]) => v != null).map(([n, v]) => `<span><b class="${klass(v)}">${v}</b> ${n}</span>`).join("")}</div>`;
async function renderOutfits(all = false) {
  $("#title").textContent = "Outfits";
  S.otab ||= "today";
  if (all) S.otab = "today";
  $("#headx").innerHTML = `<button class="btn sm" id="newOutfit">+ Outfit</button>`;
  $("#newOutfit").onclick = newOutfitSheet;
  const tabs = `<div class="chips" style="margin-bottom:6px">${[["today", "Today"], ["plan", "Week"], ["saved", `Saved ${S.outfits.length}`], ["worn", "Worn"], ["trip", "Trip"]].map(([k, n]) => `<button class="chip ${S.otab === k ? "on" : ""}" data-ot="${k}">${n}</button>`).join("")}</div>`;
  const bindTabs = () => view.querySelectorAll("[data-ot]").forEach((b) => b.onclick = () => {
    S.otab = b.dataset.ot;
    render();
  });
  if (S.otab === "saved") return renderSaved(tabs);
  if (S.otab === "plan") {
    await renderPlan(tabs);
    return bindTabs();
  }
  if (S.otab === "trip") {
    await renderTrip(tabs);
    return bindTabs();
  }
  if (S.otab === "worn") {
    await renderWorn(tabs);
    return bindTabs();
  }
  const c = todayCtx(), ctx = ctxFor(c);
  const W = wornMaps(), M = byId();
  const skipToday = S.meta.skipToday?.date === todayStr() ? new Set(S.meta.skipToday.ids) : /* @__PURE__ */ new Set();
  const occList = c.occ === ANY ? [ANY] : c.occs, tList = c.t < 0 ? [c.t] : c.ts || [c.t], snList = c.seasonNow === ANY ? [ANY] : c.seasons || [c.seasonNow];
  const ctxs = occList.flatMap((occ) => tList.flatMap((t) => snList.map((sn) => occ === ctx.occ && t === ctx.t && sn === ctx.seasonNow ? ctx : { ...ctx, occ, t, seasonNow: sn })));
  const mergeBest = (lists, key2) => {
    const m = /* @__PURE__ */ new Map();
    for (const l of lists) for (const x of l) {
      const k = key2(x), p = m.get(k);
      const xs = [.../* @__PURE__ */ new Set([...p?.occs || (p ? [p.occ] : []), x.occ])];
      if (!p || (x.order ?? x.rank) > (p.order ?? p.rank)) {
        x.occs = xs;
        m.set(k, x);
      } else p.occs = xs;
    }
    return [...m.values()];
  };
  const rankFor = (cx) => rankSaved(S.outfits.filter((o) => !skipToday.has(o.id) && (!S.around || outfitPieces(o, M).some((p) => p.id === S.around) || Object.values(o.slots || {}).flat().includes(S.around))), M, cx, W.outfits).map((x) => {
    const L = learnedFor(outfitPieces(x.o, M), x.o.photos?.find((p) => p.analysis)?.analysis);
    x.rank += (L ? 0.4 * (L.score - 50) : 0) + itemPref(outfitPieces(x.o, M)) + mixAdjust(x.o, W);
    x.order = blendOrder(x.score, x.rank);
    return x;
  }).sort((a, b) => b.order - a.order).map((x) => (x.occ = cx.occ, x));
  const perRank = ctxs.map(rankFor);
  const savedRanked = sinkSim(mergeBest(perRank, (x) => x.o.id).sort((a, b) => (b.order ?? b.rank) - (a.order ?? a.rank)), (x) => simGo(x.o));
  const seenKey = [occList.join("+"), tList.join("+") + snList.join("+"), ctx.t, ctx.rain, ctx.snow, ctx.seasonNow, S.around].join("|");
  if (S.seen?.key !== seenKey) S.seen = { key: seenKey, set: /* @__PURE__ */ new Set(), round: 0, savedOff: 0, ideasN: 6 };
  const savedAll = savedRanked.filter((x) => !x.o.parent), SN = all ? 999 : 3;
  if (S.seen.savedOff >= savedAll.length) S.seen.savedOff = 0;
  const saved = savedAll.slice(S.seen.savedOff, S.seen.savedOff + SN), savedMore = savedAll.length > SN;
  const looksAll = savedRanked.filter((x) => x.o.parent && extrasOf(x.o).length && S.outfits.some((b) => b.id === x.o.parent));
  S.seen.looksOff ||= 0;
  if (S.seen.looksOff >= looksAll.length) S.seen.looksOff = 0;
  const looks = looksAll.slice(S.seen.looksOff, S.seen.looksOff + SN), looksMore = looksAll.length > SN;
  const skip = /* @__PURE__ */ new Set([...S.outfits.map(outfitSig), ...S.meta.rejected || [], ...S.seen.set]);
  const around = S.around ? M.get(S.around) : null;
  if (S.around && !around) S.around = null;
  const best = all && (S.ideasBest || S.olistKind === "wear" && !!S.wear);
  const freshFor = (cx) => {
    const fr = newCombos(Litems(), { ...cx, must: around?.id, best }, skip, W.items, best ? 100 : 80);
    for (const f2 of fr) {
      f2.learned = learnedFor([...f2.base, f2.layer, f2.shoes].filter(Boolean).map((id) => M.get(id)));
      f2.rank = f2.score + (f2.learned ? 0.4 * (f2.learned.score - 50) : 0) + itemPref([...f2.base, f2.layer, f2.shoes].map((id) => M.get(id)));
      f2.favs = [...f2.base, f2.layer, f2.shoes].map((id) => M.get(id)).filter((p) => p?.fav).length;
    }
    fr.forEach((f2) => {
      f2.order = best ? f2.score : blendOrder(f2.score, f2.rank);
      f2.occ = cx.occ;
    });
    return fr;
  };
  const fresh = mergeBest(ctxs.map(freshFor), (f2) => outfitSig(f2)).sort((a, b) => b.order - a.order);
  fresh.length = Math.min(fresh.length, best ? 100 : 40);
  for (const sv of [...saved, ...looks]) {
    sv.learned = learnedFor(outfitPieces(sv.o, M), sv.o.photos?.find((p) => p.analysis)?.analysis);
  }
  S.seen.lookSet ||= /* @__PURE__ */ new Set();
  const looksFor = (cx, savedAllX) => {
    const newLooks2 = [];
    {
      const pool = eligible(Litems(), cx.occ, cx.t, cx.rain, cx.seasonNow), rej = /* @__PURE__ */ new Set([...S.meta.rejectedLooks || [], ...S.seen.lookSet]);
      const uses = /* @__PURE__ */ new Map(), CAP = 2, use = (p) => p && uses.set(p.id, (uses.get(p.id) || 0) + 1);
      const vary = (cur, opts, ok) => {
        if (best || !cur || (uses.get(cur.id) || 0) < CAP) return cur;
        for (const id of opts || []) {
          const p = M.get(id);
          if (p && p.id !== cur.id && (uses.get(id) || 0) < CAP && ok(p)) return p;
        }
        return cur;
      };
      for (const x of savedAllX) {
        const b = x.o, bp = b.base.map((id) => M.get(id)).filter(Boolean);
        if (bp.length !== b.base.length) continue;
        const d = dressBase(bp, pool, { ...cx, force: {} });
        if (!d) continue;
        const keep = (p) => !bp.some((q) => q.id === p.id);
        if (d.layer) d.layer = vary(d.layer, d.options.layer, keep);
        else if (d.optLayer) d.optLayer = vary(d.optLayer, d.options.layer, keep);
        d.shoes = vary(d.shoes, d.options.shoes, keep);
        d.bag = vary(d.bag, d.options.bag, keep);
        const lay = d.layer || d.optLayer, chosen = { layer: lay?.id || null, shoes: d.shoes?.id || null, bag: d.bag?.id || null, acc: d.acc.map((p) => p.id), hair: d.hair?.id || null };
        const sg = extrasSig({ chosen });
        if (!sg) continue;
        const known = /* @__PURE__ */ new Set([extrasSig(b), ...looksOf(b).map(extrasSig)]);
        const key2 = b.id + "|" + sg;
        if (known.has(sg) || rej.has(key2)) continue;
        const pcs = [...bp, lay, d.shoes, d.bag, ...d.acc].filter(Boolean), sc = scoreOutfit(pcs, cx);
        if (sc.dressOff && !b.occasions?.length) continue;
        const added = [lay, d.shoes, d.bag, ...d.acc].filter((p) => p && ![b.chosen?.layer, b.chosen?.shoes, b.chosen?.bag, ...b.chosen?.acc || []].includes(p.id));
        if (!added.length) continue;
        [lay, d.shoes, d.bag].forEach(use);
        newLooks2.push({ base: b, chosen, key: key2, ids: pcs.map((p) => p.id), added, notes: d.notes, ...sc, rank: x.rank, occ: cx.occ, order: blendOrder(sc.score, sc.score + (x.rank - x.score)) });
        if (newLooks2.length >= 60) break;
      }
    }
    return newLooks2;
  };
  const newLooks = mergeBest(ctxs.map((cx, i) => looksFor(cx, perRank[i].filter((x) => !x.o.parent))), (x) => x.key).sort((a, b) => b.order - a.order);
  newLooks.length = Math.min(newLooks.length, 40);
  S.fresh = fresh;
  const ideas = sinkSim([...fresh.map((r) => ({ kind: "fresh", r, order: best ? r.score : r.order ?? r.score })), ...newLooks.map((r) => ({ kind: "nl", r, order: best ? r.score : r.order ?? r.score }))].sort((a, b) => b.order - a.order), (x) => x.kind === "nl" ? simGo(x.r.base) : simGoBase(x.r.base));
  ideas.forEach((x) => {
    x.r.sim = x.sim;
  });
  let aroundCar = null;
  if (around && !all) {
    const rk = new Map(savedRanked.map((x) => [x.o.id, x.rank]));
    const inIt = S.outfits.filter((o) => (o.parent ? extrasOf(o).length : true) && outfitPieces(o, M).some((p) => p.id === around.id)).map((o) => ({ o, r: rk.get(o.id) ?? scoreOutfit(outfitPieces(o, M), ctx).score - 15 })).sort((a, b) => b.r - a.r);
    const cards = await Promise.all(inIt.map(async ({ o }) => {
      const sc = scoreOutfit(outfitPieces(o, M), ctx).score;
      const par = o.parent ? S.outfits.find((b) => b.id === o.parent) : null;
      return `<div class="lcard"><button class="lopen" data-lopen="${esc(o.id)}">${o.parent ? await lookPic(o) : `<div class="lpic">${await collage(outfitPieces(o, M).map((p) => p.id), baseCover(o))}</div>`}<span class="small"><b>${esc(outfitName(o))}</b>${par ? ` \xB7 look of ${esc(outfitName(par))}` : ""}${o.rating ? " \xB7 " + R10(o.rating) : ""} \xB7 <b class="${klass(sc)}">${sc}</b>${rk.has(o.id) ? "" : ' \xB7 <span class="small">not for today</span>'}</span></button><button class="btn sm pri" data-lwear="${esc(o.id)}">Wear</button></div>`;
    }));
    aroundCar = `<div class="row secthead"><h2 class="grow">Your outfits with it</h2><span class="small">${inIt.length}</span></div>${inIt.length ? `<div class="lcarw">${inIt.length > 2 ? '<button class="larr l" data-larr="-1" aria-label="Previous">\u2039</button><button class="larr r" data-larr="1" aria-label="More">\u203A</button>' : ""}<div class="lcar">${cards.join("")}</div></div>` : '<p class="small">Not in any saved outfit yet. New combinations with it are below.</p>'}`;
  }
  const LL = Litems(), enough = LL.some((i) => i.category === "dress") || LL.some((i) => ["top", "sweater"].includes(i.category)) && LL.some((i) => ["pants", "skirt"].includes(i.category));
  view.innerHTML = `${tabs}
    ${S.around ? "" : '<button class="btn pri wearbtn" id="wearQ">\u2728 What should I wear today?</button>'}
    ${S.around || all ? "" : await twinCardHTML()}
    <details class="ctxsum" ${S.ctxOpen ? "open" : ""}><summary><span class="ctxline"><b>${c.occ === ANY ? "Any occasion" : esc(c.occs.join(" + "))}</b> \xB7 ${c.t < 0 ? "any weather" : (c.ts || [c.t]).map((t) => WEATHER[t][1]).join(" + ")}${c.rain ? " \xB7 rain" : ""}${c.snow ? " \xB7 snow" : ""} \xB7 ${c.seasonNow === ANY ? "any season" : esc((c.seasons || [c.seasonNow]).join(" + "))}</span><span class="ctxchg">Change \u25BE</span></summary>
    <div class="tagrow"><label>Occasion${c.guessed ? ' <span class="pill">guessed</span>' : ""}</label><div class="chips scroll"><button class="chip ${c.occ === ANY ? "on" : ""}" data-occx="${ANY}">Any</button>${S.meta.occasions.map((o) => `<button class="chip ${c.occ !== ANY && c.occs.includes(o) ? "on" : ""}" data-occx="${esc(o)}">${esc(o)}</button>`).join("")}</div><p class="small" style="margin:4px 0 0">Pick more than one to see outfits for any of them.</p></div>
    <div class="tagrow"><label>Season ${c.season ? "" : '<span class="pill">from the date</span>'}</label><div class="chips"><button class="chip ${c.seasonNow === ANY ? "on" : ""}" data-sn="${ANY}">Any</button>${SEASONS.map((x) => `<button class="chip ${c.seasonNow !== ANY && (c.seasons || [c.seasonNow]).includes(x) ? "on" : ""}" data-sn="${x}">${x}</button>`).join("")}${c.season ? '<button class="chip ghostchip" data-sn="">Use the date</button>' : ""}</div></div>
    <div class="tagrow"><label>Weather <span class="small">\xB7 stays until you change it</span></label><div class="chips"><button class="chip ${c.t < 0 ? "on" : ""}" data-wx="-1">Any</button>${WEATHER.map(([, n, r], i) => `<button class="chip ${c.t >= 0 && (c.ts || [c.t]).includes(i) ? "on" : ""}" data-wx="${i}">${n} <span class="tag">${r}</span></button>`).join("")}<button class="chip ${c.rain ? "on" : ""}" id="rainx">Rain</button><button class="chip ${c.snow ? "on" : ""}" id="snowx">Snow</button></div></div>
    </details>
    ${around ? `<div class="card around"><img src="${await imgURL(around.id + "_thumb")}" alt=""><div class="grow"><b>Built around ${esc(around.name || CATNAME[around.realCat || around.category]?.toLowerCase() || "this piece")}</b><p class="small">Every suggestion below includes it.</p></div><button class="btn sm" id="clearAround">Clear</button></div>` : `<button class="btn sm" id="pickAround" style="margin:4px 0 6px">Build around a piece\u2026</button>`}
    ${!around ? favNudge() : ""}
    ${!enough ? `<p class="empty">Add a few tops and bottoms (or dresses) to your closet and suggestions will show here.</p>` : ""}
    ${S.meta.plan?.[todayStr()]?.ids ? `<h2>Planned for today</h2><div class="card" id="plannedToday"></div>` : ""}
    ${aroundCar !== null ? aroundCar : saved.length ? `<div class="row secthead"><h2 class="grow">Your outfits</h2>${savedMore ? `<span class="small">${S.seen.savedOff + 1}\u2013${S.seen.savedOff + saved.length} of ${savedAll.length}</span><button class="btn sm" id="moreSaved">\u21BB ${S.seen.savedOff + SN >= savedAll.length ? "Back to the top" : "Show others"}</button>` : ""}</div><div id="savedList"></div>${savedAll.length > SN ? `<button class="btn ghost seeall" data-all="saved">See all ${savedAll.length} outfits \u203A</button>` : ""}` : ""}
    ${aroundCar === null && looks.length ? `<div class="row secthead"><h2 class="grow">Styled looks</h2>${looksMore ? `<span class="small">${S.seen.looksOff + 1}\u2013${S.seen.looksOff + looks.length} of ${looksAll.length}</span><button class="btn sm" id="moreLooks">\u21BB ${S.seen.looksOff + SN >= looksAll.length ? "Back to the top" : "Show others"}</button>` : ""}</div><div id="looksList"></div>${looksAll.length > SN ? `<button class="btn ghost seeall" data-all="looks">See all ${looksAll.length} styled looks \u203A</button>` : ""}` : ""}
    ${enough ? `<div class="row secthead"><h2 class="grow">Ideas</h2>${ideas.length ? `<span class="small">${Math.min(S.seen.ideasN, ideas.length)} of ${ideas.length}</span>` : ""}</div><p class="small" style="margin:-4px 0 8px">New outfits from your closet, and your outfits with extras you haven't tried with them. Best first.</p>${ideas.length ? `<div id="ideasList"></div>${!all && S.seen.ideasN < ideas.length ? '<button class="btn seeall" id="moreIdeas">Show 6 more ideas</button>' : ""}<button class="btn ghost seeall" data-all="ideas">See all ${ideas.length} ideas \u203A</button>${S.meta.rejected?.length || S.meta.rejectedLooks?.length ? `<button class="btn ghost sm" id="passedBtn" style="margin-top:4px">Passed on (${(S.meta.rejected?.length || 0) + (S.meta.rejectedLooks?.length || 0)}) \u203A</button>` : ""}` : `<p class="small">Nothing new fits this occasion and weather yet. Try another weather setting, or tag more items for ${c.occ === ANY ? "it" : esc(c.occ)}.</p>`}` : ""}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Your outfits are main pieces you've saved, shown with their usual extras. Styled looks are the same main pieces with a specific layer, shoes and jewellery, with their own photos and rating. The big number is the score: colour harmony, palette, contrast and styling rules. Your rating is yours and shows on the card corner; a wear rating becomes the outfit's rating if it has none. \u2665 marks favourites, yours or added for you from high ratings and frequent wears. Ideas are new outfits from your closet, 6 at a time; See all ideas switches between a varied mix and best overall, and Passed on brings back anything you tapped Not for me on. Outfits and ideas you haven't rated show a "Likely rating": the app's guess on your 1\u201310 scale from your outfit and wear ratings. It starts after ${MIN_EXAMPLES} ratings, nudges the order, and disappears once you rate the outfit yourself.</p></details>`;
  let wearShown = null;
  if (all && S.olistKind === "wear" && S.wear) {
    const w = S.wear, pcsOf = (x) => x.kind === "saved" ? outfitPieces(x.r.o, M) : x.kind === "nl" ? x.r.ids.map((id) => M.get(id)).filter(Boolean) : [...x.r.base, x.r.layer, x.r.shoes, x.r.bag, ...x.r.acc || []].filter(Boolean).map((id) => M.get(id)).filter(Boolean);
    let list = [...w.kind !== "new" ? [...savedAll, ...looksAll].map((r) => ({ kind: "saved", r, order: r.order ?? r.rank })) : [], ...w.kind !== "saved" ? ideas : []];
    list.forEach((x) => {
      x.mood = moodAdj(pcsOf(x), w.mood);
      x.rep = w.who ? repeatHit(w.who, pcsOf(x).map((p) => p.id), x.kind === "saved" ? x.r.o.id : x.kind === "nl" ? x.r.base.id : null) : null;
      x.sim = x.kind === "saved" ? simGo(x.r.o) : x.kind === "nl" ? simGo(x.r.base) : simGoBase(x.r.base);
      x.final = x.order + x.mood - (x.rep ? 12 : 0) - (x.sim ? 1e3 : 0);
    });
    list.sort((a, b) => b.final - a.final);
    const N = S.wearN || 6;
    $("#title").textContent = "What to wear";
    $("#headx").innerHTML = "";
    const ans = [c.occ === ANY ? "any occasion" : c.occs.join(" + "), (c.t < 0 ? "any weather" : (c.ts || [c.t]).map((t) => WEATHER[t][1].toLowerCase()).join(" + ")) + (c.rain ? ", rain" : "") + (c.snow ? ", snow" : ""), { saved: "something you own as an outfit", new: "something new", either: "saved or new" }[w.kind], [...(w.mood?.vibes || []).map((v) => VIBES.find((m) => m[0] === v)?.[1]), w.mood?.colour && w.mood.colour !== "any" ? COLOURS.find((m) => m[0] === w.mood.colour)?.[1] : ""].filter(Boolean).join(", ").toLowerCase(), S.around ? "with " + (M.get(S.around)?.name || "your piece").toLowerCase() : ""].filter(Boolean);
    const top2 = list.slice(0, 5), more = list.slice(5, 5 + N);
    const slides = await Promise.all(top2.map(async (x, i) => {
      const r = x.r, isSaved = x.kind === "saved", ids = pcsOf(x).map((p) => p.id);
      const pic = isSaved ? r.o.parent ? await lookPic(r.o) : await collage(ids, baseCover(r.o)) : x.kind === "nl" ? await lookPic(r.base, r.added.map((p) => p.id)) : await collage(ids);
      const name = isSaved ? outfitName(r.o) : x.kind === "nl" ? `New look of ${outfitName(r.base)}` : "New outfit";
      const why = (r.reasons || []).filter((s) => !/dressiness/.test(s)).slice(0, 3).join(" \xB7 ");
      return `<div class="wslide" data-ws="${i}"><div class="wpic opicw">${pic}<span class="hscore ${klass(r.score)}">${r.score}</span>${isSaved && r.o.rating ? `<span class="ostars hstars">${R10(r.o.rating)}</span>` : ""}</div>
        <div class="row" style="margin-top:8px"><b class="grow">${esc(name)}</b><span class="small">${i + 1} of ${top2.length}</span></div>
        ${why ? `<p class="small">${esc(why)}</p>` : ""}
        ${x.sim ? `<p>${simTag(x.sim)}</p>` : ""}
        ${x.rep ? `<p class="small repwarn">Worn ${esc(niceDate(x.rep.w.date))}: \u201C${esc(x.rep.w.note)}\u201D</p>` : ""}
        <div class="row wsbtns"><button class="btn pri grow" data-wa="wear" data-wi="${i}">Wearing it today</button><button class="btn" data-wa="open" data-wi="${i}">Open</button></div>
        <div class="row wsbtns">${isSaved ? "" : `<button class="btn sm" data-wa="save" data-wi="${i}">Save</button>`}<button class="btn sm ghost" data-wa="no" data-wi="${i}">Not for me</button></div></div>`;
    }));
    view.innerHTML = `<div class="card"><p class="small" style="margin:0">${esc(ans.join(" \xB7 "))}</p><div class="row" style="margin-top:8px"><button class="btn sm" id="wChange">Change answers</button><button class="btn sm ghost" id="wDone">Done</button></div></div>
      ${top2.length ? `<div class="wcarw"><div class="wcar" id="wcar">${slides.join("")}</div>${top2.length > 1 ? '<button class="larr l" data-wcar="-1" aria-label="Previous">\u2039</button><button class="larr r" data-wcar="1" aria-label="Next">\u203A</button>' : ""}</div>
        <div class="wdots">${top2.map((_, i) => `<span class="${i ? "" : "on"}"></span>`).join("")}</div>
        ${list.length > 5 ? S.wearGrid ? `<div class="row secthead"><h2 class="grow">More options</h2><span class="small">${more.length} of ${list.length - 5}</span></div><div id="wearList"></div>${list.length > 5 + N ? '<button class="btn seeall" id="wMore">Show 6 more</button>' : ""}` : `<button class="btn seeall" id="wGrid">See ${list.length - 5} more options \u203A</button>` : ""}` : `<p class="empty">Nothing fits all of that. Try ${w.kind === "saved" ? '"Either" for saved or new' : "another occasion or weather"}.</p>`}`;
    wearShown = S.wearGrid ? more : null;
    const car = $("#wcar");
    if (car) {
      const dots = view.querySelectorAll(".wdots span"), cur = () => Math.round(car.scrollLeft / car.clientWidth);
      car.addEventListener("scroll", () => {
        const k = cur();
        dots.forEach((d, i) => d.classList.toggle("on", i === k));
      }, { passive: true });
      view.querySelectorAll("[data-wcar]").forEach((b) => b.onclick = () => car.scrollTo({ left: (cur() + +b.dataset.wcar) * car.clientWidth, behavior: "smooth" }));
      view.querySelectorAll("[data-wa]").forEach((b) => b.onclick = async () => {
        const x = top2[+b.dataset.wi], r = x.r, ids = pcsOf(x).map((p) => p.id), act = b.dataset.wa;
        if (x.kind === "saved") {
          if (act === "wear") logWear(r.o, ids);
          else if (act === "open") openOutfit(r.o);
          else {
            const st = S.meta.skipToday?.date === todayStr() ? S.meta.skipToday : { date: todayStr(), ids: [] };
            st.ids.push(r.o.id);
            S.meta.skipToday = st;
            await saveMeta("skipToday");
            renderOutfits(true);
          }
          return;
        }
        if (x.kind === "nl") {
          if (act === "wear") {
            const lk = await makeLook(r.base, r.chosen);
            logWear(lk, r.ids);
          } else if (act === "save") {
            const lk = await makeLook(r.base, r.chosen);
            toast(`Saved as ${lk.name} of ${outfitName(r.base)}`);
            renderOutfits(true);
          } else if (act === "open") openOutfit(r.base);
          else {
            S.meta.rejectedLooks = [...S.meta.rejectedLooks || [], r.key];
            await saveMeta("rejectedLooks");
            renderOutfits(true);
          }
          return;
        }
        if (act === "wear") {
          const oo = await saveCombo(r, c);
          logWear(oo, ids);
        } else if (act === "save") {
          await saveCombo(r, c);
          toast("Saved to your outfits");
          renderOutfits(true);
        } else if (act === "open") openOutfit(comboToOutfit(r, c), true);
        else {
          S.meta.rejected = [...S.meta.rejected || [], outfitSig(r)];
          await saveMeta("rejected");
          toast("Won't suggest that combination again");
          renderOutfits(true);
        }
      });
    }
    $("#wGrid") && ($("#wGrid").onclick = () => {
      S.wearGrid = true;
      keepPlace(() => renderOutfits(true));
    });
    $("#wChange").onclick = () => wearWizard();
    $("#wDone").onclick = () => {
      S.wear = null;
      S.around = null;
      S.wearN = 6;
      S.wearGrid = false;
      history.back();
    };
    $("#wMore") && ($("#wMore").onclick = () => {
      S.wearN = N + 6;
      keepPlace(() => renderOutfits(true));
    });
    S.wearGridReset = false;
  } else if (all) {
    const k = { fresh: "ideas", nl: "ideas" }[S.olistKind] || S.olistKind, T = { saved: "Your outfits", looks: "Styled looks", ideas: "Ideas" }[k];
    const n = { saved: savedAll.length, looks: looksAll.length, ideas: ideas.length, fresh: fresh.length, nl: newLooks.length }[k];
    $("#title").textContent = T;
    $("#headx").innerHTML = "";
    view.innerHTML = `<p class="small" style="margin:0 0 10px">${n} for ${c.occ === ANY ? "any occasion" : esc(c.occ)} \xB7 ${c.t < 0 ? "any weather" : WEATHER[c.t][1].toLowerCase()} \xB7 ${c.seasonNow === ANY ? "any season" : esc(c.seasonNow)}. Best first.</p>
      ${n ? `<div id="${{ saved: "savedList", looks: "looksList", ideas: "ideasList" }[k]}"></div>` : '<p class="empty">Nothing here for these settings.</p>'}
      ${k === "saved" ? notShownHTML(savedAll.map((x) => x.o.id), c, M) : ""}`;
    if (k === "ideas") {
      const hd = document.createElement("div");
      hd.className = "chips";
      hd.style.margin = "0 0 10px";
      hd.innerHTML = `<button class="chip ${S.ideasBest ? "" : "on"}" data-ib="0">Varied mix</button><button class="chip ${S.ideasBest ? "on" : ""}" data-ib="1">Best overall</button><span class="small" style="align-self:center">${S.ideasBest ? "Highest scores in your whole closet, repeats allowed" : "Best first, no piece more than twice"}</span>`;
      const lst = view.querySelector("#ideasList");
      lst?.parentNode.insertBefore(hd, lst);
      hd.querySelectorAll("[data-ib]").forEach((b) => b.onclick = () => {
        S.ideasBest = b.dataset.ib === "1";
        renderOutfits(true);
      });
    }
    view.querySelectorAll("[data-nso]").forEach((b) => b.onclick = () => openOutfit(S.outfits.find((x) => x.id === b.dataset.nso)));
  }
  $(".ctxsum") && $(".ctxsum").addEventListener("toggle", (e) => {
    S.ctxOpen = e.target.open;
  });
  $("#wearQ") && ($("#wearQ").onclick = () => wearWizard());
  bindTwinCard();
  const setC = (patch) => {
    const keepOcc = patch.occ ?? (c.guessed ? null : c.occ), keepOccs = patch.occs ?? (c.guessed ? null : c.occs);
    S.meta.today = { t: c.t, ts: c.ts, rain: c.rain, snow: c.snow, season: c.season, seasons: c.seasons, ...patch, occ: keepOcc, occs: keepOccs, date: todayStr() };
    saveMeta("today");
    const y = scrollY;
    renderOutfits(all).then(() => scrollTo(0, y));
  };
  view.querySelectorAll("[data-ot]").forEach((b) => b.onclick = () => {
    S.otab = b.dataset.ot;
    render();
  });
  view.querySelectorAll("[data-occx]").forEach((b) => b.onclick = () => {
    const v = b.dataset.occx;
    if (v === ANY) return setC({ occ: ANY, occs: [ANY] });
    let l = c.occ === ANY || c.guessed ? [] : [...c.occs];
    l = l.includes(v) ? l.filter((x) => x !== v) : [...l, v];
    if (!l.length) l = [v];
    setC({ occ: l[0], occs: l });
  });
  view.querySelectorAll("[data-wx]").forEach((b) => b.onclick = () => {
    const v = +b.dataset.wx;
    if (v < 0) return setC({ t: -1, ts: null });
    let l = c.t < 0 ? [] : [...c.ts || [c.t]];
    l = l.includes(v) ? l.filter((x) => x !== v) : [...l, v].sort();
    if (!l.length) l = [v];
    setC({ t: l[0], ts: l.length > 1 ? l : null });
  });
  view.querySelectorAll("[data-sn]").forEach((b) => b.onclick = () => {
    const v = b.dataset.sn;
    if (!v || v === ANY) return setC({ season: v || null, seasons: null });
    let l = c.seasonNow === ANY || !c.season ? [] : [...c.seasons || [c.seasonNow]];
    l = l.includes(v) ? l.filter((x) => x !== v) : [...l, v];
    if (!l.length) l = [v];
    setC({ season: l[0], seasons: l.length > 1 ? l : null });
  });
  $("#rainx") && ($("#rainx").onclick = () => setC({ rain: !c.rain }));
  $("#snowx") && ($("#snowx").onclick = () => setC({ snow: !c.snow }));
  $("#clearAround") && ($("#clearAround").onclick = () => {
    S.around = null;
    renderOutfits(all);
  });
  $("#pickAround") && ($("#pickAround").onclick = () => aroundSheet());
  view.querySelectorAll("[data-fn]").forEach((b) => b.onclick = () => {
    S.around = b.dataset.fn;
    renderOutfits(all);
  });
  if (aroundCar !== null) bindCarousel(view, () => {
    const y = scrollY;
    renderOutfits(all).then(() => scrollTo(0, y));
  });
  view.querySelectorAll("[data-all]").forEach((b) => b.onclick = () => {
    S.olistKind = b.dataset.all;
    go("olist");
  });
  $("#moreLooks") && ($("#moreLooks").onclick = () => {
    S.seen.looksOff += SN;
    keepPlace(() => renderOutfits(all));
  });
  $("#passedBtn") && ($("#passedBtn").onclick = () => go("passed"));
  $("#moreIdeas") && ($("#moreIdeas").onclick = () => {
    S.seen.ideasN += 6;
    keepPlace(() => renderOutfits(all));
  });
  $("#moreSaved") && ($("#moreSaved").onclick = () => {
    S.seen.savedOff += SN;
    keepPlace(() => renderOutfits(all));
  });
  const pt = $("#plannedToday");
  if (pt) {
    const p = S.meta.plan[todayStr()];
    pt.innerHTML = `${await collage(p.ids)}<div class="row" style="margin-top:8px"><button class="btn sm pri" id="ptWear">Wearing it today</button><button class="btn sm" id="ptWeek">See the week</button></div>`;
    $("#ptWear").onclick = async () => {
      const o = await saveCombo(p.combo, c);
      logWear(o, p.ids);
    };
    $("#ptWeek").onclick = () => {
      S.otab = "plan";
      render();
    };
  }
  const savedCards = async (sl, list, noFlush = false) => {
    if (sl) for (const r of list) {
      const o = r.o, ids = [...outfitPieces(o).map((p) => p.id), r.todayLayer].filter(Boolean);
      const el = document.createElement("div");
      el.className = "oacc";
      gridTile(sl, el, `<div class="opicw">${o.parent ? await lookPic(o) : await collage(ids, baseCover(o))}${o.rating ? `<span class="ostars">${R10(o.rating)}</span>` : ""}${favO(o) ? '<span class="ofav">\u2665</span>' : ""}${simTag(r.sim)}</div><div class="ometa"><span class="grow">${wearFlags(o)}${o.parent ? `${esc(outfitName(o))} <span class="small">of ${esc(outfitName(S.outfits.find((b) => b.id === o.parent) || {}))}</span>` : esc(outfitName(o))}</span><b class="${klass(r.score)}">${r.score}</b></div>`);
      el.innerHTML = `<div class="row"><b class="grow">${esc(o.name || (o.occasions || []).join(", ") || "Saved outfit")}</b><b class="${klass(r.score)}" style="font-size:22px">${r.score}</b></div>
      ${partsHTML(r)}${o.rating ? "" : learnedHTML(r.learned)}<p class="small">${esc(r.reasons.join(" \xB7 "))}${r.todayLayer ? " \xB7 adds a layer from its swaps for today" : ""}${(() => {
        const t = o.hair ? `Hair: ${o.hair.toLowerCase()}` : hairTip(o, outfitPieces(o));
        return t ? " \xB7 " + esc(t) : "";
      })()}${W.outfits.has(o.id) ? ` \xB7 last worn ${W.outfits.get(o.id) === 0 ? "today" : W.outfits.get(o.id) + " days ago"}${(() => {
        const w = S.wears.filter((x) => x.outfitId === o.id && x.note).sort((a, b) => b.date.localeCompare(a.date))[0];
        return w ? ` (${esc(w.note)})` : "";
      })()}` : ""}</p>
      ${!o.parent ? (() => {
        const best2 = rankSaved(looksOf(o), M, ctx, W.outfits).map((x) => ({ ...x, rank: x.rank + mixAdjust(x.o, W) })).sort((p, q) => q.rank - p.rank)[0];
        return best2 ? `<div class="bestlook"><span class="small grow">Best look for today: <b>${esc(outfitName(best2.o))}</b> \xB7 ${best2.score}</span><button class="btn sm pri" data-bestwear="${esc(best2.o.id)}">Wear it</button></div>` : "";
      })() : ""}
      ${!o.parent ? `<div class="tagrow" style="margin:8px 0 4px"><label>Styled looks</label>${await looksCarousel(o)}</div>` : ""}
      <div class="row"><button class="btn sm pri" data-a="wear">Wearing it today</button><button class="btn sm" data-a="open">Open</button><button class="btn sm ghost" data-a="skip">Not today</button><button class="btn sm ghost" data-a="cmp">Compare\u2026</button></div>`;
      el.querySelector("[data-a=cmp]").onclick = () => compareSheet({ o, name: outfitName(o) });
      bindCarousel(el, () => {
        const y = scrollY;
        renderOutfits(all).then(() => scrollTo(0, y));
      });
      el.querySelector("[data-bestwear]") && (el.querySelector("[data-bestwear]").onclick = () => {
        const k = S.outfits.find((x) => x.id === el.querySelector("[data-bestwear]").dataset.bestwear);
        logWear(k, outfitPieces(k).map((p) => p.id));
      });
      el.querySelector("[data-a=wear]").onclick = () => logWear(o, ids);
      el.querySelector("[data-a=open]").onclick = () => openOutfit(o);
      el.querySelector("[data-a=skip]").onclick = () => {
        const st = S.meta.skipToday?.date === todayStr() ? S.meta.skipToday : { date: todayStr(), ids: [] };
        st.ids.push(o.id);
        S.meta.skipToday = st;
        saveMeta("skipToday");
        renderOutfits(all);
      };
    }
    if (sl && !noFlush) flushGrid(sl);
  };
  await savedCards($("#savedList"), saved);
  await savedCards($("#looksList"), looks);
  const ih = $("#ideasList");
  const nlTile = async (nl, r) => {
    const el = document.createElement("div");
    el.className = "oacc";
    const add = r.added.map((p) => p.name ? p.name.toLowerCase() : `${p.colours?.[0]?.hex ? colourName(hexToLab(p.colours[0].hex)) + " " : ""}${(p.kind || CATNAME[p.realCat || p.category] || p.category).toLowerCase()}`).slice(0, 3).join(", ");
    gridTile(nl, el, `<div class="opicw">${await lookPic(r.base, r.added.map((p) => p.id))}<span class="ikind">New look${occList.length > 1 && r.occs?.length ? " \xB7 " + esc(r.occs.join(", ")) : ""}</span>${simTag(r.sim)}</div><div class="ometa"><span class="grow">${esc(outfitName(r.base))} + ${esc(add)}</span><b class="${klass(r.score)}">${r.score}</b></div>`);
    el.innerHTML = `<div class="row"><b class="grow">${esc(outfitName(r.base))}</b><b class="${klass(r.score)}" style="font-size:22px">${r.score}</b></div>
      <p class="small">New with it: ${esc(add)}${r.notes?.length ? " \xB7 " + esc(r.notes.join(" \xB7 ")) : ""}</p>${partsHTML(r)}<p class="small">${esc(r.reasons.join(" \xB7 "))}</p>
      <div class="row"><button class="btn sm pri" data-a="wear">Wearing it today</button><button class="btn sm" data-a="save">Save as look</button><button class="btn sm ghost" data-a="no">Not for me</button></div>`;
    el.querySelector("[data-a=save]").onclick = async () => {
      const lk = await makeLook(r.base, r.chosen);
      toast(`Saved as ${lk.name} of ${outfitName(r.base)}`);
      renderOutfits(all);
    };
    el.querySelector("[data-a=wear]").onclick = async () => {
      const lk = await makeLook(r.base, r.chosen);
      logWear(lk, r.ids);
    };
    el.querySelector("[data-a=no]").onclick = async () => {
      S.meta.rejectedLooks = [...S.meta.rejectedLooks || [], r.key];
      await saveMeta("rejectedLooks");
      renderOutfits(all);
    };
  };
  const freshTile = async (fl, r) => {
    const ids = [...r.base, r.layer, r.shoes, r.bag, ...r.acc || [], r.hair].filter(Boolean);
    const el = document.createElement("div");
    el.className = "oacc";
    const fname = esc(ids.filter((id) => !["hair", "accessory", "bag", "shoes"].includes(M.get(id)?.category)).map((id) => colourName(hexToLab(M.get(id)?.colours?.[0]?.hex || "#888888"))).slice(0, 3).join(", "));
    gridTile(fl, el, `<div class="opicw">${await collage(ids)}<span class="ikind">New outfit${occList.length > 1 && r.occs?.length ? " \xB7 " + esc(r.occs.join(", ")) : ""}</span>${simTag(r.sim)}</div><div class="ometa"><span class="grow">${fname}${r.layerOptional ? ` \xB7 +${esc((M.get(r.layer)?.catLabel || CATNAME[M.get(r.layer)?.realCat || M.get(r.layer)?.category] || "layer").toLowerCase())}` : ""}</span><b class="${klass(r.score)}">${r.score}</b></div>`);
    el.innerHTML = `<div class="row"><b class="grow">${fname}</b><b class="${klass(r.score)}" style="font-size:22px">${r.score}</b></div>
 ${r.hair ? `<p class="small">Hair: ${esc(M.get(r.hair)?.name || "your hairstyle")}</p>` : ""}${r.accNotes?.length ? `<p class="small">${esc(r.accNotes.join(" \xB7 "))}</p>` : ""}
      ${partsHTML(r)}${learnedHTML(r.learned)}<p class="small">${r.favs ? `${r.favs === 1 ? "includes a favourite" : `includes ${r.favs} favourites`} \xB7 ` : ""}${esc(r.reasons.join(" \xB7 "))}</p>
      <div class="row"><button class="btn sm pri" data-a="wear">Wearing it today</button><button class="btn sm" data-a="save">Save</button><button class="btn sm" data-a="open">Open</button><button class="btn sm ghost" data-a="no">Not for me</button><button class="btn sm ghost" data-a="cmp">Compare\u2026</button></div>`;
    el.querySelector("[data-a=cmp]").onclick = () => compareSheet({ ids, name: fname.replace(/&amp;/g, "&") });
    el.querySelector("[data-a=wear]").onclick = async () => {
      const o = await saveCombo(r, c);
      logWear(o, ids);
    };
    el.querySelector("[data-a=save]").onclick = async () => {
      await saveCombo(r, c);
      toast("Saved to your outfits");
      renderOutfits(all);
    };
    el.querySelector("[data-a=open]").onclick = () => openOutfit(comboToOutfit(r, c), true);
    el.querySelector("[data-a=no]").onclick = async () => {
      S.meta.rejected = [...S.meta.rejected || [], outfitSig(r)];
      await saveMeta("rejected");
      toast("Won't suggest that combination again");
      renderOutfits(all);
    };
  };
  if (ih) {
    for (const x of all ? ideas : ideas.slice(0, S.seen.ideasN)) await (x.kind === "nl" ? nlTile(ih, x.r) : freshTile(ih, x.r));
    flushGrid(ih);
  }
  const wl = wearShown && $("#wearList");
  if (wl) {
    for (const x of wearShown) await (x.kind === "saved" ? savedCards(wl, [x.r], true) : x.kind === "nl" ? nlTile(wl, x.r) : freshTile(wl, x.r));
    flushGrid(wl);
  }
}
async function keepPlace(fn) {
  const y = scrollY, h = view.offsetHeight;
  view.style.minHeight = h + "px";
  try {
    await fn();
  } finally {
    scrollTo(0, y);
    requestAnimationFrame(() => {
      view.style.minHeight = "";
      scrollTo(0, y);
    });
  }
}
function gridTile(host, det, html) {
  host.classList.add("ogrid");
  host._q ||= [];
  const t = document.createElement("button");
  t.className = "otile";
  t.innerHTML = html;
  t.setAttribute("aria-expanded", "false");
  det.hidden = true;
  host._q.push([t, det]);
  t.onclick = () => {
    const open2 = det.hidden;
    host.querySelectorAll(".oacc").forEach((d) => d.hidden = true);
    host.querySelectorAll(".otile").forEach((x) => {
      x.classList.remove("sel");
      x.setAttribute("aria-expanded", "false");
    });
    if (open2) {
      det.hidden = false;
      t.classList.add("sel");
      t.setAttribute("aria-expanded", "true");
      const y = det.getBoundingClientRect().bottom;
      if (y > innerHeight - 80) det.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };
}
function flushGrid(host) {
  const q = host._q || [];
  host._q = [];
  for (let i = 0; i < q.length; i += 3) {
    const row = q.slice(i, i + 3);
    row.forEach(([t]) => host.append(t));
    row.forEach(([, d]) => host.append(d));
  }
}
function itemPicker(title, list, onPick, startCat) {
  const types = CATS.filter(([k]) => list.some((i) => i.category === k));
  let cur = startCat && types.some(([k]) => k === startCat) ? startCat : S.aroundCat && types.some(([k]) => k === S.aroundCat) ? S.aroundCat : types[0]?.[0] || "";
  sheet(`<h2>${esc(title)}</h2>${list.length ? `<div class="row" style="margin:6px 0 4px"><label class="small" for="arCat">Type</label><select id="arCat" class="grow">${types.map(([k, n]) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(n)} (${list.filter((i) => i.category === k).length})</option>`).join("")}<option value="__fav" ${cur === "__fav" ? "selected" : ""}>Favourites</option></select></div>
    <div class="grid" id="arGrid" style="margin-top:10px"></div>` : '<p class="small">Add some clothes first.</p>'}`, async (el, close) => {
    const grid = el.querySelector("#arGrid");
    if (!grid) return;
    const fill = async () => {
      const pool = (cur === "__fav" ? list.filter(favI) : list.filter((i) => i.category === cur)).sort((a, b) => (favI(b) ? 1 : 0) - (favI(a) ? 1 : 0) || (b.rating || 0) - (a.rating || 0) || (b.created || 0) - (a.created || 0));
      grid.innerHTML = pool.map((i) => `<button class="tile" data-ar="${esc(i.id)}"><img data-img="${esc(i.id)}_thumb" alt="">${favI(i) ? '<span class="heart">\u2665</span>' : ""}${i.name ? `<span class="iname">${esc(i.name)}</span>` : ""}</button>`).join("") || '<p class="small">Nothing here yet.</p>';
      grid.querySelectorAll("[data-ar]").forEach((b) => b.onclick = () => {
        close();
        onPick(b.dataset.ar);
      });
      for (const im of grid.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
    };
    el.querySelector("#arCat").onchange = (e) => {
      cur = e.target.value;
      if (cur !== "__fav") S.aroundCat = cur;
      fill();
    };
    fill();
  });
}
function aroundSheet() {
  itemPicker("Build around a piece", S.items.filter((i) => !i.hidden && !i.status), (id) => {
    S.around = id;
    S.tab = "outfits";
    S.otab = "today";
    S.stack = [];
    render();
  });
}
function comboToOutfit(r, c) {
  return {
    id: uid(),
    created: Date.now(),
    base: [...r.base],
    chosen: { layer: r.layer, shoes: r.shoes, bag: r.bag || null, acc: [...r.acc || []], hair: r.hair || null },
    slots: { layer: [...r.options.layer], shoes: [...r.options.shoes], bag: [...r.options.bag], acc: [...r.options.acc], hair: [...r.options.hair || []] },
    occasions: c.occ === ANY ? [] : [c.occ],
    weather: c.t < 0 ? [] : [c.t],
    seasons: c.seasonNow === ANY ? [] : [c.seasonNow || seasonByDate()],
    photos: [],
    rating: null,
    name: "",
    notes: ""
  };
}
async function saveCombo(r, c) {
  const o = comboToOutfit(r, c), had = baseFor(o.base), base2 = await ensureBase(o);
  if (!r.asLook || !extrasSig(o)) {
    toast(had ? "Already saved" : "Saved as a base outfit");
    return base2;
  }
  const same = looksOf(base2).find((k) => extrasSig(k) === extrasSig(o));
  if (same) {
    toast("Already saved as " + outfitName(same));
    return same;
  }
  o.parent = base2.id;
  o.name = nextLookName(base2);
  await db.put("outfits", o);
  S.outfits.unshift(o);
  toast(had ? `Added as a styled look of ${outfitName(base2)}` : "Saved: base outfit and a styled look");
  return o;
}
var baseFor = (ids) => S.outfits.find((o) => !o.parent && o.base.length && sig(o.base) === sig(ids));
var looksOf = (o) => S.outfits.filter((x) => x.parent === o.id && (extrasOf(x).length || x.pending || x.photos?.length)).sort((a, b) => (a.order ?? a.created ?? 0) - (b.order ?? b.created ?? 0));
var outfitName = (o) => o.name || (o.occasions || []).join(", ") || (o.parent ? "Styled look" : "Saved outfit");
var nextLookName = (base2) => `Look ${looksOf(base2).length + 1}`;
var extrasOf = (o) => [o.chosen?.layer, o.chosen?.shoes, o.chosen?.bag, o.chosen?.hair, ...o.chosen?.acc || []].filter(Boolean);
var extrasSig = (o) => sig(extrasOf(o));
var EMPTY = () => ({ layer: null, shoes: null, bag: null, acc: [], hair: null });
async function ensureBase(src) {
  let b = baseFor(src.base);
  if (b) {
    for (const k of ["layer", "shoes", "bag", "acc", "hair"]) b.slots[k] = [.../* @__PURE__ */ new Set([...b.slots[k] || [], ...src.slots?.[k] || []])];
    await db.put("outfits", b);
    return b;
  }
  b = { id: uid(), created: Date.now(), base: [...src.base], chosen: EMPTY(), slots: structuredClone(src.slots || { layer: [], shoes: [], bag: [], acc: [], hair: [] }), occasions: [...src.occasions || []], weather: [...src.weather || []], seasons: [...src.seasons || []], photos: [], rating: null, name: "", notes: "" };
  await db.put("outfits", b);
  S.outfits.unshift(b);
  return b;
}
async function makeLook(base2, chosen, extra = {}) {
  const lk = { id: uid(), created: Date.now(), parent: base2.id, base: [...base2.base], chosen: structuredClone(chosen), slots: structuredClone(base2.slots), occasions: [...base2.occasions || []], weather: [...base2.weather || []], seasons: [...base2.seasons || []], photos: [], rating: null, name: nextLookName(base2), notes: "", hair: base2.hair || null, ...extra };
  for (const k of ["layer", "shoes", "bag", "hair"]) if (lk.chosen[k] && !lk.slots[k].includes(lk.chosen[k])) lk.slots[k].push(lk.chosen[k]);
  for (const id of lk.chosen.acc || []) if (!lk.slots.acc.includes(id)) lk.slots.acc.push(id);
  await db.put("outfits", lk);
  S.outfits.unshift(lk);
  return lk;
}
async function lookPic(o, extra = null) {
  const cov = coverOf(o);
  if (cov && !extra) return `<div class="lpic"><img class="lph" src="${await imgURL(cov)}" alt=""></div>`;
  const ex = extra || extrasOf(o);
  const par = o.parent ? S.outfits.find((b) => b.id === o.parent) : o, bc = par && coverOf(par);
  return `<div class="lpic"><div class="lbase">${bc ? `<img class="lbph" src="${await imgURL(bc)}" alt="Base outfit">` : await collage(o.base)}</div><div class="ladds">${(await Promise.all(ex.map(async (id) => `<span><b>+</b><img src="${await imgURL(id + "_thumb")}" alt=""></span>`))).join("")}</div></div>`;
}
var wearRate = (w) => w.rate ?? ({ 3: 9, 2: 5, 1: 2 }[w.felt] || null);
var wearsWith = (id) => S.wears.filter((w) => w.items.includes(id));
function autoFavI(i) {
  if ((i.rating || 0) >= 8) return true;
  const ws = wearsWith(i.id), recent = ws.filter((w) => daysSince(w.date) <= 90).length, rated = ws.map(wearRate).filter(Boolean);
  return recent >= 5 || rated.length >= 2 && rated.reduce((s, v) => s + v, 0) / rated.length >= 8;
}
var favI = (i) => !!i && (i.fav === true || i.fav !== false && autoFavI(i));
function autoFavO(o) {
  if ((o.rating || 0) >= 8) return true;
  const f2 = feltOf(o);
  if (f2 && f2.count >= 2 && f2.avg >= 8) return true;
  const ids = /* @__PURE__ */ new Set([o.id, ...S.outfits.filter((x) => x.parent === o.id).map((x) => x.id)]);
  return S.wears.filter((w) => ids.has(w.outfitId) && daysSince(w.date) <= 90).length >= 3;
}
var favO = (o) => !!o && (o.fav === true || o.fav !== false && autoFavO(o));
var rateBand = (r) => r == null ? "" : r <= 3 ? "Not great" : r <= 5 ? "Fine" : r <= 7 ? "Great" : "Fire \u{1F525}";
function feltOf(o) {
  const ids = /* @__PURE__ */ new Set([o.id, ...o.parent ? [] : S.outfits.filter((x) => x.parent === o.id).map((x) => x.id)]);
  const ws = S.wears.filter((w) => ids.has(w.outfitId) && wearRate(w));
  if (!ws.length) return null;
  const avg = ws.reduce((s, w) => s + wearRate(w), 0) / ws.length;
  return { count: ws.length, avg, last: wearRate(ws.sort((a, b) => a.date < b.date ? 1 : -1)[0]) };
}
var feltLine = (f2) => f2 ? `${f2.count === 1 ? "" : `${f2.count} times, `}${f2.count === 1 ? "" : "avg "}${Math.round(f2.avg * 10) / 10}/10 \xB7 ${rateBand(f2.avg).toLowerCase()}` : "";
function wearFlags(o) {
  const ids = /* @__PURE__ */ new Set([o.id, ...o.parent ? [] : S.outfits.filter((x) => x.parent === o.id).map((x) => x.id)]);
  const rs = S.wears.filter((w) => ids.has(w.outfitId)).map(wearRate).filter(Boolean);
  return `${rs.some((r) => r >= 8) ? "\u{1F525} " : ""}${rs.some((r) => r <= 3) ? "\u26A0 " : ""}`;
}
var CLOTH = (p) => p && !["shoes", "bag", "accessory", "hair"].includes(p.category);
function pastNotes(ids, outfitId, skipId) {
  const M = byId(), fam2 = /* @__PURE__ */ new Set();
  if (outfitId) {
    const o = S.outfits.find((x) => x.id === outfitId);
    const root = o?.parent || outfitId;
    fam2.add(root);
    S.outfits.filter((x) => x.parent === root).forEach((x) => fam2.add(x.id));
  }
  const mine = ids.filter((id) => CLOTH(M.get(id)));
  return S.wears.filter((w) => w.id !== skipId && w.note && (fam2.has(w.outfitId) || mine.length >= 2 && mine.filter((id) => w.items.includes(id)).length / mine.length >= 0.6)).sort((a, b) => b.date.localeCompare(a.date));
}
var STOP = new Set("the and with for at to of a an in on my our me we it this that was day night out from by party dinner lunch work".split(" "));
var words = (s) => new Set((s || "").toLowerCase().match(/[\p{L}']{3,}/gu)?.filter((x) => !STOP.has(x)) || []);
function repeatHit(note, ids, outfitId, skipId) {
  const t = words(note);
  if (!t.size) return null;
  for (const w of pastNotes(ids, outfitId, skipId)) {
    const same = [...words(w.note)].filter((x) => t.has(x));
    if (same.length) return { w, same };
  }
  return null;
}
var niceDate = (d) => (/* @__PURE__ */ new Date(d + "T12:00")).toLocaleDateString(void 0, { month: "short", day: "numeric", year: d.slice(0, 4) === todayStr().slice(0, 4) ? void 0 : "numeric" });
function wornInfo(o) {
  const ws = S.wears.filter((w) => w.outfitId === o.id);
  if (!ws.length) return "";
  const last = ws.map((w) => w.date).sort().pop(), d = daysSince(last), rs = ws.map(wearRate).filter(Boolean);
  return `${rs.some((r) => r >= 8) ? "\u{1F525} " : ""}${rs.some((r) => r <= 3) ? "\u26A0 " : ""}worn ${ws.length}\xD7 \xB7 ${d === 0 ? "today" : d === 1 ? "yesterday" : d < 14 ? d + " days ago" : d < 60 ? Math.round(d / 7) + " weeks ago" : Math.round(d / 30) + " months ago"}`;
}
async function looksCarousel(base2) {
  const ks = looksOf(base2);
  if (!ks.length) return `<button class="btn sm" data-lnew="${esc(base2.id)}">+ New look</button>`;
  const card = async (k) => `<div class="lcard"><button class="lmore" data-lmore="${esc(k.id)}" aria-label="Rename or move ${esc(outfitName(k))}">\u22EF</button><button class="lopen" data-lopen="${esc(k.id)}">${await lookPic(k)}<span class="small"><b>${esc(outfitName(k))}</b>${k.photos?.length ? " \xB7 \u{1F4F7}" : ""}</span>
      ${k.weather?.length ? `<span class="ltags">${k.weather.map((t) => `<span class="tag">${WEATHER[t][1]}</span>`).join("")}</span>` : ""}${wornInfo(k) ? `<span class="small lworn">${wornInfo(k)}</span>` : ""}</button>
      <div class="row lrow"><select class="lrate" data-lrate="${esc(k.id)}" aria-label="Rate ${esc(outfitName(k))}"><option value="">Rate</option>${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}" ${k.rating === n ? "selected" : ""}>${n}/10</option>`).join("")}</select><button class="btn sm pri grow" data-lwear="${esc(k.id)}">Wear</button></div></div>`;
  return `<div class="lcarw">${ks.length > 1 ? '<button class="larr l" data-larr="-1" aria-label="Previous looks">\u2039</button><button class="larr r" data-larr="1" aria-label="More looks">\u203A</button>' : ""}<div class="lcar">${(await Promise.all(ks.map(card))).join("")}
    <button class="lcard lnew" data-lnew="${esc(base2.id)}"><span>+</span><span class="small">New look</span></button></div></div>`;
}
function lookMenu(k, after) {
  const sibs = looksOf({ id: k.parent }), i = sibs.findIndex((x) => x.id === k.id);
  sheet(`<h2>${esc(outfitName(k))}</h2><div style="display:grid;gap:8px;margin-top:8px"><button class="btn" id="lmR">Rename</button>
    <div class="row"><button class="btn grow" id="lmL" ${i <= 0 ? "disabled" : ""}>\u2039 Move earlier</button><button class="btn grow" id="lmN" ${i >= sibs.length - 1 ? "disabled" : ""}>Move later \u203A</button></div><button class="btn" id="lmO">Open look</button></div>`, (el, close) => {
    const move = async (d) => {
      const arr = [...sibs];
      const [x] = arr.splice(i, 1);
      arr.splice(i + d, 0, x);
      for (const [n, s] of arr.entries()) {
        s.order = n;
        await db.put("outfits", s);
      }
      close();
      after();
    };
    el.querySelector("#lmL").onclick = () => move(-1);
    el.querySelector("#lmN").onclick = () => move(1);
    el.querySelector("#lmO").onclick = () => {
      close();
      openOutfit(k);
    };
    el.querySelector("#lmR").onclick = () => {
      close();
      renameSheet("Rename look", outfitName(k), async (v) => {
        k.name = v;
        await db.put("outfits", k);
        after();
      });
    };
  });
}
function bindCarousel(root, after = () => render()) {
  root.querySelectorAll("[data-lmore]").forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const k = S.outfits.find((x) => x.id === b.dataset.lmore);
    if (k) lookMenu(k, after);
  });
  root.querySelectorAll("[data-lrate]").forEach((s) => {
    s.onclick = (e) => e.stopPropagation();
    s.onchange = async () => {
      const k = S.outfits.find((x) => x.id === s.dataset.lrate);
      if (!k) return;
      k.rating = +s.value || null;
      S.model = null;
      await db.put("outfits", k);
      toast(k.rating ? `Rated ${k.rating}/10` : "Rating cleared", 1200);
    };
  });
  root.querySelectorAll("[data-larr]").forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const car = b.parentElement.querySelector(".lcar");
    car.scrollBy({ left: +b.dataset.larr * car.clientWidth * 0.9, behavior: "smooth" });
  });
  root.querySelectorAll("[data-lopen]").forEach((b) => b.onclick = () => openOutfit(S.outfits.find((x) => x.id === b.dataset.lopen)));
  root.querySelectorAll("[data-lwear]").forEach((b) => b.onclick = () => {
    const k = S.outfits.find((x) => x.id === b.dataset.lwear);
    logWear(k, outfitPieces(k).map((p) => p.id));
  });
  root.querySelectorAll("[data-lnew]").forEach((b) => b.onclick = () => {
    const bo = S.outfits.find((x) => x.id === b.dataset.lnew);
    S.extrasOpen = true;
    openOutfit(bo);
    toast("Pick extras below, then save as a styled look", 2600);
  });
}
var pk = (a, b) => a < b ? a + "|" + b : b + "|" + a;
var TW = () => S.meta.twins ||= { apart: [], joined: [], goto: {}, later: {}, keep: {} };
var saveTW = () => {
  S._tw = null;
  return saveMeta("twins");
};
var fitKey = (p) => (p.fit || []).filter((f2) => FITGROUP.includes(f2)).sort().join();
function twinPiece(a, b) {
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  if ((a.realCat || a.category) !== (b.realCat || b.category)) return false;
  const ca = a.colours?.[0]?.hex, cb = b.colours?.[0]?.hex;
  if (!ca || !cb || deltaE00(hexToLab(ca), hexToLab(cb)) > 10) return false;
  return fitKey(a) === fitKey(b) && (a.length || "") === (b.length || "");
}
function twinBases(A, B, M) {
  if (!A?.length || A.length !== B?.length) return false;
  const rest = [...B], left = [];
  for (const id of A) {
    const j = rest.indexOf(id);
    if (j >= 0) rest.splice(j, 1);
    else left.push(id);
  }
  if (!left.length) return false;
  for (const id of left) {
    const j = rest.findIndex((x) => twinPiece(M.get(id), M.get(x)));
    if (j < 0) return false;
    rest.splice(j, 1);
  }
  return true;
}
var outVal = (o) => o.rating || feltOf(o)?.avg || 0;
function twinGroups() {
  const T = TW(), bases = S.outfits.filter((o) => !o.parent && !o.hidden && o.base?.length);
  const key2 = bases.map((o) => o.id + ":" + o.base.join(",") + ":" + (o.rating || "")).join(";") + JSON.stringify(T) + S.items.length + ":" + S.wears.length;
  if (S._tw?.key === key2) return S._tw;
  const M = byId(), apart = new Set(T.apart), par = new Map(bases.map((o) => [o.id, o.id]));
  const f2 = (x) => {
    while (par.get(x) !== x) x = par.get(x);
    return x;
  }, un = (a, b) => {
    if (par.has(a) && par.has(b)) par.set(f2(a), f2(b));
  };
  for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++) {
    const a = bases[i], b = bases[j];
    if (!apart.has(pk(a.id, b.id)) && twinBases(a.base, b.base, M)) un(a.id, b.id);
  }
  for (const k of T.joined) {
    const [a, b] = k.split("|");
    if (!apart.has(k)) un(a, b);
  }
  const by = /* @__PURE__ */ new Map();
  for (const o of bases) {
    const r = f2(o.id);
    (by.get(r) || by.set(r, []).get(r)).push(o);
  }
  const groups = [], of = /* @__PURE__ */ new Map();
  for (const os of by.values()) {
    if (os.length < 2) continue;
    const ranked = [...os].sort((a, b) => outVal(b) - outVal(a) || S.wears.filter((w) => w.outfitId === b.id).length - S.wears.filter((w) => w.outfitId === a.id).length);
    const go2 = os.find((o) => T.goto[o.id]) || null, top2 = ranked[0];
    const sig2 = os.map((o) => o.id).sort().join(",");
    const better = go2 && ranked.find((o) => o !== go2 && outVal(o) > outVal(go2) + 1 && !T.keep[go2.id + ">" + o.id]) || null;
    const g = { ids: os.map((o) => o.id), os, go: go2, sugg: go2 ? null : top2, better, sig: sig2 };
    groups.push(g);
    for (const o of os) of.set(o.id, g);
  }
  return S._tw = { key: key2, groups, of };
}
var groupOf = (o) => o ? twinGroups().of.get(o.parent || o.id) || null : null;
function simGo(o) {
  const g = groupOf(o);
  return g?.go && g.go.id !== (o.parent || o.id) ? g.go : null;
}
function simGoBase(base2) {
  const M = byId();
  for (const g of twinGroups().groups) {
    if (!g.go) continue;
    if (g.os.some((o) => o !== g.go && sig(o.base) === sig(base2)) || twinBases(base2, g.go.base, M)) return g.go;
  }
  return null;
}
var simTag = (go2) => go2 ? `<span class="simtag">Similar to ${esc(outfitName(go2))}</span>` : "";
var sinkSim = (list, goOf) => {
  list.forEach((x) => {
    x.sim = goOf(x);
  });
  return [...list.filter((x) => !x.sim), ...list.filter((x) => x.sim)];
};
var pendingGroups = () => twinGroups().groups.filter((g) => (!g.go || g.better) && !(TW().later[g.sig] > Date.now()));
async function groupSheet(g0, fromId) {
  const draw = async (el, close) => {
    const g = (fromId ? groupOf(S.outfits.find((x) => x.id === fromId)) : null) || twinGroups().groups.find((x) => x.sig === g0?.sig) || twinGroups().groups.find((x) => g0 && x.ids.some((id) => g0.ids.includes(id)));
    if (!g) {
      close();
      toast("No longer a group");
      render();
      return;
    }
    const M = byId();
    const rows = await Promise.all(g.os.map(async (o) => `<div class="tcrow tw"><span class="twpic">${await collage(outfitPieces(o, M).map((p) => p.id), baseCover(o))}</span><span class="grow"><b>${esc(outfitName(o))}</b><span class="small">${[o.rating ? "rated " + R10(o.rating) : "", feltOf(o) ? "worn avg " + Math.round(feltOf(o).avg * 10) / 10 : ""].filter(Boolean).join(" \xB7 ") || "not rated yet"}</span>
      ${g.go === o ? '<span class="gotag">Go-to</span>' : `<button class="chip sm" data-tg="${esc(o.id)}">Make go-to</button>`}${g.os.length > 1 ? `<button class="chip sm ghost" data-tn="${esc(o.id)}">Not similar</button>` : ""}</span></div>`));
    el.innerHTML = `<h2>Similar outfits</h2><p class="small">${g.go ? `Your go-to comes first everywhere. The others still show, at the bottom, tagged "Similar to ${esc(outfitName(g.go))}".` : `Pick the one you'd reach for. ${g.sugg ? `Based on your ratings and wears, the app would pick <b>${esc(outfitName(g.sugg))}</b>.` : ""}`}</p>
      ${g.better ? `<p class="small repwarn">You rate ${esc(outfitName(g.better))} higher than your go-to. Switch?</p>` : ""}
      <div class="tclist">${rows.join("")}</div>
      <div class="row" style="margin-top:12px"><button class="btn sm" id="tgAdd">Add an outfit</button><span class="grow"></span>${g.better ? '<button class="btn sm ghost" id="tgKeep">Keep my go-to</button>' : ""}<button class="btn" id="tgX">Done</button></div>`;
    const T = TW(), redraw = async () => {
      await saveTW();
      draw(el, close);
    };
    el.querySelectorAll("[data-tg]").forEach((b) => b.onclick = async () => {
      for (const id of g.ids) delete T.goto[id];
      T.goto[b.dataset.tg] = true;
      redraw();
    });
    el.querySelectorAll("[data-tn]").forEach((b) => b.onclick = async () => {
      const id = b.dataset.tn;
      for (const x of g.ids) if (x !== id) {
        T.apart = [.../* @__PURE__ */ new Set([...T.apart, pk(id, x)])];
        T.joined = T.joined.filter((k) => k !== pk(id, x));
      }
      delete T.goto[id];
      if (id === fromId) fromId = g.ids.find((x) => x !== id);
      redraw();
    });
    el.querySelector("#tgAdd").onclick = () => {
      close();
      findSimilarSheet(S.outfits.find((x) => x.id === (g.go || g.os[0]).id), true);
    };
    el.querySelector("#tgKeep") && (el.querySelector("#tgKeep").onclick = async () => {
      T.keep[g.go.id + ">" + g.better.id] = 1;
      redraw();
    });
    el.querySelector("#tgX").onclick = () => {
      close();
      render();
    };
  };
  sheet('<div id="tgs"></div>', (el, close) => draw(el.querySelector("#tgs"), close));
}
async function findSimilarSheet(o, adding = false) {
  if (!o) return;
  const M = byId(), g = groupOf(o), inG = new Set(g?.ids || [o.id]);
  const share = (x) => x.base.filter((id) => o.base.includes(id)).length + x.base.filter((id) => !o.base.includes(id) && o.base.some((y) => twinPiece(M.get(id), M.get(y)))).length * 0.8;
  const cands = S.outfits.filter((x) => !x.parent && !x.hidden && x.base?.length && !inG.has(x.id)).map((x) => ({ x, tw: twinBases(o.base, x.base, M), s: share(x) })).filter((c) => c.tw || c.s > 0).sort((a, b) => b.tw - a.tw || b.s - a.s).slice(0, 15);
  const sel = new Set(cands.filter((c) => c.tw && !adding).map((c) => c.x.id));
  const rows = await Promise.all(cands.map(async (c) => `<button class="tcrow tw ${sel.has(c.x.id) ? "on" : ""}" data-fs="${esc(c.x.id)}"><span class="twpic">${await collage(outfitPieces(c.x, M).map((p) => p.id), baseCover(c.x))}</span><span class="grow"><b>${esc(outfitName(c.x))}</b><span class="small">${c.tw ? "Near-identical" : `Shares ${Math.round(c.s)} of ${o.base.length} main pieces`}</span></span><span class="tick">\u2713</span></button>`));
  sheet(`<h2>${adding ? "Add to the group" : "Find similar"}</h2><p class="small">Tick the outfits that are basically the same as <b>${esc(outfitName(o))}</b>. Then pick which one is your go-to.</p>
    ${cands.length ? `<div class="tclist">${rows.join("")}</div>` : '<p class="empty">No other outfits share pieces with this one.</p>'}
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="fsX">Cancel</button>${cands.length ? '<button class="btn pri" id="fsOk">Group and pick go-to</button>' : ""}</div>`, (el, close) => {
    el.querySelectorAll("[data-fs]").forEach((b) => b.onclick = () => {
      const id = b.dataset.fs;
      sel.has(id) ? sel.delete(id) : sel.add(id);
      b.classList.toggle("on", sel.has(id));
    });
    el.querySelector("#fsX").onclick = close;
    el.querySelector("#fsOk") && (el.querySelector("#fsOk").onclick = async () => {
      const T = TW(), all = [...inG, ...sel];
      for (const a of all) for (const b of all) if (a < b) {
        T.apart = T.apart.filter((k) => k !== pk(a, b));
        if (!T.joined.includes(pk(a, b))) T.joined.push(pk(a, b));
      }
      for (const c of cands) if (c.tw && !sel.has(c.x.id)) for (const a of inG) T.apart = [.../* @__PURE__ */ new Set([...T.apart, pk(a, c.x.id)])];
      await saveTW();
      close();
      if (sel.size || g) groupSheet(null, o.id);
      else render();
    });
  });
}
async function twinCardHTML() {
  const g = pendingGroups()[0];
  if (!g) return "";
  const M = byId(), show = g.better ? [g.go, g.better] : g.os.slice(0, 3);
  const pics = await Promise.all(show.map(async (o) => `<span class="twpic">${await collage(outfitPieces(o, M).map((p) => p.id), baseCover(o))}</span>`));
  const n = pendingGroups().length;
  return `<div class="card twcard"><b>${g.better ? "Switch your go-to?" : `These ${g.os.length} outfits are near-identical`}</b>
    <div class="twpics">${pics.join("")}</div>
    <p class="small">${g.better ? `You rate ${esc(outfitName(g.better))} higher than ${esc(outfitName(g.go))}.` : `Pick a go-to and it comes first; the others sit at the bottom. ${g.sugg ? `From your ratings and wears: <b>${esc(outfitName(g.sugg))}</b>.` : ""}`}</p>
    <div class="row">${g.better ? `<button class="btn sm pri" data-twy="${esc(g.better.id)}">Make it the go-to</button>` : g.sugg ? `<button class="btn sm pri" data-twy="${esc(g.sugg.id)}">Yes, that one</button>` : ""}<button class="btn sm" id="twPick">${g.better ? "See the group" : "Pick another"}</button><button class="btn sm ghost" id="twLater">Not now</button></div>
    ${n > 1 ? `<button class="linkbtn small" id="twAll">Review all ${n} groups</button>` : ""}</div>`;
}
function bindTwinCard() {
  const g = pendingGroups()[0];
  if (!g) return;
  const T = TW();
  document.querySelector("[data-twy]") && (document.querySelector("[data-twy]").onclick = async (e) => {
    for (const id of g.ids) delete T.goto[id];
    T.goto[e.target.dataset.twy] = true;
    await saveTW();
    toast("Go-to set");
    render();
  });
  $("#twPick") && ($("#twPick").onclick = () => groupSheet(g));
  $("#twLater") && ($("#twLater").onclick = async () => {
    T.later[g.sig] = Date.now() + 14 * 864e5;
    await saveTW();
    render();
  });
  $("#twAll") && ($("#twAll").onclick = () => go("twins"));
}
async function renderTwins() {
  $("#title").textContent = "Similar outfits";
  $("#headx").innerHTML = "";
  const M = byId(), gs = twinGroups().groups;
  const cards = await Promise.all(gs.map(async (g, i) => {
    const pics = await Promise.all(g.os.map(async (o) => `<span class="twpic ${g.go === o ? "isgo" : ""}">${await collage(outfitPieces(o, M).map((p) => p.id), baseCover(o))}</span>`));
    return `<button class="card twrow" data-tw="${i}"><div class="row"><b class="grow">${g.go ? "Go-to: " + esc(outfitName(g.go)) : "No go-to yet"}</b>${!g.go || g.better ? '<span class="simtag">Needs a look</span>' : ""}</div><div class="twpics">${pics.join("")}</div><span class="small">${g.os.length} outfits</span></button>`;
  }));
  view.innerHTML = `<div class="card"><p class="small">Groups of outfits that are basically the same. The go-to comes first in suggestions, the week plan and trips; the others sit at the bottom tagged "Similar to \u2026". On any outfit page, <b>Find similar</b> makes a group the app missed.</p></div>
    ${gs.length ? cards.join("") : '<p class="empty">No near-identical outfits found.</p>'}`;
  view.querySelectorAll("[data-tw]").forEach((b) => b.onclick = () => groupSheet(gs[+b.dataset.tw]));
}
function tagGaps(it) {
  const c = roleOf(it.category), g = [];
  if (!c || it.hidden || it.status === "gone" || c === "hair") return g;
  const clothing = !["accessory", "bag", "shoes"].includes(c);
  if (!it.colours?.length) g.push("colour");
  if ((clothing || c === "shoes") && !it.dress) g.push("dressiness");
  if (clothing && !it.warmth) g.push("warmth");
  if (LEN[c] && !it.length) g.push("length");
  if (["top", "sweater", "dress"].includes(c)) {
    if (!it.sleeve) g.push("sleeves");
    if (!it.neckline) g.push("neckline");
  }
  if (["pants", "skirt"].includes(c) && !it.rise) g.push("rise");
  if (clothing && !(it.fit || []).some((f2) => FITGROUP.includes(f2))) g.push("fit");
  if (c === "shoes" && !it.weight) g.push("shoe weight");
  if (c === "accessory" && it.kind === "Necklace" && !it.nlen) g.push("necklace length");
  return g;
}
var tagQueue = () => S.items.filter((i) => tagGaps(i).length).sort((a, b) => tagGaps(b).length - tagGaps(a).length);
async function renderTagCheck() {
  S.tagCheck = false;
  $("#title").textContent = "Tag check";
  $("#headx").innerHTML = "";
  const q = tagQueue(), M = S.items.filter((i) => i.category && !i.hidden && i.status !== "gone" && i.category !== "hair").length;
  const rows = await Promise.all(q.map(async (i) => `<button class="tcrow" data-tc="${esc(i.id)}"><img src="${await imgURL(i.id + "_thumb")}" alt=""><span class="grow"><b>${esc(i.name || (CATNAME[i.realCat || i.category] || i.category))}</b><span class="small">Missing: ${esc(tagGaps(i).join(", "))}</span></span><span aria-hidden="true">\u203A</span></button>`));
  view.innerHTML = `<div class="card"><b>${q.length ? `${q.length} of ${M} pieces could use a tag or two` : "Every piece has the tags suggestions use"}</b>
    <p class="small">Dressiness, warmth, length, fit, sleeves, neckline, rise, shoe weight and necklace length decide what gets suggested for an occasion and weather, and feed the style rules. Tap a piece, fill in what's missing, then <b>Save &amp; next</b> takes you to the next one.</p>
    ${q.length ? '<button class="btn pri" id="tcGo">Start with the first</button>' : ""}</div>
    <div class="tclist">${rows.join("")}</div>`;
  const open2 = (id) => {
    S.tagCheck = true;
    openItem(id);
  };
  view.querySelectorAll("[data-tc]").forEach((b) => b.onclick = () => open2(b.dataset.tc));
  $("#tcGo") && ($("#tcGo").onclick = () => open2(q[0].id));
}
var VIBES = [["comfy", "Comfy"], ["cozy", "Cozy and warm"], ["relaxed", "Relaxed but nice"], ["together", "Put together"], ["dressed", "Dressed up"], ["romantic", "Soft and romantic"], ["playful", "Playful"], ["edgy", "Edgy"], ["sporty", "Sporty"]];
var COLOURS = [["any", "Any colours"], ["bright", "Bold and bright"], ["soft", "Soft and light"], ["dark", "Dark and moody"], ["neutral", "Neutrals"], ["tonal", "All one colour"]];
function moodAdj(pieces, mood) {
  if (!mood || !pieces.length) return 0;
  const vibes = mood.vibes || [], col = mood.colour || "any";
  const main = pieces.filter((p) => !["accessory", "bag", "hair"].includes(p.category));
  if (!main.length) return 0;
  const tags = (p) => [...p.fit || [], ...p.extras || []], has2 = (p, l) => tags(p).some((x) => l.includes(x));
  const lab = (p) => p.colours?.[0]?.hex ? hexToLab(p.colours[0].hex) : null, Ls = main.map(lab).filter(Boolean);
  const C = (l) => Math.hypot(l[1], l[2]), avg = (f2) => Ls.length ? Ls.reduce((s2, l) => s2 + f2(l), 0) / Ls.length : 0;
  const per = (f2) => main.reduce((s2, p) => s2 + f2(p), 0) / main.length;
  const pat = (p) => p.pattern && !["Solid", "Texture"].includes(p.pattern), dr3 = (p) => p.dress || [0, 4];
  const lightRange = Ls.length > 1 ? Math.max(...Ls.map((l) => l[0])) - Math.min(...Ls.map((l) => l[0])) : 0;
  const V = {
    comfy: () => per((p) => (has2(p, ["Moves well", "Relaxed", "Oversized", "Flowy", "Wide / flared"]) ? 10 : 0) - (has2(p, ["Fitted", "Belted"]) ? 6 : 0) - (dr3(p)[0] >= 3 ? 8 : 0)),
    cozy: () => per((p) => (["sweater", "cardigan", "coat"].includes(p.category) ? 12 : 0) + (p.sleeve === "Long" ? 3 : 0) - (p.sleeve === "Sleeveless" ? 8 : 0)),
    relaxed: () => per((p) => (dr3(p)[0] <= 2 && dr3(p)[1] >= 2 ? 6 : 0) + (has2(p, ["Half-tucked", "Relaxed"]) ? 5 : 0) - (dr3(p)[0] >= 3 ? 6 : 0)),
    // Smart casual: work-in-jeans or out-and-about. Neat, not loungey, not formal.
    together: () => per((p) => (dr3(p)[0] <= 2 && dr3(p)[1] >= 2 ? 5 : 0) + (has2(p, ["Tucked in", "Half-tucked", "Belted", "Fitted", "Slim"]) ? 6 : 0) + (["jacket", "cardigan"].includes(p.category) ? 5 : 0) - (has2(p, ["Oversized"]) ? 6 : 0) - (dr3(p)[1] <= 1 ? 8 : 0) - (dr3(p)[0] >= 4 ? 6 : 0)),
    dressed: () => per((p) => (dr3(p)[1] >= 3 ? 7 : -4) + (["Midi", "Maxi"].includes(p.length) ? 4 : 0) + (pat(p) ? -3 : 0)) + (lightRange < 25 ? 4 : 0),
    romantic: () => per((p) => (["dress", "skirt"].includes(p.category) ? 8 : 0) + (has2(p, ["Flowy", "Sheer"]) ? 6 : 0) + (p.pattern === "Floral" ? 6 : 0)) + avg((l) => l[0] > 62 && C(l) < 40 ? 5 : 0),
    playful: () => per((p) => (pat(p) ? 8 : 0) + (["Mini", "Shorts", "Cropped"].includes(p.length) ? 4 : 0)) + avg((l) => C(l) > 35 ? 5 : 0),
    edgy: () => avg((l) => l[0] < 28 ? 7 : 0) + (lightRange > 50 ? 5 : 0) + per((p) => (p.category === "jacket" ? 6 : 0) + (has2(p, ["Fitted", "Slim"]) ? 3 : 0) - (p.pattern === "Floral" ? 6 : 0)),
    sporty: () => per((p) => (has2(p, ["Moves well"]) ? 10 : 0) + ((p.occasions || []).some((o) => /active/i.test(o)) ? 8 : 0) - (dr3(p)[0] >= 3 ? 8 : 0))
  };
  let s = vibes.length ? vibes.reduce((t, v) => t + (V[v] ? V[v]() : 0), 0) / vibes.length : 0;
  if (col === "bright") s += Math.max(-10, Math.min(12, (avg(C) - 22) / 2.5));
  if (col === "soft") s += Math.max(-10, Math.min(12, (avg((l) => l[0]) - 60) / 2.5 - Math.max(0, avg(C) - 35) / 3));
  if (col === "dark") s += Math.max(-10, Math.min(12, (50 - avg((l) => l[0])) / 2.5));
  if (col === "neutral") s += Math.max(-12, Math.min(12, (18 - avg(C)) / 2));
  if (col === "tonal" && Ls.length > 1) {
    let m = 0;
    for (let i = 0; i < Ls.length; i++) for (let j = i + 1; j < Ls.length; j++) m = Math.max(m, deltaE00(Ls[i], Ls[j]));
    s += m < 15 ? 12 : m < 25 ? 6 : -6;
  }
  return Math.max(-20, Math.min(20, s));
}
function wearWizard() {
  const c = todayCtx(), a = { occs: c.occ === ANY || c.guessed ? [] : [...c.occs], ts: c.t < 0 ? [] : [...c.ts || [c.t]], rain: c.rain, snow: c.snow, kind: S.wear?.kind || "either", mood: S.wear?.mood && typeof S.wear.mood === "object" ? { vibes: [...S.wear.mood.vibes || []], colour: S.wear.mood.colour || "any" } : { vibes: [], colour: "any" }, piece: S.around || null };
  const q = (title, body) => `<div class="wq"><p class="wqt">${title}</p>${body}</div>`;
  const draw = (el) => {
    el.querySelector("#wz").innerHTML = `<h2>What should I wear today?</h2>
      ${q('1. Where are you going? <span class="small">\xB7 pick any</span>', `<div class="chips">${S.meta.occasions.map((o) => `<button class="chip ${a.occs.includes(o) ? "on" : ""}" data-wo="${esc(o)}">${esc(o)}</button>`).join("")}</div>`)}
      ${q(`2. What's the weather? <span class="small">\xB7 pick any</span>`, `<div class="chips">${WEATHER.map(([, n], i) => `<button class="chip ${a.ts.includes(i) ? "on" : ""}" data-wt="${i}">${esc(n)}</button>`).join("")}<button class="chip ${a.rain ? "on" : ""}" data-wr="1">Rain</button><button class="chip ${a.snow ? "on" : ""}" data-wsn="1">Snow</button></div>`)}
      ${q("3. A saved outfit, or something new?", `<div class="chips">${[["saved", "One of my outfits"], ["new", "Something new"], ["either", "Either"]].map(([k, n]) => `<button class="chip ${a.kind === k ? "on" : ""}" data-wk="${k}">${n}</button>`).join("")}</div>`)}
      ${q('4. What vibe? <span class="small">\xB7 pick any, or none</span>', `<div class="chips">${VIBES.map(([k, n]) => `<button class="chip ${a.mood.vibes.includes(k) ? "on" : ""}" data-wv="${k}">${n}</button>`).join("")}</div>`)}
      ${q("5. What colours?", `<div class="chips">${COLOURS.map(([k, n]) => `<button class="chip ${a.mood.colour === k ? "on" : ""}" data-wc="${k}">${n}</button>`).join("")}</div>`)}
      ${q('6. Start from a piece? <span class="small">\xB7 optional</span>', `<div class="row" style="gap:8px">${a.piece ? `<span class="small grow">${esc(byId().get(a.piece)?.name || "Chosen piece")}</span><button class="btn sm ghost" data-wp="clear">Clear</button>` : '<span class="small grow">Any piece</span>'}<button class="btn sm" data-wp="pick">Choose a piece</button></div>`)}
      ${q('7. Who or where? <span class="small">\xB7 optional</span>', `<input type="text" id="wzWho" value="${esc(a.who || "")}" placeholder="e.g. dinner with Priya, team meeting"><p class="small">Outfits you last wore with the same people or place move down and get a note.</p>`)}
      <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Occasion, weather and saved or new decide which outfits count. Vibe and colours only re-order them. The top 5 show one at a time; See more options shows the rest. Pieces in the wash or tagged for other occasions are left out.</p></details>
      <p class="small" id="wzErr" aria-live="polite" style="color:var(--off)"></p>
      <div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn" id="wzC">Cancel</button><button class="btn pri" id="wzGo">Show me options</button></div>`;
    const redraw = () => {
      draw(el);
    };
    el.querySelectorAll("[data-wo]").forEach((b) => b.onclick = () => {
      const v = b.dataset.wo;
      a.occs = a.occs.includes(v) ? a.occs.filter((x) => x !== v) : [...a.occs, v];
      redraw();
    });
    el.querySelectorAll("[data-wt]").forEach((b) => b.onclick = () => {
      const v = +b.dataset.wt;
      a.ts = a.ts.includes(v) ? a.ts.filter((x) => x !== v) : [...a.ts, v].sort();
      redraw();
    });
    el.querySelectorAll("[data-wsn]").forEach((b) => b.onclick = () => {
      a.snow = !a.snow;
      redraw();
    });
    el.querySelectorAll("[data-wr]").forEach((b) => b.onclick = () => {
      a.rain = !a.rain;
      redraw();
    });
    el.querySelectorAll("[data-wk]").forEach((b) => b.onclick = () => {
      a.kind = b.dataset.wk;
      redraw();
    });
    el.querySelectorAll("[data-wv]").forEach((b) => b.onclick = () => {
      const v = b.dataset.wv;
      a.mood.vibes = a.mood.vibes.includes(v) ? a.mood.vibes.filter((x) => x !== v) : [...a.mood.vibes, v];
      redraw();
    });
    el.querySelectorAll("[data-wc]").forEach((b) => b.onclick = () => {
      a.mood.colour = b.dataset.wc;
      redraw();
    });
    el.querySelectorAll("[data-wp]").forEach((b) => b.onclick = () => {
      if (b.dataset.wp === "clear") {
        a.piece = null;
        return redraw();
      }
      el._close();
      S.wizA = a;
      pickItemSheet("Start from which piece?", (id) => {
        a.piece = id;
        wearWizard.resume(a);
      });
    });
    el.querySelector("#wzWho").oninput = (e) => {
      a.who = e.target.value;
    };
    el.querySelector("#wzC").onclick = () => el._close();
    el.querySelector("#wzGo").onclick = () => {
      if (!a.occs.length) {
        el.querySelector("#wzErr").textContent = "Pick at least one place you're going.";
        return;
      }
      S.meta.today = { date: todayStr(), occ: a.occs[0], occs: a.occs, t: a.ts.length ? a.ts[0] : -1, ts: a.ts.length > 1 ? a.ts : null, rain: a.rain, snow: a.snow, season: c.season, seasons: c.seasons };
      saveMeta("today");
      S.around = a.piece;
      S.wear = { kind: a.kind, mood: a.mood, who: (a.who || "").trim() };
      S.wearN = 6;
      S.wearGrid = false;
      S.olistKind = "wear";
      el._close();
      if (S.tab === "olist") renderOutfits(true);
      else go("olist");
    };
  };
  sheet(`<div id="wz"></div>`, (el, close) => {
    el._close = close;
    draw(el);
  });
  wearWizard.resume = (saved) => {
    S.wear = { kind: saved.kind, mood: saved.mood, who: (saved.who || "").trim() };
    S.around = saved.piece;
    S.meta.today = { ...S.meta.today || {}, date: todayStr(), occ: saved.occs[0] || c.occ, occs: saved.occs.length ? saved.occs : c.occs, t: saved.ts.length ? saved.ts[0] : -1, ts: saved.ts.length > 1 ? saved.ts : null, rain: saved.rain, snow: saved.snow };
    wearWizard();
  };
}
async function pickItemSheet(title, cb) {
  const list = Litems().filter((i) => i.category && !i.hidden && !["hair"].includes(i.category)).sort((a, b) => (a.category || "").localeCompare(b.category || ""));
  const th = await Promise.all(list.map(async (i) => `<button class="sthumb" data-pi="${esc(i.id)}" title="${esc(i.name || "")}"><img src="${await imgURL(i.id + "_thumb")}" alt="${esc(i.name || i.category)}"></button>`));
  sheet(`<h2>${esc(title)}</h2><div class="slot" style="flex-wrap:wrap;max-height:60vh;overflow:auto">${th.join("")}</div><div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn" id="piC">Cancel</button></div>`, (el, close) => {
    el.querySelector("#piC").onclick = close;
    el.querySelectorAll("[data-pi]").forEach((b) => b.onclick = () => {
      close();
      cb(b.dataset.pi);
    });
  });
}
async function renderPassed() {
  $("#title").textContent = "Passed on";
  $("#headx").innerHTML = "";
  const M = byId(), combos = (S.meta.rejected || []).map((sg) => ({ sg, ids: sg.split("+") })), looks = (S.meta.rejectedLooks || []).map((k) => {
    const [bid, es] = k.split("|");
    return { k, base: S.outfits.find((o) => o.id === bid), extras: (es || "").split("+").filter(Boolean) };
  });
  const gone = (ids) => ids.some((id) => !M.get(id));
  const tiles = [];
  for (const c of combos) tiles.push(`<div class="otile passed">${gone(c.ids) ? '<div class="collage cg empty small">A piece was deleted</div>' : await collage(c.ids)}<div class="ometa"><span class="grow small">New outfit</span></div><button class="btn sm" data-unc="${esc(c.sg)}">Bring back</button></div>`);
  for (const l of looks) tiles.push(`<div class="otile passed">${!l.base || gone(l.extras) ? '<div class="collage cg empty small">A piece or outfit was deleted</div>' : await lookPic(l.base, l.extras)}<div class="ometa"><span class="grow small">${l.base ? "New look of " + esc(outfitName(l.base)) : "New look"}</span></div><button class="btn sm" data-unl="${esc(l.k)}">Bring back</button></div>`);
  view.innerHTML = tiles.length ? `<p class="small">These won't be suggested again. Bring one back and it can show up in Ideas.</p><div class="ogrid">${tiles.join("")}</div>${tiles.length > 1 ? '<button class="btn ghost" id="unAll" style="margin-top:12px">Bring them all back</button>' : ""}` : '<p class="empty">Nothing passed on. Tap "Not for me" on an idea to hide it.</p>';
  const save = async () => {
    await saveMeta("rejected");
    await saveMeta("rejectedLooks");
    renderPassed();
  };
  view.querySelectorAll("[data-unc]").forEach((b) => b.onclick = () => {
    S.meta.rejected = S.meta.rejected.filter((x) => x !== b.dataset.unc);
    save();
    toast("Back in Ideas", 1200);
  });
  view.querySelectorAll("[data-unl]").forEach((b) => b.onclick = () => {
    S.meta.rejectedLooks = S.meta.rejectedLooks.filter((x) => x !== b.dataset.unl);
    save();
    toast("Back in Ideas", 1200);
  });
  $("#unAll") && ($("#unAll").onclick = async () => {
    if (!await ask("Bring everything back?", "All passed-on ideas can be suggested again.")) return;
    S.meta.rejected = [];
    S.meta.rejectedLooks = [];
    save();
  });
}
function notShownHTML(shownIds, c, M) {
  const shown = new Set(shownIds), STN = Object.fromEntries(STATUS);
  const nm = (p) => p.name || `${p.colours?.[0]?.hex ? colourName(hexToLab(p.colours[0].hex)) + " " : ""}${(CATNAME[p.realCat || p.category] || p.category).toLowerCase()}`;
  const why = (o) => {
    if (o.rejected) return "you chose not to have it suggested";
    const base2 = o.base.map((id) => M.get(id));
    if (!base2.length || base2.some((p) => !p)) return "one of its pieces was deleted";
    const off = base2.find((p) => p.hidden || p.status);
    if (off) return `${nm(off)} is ${off.hidden ? "hidden" : (STN[off.status] || off.status).toLowerCase()}`;
    if (!oneBottom(base2)) return "it has two bottoms";
    if (!oneTop(base2)) return 'it has two tops (tag one "Layering piece (goes over)")';
    if (!festOcc(c.occ) && base2.some(festOnly)) return "it has a festival-only piece, so it only shows for Festival / dress up";
    if (c.occ !== ANY && o.occasions?.length && !o.occasions.includes(c.occ)) return `it isn't tagged for ${c.occ}`;
    if (c.t >= 0 && o.weather?.length && !o.weather.includes(c.t)) return "its weather tags don't include this weather";
    {
      const tg = c.occ !== ANY && !o.occasions?.length && base2.find((p) => !occTagOK(p, c.occ));
      if (tg) return `${nm(tg)} is tagged for other occasions, not ${c.occ} (tag the outfit for ${c.occ} to include it)`;
    }
    if (c.occ !== ANY && !o.occasions?.length && scoreOutfit(base2, ctxFor(c)).dressOff) return `its pieces are dressier or more casual than ${c.occ} usually calls for (tag the outfit for ${c.occ} to include it)`;
    return "its pieces don't suit this weather or season";
  };
  const list = S.outfits.filter((o) => !o.parent && !shown.has(o.id));
  if (!list.length) return "";
  return `<div class="card"><b>${list.length} saved outfit${list.length === 1 ? "" : "s"} not shown</b>${list.map((o) => `<div class="row" style="margin-top:8px;gap:8px"><div class="grow"><b class="small">${esc(outfitName(o))}</b><p class="small" style="margin:0">${esc(why(o))}</p></div><button class="btn sm" data-nso="${esc(o.id)}">Open</button></div>`).join("")}</div>`;
}
var blendOrder = (score, rank2) => score + 0.5 * ((rank2 ?? score) - score);
function mixAdjust(o, W) {
  let adj = o.rating ? (o.rating / 2 - 3) * 3 : 0;
  {
    const f2 = feltOf(o);
    if (f2) adj += (f2.avg - 5.5) * 1.2 + (f2.last <= 3 ? -4 : 0);
  }
  if (favO(o)) adj += 4;
  const d = W.outfits.get(o.id);
  if (d == null) adj += Date.now() - (o.created || 0) > 14 * 864e5 ? 3 : 0;
  else if (d > 7 && d <= 21) adj -= 6;
  else if (d >= 30) adj += 4;
  return adj;
}
async function renderSaved(tabs) {
  S.sseason ??= "";
  S.socc ??= "";
  S.ssort ||= "fav";
  const M = byId(), W = wornMaps();
  const sf = (o) => (!S.sseason || (S.sseason === "-" ? !o.seasons?.length && !o.weather?.length : (o.seasons || []).includes(S.sseason) || (o.weather || []).some((t) => seasonsFor(t).includes(S.sseason) && !o.seasons?.length))) && (!S.socc || (S.socc === "-" ? !o.occasions?.length : o.occasions?.includes(S.socc)));
  const list = S.outfits.filter(sf);
  let order;
  if (S.ssort === "today") {
    const ctx = ctxFor(todayCtx());
    const rk = new Map(rankSaved(list, M, { ...ctx, occ: ANY, t: -1, seasonNow: ANY }, W.outfits).map((x) => [x.o.id, x.rank + mixAdjust(x.o, W)]));
    order = (a, b) => (rk.get(b.id) ?? -999) - (rk.get(a.id) ?? -999);
  } else if (S.ssort === "new") order = (a, b) => (b.created || 0) - (a.created || 0);
  else {
    const favs = (o) => outfitPieces(o, M).filter(favI).length;
    order = (a, b) => (favO(b) ? 1 : 0) - (favO(a) ? 1 : 0) || (b.rating || 0) - (a.rating || 0) || favs(b) - favs(a) || (b.created || 0) - (a.created || 0);
  }
  const bases = list.filter((o) => !o.parent).sort(order), lks = list.filter((o) => o.parent && extrasOf(o).length).sort(order);
  const occs = S.meta.occasions.filter((g) => S.outfits.some((o) => o.occasions?.includes(g)));
  const twN = twinGroups().groups.length;
  view.innerHTML = `${tabs}${twN ? `<button class="linkbtn small" id="twList" style="margin:0 0 8px">Similar outfits \xB7 ${twN} group${twN === 1 ? "" : "s"}${pendingGroups().length ? ` (${pendingGroups().length} to check)` : ""}</button>` : ""}${!S.outfits.length ? `<p class="empty">No saved outfits yet. Save one from Today, or tap "+ Outfit" to put one together or start from a photo of you.</p>` : `
    <div class="chips scroll" style="margin-bottom:6px"><span class="small" style="align-self:center;flex:none">Sort</span>${[["fav", "Favourites & rating"], ["today", "Best fit"], ["new", "Newest"]].map(([k, n]) => `<button class="chip ${S.ssort === k ? "on" : ""}" data-ssort="${k}">${n}</button>`).join("")}</div>
    <div class="chips scroll" style="margin-bottom:6px"><span class="small" style="align-self:center;flex:none">Occasion</span><button class="chip ${!S.socc ? "on" : ""}" data-socc="">Any</button>${occs.map((g) => `<button class="chip ${S.socc === g ? "on" : ""}" data-socc="${esc(g)}">${esc(g)}</button>`).join("")}<button class="chip ${S.socc === "-" ? "on" : ""}" data-socc="-">Not set</button></div>
    <div class="chips scroll" style="margin-bottom:6px"><span class="small" style="align-self:center;flex:none">Season</span>${[["", "Any"], ...SEASONS.map((x) => [x, x]), ["-", "Not set"]].map(([k, n]) => `<button class="chip ${S.sseason === k ? "on" : ""}" data-ssn="${k}">${n}</button>`).join("")}</div>
    <h2>Your outfits <span class="small">${bases.length}</span></h2>${bases.length ? '<div class="grid2" id="sgB"></div>' : '<p class="small">None match.</p>'}
    ${lks.length || S.outfits.some((o) => o.parent) ? `<h2>Styled looks <span class="small">${lks.length}</span></h2>${lks.length ? '<div class="grid2" id="sgL"></div>' : '<p class="small">None match.</p>'}` : '<details class="tip"><summary>\u24D8 Styled looks</summary><p class="small">Open an outfit and tap "+ Save these extras as a styled look" to keep a version with a specific layer, shoes and jewellery, with its own photos and rating.</p></details>'}`}`;
  view.querySelectorAll("[data-ot]").forEach((b) => b.onclick = () => {
    S.otab = b.dataset.ot;
    render();
  });
  view.querySelectorAll("[data-ssort]").forEach((b) => b.onclick = () => {
    S.ssort = b.dataset.ssort;
    render();
  });
  $("#twList") && ($("#twList").onclick = () => go("twins"));
  view.querySelectorAll("[data-socc]").forEach((b) => b.onclick = () => {
    S.socc = b.dataset.socc;
    render();
  });
  view.querySelectorAll("[data-ssn]").forEach((b) => b.onclick = () => {
    S.sseason = b.dataset.ssn;
    render();
  });
  for (const [box, arr] of [[$("#sgB"), bases], [$("#sgL"), lks]]) {
    if (!box) continue;
    for (const o of arr) {
      const el = document.createElement("button");
      el.className = "ocard";
      const par = o.parent ? S.outfits.find((b) => b.id === o.parent) : null, nk = o.parent ? 0 : looksOf(o).length;
      el.innerHTML = `${o.parent ? await lookPic(o) : await collage(outfitPieces(o).map((p) => p.id), baseCover(o))}<span class="small">${esc(outfitName(o))}${par ? ` <span class="small">of ${esc(outfitName(par))}</span>` : ""}${o.rating ? " \xB7 " + R10(o.rating) : ""}${nk ? ` \xB7 ${nk} look${nk > 1 ? "s" : ""}` : ""}${o.weather?.length ? " \xB7 " + o.weather.map((t) => WEATHER[t][1]).join("/") : ""}</span>`;
      {
        const sg = simGo(o);
        if (sg) el.insertAdjacentHTML("afterbegin", simTag(sg));
      }
      el.onclick = () => openOutfit(o);
      box.append(el);
    }
  }
}
function newOutfitSheet() {
  sheet(`<h2>New outfit</h2><div style="display:grid;gap:10px"><button class="btn pri" id="noPick">Choose pieces from my closet</button><button class="btn" id="noPhoto">Start from a photo of me</button></div>
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">With a photo, the app finds the pieces you're wearing and matches them to your closet. Anything new can be added straight from the photo. The photo becomes the outfit's picture; under it are Rotate, Light, Frame, Body check and Find pieces, and + Photo adds more.</p></details>`, (el, close) => {
    const blank = () => ({ id: uid(), created: Date.now(), base: [], chosen: { layer: null, shoes: null, bag: null, acc: [], hair: null }, slots: { layer: [], shoes: [], bag: [], acc: [], hair: [] }, occasions: [], photos: [], rating: null, name: "", notes: "" });
    el.querySelector("#noPick").onclick = () => {
      close();
      openOutfit(blank(), true);
      pickPieces(S.od.o, "base");
    };
    el.querySelector("#noPhoto").onclick = async () => {
      close();
      const [f2] = await pickPhoto();
      if (!f2) return;
      startFromPhoto(f2);
    };
  });
}
async function addPhoto(o, f2) {
  const c = await loadImage(f2, 1600), key2 = "op_" + uid();
  await db.put("images", await toBlob(c, "image/jpeg", 0.85), key2);
  o.photos.push({ key: key2, rating: null, added: Date.now() });
}
function openOutfit(o, isNew = false) {
  const c = structuredClone(o);
  c.slots.hair ||= [];
  c.chosen.hair ??= null;
  S.od = { o: c, isNew };
  go("outfit");
}
async function renderOutfit() {
  const od = S.od;
  if (!od) return setTab("outfits");
  const o = od.o, M = byId();
  $("#title").textContent = od.isNew && !o.parent ? "New outfit" : o.parent ? o.name || "Styled look" : o.name || "Outfit";
  const parent = o.parent ? S.outfits.find((b) => b.id === o.parent) : null, kids = !o.parent && !od.isNew ? looksOf(o) : [];
  const c = todayCtx(), occ = o.occasions?.[0] || c.occ;
  const pieces = outfitPieces(o, M);
  const r = pieces.length ? scoreOutfit(pieces, { ...ctxFor(c), occ, t: null }) : null;
  const th = async (id) => `<img src="${await imgURL(id + "_thumb")}" alt="">`;
  const slotRow = async ([k, label2]) => {
    const opts = o.slots[k] || [];
    const isOn = (id) => k === "acc" ? o.chosen.acc.includes(id) : o.chosen[k] === id;
    const fitWith = o.base.map((id) => M.get(id)).concat(M.get(o.chosen.layer)).filter(Boolean);
    const badge = (id) => {
      if (!["shoes", "bag", "acc"].includes(k) || !fitWith.length || !M.get(id)) return "";
      const a = accentScore(M.get(id), fitWith, ctxFor(c));
      return `<span class="sbadge ${klass(a.score)}" title="${esc(a.reasons.join(", "))}">${a.score}</span>`;
    };
    return `<div class="tagrow"><label>${label2} <span class="small">\xB7 ${!o.parent && !od.isNew ? "try it on, then save as a styled look" : "tap to wear, \u270E to edit"}</span></label><div class="slot">${(await Promise.all(opts.map(async (id) => M.get(id) ? `<span class="sthwrap"><button class="sthumb ${isOn(id) ? "on" : ""}" data-slot="${k}" data-id="${id}">${await th(id)}${badge(id)}</button><button class="pen" data-edit="${id}" aria-label="Edit this piece">\u270E</button></span>` : ""))).join("")}<button class="sthumb add" data-manage="${k}">${opts.length ? "Edit" : "+ Add"}</button></div></div>`;
  };
  const __h = `
    ${await outfitHeroHTML(o, od, r)}
    ${!o.parent && !oneTop(o.base.map((id) => byId().get(id)).filter(Boolean)) ? `<div class="card nudge"><div class="grow"><b>Two tops in the main pieces</b><p class="small">A sweater counts as a top unless it's tagged "Layering piece (goes over)". Tap Edit under Main pieces and keep one, or tag the one that goes over. Until then this outfit won't be suggested on Today.</p></div></div>` : ""}
    ${parent && !extrasOf(o).length ? `<div class="card nudge"><div class="grow"><b>No extras yet</b><p class="small">Pick them under Extras below. Not in your closet yet? ${o.photos.length ? "Tap Find pieces under the photo to cut them out of it as new items, or add them to your closet later." : "Add a photo and cut them out of it, or add them later."}</p></div></div>` : ""}
    ${parent ? `<div class="card nudge">${coverOf(parent) ? `<img class="parthumb" src="${await imgURL(coverOf(parent))}" alt="Base outfit photo">` : ""}<div class="grow"><b>Styled look</b><p class="small">of ${esc(outfitName(parent))}. Main pieces come from that outfit; this look keeps its own extras, photos and rating.</p></div><button class="btn sm" id="openParent">Open outfit</button></div>` : ""}
    <div class="card youblk osec"><div class="tagrow" style="margin:0"><div class="sechd"><b>Your rating and favourite</b></div><div class="row">${rate10("or", o.rating)}<button class="chip ${favO(o) ? "on" : ""}" id="ofavT">${favO(o) ? "\u2665 Favourite" : "\u2661 Favourite"}</button></div>${o.fav == null && autoFavO(o) ? '<p class="small" style="margin:4px 0 0">Added to favourites for you: rated highly or worn a lot.</p>' : ""}</div>
      ${o.rating || !r ? "" : (() => {
    const m = model(), L = learnedFor(pieces, o.photos.find((p) => p.analysis)?.analysis);
    return L && L.used ? `<p class="small">Not rated yet. <span class="likely">Likely rating <b>${likely10(L, m)}/10</b> \xB7 a guess from ${m.n} of your ratings</span></p>` : `<p class="small">Not rated yet.${m.n < MIN_EXAMPLES ? ` A likely rating starts after ${MIN_EXAMPLES} rated outfits or wears (${m.n} so far).` : ""}</p>`;
  })()}
    ${(() => {
    const f2 = feltOf(o);
    return f2 ? `<div class="feltrow"><b>When you wore it</b> <span class="small">\xB7 ${wearFlags(o)}${esc(feltLine(f2))}${f2.count > 1 && f2.last <= 3 ? " \xB7 last time wasn't great" : ""}</span></div>` : "";
  })()}
    ${(() => {
    const n = pastNotes(o.base || [], o.id)[0];
    return n ? `<p class="small lastnote">Last note when you wore this, ${esc(niceDate(n.date))}: \u201C${esc(n.note)}\u201D</p>` : "";
  })()}
    </div>
    ${r ? `<details class="fold" ${S.scoreOpen ? "open" : ""} data-fold="score"><summary><b>Why this score</b><span class="small grow"> \xB7 <b class="${klass(r.score)}">${r.score}</b> \xB7 harmony, palette, contrast, styling</span><span class="ctxchg">\u25BE</span></summary><div style="padding:8px 0">${partsHTML(r)}<p class="small">${esc(r.reasons.join(" \xB7 "))}</p></div></details>` : ""}
    <div class="card osec"><div class="sechd"><b>Main pieces</b><span class="small"> \xB7 tap one to edit it</span></div><div class="slot">${(await Promise.all(o.base.map(async (id) => M.get(id) ? `<button class="sthumb on" data-edit="${id}" aria-label="Edit this piece">${await th(id)}<span class="pen">\u270E</span></button>` : ""))).join("")}<button class="sthumb add" data-manage="base" ${o.parent ? "hidden" : ""}>${o.base.length ? "Edit" : "+ From my closet"}</button></div>
      ${!o.base.length ? `<p class="small">${o.photos.length ? "Find pieces, under the photo, outlines what you're wearing, matches it to your closet, and lets you add anything new straight from the photo." : "Pieces come from your closet. If they're not in it yet, add a photo of you in the outfit and use Find pieces under it, or add them from the picker."}</p>` : ""}</div>
    <details class="fold" ${o.parent || od.isNew || S.extrasOpen ? "open" : ""} data-fold="extras"><summary><b>Extras</b><span class="small grow"> \xB7 layer, shoes, bag, jewellery, hair${extrasOf(o).length ? ` \xB7 ${extrasOf(o).length} picked` : ""}</span><span class="ctxchg">\u25BE</span></summary>
    ${(await Promise.all(SLOTS.map(slotRow))).join("")}
    </details>
    <div class="row" style="margin:4px 0 8px"><button class="btn pri grow" id="tryOn">Try on and swap</button><button class="btn" id="shareO">Share picture</button></div>
    ${!od.isNew ? (() => {
    const g = groupOf(o);
    if (!g) return `<div class="card osec twline"><div class="row"><div class="grow"><div class="sechd"><b>Similar outfits</b></div><span class="small">Got outfits that are basically this one?</span></div><button class="btn sm" id="ofSim">Find similar</button></div></div>`;
    const me = o.parent || o.id;
    return `<div class="card osec twline"><div class="row"><b class="grow">${g.go?.id === me ? "Your go-to" : g.go ? `Similar to ${esc(outfitName(g.go))}` : "Near-identical outfits"}</b><button class="btn sm" id="ofGrp">${g.go && !g.better ? "See group" : "Pick go-to"}</button></div><p class="small">${g.os.length} outfits in this group${g.better ? ` \xB7 you rate ${esc(outfitName(g.better))} higher than the go-to` : !g.go ? " \xB7 no go-to picked yet" : ""}.</p></div>`;
  })() : ""}
    <details class="fold" ${od.isNew || S.detailsOpen ? "open" : ""} data-fold="details"><summary><b>Details</b><span class="small grow"> \xB7 hair, weather, seasons, occasions, name, notes</span><span class="ctxchg">\u25BE</span></summary>
    <div class="tagrow"><label>Hair with this outfit</label><div class="chips">${hairOpts().map((h) => `<button class="chip ${o.hair === h ? "on" : ""}" data-oh="${esc(h)}">${esc(h)}</button>`).join("")}<button class="chip ghostchip" id="addHair">+ Add</button></div>${(() => {
    const t = hairTip(o, pieces);
    return t ? `<p class="small" style="margin-top:6px">${esc(t)}</p>` : "";
  })()}</div>
    <div class="tagrow"><label>Weather it works for</label><div class="chips">${WEATHER.map(([, n, rr], t) => `<button class="chip ${(o.weather || []).includes(t) ? "on" : ""}" data-ow="${t}">${n} <span class="tag">${rr}</span></button>`).join("")}</div>
      ${(() => {
    const sug = weatherFit(o, M);
    return sug.length ? `<p class="small" style="margin-top:6px">From its pieces and layer swaps: ${sug.map((t) => WEATHER[t][1]).join(", ")}. ${JSON.stringify(sug) !== JSON.stringify([...o.weather || []].sort()) ? '<button class="btn sm" id="useWx">Use this</button>' : ""}</p>` : o.base.length ? '<p class="small" style="margin-top:6px">Add warmth to its pieces (or a layer swap) for a suggestion.</p>' : "";
  })()}</div>
    <div class="tagrow"><label>Seasons</label><div class="chips">${SEASONS.map((x) => `<button class="chip ${(o.seasons || []).includes(x) ? "on" : ""}" data-os="${x}">${x}</button>`).join("")}</div></div>
    <div class="tagrow"><label>Occasions</label><div class="chips">${S.meta.occasions.map((x) => `<button class="chip ${o.occasions.includes(x) ? "on" : ""}" data-oo="${esc(x)}">${esc(x)}</button>`).join("")}</div></div>
    <div class="tagrow"><label for="oname">Name (optional)</label><input type="text" id="oname" value="${esc(o.name)}" placeholder="e.g. Teal knit + rust skirt"></div>
    <div class="tagrow"><label for="onotes">Notes</label><textarea id="onotes">${esc(o.notes)}</textarea></div>
    </details>
    ${!o.parent && !od.isNew ? `<div class="osep"><span>Styled looks</span></div>` : ""}
    ${!o.parent && !od.isNew ? `<div class="tagrow"><label><span class="small">This outfit with shoes, layers and jewellery</span></label>${await looksCarousel(o)}</div>` : ""}
    ${!o.parent && !od.isNew && o.base.length ? `<details class="fold" ${S.lookIdeasOpen ? "open" : ""} data-fold="lookideas"><summary><b>Show ideas</b><span class="small grow"> \xB7 new styled looks for this outfit</span><span class="ctxchg">\u25BE</span></summary>${await lookIdeasHTML(o)}</details>` : ""}
    ${!od.isNew ? `<div class="osep"></div>` : ""}
    ${!od.isNew ? `<button class="btn danger" id="odel">${o.parent ? "Delete styled look" : "Delete outfit"}</button>` : ""}
    <div class="foot"><button class="btn" id="oback">${od.isNew ? "Cancel" : "Back"}</button><button class="btn" id="owear">Wearing it today</button><button class="btn pri" id="osave">${!o.parent && extrasSig(o) ? "Save as styled look" : "Save"}</button></div>`;
  if (S.tab !== "outfit" || S.od !== od) return;
  view.innerHTML = __h;
  const keep = (fn) => () => {
    fn();
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  };
  view.querySelectorAll("[data-slot]").forEach((b) => b.onclick = keep(() => {
    const k = b.dataset.slot, id = b.dataset.id;
    if (k === "acc") o.chosen.acc = o.chosen.acc.includes(id) ? o.chosen.acc.filter((x) => x !== id) : [...o.chosen.acc, id];
    else o.chosen[k] = o.chosen[k] === id ? null : id;
  }));
  view.querySelectorAll("[data-manage]").forEach((b) => b.onclick = () => pickPieces(o, b.dataset.manage));
  $("#openParent") && ($("#openParent").onclick = () => openOutfit(parent));
  bindCarousel(view, () => {
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  });
  view.querySelectorAll("details[data-fold]").forEach((d) => d.addEventListener("toggle", () => {
    const k = d.dataset.fold;
    if (k === "extras") S.extrasOpen = d.open;
    else if (k === "score") S.scoreOpen = d.open;
    else if (k === "lookideas") S.lookIdeasOpen = d.open;
    else S.detailsOpen = d.open;
  }));
  view.querySelectorAll("[data-idea]").forEach((b) => b.onclick = async () => {
    const idea = (od.ideas || [])[+b.dataset.idea];
    if (!idea) return;
    if (b.dataset.act === "try") {
      S.extrasOpen = true;
      o.chosen = structuredClone(idea.chosen);
      for (const k of ["layer", "shoes", "bag", "hair"]) if (o.chosen[k] && !o.slots[k].includes(o.chosen[k])) o.slots[k].push(o.chosen[k]);
      for (const id of o.chosen.acc) if (!o.slots.acc.includes(id)) o.slots.acc.push(id);
      scrollTo(0, 0);
      renderOutfit();
      toast("Extras picked. Save as styled look to keep it.", 2400);
      return;
    }
    const lk = await makeLook(o, idea.chosen, { name: idea.label, weather: idea.t >= 0 ? [idea.t] : [...o.weather || []], occasions: idea.occ ? [idea.occ] : [...o.occasions || []] });
    toast(`Saved ${lk.name}`);
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  });
  $("#newLook") && ($("#newLook").onclick = async () => {
    if (!extrasSig(o)) {
      toast("Pick a layer, shoes, bag or jewellery first");
      return;
    }
    if (kids.some((k) => extrasSig(k) === extrasSig(o))) {
      toast("A styled look with these extras already exists");
      return;
    }
    renameSheet("Name this styled look", nextLookName(o), async (v) => {
      const lk = await makeLook(o, o.chosen, { name: v, rating: null });
      toast(`Saved ${lk.name}`);
      openOutfit(lk);
    });
  });
  view.querySelectorAll("[data-edit]").forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    openItem(b.dataset.edit);
  });
  view.querySelectorAll("[data-pdel]").forEach((b) => b.onclick = keep(() => {
    const i = +b.dataset.pdel;
    o.photos.splice(i, 1);
    if ((o.cover || 0) === i) {
      o.cover = 0;
      o.coverKey = null;
    } else if ((o.cover || 0) > i) o.cover--;
  }));
  view.querySelectorAll("[data-prot]").forEach((b) => b.onclick = () => rotateOutfitPhoto(o, +b.dataset.prot, () => {
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  }));
  view.querySelectorAll("[data-pcrop]").forEach((b) => b.onclick = () => cropSheet(o, +b.dataset.pcrop, () => {
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  }));
  view.querySelectorAll("[data-or]").forEach((b) => b.onclick = keep(() => {
    o.rating = o.rating === +b.dataset.or ? null : +b.dataset.or;
  }));
  $("#ofavT") && ($("#ofavT").onclick = keep(() => {
    o.fav = !favO(o);
  }));
  $("#addHair").onclick = () => addOption("hair", () => renderOutfit());
  view.querySelectorAll("[data-ow]").forEach((b) => b.onclick = keep(() => {
    const t = +b.dataset.ow;
    o.weather = (o.weather || []).includes(t) ? o.weather.filter((x) => x !== t) : [...o.weather || [], t].sort();
  }));
  view.querySelectorAll("[data-os]").forEach((b) => b.onclick = keep(() => {
    const x = b.dataset.os;
    o.seasons = (o.seasons || []).includes(x) ? o.seasons.filter((y) => y !== x) : [...o.seasons || [], x];
  }));
  $("#useWx") && ($("#useWx").onclick = keep(() => {
    o.weather = weatherFit(o, M);
    const map = [["Summer"], ["Summer"], ["Spring", "Fall"], ["Fall", "Winter"], ["Winter"]];
    if (!o.seasons?.length) o.seasons = [...new Set(o.weather.flatMap((t) => map[t]))];
  }));
  view.querySelectorAll("[data-oh]").forEach((b) => b.onclick = keep(() => {
    o.hair = o.hair === b.dataset.oh ? null : b.dataset.oh;
    S.model = null;
  }));
  view.querySelectorAll("[data-oo]").forEach((b) => b.onclick = keep(() => {
    const x = b.dataset.oo;
    o.occasions = o.occasions.includes(x) ? o.occasions.filter((y) => y !== x) : [...o.occasions, x];
  }));
  $("#shareO").onclick = () => {
    if (!o.base.length) {
      toast("Add the main pieces first");
      return;
    }
    shareOutfit(o);
  };
  $("#tryOn").onclick = () => {
    if (!o.base.length) {
      toast("Add the main pieces first");
      return;
    }
    S.tb = { o };
    go("tryon");
  };
  $("#addPh").onclick = async () => {
    const [f2] = await pickPhoto();
    if (!f2) return;
    if (!o.parent && !od.isNew && !extrasSig(o)) {
      const which = await choose("Where does this photo go?", [["base", "This outfit, just the main pieces"], ["look", "A new styled look", "With shoes, layers or jewellery, even ones not in your closet yet"]]);
      if (!which) return;
      if (which === "look") {
        const lk = await makeLook(o, EMPTY(), { pending: true });
        await addPhoto(lk, f2);
        await db.put("outfits", lk);
        toast(`Saved on a new styled look, ${lk.name}. Add its extras from your closet, or tap Find pieces to cut them out of the photo.`, 5e3);
        openOutfit(lk);
        return;
      }
    }
    if (!o.parent && !od.isNew && extrasSig(o)) {
      const lk = await makeLook(o, o.chosen);
      await addPhoto(lk, f2);
      await db.put("outfits", lk);
      toast(`Photo saved on a new styled look, ${lk.name}, with the extras picked`);
      o.chosen = EMPTY();
      openOutfit(lk);
      return;
    }
    await addPhoto(o, f2);
    renderOutfit();
  };
  view.querySelectorAll("[data-pv]").forEach((b) => b.onclick = () => {
    S.pv = { o, i: +b.dataset.pv };
    go("photo");
  });
  view.querySelectorAll("[data-pfind]").forEach((b) => b.onclick = () => startFromPhoto(null, od, +b.dataset.pfind));
  view.querySelectorAll("[data-opi]").forEach((b) => b.onclick = () => {
    S.opi = { id: o.id, i: +b.dataset.opi };
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  });
  view.querySelectorAll("[data-plight]").forEach((b) => b.onclick = () => photoColourSheet(o, +b.dataset.plight, async () => {
    if (!od.isNew) await db.put("outfits", o);
    const y = scrollY;
    renderOutfit().then(() => scrollTo(0, y));
  }));
  const todo = o.photos.filter((p) => !p.analysis || !p.analysis.error && (p.analysis.v || 1) < 2);
  if (todo.length && !od.analysing) {
    od.analysing = true;
    (async () => {
      for (const p of todo) {
        try {
          await analysePhoto(p);
        } catch (e) {
          p.analysis = { error: "Analysis could not run: " + e.message };
        }
      }
      od.analysing = false;
      autoLearnShape();
      if (!od.isNew) await db.put("outfits", o);
      if (S.tab === "outfit" && S.od === od) {
        const y = scrollY;
        await renderOutfit();
        scrollTo(0, y);
      }
    })();
  }
  $("#oname").oninput = (e) => o.name = e.target.value;
  $("#onotes").oninput = (e) => o.notes = e.target.value;
  const save = async () => {
    S.model = null;
    if (!o.base.length) {
      toast("Add at least one main piece");
      return false;
    }
    o.updated = Date.now();
    S.model = null;
    if (!o.parent && extrasSig(o)) {
      if (od.isNew) {
        const had = baseFor(o.base), b = await ensureBase(o);
        o.parent = b.id;
        o.name ||= nextLookName(b);
        toast(had ? `Saved as a styled look of ${outfitName(b)}` : "Saved: base outfit and a styled look");
      } else {
        if (looksOf(o).some((k) => extrasSig(k) === extrasSig(o)) && !o.photos.length) {
          toast("A styled look with these extras already exists");
          return false;
        }
        const lk = await makeLook(o, o.chosen, { rating: null });
        o.chosen = EMPTY();
        await db.put("outfits", o);
        toast(`Saved as ${lk.name}`);
        return lk;
      }
    } else if (od.isNew && !o.parent && baseFor(o.base)) {
      toast("Already saved");
      return baseFor(o.base);
    }
    if (!o.parent) {
      for (const k of looksOf(o)) if (sig(k.base) !== sig(o.base)) {
        k.base = [...o.base];
        await db.put("outfits", k);
      }
    }
    await db.put("outfits", o);
    const i = S.outfits.findIndex((x) => x.id === o.id);
    if (i >= 0) S.outfits[i] = o;
    else S.outfits.unshift(o);
    od.isNew = false;
    return o;
  };
  $("#osave").onclick = async () => {
    if (await save()) {
      toast("Outfit saved");
      history.back();
    }
  };
  $("#ofSim") && ($("#ofSim").onclick = () => findSimilarSheet(S.outfits.find((x) => x.id === (o.parent || o.id))));
  $("#ofGrp") && ($("#ofGrp").onclick = () => groupSheet(null, o.parent || o.id));
  $("#owear").onclick = async () => {
    const s = await save();
    if (s) {
      await logWear(s, outfitPieces(s).map((p) => p.id));
      history.back();
    }
  };
  $("#oback").onclick = () => history.back();
  $("#odel") && ($("#odel").onclick = async () => {
    const ks = o.parent ? [] : looksOf(o);
    if (await ask(o.parent ? "Delete this styled look?" : "Delete this outfit?", `The pieces stay in your closet. Photos attached to ${ks.length ? `this outfit and its ${ks.length} styled look${ks.length > 1 ? "s" : ""}` : "it"} are removed.`, "Delete", "Keep", true)) {
      for (const z of [o, ...ks]) {
        for (const p of z.photos || []) await db.del("images", p.key);
        if (z.coverKey) await db.del("images", z.coverKey);
        await db.del("outfits", z.id);
      }
      S.outfits = S.outfits.filter((x) => x.id !== o.id && !ks.includes(x));
      history.back();
    }
  });
}
function itemCropSheet(ed) {
  const W = ed.img.width, H = ed.img.height;
  let r = null;
  sheet(`<h2>Crop</h2><p class="small">Drag across the part you want to keep.</p>
    <div style="position:relative;touch-action:none;margin-top:8px"><canvas id="icCv" style="width:100%;display:block;border-radius:14px;background:#EDE6DA"></canvas></div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="icR">Start again</button><span class="grow"></span><button class="btn" id="icC">Cancel</button><button class="btn pri" id="icS">Crop</button></div>`, (el, close) => {
    const cv = el.querySelector("#icCv");
    cv.width = W;
    cv.height = H;
    const x = cv.getContext("2d");
    const draw = () => {
      x.clearRect(0, 0, W, H);
      x.drawImage(ed.cut || ed.img, 0, 0, W, H);
      if (!r) return;
      const [a, b, c, d] = [Math.min(r.x0, r.x1), Math.min(r.y0, r.y1), Math.abs(r.x1 - r.x0), Math.abs(r.y1 - r.y0)];
      x.fillStyle = "rgba(46,42,37,.55)";
      x.fillRect(0, 0, W, b);
      x.fillRect(0, b + d, W, H - b - d);
      x.fillRect(0, b, a, d);
      x.fillRect(a + c, b, W - a - c, d);
      x.strokeStyle = "#fff";
      x.lineWidth = Math.max(2, W / 200);
      x.strokeRect(a, b, c, d);
    };
    draw();
    const pt = (e) => {
      const b = fitRect(cv);
      return [Math.max(0, Math.min(W, (e.clientX - b.left) / b.width * W)), Math.max(0, Math.min(H, (e.clientY - b.top) / b.height * H))];
    };
    let down = false;
    cv.addEventListener("pointerdown", (e) => {
      const [px, py] = pt(e);
      r = { x0: px, y0: py, x1: px, y1: py };
      down = true;
      cv.setPointerCapture(e.pointerId);
      draw();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!down) return;
      [r.x1, r.y1] = pt(e);
      draw();
    });
    const up = () => {
      down = false;
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    el.querySelector("#icR").onclick = () => {
      r = null;
      draw();
    };
    el.querySelector("#icC").onclick = close;
    el.querySelector("#icS").onclick = () => {
      if (!r) {
        toast("Drag across the part to keep first");
        return;
      }
      const sx = Math.round(Math.min(r.x0, r.x1)), sy = Math.round(Math.min(r.y0, r.y1)), sw = Math.round(Math.abs(r.x1 - r.x0)), sh = Math.round(Math.abs(r.y1 - r.y0));
      if (sw < 20 || sh < 20) {
        toast("That area is too small");
        return;
      }
      const img = canvas(sw, sh);
      img.getContext("2d").drawImage(ed.img, sx, sy, sw, sh, 0, 0, sw, sh);
      const m = new Float32Array(sw * sh);
      for (let y = 0; y < sh; y++) for (let xx = 0; xx < sw; xx++) m[y * sw + xx] = ed.mask ? ed.mask[(sy + y) * W + sx + xx] : 1;
      snapshot(ed);
      ed.src = null;
      ed.wbBase = ed.wbK = ed.adj = null;
      ed.img = img;
      ed.mask = m;
      ed.cut = renderCutout(img, m);
      if (!ed.item.colours?.some((c) => c.picked)) ed.item.colours = coloursFromCutout(img, m);
      ed.status = "Cropped. Tap Save to keep it.";
      close();
      renderEdit();
    };
  });
}
function rotateCanvas(src, turns, fine, smooth = true) {
  turns = (turns % 4 + 4) % 4;
  const W0 = src.width, H0 = src.height, sw = turns % 2 ? H0 : W0, sh = turns % 2 ? W0 : H0;
  const c = canvas(sw, sh), x = c.getContext("2d");
  x.imageSmoothingEnabled = smooth;
  const t = fine * Math.PI / 180, s = fine ? Math.abs(Math.cos(t)) + Math.abs(Math.sin(t)) * Math.max(sw / sh, sh / sw) : 1;
  x.translate(sw / 2, sh / 2);
  x.rotate(turns * Math.PI / 2 + t);
  x.scale(s, s);
  x.drawImage(src, -W0 / 2, -H0 / 2);
  return c;
}
function rotateMask(mask, W, H, turns, fine) {
  const m = canvas(W, H), mx = m.getContext("2d"), d = mx.createImageData(W, H);
  for (let p = 0; p < mask.length; p++) {
    const v = Math.round(mask[p] * 255);
    d.data[p * 4] = d.data[p * 4 + 1] = d.data[p * 4 + 2] = v;
    d.data[p * 4 + 3] = 255;
  }
  mx.putImageData(d, 0, 0);
  const r = rotateCanvas(m, turns, fine), rd = r.getContext("2d").getImageData(0, 0, r.width, r.height).data, out = new Float32Array(r.width * r.height);
  for (let p = 0; p < out.length; p++) out[p] = rd[p * 4] / 255;
  return out;
}
function rotateSheet(src, onApply) {
  let turns = 0, fine = 0;
  const k = Math.min(1, 700 / Math.max(src.width, src.height)), small = canvas(Math.round(src.width * k), Math.round(src.height * k));
  small.getContext("2d").drawImage(src, 0, 0, small.width, small.height);
  sheet(`<h2>Rotate</h2><div class="row"><button class="btn grow" id="rtL">\u21BA Turn left</button><button class="btn grow" id="rtR">\u21BB Turn right</button></div>
    <div style="position:relative;margin-top:10px"><canvas id="rtCv" style="width:100%;max-height:52vh;object-fit:contain;display:block;border-radius:14px;background:#EDE6DA"></canvas></div>
    <label class="small" for="rtF" style="display:block;margin-top:10px">Straighten <b id="rtV">0\xB0</b> \xB7 line up the grid with a wall, door or mirror edge</label>
    <input type="range" id="rtF" min="-20" max="20" step="0.5" value="0" style="width:100%">
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="rtZ">Reset</button><span class="grow"></span><button class="btn" id="rtC">Cancel</button><button class="btn pri" id="rtS">Save</button></div>`, (el, close) => {
    const cv = el.querySelector("#rtCv");
    const draw = () => {
      const r = rotateCanvas(small, turns, fine);
      cv.width = r.width;
      cv.height = r.height;
      const x = cv.getContext("2d");
      x.drawImage(r, 0, 0);
      if (fine) {
        x.strokeStyle = "rgba(255,255,255,.75)";
        x.lineWidth = 1;
        for (let i = 1; i < 6; i++) {
          x.beginPath();
          x.moveTo(r.width * i / 6, 0);
          x.lineTo(r.width * i / 6, r.height);
          x.moveTo(0, r.height * i / 6);
          x.lineTo(r.width, r.height * i / 6);
          x.stroke();
        }
      }
      el.querySelector("#rtV").textContent = `${fine > 0 ? "+" : ""}${fine}\xB0`;
    };
    draw();
    el.querySelector("#rtL").onclick = () => {
      turns--;
      draw();
    };
    el.querySelector("#rtR").onclick = () => {
      turns++;
      draw();
    };
    el.querySelector("#rtF").oninput = (e) => {
      fine = +e.target.value;
      draw();
    };
    el.querySelector("#rtZ").onclick = () => {
      turns = 0;
      fine = 0;
      el.querySelector("#rtF").value = 0;
      draw();
    };
    el.querySelector("#rtC").onclick = close;
    el.querySelector("#rtS").onclick = async () => {
      close();
      if ((turns % 4 + 4) % 4 || fine) await onApply(turns, fine);
    };
  });
}
async function outfitHeroHTML(o, od, r) {
  const n = o.photos.length, i = Math.min(S.opi?.id === o.id ? S.opi.i : o.cover || 0, Math.max(0, n - 1)), p = o.photos[i];
  const badges = `${r ? `<span class="hscore ${klass(r.score)}">${r.score}</span>` : ""}${o.rating ? `<span class="ostars hstars">${R10(o.rating)}</span>` : ""}`;
  if (!n) return `${o.base.length && !od.isNew ? `<div class="herobig opicw">${o.parent ? await lookPic(o) : await collage(o.base)}${badges}</div>` : ""}
    <div class="row" style="margin:6px 0"><button class="btn grow" id="addPh">\u{1F4F7} Add a photo of you in it</button></div>`;
  const src = i === (o.cover || 0) && o.coverKey ? o.coverKey : p.key, a = p.analysis;
  const tag = a ? a.error ? "No body found" : a.face?.score != null ? `face ${a.face.score}` : "Analysed" : "Analysing\u2026";
  return `<div class="coverbig opicw"><img src="${await imgURL(src)}" alt="Outfit photo ${i + 1}" data-pv="${i}" role="button" tabindex="0">${badges}${n > 1 ? `<span class="phcount">${i + 1} / ${n}</span>` : ""}</div>
    <div class="phedit herotools"><button class="btn sm" data-prot="${i}">\u21BB Rotate</button><button class="btn sm" data-plight="${i}">\u2600 Light</button><button class="btn sm" data-pcrop="${i}">${n > 1 && (o.cover || 0) !== i ? "Use as picture" : "Frame"}</button><button class="btn sm" data-pv="${i}">Body check <span class="small">\xB7 ${esc(tag)}</span></button><button class="btn sm" data-pfind="${i}">Find pieces</button><button class="btn sm ghost danger" data-pdel="${i}">Remove</button></div>
    <div class="slot herothumbs">${n > 1 ? (await Promise.all(o.photos.map(async (q, k) => `<button class="sthumb ${k === i ? "on" : ""}" data-opi="${k}"><img src="${await imgURL(k === (o.cover || 0) && o.coverKey ? o.coverKey : q.key)}" alt="Photo ${k + 1}"></button>`))).join("") : ""}<button class="sthumb add" id="addPh">+ Photo</button></div>
    ${!o.parent && !od.isNew ? '<p class="small" style="margin:0 0 6px">With extras picked below, a new photo goes on a new styled look.</p>' : ""}`;
}
function keepPrev(p, key2) {
  if (p.prevKey) {
    db.del("images", p.prevKey).catch(() => {
    });
    dropURL(p.prevKey);
  }
  p.prevKey = p.key;
  dropURL(p.key);
  p.key = key2;
  delete p.analysis;
}
function dropCover(o, i) {
  if ((o.cover || 0) === i && o.coverKey) {
    db.del("images", o.coverKey).catch(() => {
    });
    dropURL(o.coverKey);
    delete o.coverKey;
  }
}
async function photoColourSheet(o, i, done) {
  const p = o.photos[i], b = await db.get("images", p.key);
  if (!b) return;
  const full = await loadImage(b, 1600), sm = await loadImage(b, 600), a = { b: 0, w: 0, t: 0, s: 0 };
  const gains = () => {
    const f2 = 1 + a.b / 100;
    return [f2 * (1 + a.w / 150), f2 * (1 - a.t / 150), f2 * (1 - a.w / 150)];
  };
  sheet(`<h2>Adjust colour</h2><canvas id="pcv" style="width:100%;max-height:42vh;object-fit:contain;border-radius:12px"></canvas>
    ${ADJ.map(([k, n, lo, hi, mn, mx]) => `<div class="adjrow"><label for="pa_${k}">${n}</label><div class="adjs"><span class="small">${lo}</span><input type="range" id="pa_${k}" data-pa="${k}" min="${mn}" max="${mx}" step="2" value="0"><span class="small">${hi}</span></div></div>`).join("")}
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="paC">Cancel</button><button class="btn pri" id="paS">Save</button></div>`, (el, close) => {
    const cv = el.querySelector("#pcv");
    cv.width = sm.width;
    cv.height = sm.height;
    const draw = () => cv.getContext("2d").drawImage(applyAdjust(sm, gains(), 1 + a.s / 100), 0, 0);
    draw();
    let raf = 0;
    el.querySelectorAll("[data-pa]").forEach((s) => s.oninput = () => {
      a[s.dataset.pa] = +s.value;
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        draw();
      });
    });
    el.querySelector("#paC").onclick = close;
    el.querySelector("#paS").onclick = async () => {
      const key2 = "op_" + uid();
      await db.put("images", await toBlob(applyAdjust(full, gains(), 1 + a.s / 100), "image/jpeg", 0.9), key2);
      keepPrev(p, key2);
      dropCover(o, i);
      close();
      toast("Saved", 1200);
      done?.();
    };
  });
}
async function rotateOutfitPhoto(o, i, done) {
  const p = o.photos[i], b = await db.get("images", p.key);
  if (!b) return;
  const im = await loadImage(b, 1600);
  rotateSheet(im, async (turns, fine) => {
    const r = rotateCanvas(im, turns, fine), key2 = "op_" + uid();
    await db.put("images", await toBlob(r, "image/jpeg", 0.88), key2);
    keepPrev(p, key2);
    delete p.crop;
    dropCover(o, i);
    if (!S.od?.isNew && S.outfits.some((x) => x.id === o.id)) await db.put("outfits", o);
    toast("Rotated", 1200);
    done?.();
  });
}
async function cropSheet(o, i, done) {
  const p = o.photos[i];
  const b = await db.get("images", p.key);
  if (!b) return;
  const im = await loadImage(b, 1600), W = im.width, H = im.height, AR = 3 / 4;
  let c = p.crop ? { ...p.crop } : (() => {
    const h = Math.min(H, W / AR);
    return { x: (W - h * AR) / 2, y: (H - h) / 2, h };
  })();
  const maxH = Math.min(H, W / AR);
  sheet(`<h2>Outfit picture</h2><p class="small">Drag the frame over the part you want. Use the slider to make it bigger or smaller.</p>
    <div style="position:relative;touch-action:none"><canvas id="cropCv" style="width:100%;display:block;border-radius:10px"></canvas></div>
    <label class="small" for="cropSz" style="display:block;margin-top:10px">Frame size</label><input type="range" id="cropSz" min="20" max="100" value="${Math.round(c.h / maxH * 100)}" style="width:100%">
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="cropC">Cancel</button><button class="btn pri" id="cropS">Use as picture</button></div>`, (el, close) => {
    const cv = el.querySelector("#cropCv");
    cv.width = W;
    cv.height = H;
    const x = cv.getContext("2d");
    const clamp = () => {
      c.h = Math.min(maxH, Math.max(maxH * 0.2, c.h));
      c.x = Math.min(W - c.h * AR, Math.max(0, c.x));
      c.y = Math.min(H - c.h, Math.max(0, c.y));
    };
    const draw = () => {
      clamp();
      x.drawImage(im, 0, 0);
      x.fillStyle = "rgba(0,0,0,.5)";
      const w = c.h * AR;
      x.fillRect(0, 0, W, c.y);
      x.fillRect(0, c.y + c.h, W, H - c.y - c.h);
      x.fillRect(0, c.y, c.x, c.h);
      x.fillRect(c.x + w, c.y, W - c.x - w, c.h);
      x.strokeStyle = "#fff";
      x.lineWidth = Math.max(2, W / 200);
      x.strokeRect(c.x, c.y, w, c.h);
    };
    draw();
    let drag = null;
    cv.addEventListener("pointerdown", (e) => {
      const r = fitRect(cv), k = W / r.width;
      drag = { px: e.clientX, py: e.clientY, x: c.x, y: c.y, k };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return;
      c.x = drag.x + (e.clientX - drag.px) * drag.k;
      c.y = drag.y + (e.clientY - drag.py) * drag.k;
      draw();
    });
    const up = () => {
      drag = null;
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    el.querySelector("#cropSz").oninput = (e) => {
      const cx = c.x + c.h * AR / 2, cy = c.y + c.h / 2;
      c.h = maxH * e.target.value / 100;
      c.x = cx - c.h * AR / 2;
      c.y = cy - c.h / 2;
      draw();
    };
    el.querySelector("#cropC").onclick = close;
    el.querySelector("#cropS").onclick = async () => {
      const out = canvas(600, 800);
      out.getContext("2d").drawImage(im, c.x, c.y, c.h * AR, c.h, 0, 0, 600, 800);
      const key2 = "cov_" + uid();
      await db.put("images", await toBlob(out, "image/jpeg", 0.88), key2);
      if (o.coverKey) {
        await db.del("images", o.coverKey);
        dropURL(o.coverKey);
      }
      p.crop = c;
      o.cover = i;
      o.coverKey = key2;
      if (!S.od?.isNew) {
        await db.put("outfits", o);
        const j = S.outfits.findIndex((z) => z.id === o.id);
        if (j >= 0) S.outfits[j] = o;
      }
      close();
      toast("Outfit picture updated");
      done?.();
    };
  });
}
async function renderPhoto() {
  const pv = S.pv;
  if (!pv) return history.back();
  const p = pv.o.photos[pv.i];
  if (!p) return history.back();
  $("#title").textContent = "Photo check";
  const a = p.analysis;
  view.innerHTML = `<div class="imgwrap"><canvas id="phc"></canvas></div>
    <div class="toolrow"><span class="toollbl">Edit</span><div class="tools"><button class="chip" id="peRot">\u21BB Rotate</button><button class="chip" id="peCol">\u2600 Light and colour</button><button class="chip" id="peCrop">Frame</button>${p.prevKey ? '<button class="chip" id="peUndo">\u21B6 Undo</button>' : ""}</div></div>
    <div class="toolrow"><span class="toollbl">Show</span><div class="tools"><button class="chip ${S.showLines ? "on" : ""}" id="peLines">Body lines</button></div></div>
    <details class="fold" ${S.pcOpen ? "open" : ""} id="pcF"><summary><b>Body check</b><span class="small grow"> \xB7 colour by your face, hem and waist lines, why this score</span><span class="ctxchg">\u25BE</span></summary>
    <div class="tagrow"><label>Hair in this photo</label><div class="chips">${hairOpts().map((h) => `<button class="chip ${(p.hair || pv.o.hair) === h ? "on" : ""}" data-ph="${esc(h)}">${esc(h)}</button>`).join("")}</div></div>
    ${!a ? '<p class="status">Analysing\u2026</p>' : a.error ? `<p class="card">${esc(a.error)}</p>` : `
    <div class="card"><b>Right under your face</b>${a.face ? `<div class="sw"><span class="sq" style="background:${esc(a.face.hex)}"></span>${a.face.nearest ? `<span class="sq sm" style="background:${esc(a.face.nearest)}"></span>` : ""}<div class="grow">${esc(a.face.reason || a.face.name)}${a.face.faceNote ? `<div class="small" style="color:var(--mixed)">${esc(a.face.faceNote)}</div>` : ""}</div>${a.face.score != null ? `<b class="${klass(a.face.score)}">${a.face.score}</b>` : ""}</div>` : `<p class="small">Couldn't read clothing in that area.</p>`}</div>
    <div class="card"><b>Lines on your body</b>${a.lines.length ? a.lines.map((l) => `<p>${esc(l.label)}</p>`).join("") : '<p class="small">No clear hem or waistline found. Plain backgrounds and pieces in different colours make these easier to see.</p>'}
      ${a.neckline && !a.lines.some((l) => l.kind === "neck") ? `<p>Neckline: ${esc(a.neckline)}</p>` : ""}
      ${a.notes.map((n) => `<p class="small">${esc(n)}</p>`).join("")}</div>`}
    ${outfitCheckHTML(outfitPieces(pv.o, byId()), null)}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">The box shows the area checked for the colour under your face. Lines are where colours change down the middle of your body, named against your shoulders, hips, knees and ankles found in the photo. Positions are estimates; a loose or same-colour outfit can hide a line.</p></details>
    <div class="row"><button class="btn" id="rerun">Run again</button></div>
    </details>`;
  view.querySelectorAll("[data-ph]").forEach((b2) => b2.onclick = async () => {
    p.hair = (p.hair || pv.o.hair) === b2.dataset.ph ? null : b2.dataset.ph;
    S.model = null;
    await db.put("outfits", pv.o);
    renderPhoto();
  });
  const after = async () => {
    const i = S.outfits.findIndex((x2) => x2.id === pv.o.id);
    if (i >= 0) S.outfits[i] = pv.o;
    await db.put("outfits", pv.o);
    renderPhoto();
    try {
      await analysePhoto(p);
    } catch (e) {
      p.analysis = { error: e.message };
    }
    await db.put("outfits", pv.o);
    autoLearnShape();
    if (S.tab === "photo") renderPhoto();
  };
  $("#peLines").onclick = () => {
    S.showLines = !S.showLines;
    renderPhoto();
  };
  $("#pcF").ontoggle = (e) => {
    S.pcOpen = e.target.open;
  };
  $("#peRot").onclick = () => rotateOutfitPhoto(pv.o, pv.i, after);
  $("#peCrop").onclick = () => cropSheet(pv.o, pv.i, () => renderPhoto());
  $("#peCol").onclick = () => photoColourSheet(pv.o, pv.i, after);
  $("#peUndo") && ($("#peUndo").onclick = async () => {
    const k = p.key;
    p.key = p.prevKey;
    p.prevKey = k;
    delete p.analysis;
    dropCover(pv.o, pv.i);
    await after();
    toast("Undone", 1200);
  });
  $("#rerun").onclick = async () => {
    p.analysis = null;
    renderPhoto();
    try {
      await analysePhoto(p);
    } catch (e) {
      p.analysis = { error: e.message };
    }
    await db.put("outfits", pv.o);
    renderPhoto();
  };
  const b = await db.get("images", p.key);
  if (!b) return;
  const img = await loadImage(b, 1200), cv = $("#phc");
  cv.width = img.width;
  cv.height = img.height;
  const x = cv.getContext("2d");
  x.drawImage(img, 0, 0);
  if (a && !a.error && S.showLines) {
    const W = img.width, H = img.height, lw = Math.max(2, W / 250), fs = Math.max(13, W / 32);
    x.lineWidth = lw;
    x.strokeStyle = "#fff";
    x.setLineDash([lw * 3, lw * 2]);
    x.strokeRect(a.zone[0] * W, a.zone[1] * H, a.zone[2] * W, a.zone[3] * H);
    x.setLineDash([]);
    for (const [, [mx, my]] of Object.entries(a.marks)) {
      x.fillStyle = "#fff";
      x.beginPath();
      x.arc(mx * W, my * H, lw * 2.5, 0, 7);
      x.fill();
    }
    x.font = `600 ${fs}px system-ui, sans-serif`;
    for (const l of a.lines) {
      const y = l.fy * H;
      x.strokeStyle = l.kind === "neck" ? "#ffd84a" : l.kind === "hem" ? "#7fd6ff" : "#ff9c7a";
      x.beginPath();
      x.moveTo(W * 0.08, y);
      x.lineTo(W * 0.92, y);
      x.stroke();
      const tw = x.measureText(l.label).width;
      x.fillStyle = "rgba(0,0,0,.6)";
      x.fillRect(W * 0.08, y - fs * 1.3, tw + 12, fs * 1.25);
      x.fillStyle = "#fff";
      x.fillText(l.label, W * 0.08 + 6, y - fs * 0.35);
    }
  }
}
function pickPieces(o, k) {
  const cats = k === "base" ? [...BASE_CATS, "cardigan"] : k === "all" ? [...new Set(CATS.map((c) => roleOf(c[0])))] : SLOTS.find((s) => s[0] === k)[2];
  const cur = k === "base" ? o.base : k === "all" ? [...o.base, ...Object.values(o.slots).flat()] : o.slots[k];
  S.pk = { o, k, cats, sel: new Set(cur), filter: "all" };
  go("pick");
}
async function renderPick() {
  const pk2 = S.pk;
  if (!pk2) return history.back();
  const o = pk2.o, M = byId();
  $("#title").textContent = pk2.k === "base" ? "Main pieces" : pk2.k === "all" ? "What are you wearing?" : "Swap options";
  const c = todayCtx(), ctx = { ...ctxFor(c), occ: o.occasions?.[0] || c.occ, t: null };
  const basePieces = o.base.map((id) => M.get(id)).filter(Boolean);
  let list = S.items.filter((i) => (pk2.cats.includes(roleOf(i.category)) || pk2.k === "layer" && isOverLayer(i)) && !(pk2.k === "base" && i.category === "cardigan" && !dualTop(i)) && (pk2.filter === "all" || i.category === pk2.filter));
  const sc = new Map(list.map((i) => [i.id, basePieces.length && !o.base.includes(i.id) ? scoreOutfit([...basePieces, LI(i)], ctx).score : roleOf(i.category) === "hair" ? null : scoreItem(LI(i), ctx.prof, ctx.contrast)?.score ?? null]));
  list.sort((a, b) => pk2.sel.has(b.id) - pk2.sel.has(a.id) || (sc.get(b.id) ?? 0) - (sc.get(a.id) ?? 0));
  const present = CATS.map((c2) => c2[0]).filter((cc) => S.items.some((i) => i.category === cc && (pk2.cats.includes(roleOf(cc)) || pk2.k === "layer" && isOverLayer(i))));
  view.innerHTML = `<p class="small">${pk2.k === "base" ? "Pick a dress, or a top and a bottom. A sweater can be the top." : pk2.k === "all" ? "Tap every closet piece you have on in the photo. Best matches for colour go first." : "Tap the pieces you'd wear with this. You choose between them on the outfit."} ${basePieces.length && pk2.k !== "base" ? "Numbers show how well each goes with the main pieces." : ""}</p>
    ${present.length > 1 ? `<div class="chips scroll"><button class="chip ${pk2.filter === "all" ? "on" : ""}" data-pf="all">All</button>${present.map((cc) => `<button class="chip ${pk2.filter === cc ? "on" : ""}" data-pf="${cc}">${CATNAME[cc]}</button>`).join("")}</div>` : ""}
    ${list.length ? `<div class="grid" style="margin-top:10px">${list.map((i) => `<button class="tile ${pk2.sel.has(i.id) ? "sel" : ""}" data-pid="${i.id}"><img data-img="${i.id}_thumb" alt="${esc(CATNAME[i.category])}">${sc.get(i.id) != null ? `<span class="badge ${klass(sc.get(i.id))}">${sc.get(i.id)}</span>` : ""}${pk2.sel.has(i.id) ? '<span class="check">\u2713</span>' : ""}${i.fav ? '<span class="heart">\u2665</span>' : ""}</button>`).join("")}</div>` : `<div class="empty"><p>Nothing of that type in your closet yet.</p>${o.photos?.length ? '<button class="btn pri" id="pkFind">Find it in my outfit photo</button>' : ""}</div>`}
    <div class="row" style="margin-top:12px"><button class="btn sm" id="pkNew">+ Add a new item now</button>${list.length && o.photos?.length ? '<button class="btn sm" id="pkFind2">Find in my outfit photo</button>' : ""}</div>${""}
    <div class="foot"><button class="btn" id="pkc">Cancel</button><button class="btn pri" id="pkd">Done (${pk2.sel.size})</button></div>`;
  view.querySelectorAll("[data-pf]").forEach((b) => b.onclick = () => {
    pk2.filter = b.dataset.pf;
    renderPick();
  });
  view.querySelectorAll("[data-pid]").forEach((b) => b.onclick = () => {
    const id = b.dataset.pid;
    if (pk2.sel.has(id)) pk2.sel.delete(id);
    else {
      const isB = BOTTOMS.has(roleOf(S.items.find((i) => i.id === id)?.category));
      if (isB && (pk2.k === "base" || pk2.k === "all")) {
        for (const x of [...pk2.sel]) if (BOTTOMS.has(roleOf(S.items.find((i) => i.id === x)?.category))) {
          pk2.sel.delete(x);
          toast("One bottom per outfit, so the other one was swapped out");
        }
      }
      const asTop = (it) => it && TOPS.has(roleOf(it.category)) && !isOverLayer({ ...it, category: roleOf(it.category) });
      if (asTop(S.items.find((i) => i.id === id)) && pk2.k === "base") {
        for (const x of [...pk2.sel]) if (asTop(S.items.find((i) => i.id === x))) {
          pk2.sel.delete(x);
          toast("One top or sweater per outfit, so the other one was swapped out");
        }
      }
      pk2.sel.add(id);
    }
    const y = scrollY;
    renderPick().then(() => scrollTo(0, y));
  });
  $("#pkc").onclick = () => history.back();
  const findIn = () => {
    const od = S.od;
    history.back();
    setTimeout(() => startFromPhoto(null, od, 0), 150);
  };
  $("#pkFind") && ($("#pkFind").onclick = findIn);
  $("#pkFind2") && ($("#pkFind2").onclick = findIn);
  $("#pkNew").onclick = () => sheet(`<h2>Add a new item</h2><div style="display:grid;gap:10px"><button class="btn pri" id="pnC">Take a photo</button><button class="btn" id="pnG">Choose from gallery</button></div>`, (el, close) => {
    const go3 = async (sel) => {
      close();
      const f2 = await pick(sel);
      if (!f2.length) return;
      S.queue = [f2[0]];
      S.qTotal = 1;
      nextInQueue();
      S.ed.onSaved = (it) => {
        pk2.sel.add(it.id);
      };
    };
    el.querySelector("#pnC").onclick = () => go3("#camIn");
    el.querySelector("#pnG").onclick = () => go3("#galIn");
  });
  $("#pkd").onclick = () => {
    const ids = [...pk2.sel];
    if (pk2.k === "base") o.base = ids;
    else if (pk2.k === "all") {
      o.base = ids.filter((id) => inBase(M.get(id)));
      for (const [k2, , cs] of SLOTS) {
        const got = ids.filter((id) => cs.includes(M.get(id)?.category) && !o.base.includes(id));
        o.slots[k2] = [.../* @__PURE__ */ new Set([...o.slots[k2], ...got])];
        if (k2 === "acc") o.chosen.acc = got;
        else o.chosen[k2] = got[0] || null;
      }
    } else {
      o.slots[pk2.k] = ids;
      if (pk2.k === "acc") o.chosen.acc = o.chosen.acc.filter((id) => ids.includes(id));
      else if (!ids.includes(o.chosen[pk2.k])) o.chosen[pk2.k] = ids[0] || null;
    }
    history.back();
  };
  for (const im of view.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
}
async function renderGaps(head) {
  const ctx = { prof: profile(), contrast: contrast(), occasions: S.meta.occasions };
  const R = analyseCloset(Litems(), ctx);
  const maxW = Math.max(1, ...R.warmth), maxO = Math.max(1, ...R.occ.map((o) => o.n));
  const unworn = S.items.filter((i) => !i.hidden && !i.wornCount);
  const bars = (rows, max) => rows.map(([n, v]) => `<div class="barrow"><span>${esc(n)}</span><div class="bar"><i style="width:${Math.round(v / max * 100)}%"></i></div><b>${v}</b></div>`).join("");
  const thumbs = (list) => `<div class="slot">${list.map(({ it, note }) => `<button class="sthumb tallish" data-open="${esc(it.id)}"><img data-img="${esc(it.id)}_thumb" alt=""><span class="small">${esc(note)}</span></button>`).join("")}</div>`;
  view.innerHTML = `${head}
    ${S.items.length < 4 ? '<p class="empty">Add more of your closet and this fills in.</p>' : `
    <div class="card"><div class="row small">${Object.entries({ Tops: R.counts.tops, Bottoms: R.counts.bottoms, Dresses: R.counts.dresses, Layers: R.counts.layers, Shoes: R.counts.shoes }).map(([k, v]) => `<span><b style="font-size:20px;color:var(--ink)">${v}</b> ${k}</span>`).join(" \xB7 ")}</div></div>
    <h2>Capsule for ${esc(todayCtx().seasonNow === ANY ? seasonByDate() : todayCtx().seasonNow)}</h2><div class="chips">${[10, 15, 20].map((n) => `<button class="chip ${(S.capN || 12) === n ? "on" : ""}" data-cap="${n}">${n} pieces</button>`).join("")}</div><div id="capsule"></div>
    <h2>Let-go list</h2><div id="letgo"></div>
    <h2>Gaps</h2>${R.gaps.length ? R.gaps.map((g) => `<p>\u2022 ${esc(g.text)}</p>`).join("") : '<p class="small">No obvious gaps.</p>'}
    <h2>One piece that would unlock the most</h2>
    ${R.ideas.length ? R.ideas.map((i) => `<div class="sw"><span class="sq" style="background:${esc(i.hex)}"></span><div class="grow">${esc(i.text)}</div></div>`).join("") : `<p class="small">${profile() ? "Needs a few tops and bottoms first." : "Set up your palette first: ideas are built from your swatches."}</p>`}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Each idea tries a swatch from your palette as a new top, bottom, jacket or shoes, and counts the pieces you own it would pair with (shared dressiness and a harmony score of 72+).</p></details>
    <h2>Pieces that go with little</h2>
    ${R.orphans.length ? thumbs(R.orphans.map((o) => ({ it: o.it, note: o.n ? "pairs with 1" : "pairs with none" }))) : '<p class="small">Every piece pairs with at least two others.</p>'}
    <h2>Low on your palette</h2>
    ${R.low.length ? thumbs(R.low.map((l) => ({ it: l.it, note: `${l.s.score} \xB7 ${l.s.colours[0]?.name || ""}` }))) : `<p class="small">${profile() ? "Nothing scores under 55." : "Set up your palette to see this."}</p>`}
    ${(() => {
    const lowR = S.items.filter((i) => !i.hidden && i.rating && i.rating <= 4);
    return lowR.length ? `<h2>Pieces you rated low</h2>${thumbs(lowR.map((it) => ({ it, note: R10(it.rating) })))}` : "";
  })()}
    ${(() => {
    const ins = insights(model()).filter((i) => i.diff < 0).slice(0, 4);
    return ins.length ? `<h2>Rated lower by you</h2>${ins.map((i) => `<p>${esc(i.text)} <b class="off">${i.diff}</b> <span class="small">(${i.n})</span></p>`).join("")}` : "";
  })()}
    <h2>Not worn yet <span class="small">${unworn.length}</span></h2>
    ${unworn.length ? thumbs(unworn.slice(0, 30).map((it) => ({ it, note: CATNAME[it.category] || "" }))) : '<p class="small">Everything has been logged as worn at least once.</p>'}
    <h2>Base outfits by weather</h2>${bars(WEATHER.map(([, n], t) => [n, R.warmth[t]]), maxW)}
    <h2>Base outfits by occasion</h2>${bars(R.occ.map((o) => [o.o, o.n]), maxO)}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">"Base outfits" counts dresses plus every top and bottom pair that fits, before layers and shoes.</p></details>`}`;
  view.querySelectorAll("[data-ct]").forEach((b) => b.onclick = () => {
    S.ctab = b.dataset.ct;
    render();
  });
  {
    const n = S.capN || 12, sea = todayCtx().seasonNow === ANY ? seasonByDate() : todayCtx().seasonNow, prof = profile(), con = contrast();
    const C = buildCapsule(Litems(), n, sea, pairs, (p) => scoreItem(p, prof, con)?.score ?? 60);
    const cap = $("#capsule");
    if (cap) cap.innerHTML = C.pieces.length ? `<p class="small">These ${C.pieces.length} pieces make about ${C.outfits} top-and-bottom or dress outfits together for ${esc(sea.toLowerCase())}, picked for pieces that pair with the most others. Season comes from Outfits \u2192 Today.</p><div class="slot">${C.pieces.map((p) => `<button class="sthumb" data-open="${esc(p.id)}"><img data-img="${esc(p.id)}_thumb" alt=""></button>`).join("")}</div>` : '<p class="small">Add more pieces for this season first.</p>';
    view.querySelectorAll("[data-cap]").forEach((b) => b.onclick = () => {
      S.capN = +b.dataset.cap;
      render();
    });
    const LG = letGoList(), lg = $("#letgo");
    if (lg) lg.innerHTML = LG.length ? LG.map((x) => `<div class="sw"><button class="sthumb" data-open="${esc(x.it.id)}" style="width:56px;height:70px"><img data-img="${esc(x.it.id)}_thumb" alt=""></button><div class="grow"><div>${esc(x.it.name || CATNAME[x.it.category] || "Item")}</div><div class="small">${esc(x.why.join(" \xB7 "))}</div></div><button class="btn sm" data-keep="${esc(x.it.id)}">Keep</button></div>`).join("") + '<p class="small">Only a list to review. Tap Keep to stop seeing a piece here.</p>' : '<p class="small">Nothing to review right now.</p>';
    view.querySelectorAll("[data-keep]").forEach((b) => b.onclick = async () => {
      const it = S.items.find((i) => i.id === b.dataset.keep);
      it.keep = true;
      await db.put("items", it);
      render();
    });
  }
  view.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => openItem(b.dataset.open));
  for (const im of view.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
}
async function renderTryon() {
  const tb = S.tb;
  if (!tb) return history.back();
  const o = tb.o, M = byId();
  const photo = (o.photos || []).find((p) => p.analysis?.lm);
  tb.mode ||= photo ? "photo" : "figure";
  $("#title").textContent = "Try on";
  const slotRow = async ([k, label2]) => {
    const opts = (o.slots[k] || []).filter((id) => M.get(id));
    if (!opts.length) return "";
    const on = (id) => k === "acc" ? o.chosen.acc.includes(id) : o.chosen[k] === id;
    return `<div class="tagrow"><label>${label2}</label><div class="slot">${(await Promise.all(opts.map(async (id) => `<button class="sthumb ${on(id) ? "on" : ""}" data-ts="${k}" data-id="${id}"><img src="${await imgURL(id + "_thumb")}" alt=""></button>`))).join("")}</div></div>`;
  };
  view.innerHTML = `<div class="chips"><button class="chip ${tb.mode === "figure" ? "on" : ""}" data-tm="figure">On a figure</button><button class="chip ${tb.mode === "photo" ? "on" : ""}" data-tm="photo" ${photo ? "" : "disabled"}>On my photo</button></div>
    ${!photo ? '<p class="small">Add a photo of you to this outfit to try pieces on it.</p>' : ""}
    <div class="board"><canvas id="tcv" style="touch-action:none"></canvas></div>
    <div class="row" style="margin-top:6px"><p class="small grow" id="tsel">Drag a piece to move it, pinch to resize.</p><button class="btn sm" id="tsm" aria-label="Smaller">\u2212</button><button class="btn sm" id="tbg" aria-label="Bigger">+</button><button class="btn sm ghost" id="treset">Reset</button></div>
    <p class="small" id="tnote"></p>
    ${(await Promise.all(SLOTS.map(slotRow))).join("") || '<p class="small">No swap options yet. Add some on the outfit with Edit on each row.</p>'}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">A flat preview built from your item cutouts, using an item's On me photo when it has one, so drape and angles won't match a mirror. Drag any piece to move it and pinch (or use \u2212 and +) to resize; your changes are kept with the outfit. Layers go over the main pieces and jewellery goes on top. ${tb.mode === "photo" ? "On your photo, only the swap pieces are added; the main pieces are already on you." : ""} Set the kind of each accessory (earrings, necklace\u2026) on the item so it lands in the right spot.</p></details>
    <div class="foot"><button class="btn pri" id="tdone">Done</button></div>`;
  view.querySelectorAll("[data-tm]").forEach((b) => b.onclick = () => {
    tb.mode = b.dataset.tm;
    renderTryon();
  });
  view.querySelectorAll("[data-ts]").forEach((b) => b.onclick = () => {
    const k = b.dataset.ts, id = b.dataset.id;
    if (k === "acc") o.chosen.acc = o.chosen.acc.includes(id) ? o.chosen.acc.filter((x) => x !== id) : [...o.chosen.acc, id];
    else o.chosen[k] = o.chosen[k] === id ? null : id;
    view.querySelectorAll(`[data-ts="${k}"]`).forEach((x) => x.classList.toggle("on", k === "acc" ? o.chosen.acc.includes(x.dataset.id) : o.chosen[k] === x.dataset.id));
    draw();
  });
  $("#tdone").onclick = () => history.back();
  tb.cache ||= /* @__PURE__ */ new Map();
  const loadImg = async (key2) => {
    if (tb.cache.has(key2)) return tb.cache.get(key2);
    const u = await imgURL(key2);
    if (!u) return null;
    const im = new Image();
    im.src = u;
    await im.decode().catch(() => {
    });
    tb.cache.set(key2, im);
    return im;
  };
  const vk = () => tb.mode === "photo" ? "ph:" + photo?.key : "fig";
  o.tryAdj ||= {};
  const adjs = () => o.tryAdj[vk()] ||= {};
  let sel = null, busy = false, again = false;
  const draw = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      await drawNow();
    } finally {
      busy = false;
      if (again) {
        again = false;
        draw();
      }
    }
  };
  const drawNow = async () => {
    const cv2 = $("#tcv");
    if (!cv2) return;
    const ids = tb.mode === "photo" ? [o.chosen.layer, o.chosen.shoes, o.chosen.bag, ...o.chosen.acc].filter(Boolean) : [o.chosen.hair, ...o.base, o.chosen.layer, o.chosen.shoes, o.chosen.bag, ...o.chosen.acc].filter(Boolean);
    const pieces = (await Promise.all(ids.map(async (id) => {
      const raw = S.items.find((i) => i.id === id);
      return { id, item: M.get(id), img: await loadImg(tryKey(raw) || id + "_cut"), layer: id === o.chosen.layer, adj: adjs()[id] };
    }))).filter((p) => p.item && p.img?.width);
    if (tb.mode === "photo") {
      if (!tb.photoImg) {
        const b = await db.get("images", photo.key);
        tb.photoImg = await loadImage(b, 1200);
      }
      const im = tb.photoImg;
      const r = renderOnPhoto(cv2, im, photo.analysis, pieces);
      $("#tnote").textContent = Array.isArray(r) && r.length ? `Couldn't place: ${r.join(", ")} (that part of you isn't visible, or the accessory kind isn't set).` : typeof r === "string" ? "Body points missing on this photo; try another photo." : "";
    } else {
      renderFigure(cv2, pieces);
      $("#tnote").textContent = "";
    }
    const hit = lastPlaced.find((p) => p.id === sel);
    if (hit) {
      const x = cv2.getContext("2d"), [rx, ry, rw, rh] = hit.rect;
      x.save();
      x.setLineDash([8, 6]);
      x.lineWidth = Math.max(2, cv2.width / 300);
      x.strokeStyle = "#2F5D5A";
      x.strokeRect(rx, ry, rw, rh);
      x.restore();
    }
  };
  draw();
  const cv = $("#tcv"), pts = /* @__PURE__ */ new Map();
  let start = null;
  const toCv = (e) => {
    const r = fitRect(cv);
    return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
  };
  const name = (id) => {
    const it = M.get(id);
    return (it?.name || it?.kind || CATNAME[it?.realCat || it?.category] || "piece").toLowerCase();
  };
  const snap = () => {
    const a = adjs()[sel] || { dx: 0, dy: 0, s: 1 };
    const ps = [...pts.values()];
    start = { a: { ...a }, p: ps.map((q) => ({ ...q })), d: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0 };
  };
  cv.addEventListener("pointerdown", (e) => {
    const p = toCv(e);
    pts.set(e.pointerId, p);
    cv.setPointerCapture(e.pointerId);
    if (pts.size === 1) {
      const top2 = [...lastPlaced].reverse().find((q) => p.x >= q.rect[0] && p.x <= q.rect[0] + q.rect[2] && p.y >= q.rect[1] && p.y <= q.rect[1] + q.rect[3]);
      sel = top2?.id || null;
      $("#tsel").textContent = sel ? `Moving: ${name(sel)}. Pinch to resize.` : "Drag a piece to move it, pinch to resize.";
      draw();
    }
    if (sel) snap();
  });
  cv.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId) || !sel || !start) return;
    pts.set(e.pointerId, toCv(e));
    const ps = [...pts.values()], W = cv.width, a = { ...start.a };
    if (ps.length > 1 && start.p.length > 1) {
      const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      a.s = Math.max(0.3, Math.min(3, start.a.s * d / (start.d || 1)));
      const mx = (ps[0].x + ps[1].x) / 2 - (start.p[0].x + start.p[1].x) / 2, my = (ps[0].y + ps[1].y) / 2 - (start.p[0].y + start.p[1].y) / 2;
      a.dx = start.a.dx + mx / W;
      a.dy = start.a.dy + my / W;
    } else {
      a.dx = start.a.dx + (ps[0].x - start.p[0].x) / W;
      a.dy = start.a.dy + (ps[0].y - start.p[0].y) / W;
    }
    adjs()[sel] = a;
    draw();
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (sel && pts.size) snap();
    else start = null;
  };
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  const nudge = (f2) => {
    if (!sel) {
      toast("Tap a piece on the picture first");
      return;
    }
    const a = adjs()[sel] || { dx: 0, dy: 0, s: 1 };
    a.s = Math.max(0.3, Math.min(3, (a.s || 1) * f2));
    adjs()[sel] = a;
    draw();
  };
  $("#tsm").onclick = () => nudge(1 / 1.1);
  $("#tbg").onclick = () => nudge(1.1);
  $("#treset").onclick = () => {
    if (sel) delete adjs()[sel];
    else o.tryAdj[vk()] = {};
    draw();
  };
}
var ROLE_CATS = { upper: ["top", "sweater", "cardigan", "jacket"], lower: ["pants", "skirt"], dress: ["dress", "top", "sweater"], shoes: ["shoes"], any: null };
function matchesFor(card) {
  const allow = ROLE_CATS[card.role], main = card.colours?.[0]?.hex;
  if (!main) return [];
  const ml = hexToLab(main);
  return S.items.filter((i) => !allow || allow.includes(roleOf(i.category))).filter((i) => i.colours?.length).map((i) => {
    let d = Infinity;
    for (const c of i.colours.slice(0, 2)) d = Math.min(d, deltaE00(ml, hexToLab(c.hex)) + (c === i.colours[0] ? 0 : 4));
    return { it: i, d };
  }).sort((a, b) => a.d - b.d).slice(0, 5);
}
var blankOutfit = () => ({ id: uid(), created: Date.now(), base: [], chosen: { layer: null, shoes: null, bag: null, acc: [], hair: null }, slots: { layer: [], shoes: [], bag: [], acc: [], hair: [] }, occasions: [], photos: [], rating: null, name: "", notes: "" });
async function startFromPhoto(f2, existing = null, pi = 0, mode = null) {
  const o = existing ? existing.o : blankOutfit();
  if (f2) {
    await addPhoto(o, f2);
    pi = o.photos.length - 1;
  }
  S.fp = { o, pi, existing, itemsOnly: mode === "items", status: "Finding the pieces you're wearing\u2026", cards: [] };
  go("fromphoto");
  await detectFP(mode);
}
async function detectFP(mode = S.fp?.itemsOnly ? "items" : null) {
  const { o, pi } = S.fp;
  try {
    const b = await db.get("images", o.photos[pi].key), img = await loadImage(b, 900);
    const pose = await detectPose(img);
    let work = img, pm = pose.mask;
    try {
      const g = pose.mask && autoGains(img, pose.mask);
      if (g) work = applyGains(img, g);
    } catch {
    }
    try {
      if (pose.lm) pm = combineMasks(pose.mask, await removeBackground(work), img.width, img.height);
    } catch (e) {
      console.warn(e);
    }
    const found = findPieces(work, { ...pose, mask: pm }, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair });
    S.fp.img = img;
    S.fp.found = found;
    S.fp.lm = pose.lm;
    if (found.error) S.fp.status = found.error + " You can still tap pieces on the photo, or pick them from your closet.";
    else {
      S.fp.cards = found.pieces.map((p) => {
        const c = { ...p, id: uid(), sel: /* @__PURE__ */ new Set() };
        c.matches = matchesFor(c);
        if (mode !== "items" && c.matches[0] && c.matches[0].d < 5) c.sel.add(c.matches[0].it.id);
        return c;
      });
      S.fp.status = "";
    }
    o.photos[pi].analysis = analyse(img, pose, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair, prof: profile(), contrast: contrast() });
  } catch (e) {
    S.fp.status = "Could not read the photo: " + e.message;
  }
  if (S.tab === "fromphoto") renderFromPhoto();
}
var FPCOL = ["#e0503a", "#2f7de1", "#2aa36b", "#c58a00", "#9b51e0", "#d1477f", "#1d9fb0"];
async function renderFromPhoto() {
  const fp = S.fp;
  if (!fp) return history.back();
  $("#title").textContent = fp.itemsOnly ? "Add clothes from a photo" : "Outfit from a photo";
  const th = async (id) => `<img src="${await imgURL(id + "_thumb")}" alt="">`;
  const M = byId();
  const cardHTML = async (c, i) => {
    const chosen = [...c.sel].map((id) => M.get(id)).filter(Boolean)[0];
    return `<div class="card fpcard" style="border-left:6px solid ${FPCOL[i % FPCOL.length]};border-radius:0 var(--r) var(--r) 0">
    <div class="row"><span class="fpnum" style="background:${FPCOL[i % FPCOL.length]}">${i + 1}</span><b class="grow">${esc(c.label)}</b><button class="btn sm ghost" data-rmcard="${c.id}">Remove</button></div>
    ${chosen ? `<div class="fpdone"><img src="${await imgURL(chosen.id + "_thumb")}" alt="" data-fedit="${esc(chosen.id)}" role="button" tabindex="0" aria-label="Edit this item"><div class="grow"><b>\u2713 ${c.added === chosen.id ? "Added to your closet" : fp.itemsOnly ? "Already in your closet" : "From your closet"}</b><p class="small">${esc(chosen.name || CATNAME[chosen.category] || "")}</p></div><div class="fpbtns"><button class="btn sm" data-fedit="${esc(chosen.id)}">Edit</button><button class="btn sm" data-fchange="${c.id}">Change</button></div></div>${c.added !== chosen.id && fp.img && c.mask && (chosen.mainKind || "hanger") !== "worn" ? chosen.alt?.kind === "worn" ? `<button class="btn sm ghost" data-fworn="${c.id}" style="margin-top:6px;width:100%">Replace its on-me photo with this one</button>` : `<button class="btn sm pri" data-fworn="${c.id}" style="margin-top:6px;width:100%">\u{1F4F7} Add this as its on-me photo</button><p class="small" style="margin-top:4px">It only has a hanger photo. This cuts it out of your picture for trying outfits on.</p>` : ""}` : `
    ${fp.itemsOnly ? `<button class="btn pri" data-fnew="${c.id}" style="width:100%;margin-top:8px">+ Add it to my closet</button><p class="fpq" style="margin-top:12px">Already have it? Tap it to skip</p>` : '<p class="fpq">Is it one of these?</p>'}
    ${c.matches.length ? `<div class="slot">${(await Promise.all(c.matches.map(async (m, j) => `<button class="sthumb" data-fsel="${c.id}" data-id="${m.it.id}">${await th(m.it.id)}${j === 0 && m.d < 10 ? '<span class="sbadge">closest</span>' : ""}</button>`))).join("")}<button class="sthumb add" data-fmore="${c.id}">More\u2026</button></div>` : '<p class="small">Nothing similar in your closet yet.</p>'}
    ${fp.itemsOnly ? "" : `<p class="fpq" style="margin-top:12px">Not in your closet?</p>
    <button class="btn pri" data-fnew="${c.id}" style="width:100%">+ Add it as a new item from this photo</button>`}`}</div>`;
  };
  const todo = fp.cards.filter((c) => !c.sel.size).length, done = fp.cards.length - todo;
  view.innerHTML = `<p class="small" style="margin:0 0 8px">${fp.itemsOnly ? "Each coloured outline is one piece. Tap <b>Add it to my closet</b> for the ones you want; each opens the item screen to check and save. Tap the photo to outline anything it missed." : "Each coloured outline is one piece. For each one, pick it from your closet or add it as new. Tap the photo to outline anything it missed, like a jacket or bag."}</p>
    <div class="imgwrap"><canvas id="fpc"></canvas></div>
    ${fp.img ? `<div class="row" style="margin-top:6px"><span class="grow"></span><button class="btn sm ghost" id="fpRot">\u21BB Photo crooked? Rotate it</button></div>` : ""}
    ${fp.status ? `<p class="status">${esc(fp.status)}</p>` : ""}
    ${fp.cards.length ? `<p class="fpprog"><b>${done} of ${fp.cards.length}</b> pieces sorted${todo ? "" : " \xB7 ready"}</p>` : ""}
    ${(await Promise.all(fp.cards.map(cardHTML))).join("")}
    ${fp.itemsOnly ? `<button class="btn" id="fpO" style="width:100%;margin-top:10px">Also save this as an outfit</button>` : ""}
    ${fp.itemsOnly ? "" : outfitCheckHTML([...new Set(fp.cards.flatMap((c) => [...c.sel]))].map((id) => M.get(id)), fp.o.photos[fp.pi]?.analysis)}
    <div class="foot"><button class="btn" id="fpC">${fp.itemsOnly ? "Close" : "Cancel"}</button><button class="btn pri grow" id="fpD">${fp.itemsOnly ? `Done${fp.cards.some((c) => c.added) ? ` (${fp.cards.filter((c) => c.added).length} added)` : ""}` : (fp.existing ? "Add to outfit" : "Make outfit") + (done ? ` (${done})` : "")}</button></div>`;
  const cv = $("#fpc"), b = await db.get("images", fp.o.photos[fp.pi].key), im = fp.img || await loadImage(b, 900);
  cv.width = im.width;
  cv.height = im.height;
  const x = cv.getContext("2d");
  x.drawImage(im, 0, 0);
  fp.cards.forEach((c, i) => {
    const W = im.width, H = im.height, col = FPCOL[i % FPCOL.length], d = x.getImageData(0, 0, W, H);
    const [r, g, bb] = [1, 3, 5].map((k) => parseInt(col.slice(k, k + 2), 16));
    const [x0, y0, x1, y1] = c.box;
    for (let y = Math.max(1, y0); y < Math.min(H - 1, y1 + 1); y++) for (let xx = Math.max(1, x0); xx < Math.min(W - 1, x1 + 1); xx++) {
      const p = y * W + xx;
      if (!c.mask[p]) continue;
      if (!c.mask[p - 1] || !c.mask[p + 1] || !c.mask[p - W] || !c.mask[p + W]) {
        d.data[p * 4] = r;
        d.data[p * 4 + 1] = g;
        d.data[p * 4 + 2] = bb;
      } else {
        d.data[p * 4] = (d.data[p * 4] * 3 + r) / 4;
        d.data[p * 4 + 1] = (d.data[p * 4 + 1] * 3 + g) / 4;
        d.data[p * 4 + 2] = (d.data[p * 4 + 2] * 3 + bb) / 4;
      }
    }
    x.putImageData(d, 0, 0);
  });
  cv.onclick = (e) => {
    if (!fp.found || fp.found.error && !fp.found.lab) return;
    const r = fitRect(cv), c = pieceAt(im, fp.found, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    if (!c) {
      toast("Couldn't outline that spot; try the middle of the piece");
      return;
    }
    const card2 = { ...c, id: uid(), sel: /* @__PURE__ */ new Set() };
    card2.matches = matchesFor(card2);
    fp.cards.push(card2);
    const y = scrollY;
    renderFromPhoto().then(() => scrollTo(0, y));
  };
  const card = (id) => fp.cards.find((c) => c.id === id);
  view.querySelectorAll("[data-rmcard]").forEach((b2) => b2.onclick = () => {
    fp.cards = fp.cards.filter((c) => c.id !== b2.dataset.rmcard);
    renderFromPhoto();
  });
  const rerender = () => {
    const y = scrollY;
    renderFromPhoto().then(() => scrollTo(0, y));
  };
  view.querySelectorAll("[data-fsel]").forEach((b2) => b2.onclick = () => {
    const c = card(b2.dataset.fsel);
    c.sel = /* @__PURE__ */ new Set([b2.dataset.id]);
    c.added = null;
    rerender();
  });
  view.querySelectorAll("[data-fworn]").forEach((b2) => b2.onclick = async () => {
    const c = card(b2.dataset.fworn), it = S.items.find((i) => i.id === [...c.sel][0]);
    if (it && fp.img) {
      await wornFromRegion(c, fp.img, it);
      rerender();
    }
  });
  view.querySelectorAll("[data-fchange]").forEach((b2) => b2.onclick = () => {
    card(b2.dataset.fchange).sel.clear();
    rerender();
  });
  view.querySelectorAll("[data-fedit]").forEach((b2) => {
    b2.onclick = () => openItem(b2.dataset.fedit);
    b2.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") openItem(b2.dataset.fedit);
    };
  });
  view.querySelectorAll("[data-fmore]").forEach((b2) => b2.onclick = () => {
    const c = card(b2.dataset.fmore), allow = ROLE_CATS[c.role];
    itemPicker("Pick from your closet", S.items, (id) => {
      c.sel = /* @__PURE__ */ new Set([id]);
      c.added = null;
      if (!c.matches.some((m) => m.it.id === id)) c.matches.unshift({ it: S.items.find((i) => i.id === id), d: 99 });
      rerender();
    }, allow?.find((k) => S.items.some((i) => roleOf(i.category) === k && i.category === k)));
  });
  view.querySelectorAll("[data-fnew]").forEach((b2) => b2.onclick = () => newItemFromRegion(card(b2.dataset.fnew), im));
  const dropPhoto = () => {
    if (!fp.existing) db.del("images", fp.o.photos[fp.pi].key).catch(() => {
    });
  };
  $("#fpRot") && ($("#fpRot").onclick = () => rotateOutfitPhoto(fp.o, fp.pi, async () => {
    fp.status = "Finding the pieces again\u2026";
    fp.cards = [];
    fp.img = null;
    await renderFromPhoto();
    await detectFP();
  }));
  $("#fpC").onclick = () => {
    dropPhoto();
    S.fp = null;
    history.back();
  };
  const makeOutfit = () => {
    const o = fp.o, M2 = byId(), ids = [...new Set(fp.cards.flatMap((c) => [...c.sel]))];
    const newBase = o.parent ? [] : ids.filter((id) => inBase(M2.get(id)) && !(M2.get(id).category === "cardigan" && ids.some((j) => j !== id && TOPS.has(M2.get(j)?.category))));
    if (!o.parent) o.base = [.../* @__PURE__ */ new Set([...fp.existing ? o.base : [], ...newBase])];
    {
      const ts = o.base.filter((id) => {
        const p = M2.get(id);
        return p && TOPS.has(p.category) && !isOverLayer(p);
      });
      if (ts.length > 1) {
        const keepT = newBase.filter((id) => ts.includes(id)).pop() || ts.pop();
        o.base = o.base.filter((id) => !ts.includes(id) || id === keepT);
        toast("One top or sweater per outfit, so only one was kept");
      }
    }
    {
      const bs = o.base.filter((id) => BOTTOMS.has(M2.get(id)?.category));
      if (bs.length > 1) {
        const keepB = newBase.filter((id) => bs.includes(id)).pop() || bs.pop();
        o.base = o.base.filter((id) => !bs.includes(id) || id === keepB);
        toast("One bottom per outfit, so only one was kept");
      }
    }
    for (const [k, , cs] of SLOTS) {
      const got = ids.filter((id) => cs.includes(M2.get(id)?.category) && !o.base.includes(id));
      o.slots[k] = [.../* @__PURE__ */ new Set([...fp.existing ? o.slots[k] : [], ...got])];
      if (got.length) {
        if (k === "acc") o.chosen.acc = [.../* @__PURE__ */ new Set([...o.chosen.acc || [], ...got])];
        else o.chosen[k] = got[0];
      }
    }
    if (!o.base.length) {
      toast("Pick at least one main piece (top and bottom, or a dress)");
      return;
    }
    if (fp.existing) {
      S.fp = null;
      history.back();
      return;
    }
    S.fp = null;
    S.od = { o: structuredClone(o), isNew: true };
    S.tab = "outfit";
    render();
  };
  $("#fpD").onclick = () => {
    if (!fp.itemsOnly) return makeOutfit();
    dropPhoto();
    S.fp = null;
    S.tab = "closet";
    S.stack = [];
    render();
  };
  $("#fpO") && ($("#fpO").onclick = () => {
    fp.itemsOnly = false;
    makeOutfit();
  });
}
async function wornFromRegion(c, im, it) {
  const W = im.width, H = im.height, [x0, y0, x1, y1] = c.box, pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.06);
  const sx = Math.max(0, x0 - pad), sy = Math.max(0, y0 - pad), sw = Math.min(W, x1 + pad) - sx, sh = Math.min(H, y1 + pad) - sy;
  let crop = canvas(sw, sh);
  crop.getContext("2d").drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
  const g0 = autoGains(im, c.mask);
  if (g0) crop = applyGains(crop, g0);
  const mask = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) mask[y * sw + x] = c.mask[(sy + y) * W + sx + x];
  if ((it.mainKind || "hanger") === "worn") {
    toast("Its main photo is already an on-me photo");
    return;
  }
  await saveAltPhoto(it, { img: crop, mask, cut: renderCutout(crop, mask), kind: "worn" });
  const got = S.fp?.lm ? readingTags(it, readPiece(W, H, S.fp.lm, c.mask, roleOf(it.category))) : {}, filled = [];
  for (const [k, v] of Object.entries(got)) if (tagIsEmpty(it, k)) {
    setTag(it, k, v);
    filled.push(`${TAGNAME[k].toLowerCase()} ${v}`);
  }
  await db.put("items", it);
  {
    const i = S.items.findIndex((x) => x.id === it.id);
    if (i >= 0) S.items[i] = it;
  }
  toast(filled.length ? `Saved as its on-me photo. Also filled in ${filled.join(", ")}; check them on the item.` : "Saved as its on-me photo for trying on", filled.length ? 5e3 : 2500);
}
function newItemFromRegion(c, im) {
  const W = im.width, H = im.height, [x0, y0, x1, y1] = c.box, pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.06);
  const sx = Math.max(0, x0 - pad), sy = Math.max(0, y0 - pad), sw = Math.min(W, x1 + pad) - sx, sh = Math.min(H, y1 + pad) - sy;
  let crop = canvas(sw, sh);
  crop.getContext("2d").drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
  const g0 = autoGains(im, c.mask), rawCrop = crop;
  if (g0) crop = applyGains(crop, g0);
  const mask = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) mask[y * sw + x] = c.mask[(sy + y) * W + sx + x];
  const guessCat = { upper: "top", lower: null, dress: "dress", shoes: "shoes", any: null }[c.role];
  const item = { id: uid(), created: Date.now(), category: guessCat, colours: [], warmth: null, dress: null, seasons: [], occasions: [], fabric: [], pattern: null, fit: [], length: null, rise: null, neckline: null, sleeve: null, depth: null, extras: [], notes: "Added from a photo of me", hidden: false };
  const ed = S.ed = { isNew: true, item, img: crop, rawImg: g0 ? rawCrop : null, autoFix: !!g0, mask, status: "Guessing the item type\u2026", mode: null, lastTags: null, fromPhoto: true, onSaved: (it) => {
    c.sel = /* @__PURE__ */ new Set([it.id]);
    c.added = it.id;
    c.matches = [{ it, d: 0 }, ...c.matches.filter((m) => m.it.id !== it.id)];
  } };
  ed.cut = renderCutout(crop, mask);
  item.colours = coloursFromCutout(crop, mask);
  if (S.fp?.lm) ed.region = { W, H, lm: S.fp.lm, mask: c.mask };
  ed.src = { im, mask: c.mask, box: [sx, sy, sx + sw, sy + sh], g0 };
  item.mainKind = "worn";
  go("edit");
  guessType(ed.cut, mask).then((g) => {
    ed.guess = g;
    if (!item.category && g.list[0]) item.category = g.list[0].type;
    ed.status = "";
    autoRead(ed);
    if (S.ed === ed && S.tab === "edit") {
      const y = scrollY;
      renderEdit(true);
      scrollTo(0, y);
    }
  }).catch(() => {
    ed.status = "";
  });
}
var STATUS = [["", "Available"], ["laundry", "In the wash"], ["cleaner", "At the cleaner"], ["repair", "Needs repair"], ["stored", "Stored for the season"]];
var STATUS_SHORT = { laundry: "Wash", cleaner: "Cleaner", repair: "Repair", stored: "Stored" };
var dayStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
var addDays = (n, from = /* @__PURE__ */ new Date()) => {
  const d = new Date(from);
  d.setDate(d.getDate() + n);
  return d;
};
var nice = (ds) => (/* @__PURE__ */ new Date(ds + "T12:00")).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });
var guessOccFor = (d) => {
  const has2 = (o) => S.meta.occasions.includes(o), wd = d.getDay();
  return wd >= 1 && wd <= 5 && has2("Work") ? "Work" : has2("Daytime out") ? "Daytime out" : S.meta.occasions[0];
};
var comboIds = (r) => [...r.base, r.layer, r.shoes, r.bag, ...r.acc || [], r.hair].filter(Boolean);
async function logWear(o, ids, date = todayStr()) {
  if (o && !o.parent) {
    const extra = [...new Set(ids)].filter((id) => !o.base.includes(id));
    if (extra.length) {
      const sg = sig(extra), lk = looksOf(o).find((l) => extrasSig(l) === sg);
      if (lk) o = lk;
    }
  }
  const w = { id: uid(), date, outfitId: o?.id || null, items: [...new Set(ids)], note: "" };
  await db.put("wears", w);
  S.wears.push(w);
  for (const id of w.items) {
    const it = S.items.find((i) => i.id === id);
    if (it) {
      it.lastWorn = w.date;
      it.wornCount = (it.wornCount || 0) + 1;
      await db.put("items", it);
    }
  }
  const M = byId(), washable = w.items.map((id) => M.get(id)).filter((p) => p && !["shoes", "bag", "accessory", "hair"].includes(p.category));
  const prevN = pastNotes(w.items, w.outfitId, w.id)[0];
  sheet(`<h2>Logged as worn</h2>${prevN ? `<p class="small lastnote">Last time (${esc(niceDate(prevN.date))}): \u201C${esc(prevN.note)}\u201D</p>` : ""}<div class="tagrow"><label>How was it? <span class="small">\xB7 optional, 1\u201310</span> <b id="wBand" class="small"></b></label>${rate10("wr", null)}${o && !o.rating ? `<p class="small" style="margin:4px 0 0">This also becomes the outfit's rating, since it doesn't have one yet.</p>` : ""}</div><div class="tagrow"><label for="wNote">Where, or who with? (optional)</label><input type="text" id="wNote" value="${esc(S.olistKind === "wear" && S.wear?.who || "")}" placeholder="e.g. Sam's birthday, team meeting"></div>
    ${washable.length ? `<label class="switch"><span>Put the clothes in the wash<br><span class="small">They stay out of suggestions until you mark them back.</span></span><input type="checkbox" id="wWash"></label>` : ""}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">The rating is 1\u201310: 1\u20133 not great, 4\u20135 fine, 6\u20137 great, 8\u201310 fire. It feeds favourites and how often the outfit comes up. The note is what the repeat check reads, so names and places help most.</p></details>
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="wSkip">Skip</button><button class="btn pri" id="wSave">Save</button></div>`, (el, close) => {
    {
      const nt = el.querySelector("#wNote");
      if (nt) {
        const warn = document.createElement("p");
        warn.className = "small repwarn";
        warn.hidden = true;
        nt.after(warn);
        nt.oninput = () => {
          const h = repeatHit(nt.value, w.items, w.outfitId, w.id);
          warn.hidden = !h;
          if (h) warn.textContent = `Heads up: you wore this on ${niceDate(h.w.date)} with the note \u201C${h.w.note}\u201D. Same: ${h.same.map((x) => x[0].toUpperCase() + x.slice(1)).join(", ")}.`;
        };
        nt.oninput();
      }
    }
    el.querySelectorAll("[data-wr]").forEach((b) => b.onclick = () => {
      const v = +b.dataset.wr;
      w.rate = w.rate === v ? null : v;
      el.querySelectorAll("[data-wr]").forEach((x) => {
        const n = +x.dataset.wr;
        x.className = w.rate === n ? "on" : w.rate >= n ? "in" : "";
      });
      el.querySelector("#wBand").textContent = rateBand(w.rate);
    });
    const done = async (save) => {
      if (save) {
        w.note = el.querySelector("#wNote").value.trim();
        await db.put("wears", w);
        if (w.rate) {
          S.model = null;
          if (o && !o.rating) {
            o.rating = w.rate;
            await db.put("outfits", o);
          }
        }
        if (el.querySelector("#wWash")?.checked) for (const p of washable) {
          const it = S.items.find((i) => i.id === p.id);
          it.status = "laundry";
          it.since = Date.now();
          await db.put("items", it);
        }
      }
      close();
      if (S.tab === "outfits") render();
    };
    el.querySelector("#wSkip").onclick = () => done(false);
    el.querySelector("#wSave").onclick = () => done(true);
  });
}
var bindOtabs = () => view.querySelectorAll("[data-ot]").forEach((b) => b.onclick = () => {
  S.otab = b.dataset.ot;
  render();
});
function planCtx(ds, p) {
  const base2 = todayCtx();
  return { ...base2, occ: p.occ || guessOccFor(/* @__PURE__ */ new Date(ds + "T12:00")), t: p.t ?? base2.t, rain: false };
}
function planDay(ds, plan, n = 0) {
  const p = plan[ds] ||= {};
  const c = planCtx(ds, p), ctx = ctxFor(c);
  const other = Object.entries(plan).filter(([d]) => d !== ds && d >= todayStr());
  const M = byId();
  const avoidSet = (strict) => {
    const avoid = /* @__PURE__ */ new Set();
    for (const [d, q] of other) {
      if (!q.ids) continue;
      const near = Math.abs((new Date(d) - new Date(ds)) / 864e5) <= 1;
      for (const id of q.ids) {
        const it = M.get(id);
        if (!it) continue;
        if ((strict || near) && ["top", "sweater", "dress"].includes(it.category) || near && ["pants", "skirt"].includes(it.category)) avoid.add(id);
      }
    }
    return avoid;
  };
  const run = (strict) => {
    const avoid = avoidSet(strict);
    return newCombos(Litems().map((i) => avoid.has(i.id) ? { ...i, hidden: true } : i), ctx, new Set(S.meta.rejected || []), wornMaps().items, 8);
  };
  let list = run(true);
  if (!list.length) list = run(false);
  list = sinkSim(list, (r2) => simGoBase(r2.base));
  if (!list.length) {
    p.ids = null;
    p.none = true;
    return;
  }
  const r = list[n % list.length];
  Object.assign(p, { occ: c.occ, t: c.t, ids: comboIds(r), base: r.base, combo: r, n, none: false });
}
async function renderPlan(tabs) {
  S.meta.plan ||= {};
  const plan = S.meta.plan;
  for (const d of Object.keys(plan)) if (d < todayStr()) delete plan[d];
  const days = [...Array(7)].map((_, i) => dayStr(addDays(i)));
  view.innerHTML = `${tabs}<div class="row" style="margin:6px 0"><button class="btn pri" id="planAll">Fill the empty days</button><button class="btn" id="planClear">Clear the week</button></div>
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Each day uses its occasion and weather. Tops and dresses aren't repeated within the week, and bottoms aren't worn two days running.</p></details><div id="planDays"></div>`;
  bindOtabs();
  const box = $("#planDays");
  for (const ds of days) {
    const p = plan[ds] || {}, c = planCtx(ds, p);
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `<div class="row"><b class="grow">${ds === todayStr() ? "Today \xB7 " : ""}${esc(nice(ds))}</b>
        <select data-pocc>${S.meta.occasions.map((o) => `<option ${o === c.occ ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
        <select data-pt>${WEATHER.map(([, n], t) => `<option value="${t}" ${t === c.t ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      ${p.ids ? await collage(p.ids) : `<p class="small" style="margin:10px 0">${p.none ? "Nothing fits this day yet; try other weather or tag more pieces." : "Nothing planned."}</p>`}
      <div class="row" style="margin-top:6px"><button class="btn sm" data-a="sug">${p.ids ? "Another" : "Suggest"}</button>${p.ids ? '<button class="btn sm" data-a="open">Open</button><button class="btn sm" data-a="save">Save</button>' : ""}${ds === todayStr() && p.ids ? '<button class="btn sm pri" data-a="wear">Wearing it</button>' : ""}${p.ids ? '<button class="btn sm ghost" data-a="clr">Clear</button>' : ""}</div>`;
    const keep = async () => {
      await saveMeta("plan");
      const y = scrollY;
      await renderPlan(tabs);
      scrollTo(0, y);
    };
    el.querySelector("[data-pocc]").onchange = (e) => {
      plan[ds] = { ...plan[ds] || {}, occ: e.target.value };
      if (plan[ds].ids) planDay(ds, plan, 0);
      keep();
    };
    el.querySelector("[data-pt]").onchange = (e) => {
      plan[ds] = { ...plan[ds] || {}, t: +e.target.value };
      if (plan[ds].ids) planDay(ds, plan, 0);
      keep();
    };
    el.querySelector("[data-a=sug]").onclick = () => {
      planDay(ds, plan, p.ids ? (p.n || 0) + 1 : 0);
      keep();
    };
    el.querySelector("[data-a=clr]") && (el.querySelector("[data-a=clr]").onclick = () => {
      delete plan[ds];
      keep();
    });
    el.querySelector("[data-a=open]") && (el.querySelector("[data-a=open]").onclick = () => openOutfit(comboToOutfit(p.combo, c), true));
    el.querySelector("[data-a=save]") && (el.querySelector("[data-a=save]").onclick = async () => {
      await saveCombo(p.combo, c);
      toast("Saved to your outfits");
    });
    el.querySelector("[data-a=wear]") && (el.querySelector("[data-a=wear]").onclick = async () => {
      const o = await saveCombo(p.combo, c);
      logWear(o, p.ids);
    });
    box.append(el);
  }
  $("#planAll").onclick = async () => {
    for (const ds of days) if (!plan[ds]?.ids) planDay(ds, plan, 0);
    await saveMeta("plan");
    renderPlan(tabs);
  };
  $("#planClear").onclick = async () => {
    S.meta.plan = {};
    await saveMeta("plan");
    renderPlan(tabs);
  };
}
async function renderTrip(tabs) {
  const T = S.meta.trip ||= { days: 4, temps: [todayCtx().t], occs: [S.meta.occasions.includes("Daytime out") ? "Daytime out" : S.meta.occasions[0]], packed: {}, result: null };
  view.innerHTML = `${tabs}
    <div class="tagrow"><label>Days</label><div class="row"><button class="btn sm" id="tdM">\u2212</button><b style="min-width:2em;text-align:center">${T.days}</b><button class="btn sm" id="tdP">+</button></div></div>
    <div class="tagrow"><label>Weather there (pick any)</label><div class="chips">${WEATHER.map(([, n, rr], t) => `<button class="chip ${T.temps.includes(t) ? "on" : ""}" data-tt="${t}">${n} <span class="tag">${rr}</span></button>`).join("")}</div></div>
    <div class="tagrow"><label>Occasions on the trip (pick any)</label><div class="chips">${S.meta.occasions.map((o) => `<button class="chip ${T.occs.includes(o) ? "on" : ""}" data-to="${esc(o)}">${esc(o)}</button>`).join("")}</div></div>
    <button class="btn pri" id="tripGo" style="width:100%">Make my packing list</button>
    <div id="tripOut"></div>`;
  bindOtabs();
  const save = async () => {
    await saveMeta("trip");
    renderTrip(tabs);
  };
  $("#tdM").onclick = () => {
    T.days = Math.max(1, T.days - 1);
    save();
  };
  $("#tdP").onclick = () => {
    T.days = Math.min(21, T.days + 1);
    save();
  };
  view.querySelectorAll("[data-tt]").forEach((b) => b.onclick = () => {
    const t = +b.dataset.tt;
    T.temps = T.temps.includes(t) ? T.temps.filter((x) => x !== t) : [...T.temps, t];
    save();
  });
  view.querySelectorAll("[data-to]").forEach((b) => b.onclick = () => {
    const o = b.dataset.to;
    T.occs = T.occs.includes(o) ? T.occs.filter((x) => x !== o) : [...T.occs, o];
    save();
  });
  $("#tripGo").onclick = async () => {
    if (!T.temps.length || !T.occs.length) {
      toast("Pick weather and at least one occasion");
      return;
    }
    const packed = /* @__PURE__ */ new Set(), days = [], items = Litems();
    let prevTop = null;
    for (let i = 0; i < T.days; i++) {
      const occ = T.occs[i % T.occs.length], t = T.temps[i % T.temps.length];
      const ctx = ctxFor({ ...todayCtx(), occ, t, rain: false });
      const cands = sinkSim(newCombos(items, ctx, /* @__PURE__ */ new Set(), /* @__PURE__ */ new Map(), 10), (r) => simGoBase(r.base));
      let best = null;
      for (const r of cands) {
        const ids = comboIds(r).filter((id) => byId().get(id)?.category !== "hair");
        const fresh = ids.filter((id) => !packed.has(id)).length;
        const v = r.score - 14 * fresh - (r.base.includes(prevTop) ? 40 : 0);
        if (!best || v > best.v) best = { v, r, ids };
      }
      if (!best) {
        days.push({ occ, t, ids: null });
        continue;
      }
      best.ids.forEach((id) => packed.add(id));
      prevTop = best.r.base[0];
      days.push({ occ, t, ids: best.ids });
    }
    T.result = { days, pack: [...packed] };
    T.packed = {};
    await saveMeta("trip");
    renderTrip(tabs);
  };
  const R = T.result;
  if (!R) return;
  const M = byId(), byCat = {};
  for (const id of R.pack) {
    const it = M.get(id);
    if (!it) continue;
    (byCat[it.realCat || it.category] ||= []).push(it);
  }
  const out = $("#tripOut");
  out.innerHTML = `<h2>Pack ${R.pack.length} pieces for ${R.days.length} days</h2>
    ${Object.entries(byCat).map(([k, l]) => `<h3>${esc(CATNAME[k] || k)}</h3>${l.map((it) => `<label class="switch packrow"><span class="row" style="gap:8px"><img data-img="${esc(it.id)}_thumb" alt="" style="width:40px;height:50px;object-fit:contain">${esc(it.name || colourName(hexToLab(it.colours?.[0]?.hex || "#888888")) + " " + (CATNAME[k] || "").toLowerCase())}</span><input type="checkbox" data-pk="${esc(it.id)}" ${T.packed[it.id] ? "checked" : ""}></label>`).join("")}`).join("")}
    <h2>Day by day</h2><div id="tripDays"></div>`;
  out.querySelectorAll("[data-pk]").forEach((b) => b.onchange = async () => {
    T.packed[b.dataset.pk] = b.checked;
    await saveMeta("trip");
  });
  const td = $("#tripDays");
  for (const [i, d] of R.days.entries()) {
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `<b>Day ${i + 1} \xB7 ${esc(d.occ)} \xB7 ${WEATHER[d.t][1]}</b>${d.ids ? await collage(d.ids) : '<p class="small">Nothing fits this day.</p>'}`;
    td.append(el);
  }
  for (const im of out.querySelectorAll("img[data-img]")) im.src = await imgURL(im.dataset.img);
}
async function renderWorn(tabs) {
  S.wmonth ||= todayStr().slice(0, 7);
  const [Y, Mo] = S.wmonth.split("-").map(Number), first = new Date(Y, Mo - 1, 1), daysIn = new Date(Y, Mo, 0).getDate();
  const byDay = {};
  for (const w of S.wears) if (w.date.startsWith(S.wmonth)) (byDay[w.date] ||= []).push(w);
  const M = byId();
  const wornAs = (w) => {
    let o = S.outfits.find((x) => x.id === w.outfitId);
    if (!o) return { o: null, base: null, extras: [] };
    const base2 = o.parent ? S.outfits.find((x) => x.id === o.parent) || o : o;
    const extras = w.items.filter((id) => !base2.base.includes(id));
    if (!o.parent && extras.length) {
      const lk = looksOf(base2).find((l) => extrasSig(l) === sig(extras));
      if (lk) o = lk;
    }
    return { o, base: base2, extras };
  };
  const thumbFor = async (w) => {
    const { o, base: base2 } = wornAs(w);
    const k = coverOf(o) || coverOf(base2) || w.items.map((id) => M.get(id)).find((p) => p && ["top", "sweater", "dress"].includes(p.category))?.id + "_thumb";
    return k ? await imgURL(k) : "";
  };
  const wornPic = async (w) => {
    const { o, base: base2, extras } = wornAs(w);
    if (!o) return await collage(w.items);
    if (coverOf(o)) return await collage(w.items, coverOf(o));
    if (extras.length) return await lookPic(base2, extras);
    return await collage(w.items, coverOf(base2));
  };
  const wornName = (w) => {
    const { o, base: base2, extras } = wornAs(w);
    if (!o) return "";
    return o.parent ? `${esc(outfitName(o))} <span class="small">\xB7 styled look of ${esc(outfitName(base2))}</span>` : extras.length ? `${esc(outfitName(base2))} <span class="small">\xB7 with extras</span>` : esc(outfitName(o));
  };
  const cells = [];
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells.push("<div></div>");
  for (let d = 1; d <= daysIn; d++) {
    const ds = `${S.wmonth}-${String(d).padStart(2, "0")}`, w = byDay[ds]?.[0];
    cells.push(`<button class="cal ${ds === todayStr() ? "today" : ""}" data-day="${ds}">${w ? `<img src="${await thumbFor(w)}" alt="">` : ""}<span>${d}</span></button>`);
  }
  view.innerHTML = `${tabs}<div class="row" style="margin:6px 0"><button class="btn sm" id="wmP">\u2039</button><b class="grow" style="text-align:center">${first.toLocaleDateString("en-CA", { month: "long", year: "numeric" })}</b><button class="btn sm" id="wmN">\u203A</button></div>
    <div class="calgrid">${["M", "T", "W", "T", "F", "S", "S"].map((x) => `<span class="small" style="text-align:center">${x}</span>`).join("")}${cells.join("")}</div>
    ${await wearColoursHTML()}
    ${await wornInsightsHTML()}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Tap a day to see what you wore, the styled look if you wore one, your 1\u201310 rating and your note on where you went or who with. Those notes drive the repeat check: the wear helper's "Who or where?" and the note when you log a wear both warn you if you last wore it with the same people or place. Looking back, below the calendar, lists your most worn, best rated and unworn pieces and outfits for the month, 3 months, year or all time. Wears rated 8+ get \u{1F525} and 3 or under get \u26A0.</p></details>`;
  bindOtabs();
  view.querySelectorAll("[data-wip]").forEach((b) => b.onclick = () => {
    S.wiPeriod = b.dataset.wip;
    const y = scrollY;
    renderWorn(tabs).then(() => scrollTo(0, y));
  });
  view.querySelectorAll("[data-wik]").forEach((b) => b.onclick = () => {
    S.wiKind = b.dataset.wik;
    const y = scrollY;
    renderWorn(tabs).then(() => scrollTo(0, y));
  });
  view.querySelectorAll("[data-wio]").forEach((b) => b.onclick = () => openOutfit(S.outfits.find((x) => x.id === b.dataset.wio)));
  view.querySelectorAll("[data-wii]").forEach((b) => b.onclick = () => openItem(b.dataset.wii));
  const mv = (n) => {
    const d = new Date(Y, Mo - 1 + n, 1);
    S.wmonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    renderWorn(tabs);
  };
  $("#wmP").onclick = () => mv(-1);
  $("#wmN").onclick = () => mv(1);
  view.querySelectorAll("[data-day]").forEach((b) => b.onclick = async () => {
    const ds = b.dataset.day, ws = byDay[ds] || [];
    sheet(`<h2>${esc(nice(ds))}</h2>${ws.length ? (await Promise.all(ws.map(async (w, i) => `<div class="card">${wornName(w) ? `<p style="margin:0 0 6px"><b>${wornName(w)}</b></p>` : ""}${await wornPic(w)}<p class="small" style="margin:8px 0 2px">How was it? <b data-wfb="${i}">${rateBand(wearRate(w))}</b></p><div class="r10">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-wf="${i}:${n}" class="${wearRate(w) === n ? "on" : wearRate(w) >= n ? "in" : ""}">${n}</button>`).join("")}</div><input type="text" data-wn="${i}" value="${esc(w.note || "")}" placeholder="Where, or who with?" style="margin-top:8px"><button class="btn sm ghost danger" data-wd="${i}" style="margin-top:6px">Remove this entry</button></div>`))).join("") : '<p class="small">Nothing logged.</p>'}
      <div class="row" style="margin-top:10px"><button class="btn" id="dayLog">Log an outfit for this day</button><span class="grow"></span><button class="btn pri" id="dayOk">Done</button></div>`, (el, close) => {
      el.querySelectorAll("[data-wf]").forEach((bt) => bt.onclick = async () => {
        const [i, v] = bt.dataset.wf.split(":").map(Number), w = ws[i];
        w.rate = wearRate(w) === v ? null : v;
        delete w.felt;
        await db.put("wears", w);
        S.model = null;
        el.querySelectorAll(`[data-wf^="${i}:"]`).forEach((x) => {
          const n = +x.dataset.wf.split(":")[1];
          x.className = w.rate === n ? "on" : w.rate >= n ? "in" : "";
        });
        el.querySelector(`[data-wfb="${i}"]`).textContent = rateBand(w.rate);
      });
      el.querySelectorAll("[data-wn]").forEach((inp) => inp.onchange = async () => {
        const w = ws[+inp.dataset.wn];
        w.note = inp.value.trim();
        await db.put("wears", w);
      });
      el.querySelectorAll("[data-wd]").forEach((x) => x.onclick = async () => {
        const w = ws[+x.dataset.wd];
        await db.del("wears", w.id);
        S.wears = S.wears.filter((z) => z.id !== w.id);
        close();
        renderWorn(tabs);
      });
      el.querySelector("#dayOk").onclick = () => {
        close();
        renderWorn(tabs);
      };
      el.querySelector("#dayLog").onclick = () => {
        close();
        sheet(`<h2>Which outfit?</h2><div class="grid2">${S.outfits.map((o) => `<button class="ocard" data-lo="${o.id}">${esc(o.name || (o.occasions || []).join(", ") || "Outfit")}</button>`).join("") || '<p class="small">No saved outfits yet.</p>'}</div>`, (el2, close2) => {
          el2.querySelectorAll("[data-lo]").forEach((x) => x.onclick = () => {
            const o = S.outfits.find((z) => z.id === x.dataset.lo);
            close2();
            logWear(o, outfitPieces(o).map((p) => p.id), ds).then(() => renderWorn(tabs));
          });
        });
      };
    });
  });
}
async function wornInsightsHTML() {
  const P2 = S.wiPeriod || "month", K = S.wiKind || "topOutfits", now = /* @__PURE__ */ new Date(), [cy, cm] = S.wmonth.split("-").map(Number);
  const from = P2 === "month" ? `${S.wmonth}-01` : P2 === "3m" ? new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString().slice(0, 10) : P2 === "year" ? `${now.getFullYear()}-01-01` : "0000";
  const to = P2 === "month" ? `${S.wmonth}-31` : "9999";
  const ws = S.wears.filter((w) => w.date >= from && w.date <= to), M = byId();
  const base2 = (o) => o.parent ? S.outfits.find((x) => x.id === o.parent) || o : o;
  const oCount = /* @__PURE__ */ new Map(), iCount = /* @__PURE__ */ new Map(), oRate = /* @__PURE__ */ new Map();
  for (const w of ws) {
    const o = S.outfits.find((x) => x.id === w.outfitId);
    if (o) {
      oCount.set(o.id, (oCount.get(o.id) || 0) + 1);
      const r = wearRate(w);
      if (r) (oRate.get(o.id) || oRate.set(o.id, []).get(o.id)).push(r);
    }
    for (const id of w.items) iCount.set(id, (iCount.get(id) || 0) + 1);
  }
  const live = S.items.filter((i) => i.category && !i.hidden && i.status !== "gone" && i.status !== "stored" && i.category !== "hair");
  let rows = [];
  if (K === "topOutfits") rows = [...oCount].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ o: S.outfits.find((x) => x.id === id), tag: `${n}\xD7` }));
  if (K === "topItems") rows = [...iCount].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ it: M.get(id), tag: `${n}\xD7` }));
  if (K === "best") rows = [...oRate].map(([id, l]) => [id, l.reduce((s, v) => s + v, 0) / l.length, l.length]).sort((a, b) => b[1] - a[1] || b[2] - a[2]).map(([id, v]) => ({ o: S.outfits.find((x) => x.id === id), tag: `${Math.round(v * 10) / 10}` }));
  if (K === "unwornItems") rows = live.filter((i) => !iCount.has(i.id)).sort((a, b) => (a.lastWorn || "") < (b.lastWorn || "") ? -1 : 1).map((it) => ({ it, tag: it.lastWorn ? `last ${nice(it.lastWorn)}` : "never" }));
  if (K === "unwornOutfits") rows = S.outfits.filter((o) => !o.parent && !oCount.has(o.id) && !S.outfits.some((l) => l.parent === o.id && oCount.has(l.id))).map((o) => ({ o, tag: wornInfo(o) ? "not lately" : "never" }));
  rows = rows.filter((r) => r.o || r.it);
  const shown = rows.slice(0, 18);
  const th = await Promise.all(shown.map(async (r) => {
    if (r.it) return `<button class="sthumb wi" data-wii="${esc(r.it.id)}"><img src="${await imgURL(r.it.id + "_thumb")}" alt="${esc(r.it.name || r.it.category)}"><span class="witag">${esc(r.tag)}</span></button>`;
    const b = base2(r.o), k = coverOf(r.o) || coverOf(b) || outfitPieces(r.o, M).find((p) => ["top", "sweater", "dress"].includes(p.category))?.id + "_thumb";
    return `<button class="sthumb wi" data-wio="${esc(r.o.id)}"><img src="${await imgURL(k)}" alt="${esc(outfitName(r.o))}"><span class="witag">${esc(r.tag)}</span></button>`;
  }));
  const label2 = { month: new Date(cy, cm - 1, 1).toLocaleDateString("en-CA", { month: "long" }), "3m": "the last 3 months", year: `${now.getFullYear()}`, all: "all time" }[P2];
  return `<div class="secthead"><h2>Looking back</h2></div>
    <div class="chips">${[["month", "This month"], ["3m", "3 months"], ["year", "This year"], ["all", "All time"]].map(([k, n]) => `<button class="chip ${P2 === k ? "on" : ""}" data-wip="${k}">${n}</button>`).join("")}</div>
    <div class="chips" style="margin-top:6px">${[["topOutfits", "Most worn outfits"], ["topItems", "Most worn pieces"], ["best", "Best wears"], ["unwornItems", "Pieces not worn"], ["unwornOutfits", "Outfits not worn"]].map(([k, n]) => `<button class="chip ${K === k ? "on" : ""}" data-wik="${k}">${n}</button>`).join("")}</div>
    <p class="small" style="margin:8px 0 4px">${ws.length} wear${ws.length === 1 ? "" : "s"} logged in ${esc(label2)}${rows.length > shown.length ? ` \xB7 showing ${shown.length} of ${rows.length}` : ""}</p>
    ${shown.length ? `<div class="slot" style="flex-wrap:wrap">${th.join("")}</div>` : `<p class="small">${K.startsWith("unworn") ? "Everything got worn. Nice." : K === "best" ? "Rate how a wear went (1\u201310) to see your best ones here." : "Nothing logged yet for this stretch."}</p>`}`;
}
async function shareOutfit(o) {
  const W = 1080, H = 1350, c = canvas(W, H), x = c.getContext("2d");
  x.fillStyle = "#f6f5f2";
  x.fillRect(0, 0, W, H);
  const load = async (key2) => {
    const u = await imgURL(key2);
    if (!u) return null;
    const im = new Image();
    im.src = u;
    await im.decode().catch(() => {
    });
    return im.width ? im : null;
  };
  const cov = coverOf(o);
  if (cov) {
    const im = await load(cov);
    if (im) {
      const s = Math.max(W / im.width, (H - 120) / im.height), w = im.width * s, h = im.height * s;
      x.drawImage(im, (W - w) / 2, (H - 120 - h) / 2, w, h);
    }
  } else {
    const ps = outfitPieces(o).filter((p) => p.category !== "hair"), n = ps.length, cols = n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), cw = W / cols, ch = (H - 120) / rows;
    for (const [i, p] of ps.entries()) {
      const im = await load(p.id + "_cut");
      if (!im) continue;
      const s = Math.min((cw - 40) / im.width, (ch - 40) / im.height);
      x.drawImage(im, i % cols * cw + (cw - im.width * s) / 2, Math.floor(i / cols) * ch + (ch - im.height * s) / 2, im.width * s, im.height * s);
    }
  }
  x.fillStyle = "#1e2220";
  x.font = "600 44px system-ui, sans-serif";
  x.fillText(o.name || (o.occasions || []).join(" \xB7 ") || "Outfit", 48, H - 50);
  const blob = await toBlob(c, "image/jpeg", 0.9), file = new File([blob], "outfit.jpg", { type: "image/jpeg" });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (e) {
    if (e.name === "AbortError") return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "outfit.jpg";
  document.body.append(a);
  a.click();
  a.remove();
  toast("Picture saved");
}
function letGoList() {
  const now = Date.now(), prof = profile(), con = contrast(), M = byId();
  const R = analyseCloset(Litems(), { prof, contrast: con, occasions: S.meta.occasions });
  const orph = new Set(R.orphans.filter((x) => x.n === 0).map((x) => x.it.id));
  return S.items.filter((it) => !it.keep && roleOf(it.category) !== "hair").map((it) => {
    const why = [];
    const last = it.lastWorn ? new Date(it.lastWorn).getTime() : null;
    if (last ? now - last > 180 * 864e5 : now - it.created > 90 * 864e5) why.push(last ? "not worn in 6+ months" : "never worn in 3+ months");
    if (it.rating && it.rating <= 4) why.push(`you rated it ${R10(it.rating)}`);
    const s = scoreItem(M.get(it.id), prof, con);
    if (s && s.score < 45) why.push(`off your palette (${s.score})`);
    if (orph.has(it.id)) why.push("goes with nothing you own");
    if (it.price && it.wornCount && it.price / it.wornCount > 50) why.push(`$${Math.round(it.price / it.wornCount)} per wear`);
    return { it, why };
  }).filter((x) => x.why.length >= 1 && (x.why.length >= 2 || x.why[0].startsWith("not worn") || x.why[0].startsWith("you rated")));
}
function backupNudge() {
  if (!S.items.length || inFrame) return "";
  const last = S.meta.lastBackup, days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  if (days != null && days < 14) return "";
  return `<div class="card nudge"><div class="grow"><b>${days == null ? "No backup yet" : `Last backup ${days} days ago`}</b><p class="small">Everything lives only on this phone.</p></div><button class="btn sm pri" id="nudgeBk">Save backup</button></div>`;
}
function mirrorGuide() {
  sheet(`<h2>Add clothes from a mirror photo</h2>
    <ul class="tips"><li><b>Whole body in the frame</b>, head to shoes. Step back 1\u20132 m from the mirror.</li>
    <li><b>Light in front of you</b>, like facing a window. Light from behind turns colours grey.</li>
    <li><b>Phone off to one side</b> at chest height, so it doesn't cover your top.</li>
    <li><b>Plain wall behind you</b> if you can, and stand a little turned so arms don't overlap your sides.</li>
    <li><b>Daylight</b> gives truer colours than warm lamps. If colours look off later, use <b>Fix colour</b> on the item and tap something white.</li></ul>
    <div class="row" style="margin-top:12px"><button class="btn pri grow" id="mgCam">\u{1F4F7} Take the photo</button><button class="btn grow" id="mgGal">\u{1F5BC} From my photos</button></div>`, (el, close) => {
    const run = async (input) => {
      close();
      const [f2] = await pick(input);
      if (f2) startFromPhoto(f2, null, 0, "items");
    };
    el.querySelector("#mgCam").onclick = () => run("#camIn");
    el.querySelector("#mgGal").onclick = () => run("#photoIn");
  });
  warmUp().catch(() => {
  });
}
async function startAdd() {
  sheet(`<h2>Add clothes</h2><div style="display:grid;gap:10px"><button class="btn pri" id="aCam">Take a photo</button><button class="btn" id="aGal">Choose from gallery (several at once is fine)</button><button class="btn" id="aMir">\u{1FA9E} From a mirror photo of me wearing it</button></div>
    <h2 style="margin-top:16px">Add an outfit</h2><div style="display:grid;gap:10px"><button class="btn" id="aOut">\u{1F457} Outfit from a mirror photo</button></div>
    <p class="small" style="margin-top:12px">Tip: a hanger against a plain wall or door gives the cleanest cutout.</p>`, (el, close) => {
    el.querySelector("#aCam").onclick = async () => {
      close();
      const f2 = await pick("#camIn");
      if (f2.length) {
        S.queue = f2;
        nextInQueue();
      }
    };
    el.querySelector("#aGal").onclick = async () => {
      close();
      const f2 = await pick("#galIn");
      if (f2.length) {
        S.queue = f2;
        S.qTotal = f2.length;
        nextInQueue();
      }
    };
    el.querySelector("#aMir").onclick = () => {
      close();
      mirrorGuide();
    };
    el.querySelector("#aOut").onclick = async () => {
      close();
      const [f2] = await pickPhoto("Outfit from a mirror photo");
      if (f2) startFromPhoto(f2);
    };
  });
  warmUp().catch(() => {
  });
}
function nextInQueue() {
  const f2 = S.queue.shift();
  if (!f2) {
    if (S.tab === "edit") history.back();
    else render();
    return;
  }
  const lt = S.meta.lastTags;
  S.ed = { isNew: true, file: f2, item: { id: uid(), created: Date.now(), category: null, colours: [], warmth: null, dress: null, seasons: [], occasions: [], fabric: [], pattern: null, fit: [], length: null, rise: null, neckline: null, sleeve: null, depth: null, extras: [], notes: "", hidden: false }, guess: null, status: "Reading photo\u2026", mode: null, lastTags: lt };
  if (S.tab !== "edit") go("edit");
  else render();
  processPhoto();
}
async function processPhoto() {
  const ed = S.ed;
  try {
    ed.img = await loadImage(ed.file, 1024);
    ed.status = "Removing background\u2026";
    renderEditStatus();
    drawStage();
    ed.mask = await removeBackground(ed.img);
    if (S.ed !== ed) return;
    {
      const g = autoGains(ed.img, ed.mask);
      if (g) {
        ed.rawImg = ed.img;
        ed.img = applyGains(ed.img, g);
        ed.autoFix = true;
      }
    }
    ed.cut = renderCutout(ed.img, ed.mask);
    drawStage();
    ed.item.colours = coloursFromCutout(ed.img, ed.mask);
    ed.status = "Guessing the item type\u2026";
    render();
    drawStage();
    ed.guess = await guessType(ed.cut, ed.mask);
    if (S.ed !== ed) return;
    if (!ed.item.category && ed.guess.list[0]) ed.item.category = ed.guess.list[0].type;
    ed.status = "";
    render();
    autoRead(ed);
  } catch (err) {
    console.error(err);
    ed.status = "Background removal could not run here (" + (err.message || err) + "). The full photo is used instead.";
    if (ed.img && !ed.mask) {
      ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1);
      ed.cut = renderCutout(ed.img, ed.mask);
      ed.item.colours = coloursFromCutout(ed.img, ed.mask);
    }
    render();
  }
}
async function openItem(id) {
  const it = S.items.find((i) => i.id === id);
  if (!it) return;
  S.ed = { isNew: false, item: upgrade(structuredClone(it)), status: "Loading\u2026", mode: null };
  go("edit");
  const [orig, maskB] = await Promise.all([db.get("images", id + "_orig"), db.get("images", id + "_mask")]);
  const ed = S.ed;
  if (orig) {
    ed.img = await loadImage(orig, 1024);
    if (maskB) {
      const m = await loadImage(maskB, 1024), c = canvas(ed.img.width, ed.img.height), x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(m, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      ed.mask = new Float32Array(c.width * c.height);
      for (let p = 0; p < ed.mask.length; p++) ed.mask[p] = d[p * 4] / 255;
    } else ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1);
    ed.cut = renderCutout(ed.img, ed.mask);
  }
  ed.status = "";
  render();
}
var ADDABLE = /* @__PURE__ */ new Set(["fabric", "pattern", "kind", "neckline", "sleeve", "fit", "extras", "length"]);
function chipRow(label2, key2, opts, { multi = false, range = false, values } = {}) {
  const it = S.ed.item, v = it[key2];
  if (ADDABLE.has(key2)) opts = [...opts, ...extraOpts(key2)];
  const on = (o, i) => multi ? (v || []).includes(o) : range ? v && i >= v[0] && i <= v[1] : v === (values ? values[i] : o);
  const sg = S.ed.sugg?.[key2];
  return `<div class="tagrow"><label>${label2}</label><div class="chips">${opts.map((o, i) => `<button class="chip ${range ? "range" : ""} ${on(o, i) ? "on" : ""} ${sg === o && on(o, i) ? "sug" : ""}" data-k="${key2}" data-i="${i}" data-v="${esc(String(o))}" data-m="${multi ? 1 : range ? 2 : 0}">${esc(o)}${S.ed.guessTag?.[key2] === i ? '<span class="tag">guess</span>' : ""}</button>`).join("")}${ADDABLE.has(key2) ? `<button class="chip ghostchip" data-addopt="${key2}">+ Add</button>` : ""}</div></div>`;
}
function addOption(key2, done) {
  const names = { fabric: "fabric", pattern: "pattern", kind: "accessory kind", neckline: "neckline", sleeve: "sleeve", fit: "fit or styling", extras: "tag", length: "length", hair: "hairstyle" };
  renameSheet(`New ${names[key2] || "option"}`, "", async (v) => {
    S.meta.extraOpts ||= {};
    const l = S.meta.extraOpts[key2] ||= [];
    if (!l.includes(v)) l.push(v);
    await saveMeta("extraOpts");
    done();
  });
}
function guessRole(name) {
  const n = (name || "").toLowerCase();
  const rules = [
    [/skirt|skort|sarong/, "skirt"],
    [/coat|parka|puffer|trench|poncho/, "coat"],
    [/jacket|blazer|\bvest|gilet|bomber|anorak/, "jacket"],
    [/cardi|kimono|shacket|overshirt|shrug|bolero|duster/, "cardigan"],
    [/jean|pant|trouser|legging|jogger|\bshorts\b|culotte|chino|slack|cargo|capri|overall|dungaree|bottoms?\b/, "pants"],
    [/dress|romper|jumpsuit|playsuit|onesie|kaftan|caftan|gown/, "dress"],
    [/sweater|jumper|hoodie|sweatshirt|pullover|knit|fleece/, "sweater"],
    [/shoe|boot|sandal|sneaker|trainer|heel|loafer|\bflats?\b|mule|clog|slipper/, "shoes"],
    [/bag|purse|tote|clutch|backpack|pouch/, "bag"],
    [/\btops?\b|shirt|blouse|\btees?\b|t-shirt|\btanks?\b|cami|bodysuit|polo|bralette|\bbra\b/, "top"],
    [/scarf|belt|\bhats?\b|\bcaps?\b|jewel|earring|necklace|bracelet|\brings?\b|watch|glove|sunglass|glasses|clip|headband|\bpins?\b|brooch/, "accessory"]
  ];
  for (const [re, r] of rules) if (re.test(n)) return r;
  return null;
}
function typeSheet(done, existing = null) {
  let role = existing?.role || null, touched = !!existing;
  const chips = () => ROLES_FOR_TYPES.map(([k, n]) => `<button class="chip ${k === role ? "on" : ""}" data-nr="${k}">${n}</button>`).join("");
  sheet(`<h2>${existing ? "Edit type" : "New item type"}</h2><div class="tagrow"><label for="ntName">Name</label><input type="text" id="ntName" value="${esc(existing?.name || "")}" placeholder="e.g. Jeans, Vest, Shawl, Overalls"></div>
    <div class="tagrow"><label>Works like <span class="small">\xB7 picked from the name; tap to change</span></label><div class="chips" id="ntRoles">${chips()}</div>
    <p class="small" style="margin-top:6px">This tells outfit suggestions, warmth and try-on how to use it. Jeans and shorts should be "Bottom, pants-like".</p></div>
    <div class="row">${existing ? '<button class="btn danger" id="ntD">Remove</button>' : ""}<span class="grow"></span><button class="btn" id="ntC">Cancel</button><button class="btn pri" id="ntS">${existing ? "Save" : "Add type"}</button></div>`, (el, close) => {
    const bind = () => el.querySelectorAll("[data-nr]").forEach((b) => b.onclick = () => {
      role = b.dataset.nr;
      touched = true;
      el.querySelector("#ntRoles").innerHTML = chips();
      bind();
    });
    bind();
    el.querySelector("#ntName").oninput = (e) => {
      if (touched) return;
      const g = guessRole(e.target.value);
      if (g && g !== role) {
        role = g;
        el.querySelector("#ntRoles").innerHTML = chips();
        bind();
      }
    };
    el.querySelector("#ntC").onclick = close;
    el.querySelector("#ntD") && (el.querySelector("#ntD").onclick = async () => {
      if (S.items.some((i) => i.category === existing.key)) {
        toast("Move its items to another type first");
        return;
      }
      S.meta.cats = S.meta.cats.filter((x) => x.key !== existing.key);
      await saveMeta("cats");
      rebuildCats();
      close();
      done?.();
    });
    el.querySelector("#ntS").onclick = async () => {
      const name = el.querySelector("#ntName").value.trim();
      if (!name) {
        toast("Give it a name");
        return;
      }
      if (!role) {
        toast("Pick what it works like");
        return;
      }
      if (existing) {
        existing.name = name;
        existing.role = role;
        await saveMeta("cats");
        rebuildCats();
        close();
        done?.(existing.key);
        return;
      }
      const key2 = "c_" + uid();
      S.meta.cats = [...S.meta.cats || [], { key: key2, name, role }];
      await saveMeta("cats");
      rebuildCats();
      close();
      done?.(key2);
    };
  });
}
var newTypeSheet = (done) => typeSheet(done);
function tapChip(b) {
  const it = S.ed.item, k = b.dataset.k, i = +b.dataset.i, m = +b.dataset.m;
  let opts = { warmth: WARMTH, dress: DRESS, seasons: SEASONS, occasions: S.meta.occasions, fabric: FABRIC, pattern: PATTERN, fit: fitOpts(roleOf(it.category)), weight: SHOEW, nlen: NLEN, length: LEN[roleOf(it.category)] || [], rise: RISE, neckline: NECK, sleeve: SLEEVE, depth: DEPTH, extras: extrasFor(roleOf(it.category)), kind: KINDS }[k];
  if (ADDABLE.has(k)) opts = [...opts, ...extraOpts(k)];
  if (S.ed.sugg) delete S.ed.sugg[k];
  if (k === "category") {
    it.category = CATS[i][0];
    it.length = null;
    render();
    autoRead(S.ed);
    return;
  }
  if (m === 1) {
    const o = b.dataset.v ?? opts[i];
    it[k] = (it[k] || []).includes(o) ? it[k].filter((x) => x !== o) : [...it[k] || [], o];
  } else if (m === 2) {
    const r = it[k];
    if (!r) it[k] = [i, i];
    else if (r[0] === r[1] && r[0] === i) it[k] = null;
    else if (r[0] === r[1]) it[k] = [Math.min(r[0], i), Math.max(r[0], i)];
    else if (i < r[0] || i > r[1]) it[k] = [Math.min(r[0], i), Math.max(r[1], i)];
    else if (i === r[0]) it[k] = [r[0] + 1, r[1]];
    else if (i === r[1]) it[k] = [r[0], r[1] - 1];
    else it[k] = [i, i];
  } else {
    const o = opts[i];
    it[k] = it[k] === o ? null : o;
  }
  const y = scrollY;
  renderEdit(true);
  scrollTo(0, y);
}
function scoreBlock(item) {
  const prof = profile();
  if (!prof) return `<div class="card"><b>Palette score</b><p class="small">Add your palette under "Colour &amp; me" and every item gets a score here.</p></div>`;
  const s = scoreItem(item, prof, contrast());
  if (!s) return `<div class="card"><b>Palette score</b><p class="small">No colours read yet.</p></div>`;
  return `<div class="card"><div class="split">
    <div><div class="small">Palette fit</div><div class="score ${klass(s.score)}"><b>${s.score}</b><span>${s.label}</span></div><div class="bar ${klass(s.score)}"><i style="width:${s.score}%"></i></div></div></div>
    ${s.colours.map((c) => `<div class="sw"><span class="sq" style="background:${esc(c.hex)}"></span>${c.nearest ? `<span class="sq sm" title="nearest swatch" style="background:${esc(c.nearest)}"></span>` : ""}<div class="grow"><div>${esc(c.reason)}</div><div class="small">${Math.round(c.share * 100)}% of item \xB7 match ${c.dist} \xB7 character ${c.charScore} \xB7 \u0394E ${c.dmin}</div></div><b class="${klass(c.score)}">${c.score}</b></div>`).join("")}
    ${s.faceNotes.map((n) => `<p class="small" style="color:var(--mixed)">Near your face: ${esc(n)}</p>`).join("")}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">The small square is the closest swatch in your palette. "Match" is distance to that swatch; "character" compares lightness, brightness and warmth with your palette as a whole.</p></details></div>`;
}
function renderEditStatus() {
  const el = $("#edStatus");
  if (el) el.textContent = S.ed?.status || "";
}
function renderEdit(keepStage) {
  const ed = S.ed;
  if (!ed) return setTab("closet");
  const it = ed.item, c = roleOf(it.category);
  $("#title").textContent = ed.isNew ? S.qTotal > 1 ? `New item \xB7 ${S.qTotal - S.queue.length} of ${S.qTotal}` : "New item" : CATNAME[it.category] || "Item";
  const g = ed.guess;
  const guessTxt = g ? g.confident ? `Best guess: ${CATNAME[g.list[0].type]}${g.list[1] ? `, then ${CATNAME[g.list[1].type]}` : ""}` : `Not sure. Closest: ${g.list.slice(0, 2).map((l) => CATNAME[l.type]).join(" or ")}` : "";
  const stage = keepStage && $("#stage");
  const html = `
    <div id="stageWrap" class="${ed.mode || ed.adjOpen ? "pinned" : ""}"></div>
    ${ed.editingAlt ? `<div class="card nudge altedit"><div class="grow"><b>Editing the second photo</b><p class="small">${esc(KIND[ed.altKind] || "")} version. Your changes apply to this photo only.</p></div><button class="btn sm pri" id="altDone">Done</button></div>` : ""}
    <div class="toolrow"><span class="toollbl">Photo</span><div class="tools">
      <button class="chip ${ed.mode === "erase" ? "on" : ""}" data-mode="erase">Erase</button>
      <button class="chip ${ed.mode === "restore" ? "on" : ""}" data-mode="restore">Restore</button>
      ${ed.img ? `<button class="chip" id="cropItem">Crop</button><button class="chip" id="rotItem">Rotate</button>` : ""}
      ${ed.src && !ed.editingAlt && (ed.src.box[0] > 0 || ed.src.box[1] > 0 || ed.src.box[2] < ed.src.im.width || ed.src.box[3] < ed.src.im.height) ? `<button class="chip" id="edMore">\u2922 Show more</button>` : ""}
      ${ed.hist?.length ? `<button class="chip" id="edUndo">\u21B6 Undo</button>` : ""}
      ${ed.img ? `<button class="chip ghostchip" id="moreTools">${S.moreTools ? "Less \u25B4" : "More \u25BE"}</button>` : ""}
      ${S.moreTools && ed.img ? `<span class="toolsmore">
        <button class="chip" id="redo">Redo cutout</button>
        ${it.category ? `<button class="chip" id="readTags">Read tags from photo</button>` : ""}
        ${!ed.isNew && !ed.editingAlt ? `<button class="chip" id="newPhoto">New photo</button>` : ""}</span>` : ""}
    </div></div>
    ${ed.mode === "erase" || ed.mode === "restore" ? `<div class="row brushrow"><span class="small">Brush</span>${[["s", "S"], ["m", "M"], ["l", "L"]].map(([k, n]) => `<button class="chip ${(S.brush || "m") === k ? "on" : ""}" data-brush="${k}">${n}</button>`).join("")}<button class="chip ${S.smartEdge !== false ? "on" : ""}" id="smartEdge">Hug edges</button></div>
      <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Drag on the photo to ${ed.mode} areas (hangers, hands, background). With <b>Hug edges</b> on, the brush only changes the colour you start the stroke on, so it stops at the edge of the clothes: start on the background to erase it, or on the garment to bring it back. Turn it off to paint freely. Colours update when you lift your finger.</p></details>` : ""}
    <div class="toolrow"><span class="toollbl">Colour</span><div class="tools">
      <button class="chip ${ed.mode === "pick" ? "on" : ""}" data-mode="pick">Pick a colour</button>
      ${ed.img ? `<button class="chip ${ed.mode === "wb" ? "on" : ""}" data-mode="wb">Fix colour</button>
      <button class="chip ${ed.adjOpen ? "on" : ""}" id="adjOpen">Adjust</button>
      ${!ed.autoFix && !ed.rawImg ? '<button class="chip" id="autoCol">Auto colour</button>' : ""}` : ""}
      ${ed.oldColours ? `<button class="chip" id="keepCols">Keep my old colours</button>` : ""}
    </div></div>
    ${ed.mode === "wb" ? `<p class="small">Hold and drag onto something that should be <b>white or light grey</b> (a wall, a door, a white shirt). Lift your finger and the whole photo's colour is corrected from it. Tap Fix colour again to stop.</p>` : ed.mode === "pick" ? `<p class="small">Hold and drag on the photo. A magnifier shows the exact spot, and the colour is taken when you lift your finger. To fix a colour that read wrong, tap it below first so the pick replaces it.</p>` : ""}
    ${adjustHTML(ed)}
    <div class="status" id="edStatus">${esc(ed.status)}</div>
    ${ed.img && ed.autoFix ? `<p class="small autofix">\u2713 Colours corrected for the lighting <button class="btn sm ghost" id="undoAuto">Undo</button></p>` : ed.img && ed.autoFix === false && ed.rawImg ? `<p class="small autofix">Lighting correction off <button class="btn sm ghost" id="redoAuto">Turn back on</button></p>` : ""}
    ${c === "hair" ? "" : `<div class="tagrow"><label>${ed.mode === "pick" ? "Colours (tap one to replace it with your pick)" : "Colours (tap to remove)"}</label><div class="row">${it.colours.map((col, i) => `<button class="chip ${ed.mode === "pick" && ed.pickTarget === i ? "on" : ""}" data-rmc="${i}"><i class="dot" style="background:${esc(col.hex)}"></i> ${esc(colourName(hexToLab(col.hex)))} ${Math.round(col.share * 100)}%</button>`).join("") || '<span class="small">Reading\u2026</span>'}${it.colours.length ? '<button class="chip" id="reread">Re-read</button>' : ""}</div></div>`}
    ${c === "hair" ? "" : scoreBlock(it)}
    ${ed.img ? itemPhotosHTML(ed) : ""}
    <div class="tagrow"><label for="iname">${c === "hair" ? "Style name" : "Name (optional)"}</label><input type="text" id="iname" value="${esc(it.name || "")}" placeholder="${c === "hair" ? "e.g. Big curls down, Claw clip twist" : "e.g. Rust silk blouse"}"></div>
    ${(() => {
    const ws = S.wears.filter((w) => wearRate(w) && w.items.includes(it.id));
    if (!ws.length) return "";
    const avg = ws.reduce((s, w) => s + wearRate(w), 0) / ws.length;
    return `<div class="feltrow"><b>When you wore it</b> <span class="small">\xB7 ${ws.length} time${ws.length === 1 ? "" : "s"}, avg ${Math.round(avg * 10) / 10}/10 \xB7 ${rateBand(avg).toLowerCase()}</span></div>`;
  })()}
    <div class="tagrow"><label>Your rating and favourite</label><div class="row">${rate10("ir", it.rating || 0)}<button class="chip ${favI(it) ? "on" : ""}" id="favT">${favI(it) ? "\u2665 Favourite" : "\u2661 Favourite"}</button>${it.fav == null && autoFavI(it) ? '<span class="small" style="align-self:center">\xB7 added for you</span>' : ""}</div></div>
    ${ed.isNew && ed.lastTags ? `<button class="btn sm" id="copyLast">Same tags as last item</button>` : ""}
    <div class="tagrow"><label>Type ${guessTxt ? `<span class="pill">${esc(guessTxt)}</span>` : ""}</label><div class="chips">${CATS.map(([k, n], i) => `<button class="chip ${it.category === k ? "on" : ""}" data-k="category" data-i="${i}" data-m="0">${esc(n)}</button>`).join("")}<button class="chip" id="newType">+ New type</button></div></div>
    ${ed.sugg && Object.keys(ed.sugg).length ? `<p class="suggnote">\u2726 Read from ${esc(ed.suggSrc || "the photo")}: ${Object.entries(ed.sugg).map(([k, v]) => `${TAGNAME[k] || k} ${esc(v)}`).join(" \xB7 ")}. Dashed chips are suggestions; tap to change.</p>` : ""}
    ${c === "accessory" ? chipRow("Kind (places it on the try-on view)", "kind", KINDS) : ""}
    ${c === "hair" ? "" : chipRow("Weather it works for: tap the warmest, then the coldest", "warmth", WARMTH, { range: true })}
    ${c === "hair" ? "" : `<details class="tip"><summary>\u24D8 How this works</summary><p class="small">A tee you wear alone in summer and under sweaters in winter: tap Hot, then Cold. Mark it "Base layer" below too.</p></details>`}
    ${chipRow("Dressiness: tap both ends of the range", "dress", DRESS, { range: true })}
    <p class="small" style="margin-top:-8px">A knit that goes casual or dressy depending on what it's with: tap Casual, then Dressy.</p>
    ${chipRow("Season", "seasons", SEASONS, { multi: true })}
    ${chipRow("Occasions", "occasions", S.meta.occasions, { multi: true })}
    ${c === "hair" ? "" : `
    ${chipRow("Pattern", "pattern", PATTERN)}
    ${!has(["shoes", "bag", "accessory"], c) ? chipRow("Fit and styling (pick any)", "fit", fitOpts(c), { multi: true }) : ""}
    ${c === "shoes" ? chipRow("Weight (how heavy they look)", "weight", SHOEW) : ""}
    ${c === "accessory" && S.ed.item.kind === "Necklace" ? chipRow("Necklace length", "nlen", NLEN) : ""}
    ${LEN[c] ? chipRow("Length", "length", LEN[c]) : ""}
    ${has(["pants", "skirt"], c) ? chipRow("Rise", "rise", RISE) : ""}
    ${has(["top", "sweater", "dress"], c) ? chipRow("Neckline", "neckline", NECK) + chipRow("Neckline depth (coverage)", "depth", DEPTH) : ""}
    ${has(["top", "sweater", "cardigan", "dress", "jacket", "coat"], c) ? chipRow("Sleeves", "sleeve", SLEEVE) : ""}
    ${chipRow("Also", "extras", extrasFor(c), { multi: true })}
    ${(dualTop(it) || TOPS.has(c) && isOverLayer(it)) && (ed.alt || it.alt && !ed.altRemoved) ? `<div class="tagrow"><label>Which photo to show <span class="small">\xB7 it has two ways of wearing</span></label>${[["top", "Worn as a main top"], ["layer", "Worn open, over another top"]].map(([r, n]) => `<div class="row" style="gap:6px;margin:4px 0"><span class="small grow">${n}</span>${[["main", "Main photo"], ["alt", "Second photo"]].map(([v, l]) => `<button class="chip ${((it.rolePhoto || {})[r] || (r === "top" ? "main" : "alt")) === v ? "on" : ""}" data-rp="${r}:${v}">${l}</button>`).join("")}</div>`).join("")}</div>` : ""}`}
    <div class="tagrow"><label for="notes">Notes</label><textarea id="notes" placeholder="Fit notes, where it's from, needs tailoring\u2026">${esc(it.notes)}</textarea></div>
    ${!ed.isNew ? `<p class="small">${it.wornCount ? `Worn ${it.wornCount} time${it.wornCount > 1 ? "s" : ""}, last on ${esc(it.lastWorn)}` : "Not logged as worn yet"} \xB7 in ${S.outfits.filter((o) => o.base.includes(it.id) || Object.values(o.slots || {}).flat().includes(it.id)).length} saved outfits</p>` : ""}
    <div class="tagrow"><label>Status</label><div class="chips">${STATUS.map(([k, n]) => `<button class="chip ${(it.status || "") === k ? "on" : ""}" data-st="${k}">${n}</button>`).join("")}</div></div>
    ${!ed.isNew && !["hair", "accessory", "bag"].includes(roleOf(it.category)) ? (() => {
    const g2 = goesWithAll().get(it.id);
    return g2 ? `<div class="card gw"><b>Goes with ${g2.n} of ${g2.of} ${["top", "sweater"].includes(roleOf(it.category)) ? "bottoms" : BOTTOMS.has(roleOf(it.category)) ? "tops" : "pieces"}</b><span class="small"> \xB7 in ${g2.saved} saved outfit${g2.saved === 1 ? "" : "s"}</span>${g2.of && g2.n === 0 ? '<p class="small">Nothing in your closet pairs with it yet on colour and dressiness.</p>' : ""}</div>` : "";
  })() : ""}
    ${!ed.isNew ? `<div class="tagrow"><label for="iprice">What it cost (optional)</label><input type="text" inputmode="decimal" id="iprice" value="${it.price ?? ""}" placeholder="e.g. 80">${it.price ? `<p class="small" style="margin-top:4px">$${(it.price / Math.max(1, it.wornCount || 0)).toFixed(2)} per wear so far (${it.wornCount || 0} wear${it.wornCount === 1 ? "" : "s"})</p>` : ""}</div>` : ""}
    <label class="switch"><span>Don't suggest in outfits<br><span class="small">Keeps it in your closet but out of combinations.</span></span><input type="checkbox" id="hiddenT" ${it.hidden ? "checked" : ""}></label>
    ${!ed.isNew ? `<button class="btn pri" id="buildAround" style="margin-top:14px;width:100%">Build outfits around this</button><button class="btn danger" id="delItem" style="margin-top:14px">Delete item</button>` : ""}
    <div class="foot"><button class="btn" id="cancelEd">${ed.isNew ? "Skip" : "Back"}</button>${ed.isNew && !ed.onSaved ? `<button class="btn" id="saveEd">Save</button><button class="btn pri" id="saveNext">Save &amp; add next</button>` : S.tagCheck ? `<button class="btn" id="saveEd">Save</button><button class="btn pri" id="saveTC">Save &amp; next</button>` : `<button class="btn pri" id="saveEd">Save</button>`}</div>`;
  view.innerHTML = html;
  const wrap = $("#stageWrap");
  if (stage) wrap.append(stage);
  else {
    wrap.innerHTML = `<div class="stage" id="stage"><canvas id="cv"></canvas></div>`;
    drawStage();
    bindStage();
  }
  view.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => tapChip(b));
  view.querySelectorAll("[data-addopt]").forEach((b) => b.onclick = () => addOption(b.dataset.addopt, () => {
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  }));
  $("#newType").onclick = () => newTypeSheet((key2) => {
    it.category = key2;
    it.length = null;
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  });
  view.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => {
    ed.mode = ed.mode === b.dataset.mode ? null : b.dataset.mode;
    if (ed.mode === "wb") ed.wbBase ||= ed.autoFix && ed.rawImg ? ed.rawImg : ed.img;
    ed.pickTarget = null;
    renderEdit(true);
    $("#stageWrap").className = ed.mode || ed.adjOpen ? "pinned" : "";
    drawStage();
  });
  view.querySelectorAll("[data-rmc]").forEach((b) => b.onclick = () => {
    const i = +b.dataset.rmc;
    if (ed.mode === "pick") {
      ed.pickTarget = ed.pickTarget === i ? null : i;
      renderEdit(true);
      return;
    }
    it.colours.splice(i, 1);
    norm(it.colours);
    renderEdit(true);
  });
  $("#reread") && ($("#reread").onclick = () => {
    if (ed.img) {
      it.colours = coloursFromCutout(ed.img, ed.mask);
      renderEdit(true);
    }
  });
  $("#newPhoto") && ($("#newPhoto").onclick = () => sheet(`<h2>Replace the photo</h2><p class="small">Tags, ratings, notes and outfits stay as they are. The cutout and colours are read again from the new photo.</p><div style="display:grid;gap:10px;margin-top:10px"><button class="btn pri" id="npCam">Take a photo</button><button class="btn" id="npGal">Choose from gallery</button></div>`, (el, close) => {
    const go2 = async (sel) => {
      close();
      const [f2] = await pick(sel);
      if (!f2) return;
      ed.oldColours = it.colours.map((c2) => ({ ...c2 }));
      ed.status = "Reading photo\u2026";
      renderEdit();
      try {
        ed.wbBase = ed.wbK = ed.adj = null;
        ed.img = await loadImage(f2, 1024);
        ed.status = "Removing background\u2026";
        renderEditStatus();
        ed.mask = await removeBackground(ed.img);
      } catch (e) {
        ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1);
        ed.status = "Background removal could not run; using the full photo.";
      }
      ed.cut = renderCutout(ed.img, ed.mask);
      it.colours = coloursFromCutout(ed.img, ed.mask);
      if (ed.status.startsWith("Removing")) ed.status = "New photo in. Tap Save to keep it.";
      renderEdit();
    };
    el.querySelector("#npCam").onclick = () => go2("#camIn");
    el.querySelector("#npGal").onclick = () => go2("#galIn");
  }));
  $("#keepCols") && ($("#keepCols").onclick = () => {
    it.colours = ed.oldColours;
    ed.oldColours = null;
    renderEdit(true);
    toast("Kept your earlier colours");
  });
  $("#cropItem") && ($("#cropItem").onclick = () => itemCropSheet(ed));
  $("#moreTools") && ($("#moreTools").onclick = () => {
    S.moreTools = !S.moreTools;
    renderEdit(true);
  });
  view.querySelectorAll("[data-brush]").forEach((b) => b.onclick = () => {
    S.brush = b.dataset.brush;
    renderEdit(true);
  });
  $("#smartEdge") && ($("#smartEdge").onclick = () => {
    S.smartEdge = S.smartEdge === false;
    renderEdit(true);
  });
  bindItemPhotos(ed);
  const swapImg = (on) => {
    snapshot(ed);
    ed.wbBase = ed.wbK = ed.adj = null;
    const t = ed.img;
    ed.img = ed.rawImg;
    ed.rawImg = t;
    ed.autoFix = on;
    ed.cut = renderCutout(ed.img, ed.mask);
    if (!it.colours?.some((c2) => c2.picked)) it.colours = coloursFromCutout(ed.img, ed.mask);
    renderEdit();
  };
  $("#undoAuto") && ($("#undoAuto").onclick = () => swapImg(false));
  $("#redoAuto") && ($("#redoAuto").onclick = () => swapImg(true));
  $("#autoCol") && ($("#autoCol").onclick = () => {
    snapshot(ed);
    ed.wbBase = ed.wbK = ed.adj = null;
    const g2 = autoGains(ed.img, ed.mask);
    if (!g2) {
      toast("No white or light-grey background to correct from. Try Fix colour on something white.");
      return;
    }
    ed.rawImg = ed.img;
    ed.img = applyGains(ed.img, g2);
    ed.autoFix = true;
    ed.cut = renderCutout(ed.img, ed.mask);
    if (!it.colours?.some((c2) => c2.picked)) it.colours = coloursFromCutout(ed.img, ed.mask);
    ed.status = "Colours corrected. Tap Save to keep it.";
    renderEdit();
  });
  $("#rotItem") && ($("#rotItem").onclick = () => rotateSheet(ed.cut || ed.img, (turns, fine) => {
    snapshot(ed);
    ed.src = null;
    ed.wbBase = ed.wbK = ed.adj = null;
    const W = ed.img.width, H = ed.img.height;
    ed.mask = ed.mask ? rotateMask(ed.mask, W, H, turns, fine) : null;
    ed.img = rotateCanvas(ed.img, turns, fine);
    if (!ed.mask) ed.mask = new Float32Array(ed.img.width * ed.img.height).fill(1);
    ed.cut = renderCutout(ed.img, ed.mask);
    ed.status = "Rotated. Tap Save to keep it.";
    renderEdit();
  }));
  view.querySelectorAll("[data-adj]").forEach((s) => {
    let raf = 0;
    s.onpointerdown = () => snapshot(ed);
    s.oninput = () => {
      (ed.adj ||= { b: 0, w: 0, t: 0, s: 0 })[s.dataset.adj] = +s.value;
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        redoWB(ed, true);
        drawStage();
      });
    };
    s.onchange = () => {
      redoWB(ed);
      const y = scrollY;
      renderEdit(true);
      scrollTo(0, y);
      drawStage();
    };
  });
  $("#adjX") && ($("#adjX").onclick = () => {
    ed.adjOpen = false;
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  });
  $("#adjReset") && ($("#adjReset").onclick = () => {
    snapshot(ed);
    ed.adj = { b: 0, w: 0, t: 0, s: 0 };
    redoWB(ed);
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
    drawStage();
  });
  $("#wbUndo") && ($("#wbUndo").onclick = () => {
    snapshot(ed);
    ed.img = ed.wbBase;
    ed.cut = renderCutout(ed.img, ed.mask);
    if (!it.colours?.some((c2) => c2.picked)) it.colours = coloursFromCutout(ed.img, ed.mask);
    ed.wbK = null;
    ed.wbBase = null;
    ed.adj = null;
    ed.adjOpen = false;
    ed.status = "Colour changes undone.";
    renderEdit(true);
    drawStage();
  });
  $("#adjOpen") && ($("#adjOpen").onclick = () => {
    ed.wbBase ||= ed.img;
    ed.adjOpen = !ed.adjOpen;
    renderEdit(true);
  });
  $("#edUndo") && ($("#edUndo").onclick = () => undoEdit(ed));
  $("#edMore") && ($("#edMore").onclick = () => showMore(ed));
  $("#altDone") && ($("#altDone").onclick = () => endAltEdit(ed));
  $("#altEdit") && ($("#altEdit").onclick = () => startAltEdit(ed));
  view.querySelectorAll("[data-rp]").forEach((b) => b.onclick = () => {
    const [r, v] = b.dataset.rp.split(":");
    (it.rolePhoto ||= {})[r] = v;
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  });
  $("#readTags") && ($("#readTags").onclick = () => readTagsSheet(ed));
  $("#redo") && ($("#redo").onclick = async () => {
    snapshot(ed);
    ed.status = "Removing background\u2026";
    renderEditStatus();
    try {
      ed.mask = await removeBackground(ed.img);
      ed.cut = renderCutout(ed.img, ed.mask);
      it.colours = coloursFromCutout(ed.img, ed.mask);
      ed.status = "";
    } catch (e) {
      ed.status = "Could not run: " + e.message;
    }
    renderEdit(true);
    drawStage();
  });
  $("#copyLast") && ($("#copyLast").onclick = () => {
    const lt = ed.lastTags;
    for (const k of ["warmth", "dress", "seasons", "occasions", "fabric", "pattern", "fit", "extras"]) if (lt[k] != null) it[k] = structuredClone(lt[k]);
    it.extras = (it.extras || []).filter((e) => !e.startsWith("Layering piece") && !e.startsWith("Base layer"));
    upgrade(it);
    renderEdit(true);
    toast("Copied tags from the last item");
  });
  $("#notes").oninput = (e) => it.notes = e.target.value;
  $("#iname").oninput = (e) => it.name = e.target.value;
  view.querySelectorAll("[data-st]").forEach((b) => b.onclick = () => {
    if ((b.dataset.st || null) !== it.status) it.since = b.dataset.st ? Date.now() : null;
    it.status = b.dataset.st || null;
    view.querySelectorAll("[data-st]").forEach((x) => x.classList.toggle("on", x === b));
  });
  $("#iprice") && ($("#iprice").oninput = (e) => {
    const v = parseFloat(e.target.value.replace(/[^0-9.]/g, ""));
    it.price = isNaN(v) ? null : v;
  });
  view.querySelectorAll("[data-ir]").forEach((b) => b.onclick = () => {
    const n = +b.dataset.ir;
    it.rating = it.rating === n ? null : n;
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  });
  $("#favT").onclick = () => {
    it.fav = !favI(it);
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  };
  $("#hiddenT").onchange = (e) => it.hidden = e.target.checked;
  $("#cancelEd").onclick = () => {
    if (ed.isNew && S.queue.length) nextInQueue();
    else history.back();
  };
  if (ed.fromPhoto) $("#cancelEd").textContent = "Cancel";
  $("#saveEd").onclick = () => saveItem(false);
  $("#saveNext") && ($("#saveNext").onclick = () => saveItem(true));
  $("#saveTC") && ($("#saveTC").onclick = () => saveItem(false, true));
  $("#buildAround") && ($("#buildAround").onclick = () => {
    S.around = it.id;
    S.ed = null;
    S.tab = "outfits";
    S.otab = "today";
    S.stack = [];
    history.back();
    setTimeout(render, 50);
  });
  $("#delItem") && ($("#delItem").onclick = async () => {
    if (await ask("Delete this item?", "It will be removed from this phone. This cannot be undone unless you have a backup.", "Delete", "Keep", true)) {
      for (const s of ["thumb", "cut", "orig", "mask"]) {
        await db.del("images", it.id + "_" + s);
        dropURL(it.id + "_" + s);
      }
      await db.del("items", it.id);
      S.items = S.items.filter((i) => i.id !== it.id);
      history.back();
    }
  });
}
function upgrade(it) {
  if (typeof it.fit === "string") it.fit = [it.fit];
  it.fit ||= [];
  it.extras = (it.extras || []).map((e) => e === "Layering piece" ? "Layering piece (goes over)" : e);
  return it;
}
var norm = (cs) => {
  const t = cs.reduce((s, c) => s + c.share, 0) || 1;
  cs.forEach((c) => c.share = Math.round(c.share / t * 100) / 100);
};
function drawStage() {
  const ed = S.ed, cv = $("#cv");
  if (!ed || !cv) return;
  const src = ed.mode === "wb" ? ed.wbBase || ed.img : (ed.mode === "pick" ? null : ed.cut) || ed.img || ed.cut;
  if (!src) {
    cv.width = 10;
    cv.height = 10;
    return;
  }
  if (cv.width !== src.width || cv.height !== src.height) {
    cv.width = src.width;
    cv.height = src.height;
  }
  const x = cv.getContext("2d");
  x.clearRect(0, 0, cv.width, cv.height);
  if (!ed.cut && ed.mode !== "pick") x.globalAlpha = 0.5;
  x.drawImage(src, 0, 0);
  x.globalAlpha = 1;
}
function dropper(cv, getImg, onPick, { active = () => true, pxRadius = 2 } = {}) {
  let loupe = null, down = false, last = null;
  cv.style.touchAction = "none";
  const L = 150, ZOOM = 6;
  const geo = (e) => {
    const r = fitRect(cv);
    return { r, fx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const show = (e) => {
    const img = getImg();
    if (!img) return;
    const { r, fx, fy } = geo(e), k = img.width / r.width;
    if (!loupe) {
      loupe = document.createElement("div");
      loupe.style.cssText = `position:fixed;z-index:40;pointer-events:none;width:${L}px;text-align:center`;
      loupe.innerHTML = `<canvas width="${L * 2}" height="${L * 2}" style="width:${L}px;height:${L}px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 12px rgba(0,0,0,.45);background:#888"></canvas><div style="margin-top:6px;display:inline-flex;gap:6px;align-items:center;background:var(--card);border-radius:99px;padding:4px 10px 4px 4px;font-size:13px;box-shadow:0 1px 6px rgba(0,0,0,.3)"><span class="sq sm"></span><span class="nm"></span></div>`;
      document.body.append(loupe);
    }
    let top2 = e.clientY - L - 70;
    if (top2 < 8) top2 = e.clientY + 50;
    loupe.style.left = Math.min(innerWidth - L - 8, Math.max(8, e.clientX - L / 2)) + "px";
    loupe.style.top = top2 + "px";
    const c = loupe.querySelector("canvas"), x = c.getContext("2d"), src = L / ZOOM * k;
    x.imageSmoothingEnabled = false;
    x.fillStyle = "#888";
    x.fillRect(0, 0, L * 2, L * 2);
    x.drawImage(img, fx * img.width - src / 2, fy * img.height - src / 2, src, src, 0, 0, L * 2, L * 2);
    const rr = Math.max(3, pxRadius * ZOOM * 2);
    x.strokeStyle = "#fff";
    x.lineWidth = 3;
    x.beginPath();
    x.arc(L, L, rr, 0, 7);
    x.stroke();
    x.strokeStyle = "#000";
    x.lineWidth = 1.5;
    x.beginPath();
    x.arc(L, L, rr + 2, 0, 7);
    x.stroke();
    x.beginPath();
    x.moveTo(L, L - rr - 18);
    x.lineTo(L, L - rr - 4);
    x.moveTo(L, L + rr + 4);
    x.lineTo(L, L + rr + 18);
    x.moveTo(L - rr - 18, L);
    x.lineTo(L - rr - 4, L);
    x.moveTo(L + rr + 4, L);
    x.lineTo(L + rr + 18, L);
    x.stroke();
    const hex = labToHex(sampleAt(img, fx, fy, pxRadius * k / Math.max(img.width, img.height)));
    loupe.querySelector(".sq").style.background = hex;
    loupe.querySelector(".nm").textContent = colourName(hexToLab(hex));
    last = { fx, fy, hex };
  };
  cv.addEventListener("pointerdown", (e) => {
    if (!active() || !getImg()) return;
    e.preventDefault();
    down = true;
    cv.setPointerCapture(e.pointerId);
    show(e);
  });
  cv.addEventListener("pointermove", (e) => {
    if (down) show(e);
  });
  const end2 = (e) => {
    if (!down) return;
    down = false;
    loupe?.remove();
    loupe = null;
    if (e.type === "pointerup" && last) onPick(last.hex, last.fx, last.fy);
  };
  cv.addEventListener("pointerup", end2);
  cv.addEventListener("pointercancel", end2);
}
function bindStage() {
  const cv = $("#cv");
  let down = false;
  const pos = (e) => {
    const r = fitRect(cv);
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  let ref = null, lab = null, raf = 0;
  const labOf = (ed) => {
    if (ed._lab && ed._labImg === ed.img) return ed._lab;
    const W = ed.img.width, H = ed.img.height, d = ed.img.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data, L = new Float32Array(W * H * 3);
    for (let p = 0; p < W * H; p++) {
      const v = rgbToLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]);
      L[p * 3] = v[0];
      L[p * 3 + 1] = v[1];
      L[p * 3 + 2] = v[2];
    }
    ed._lab = L;
    ed._labImg = ed.img;
    return L;
  };
  const sampleRef = (ed, cx, cy) => {
    const W = ed.img.width, H = ed.img.height, r = 3, acc = [0, 0, 0];
    let n = 0;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
      const p = (y * W + x) * 3;
      acc[0] += lab[p];
      acc[1] += lab[p + 1];
      acc[2] += lab[p + 2];
      n++;
    }
    return acc.map((v) => v / n);
  };
  const paint = (fx, fy) => {
    const ed = S.ed, W = ed.img.width, H = ed.img.height, rad = Math.max(W, H) * { s: 0.018, m: 0.035, l: 0.065 }[S.brush || "m"], cx = Math.round(fx * W), cy = Math.round(fy * H), v = ed.mode === "erase" ? 0 : 1;
    if (S.smartEdge === false || !ref) {
      for (let y = Math.max(0, cy - rad | 0); y < Math.min(H, cy + rad); y++) for (let x = Math.max(0, cx - rad | 0); x < Math.min(W, cx + rad); x++) if ((x - cx) ** 2 + (y - cy) ** 2 < rad * rad) ed.mask[y * W + x] = v;
    } else {
      const tol = 16, seen = new Uint8Array((2 * rad + 3) ** 2 | 0), R = Math.ceil(rad), side = 2 * R + 1, q = [[cx, cy]];
      const near = (p) => {
        const dl = lab[p * 3] - ref[0], da = lab[p * 3 + 1] - ref[1], db2 = lab[p * 3 + 2] - ref[2];
        return dl * dl * 0.5 + da * da + db2 * db2 < tol * tol;
      };
      while (q.length) {
        const [x, y] = q.pop();
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const lx = x - cx + R, ly = y - cy + R;
        if (lx < 0 || ly < 0 || lx >= side || ly >= side) continue;
        const k = ly * side + lx;
        if (seen[k]) continue;
        seen[k] = 1;
        if ((x - cx) ** 2 + (y - cy) ** 2 > rad * rad) continue;
        const p = y * W + x;
        if (!near(p)) continue;
        ed.mask[p] = v;
        q.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
    }
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      ed.cut = renderCutout(ed.img, ed.mask);
      drawStage();
    });
  };
  cv.addEventListener("pointerdown", (e) => {
    const ed = S.ed;
    if (!ed?.img || !ed.mode) return;
    const [fx, fy] = pos(e);
    if (ed.mode === "pick" || ed.mode === "wb") return;
    down = true;
    cv.setPointerCapture(e.pointerId);
    snapshot(ed);
    if (S.smartEdge !== false) {
      lab = labOf(ed);
      ref = sampleRef(ed, Math.round(fx * ed.img.width), Math.round(fy * ed.img.height));
    } else ref = null;
    paint(fx, fy);
  });
  cv.addEventListener("pointermove", (e) => {
    if (down) paint(...pos(e));
  });
  const up = () => {
    if (!down) return;
    down = false;
    const ed = S.ed;
    ed.item.colours = coloursFromCutout(ed.img, ed.mask);
    renderEdit(true);
  };
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  dropper(cv, () => S.ed?.mode === "wb" ? S.ed.wbBase || S.ed.img : S.ed?.img, (hex) => {
    const ed = S.ed;
    if (ed.mode === "wb") {
      fixWhite(ed, hex);
      return;
    }
    const cs = ed.item.colours, t = ed.pickTarget;
    if (t != null && cs[t]) cs[t] = { hex, share: cs[t].share, picked: true };
    else {
      cs.push({ hex, share: 1 / (cs.length + 1), picked: true });
      norm(cs);
    }
    ed.pickTarget = null;
    renderEdit(true);
    toast(t != null ? "Colour replaced" : "Colour added", 1400);
  }, { active: () => S.ed?.mode === "pick" || S.ed?.mode === "wb", pxRadius: 3 });
}
function snapshot(ed) {
  if (!ed?.img) return;
  (ed.hist ||= []).push({ img: ed.img, mask: ed.mask?.slice(), colours: structuredClone(ed.item.colours || []), wbBase: ed.wbBase, wbK: ed.wbK, adj: ed.adj && { ...ed.adj }, autoFix: ed.autoFix, rawImg: ed.rawImg, src: ed.src && { ...ed.src, box: [...ed.src.box] } });
  if (ed.hist.length > 10) ed.hist.shift();
}
function showMore(ed) {
  const s = ed.src, im = s.im, W = im.width, H = im.height, [x0, y0, x1, y1] = s.box;
  const g = Math.round(Math.max(x1 - x0, y1 - y0) * 0.2);
  const nx0 = Math.max(0, x0 - g), ny0 = Math.max(0, y0 - g), nx1 = Math.min(W, x1 + g), ny1 = Math.min(H, y1 + g), sw = nx1 - nx0, sh = ny1 - ny0;
  snapshot(ed);
  let crop = canvas(sw, sh);
  crop.getContext("2d").drawImage(im, nx0, ny0, sw, sh, 0, 0, sw, sh);
  const raw = crop;
  if (s.g0) crop = applyGains(crop, s.g0);
  const ow = x1 - x0, oh = y1 - y0, cur = ed.mask && ed.mask.length === ow * oh ? ed.mask : null, mask = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const gx = nx0 + x, gy = ny0 + y, ix = gx - x0, iy = gy - y0;
    mask[y * sw + x] = cur && ix >= 0 && iy >= 0 && ix < ow && iy < oh ? cur[iy * ow + ix] : s.mask[gy * W + gx];
  }
  s.box = [nx0, ny0, nx1, ny1];
  Object.assign(ed, { img: crop, rawImg: s.g0 ? raw : null, autoFix: !!s.g0, mask, wbBase: null, wbK: null, adj: null, adjOpen: false, mode: null });
  ed.cut = renderCutout(ed.img, ed.mask);
  if (!ed.item.colours?.some((c) => c.picked)) ed.item.colours = coloursFromCutout(ed.img, ed.mask);
  ed.status = "Showing more of the photo. Use Restore to bring back any part that was cut off, then Crop to trim.";
  renderEdit();
}
function undoEdit(ed) {
  const h = ed.hist?.pop();
  if (!h) return;
  Object.assign(ed, { img: h.img, mask: h.mask, wbBase: h.wbBase, wbK: h.wbK, adj: h.adj, autoFix: h.autoFix, rawImg: h.rawImg, src: h.src });
  ed.item.colours = h.colours;
  ed.cut = renderCutout(ed.img, ed.mask);
  ed.mode = null;
  ed.status = "Undone.";
  const y = scrollY;
  renderEdit();
  scrollTo(0, y);
}
async function loadAlt(ed) {
  if (ed.alt) return ed.alt;
  const it = ed.item, [o, m] = await Promise.all([db.get("images", it.id + "_alt_orig"), db.get("images", it.id + "_alt_mask")]);
  if (!o) return null;
  const img = await loadImage(o, 1024), mc = canvas(img.width, img.height), mx = mc.getContext("2d", { willReadFrequently: true });
  const mask = new Float32Array(img.width * img.height).fill(1);
  if (m) {
    mx.drawImage(await loadImage(m, 1024), 0, 0, img.width, img.height);
    const d = mx.getImageData(0, 0, img.width, img.height).data;
    for (let p = 0; p < mask.length; p++) mask[p] = d[p * 4] / 255;
  }
  return { img, mask, cut: renderCutout(img, mask), kind: it.alt.kind };
}
async function startAltEdit(ed) {
  const alt = await loadAlt(ed);
  if (!alt) {
    toast("Could not open the second photo");
    return;
  }
  ed.mainHold = { img: ed.img, mask: ed.mask, cut: ed.cut, colours: structuredClone(ed.item.colours || []), hist: ed.hist, wbBase: ed.wbBase, wbK: ed.wbK, adj: ed.adj, autoFix: ed.autoFix, rawImg: ed.rawImg, oldColours: ed.oldColours, sugg: ed.sugg };
  Object.assign(ed, { img: alt.img, mask: alt.mask, cut: alt.cut, hist: [], wbBase: null, wbK: null, adj: null, adjOpen: false, autoFix: null, rawImg: null, oldColours: null, mode: null, editingAlt: true, altKind: alt.kind });
  ed.item.colours = coloursFromCutout(ed.img, ed.mask);
  ed.status = "";
  scrollTo(0, 0);
  renderEdit();
}
function endAltEdit(ed, quiet = false) {
  if (!ed.editingAlt || !ed.mainHold) return;
  const h = ed.mainHold;
  ed.alt = { img: ed.img, mask: ed.mask, cut: renderCutout(ed.img, ed.mask), kind: ed.altKind };
  ed.altRemoved = false;
  Object.assign(ed, { img: h.img, mask: h.mask, cut: h.cut, hist: h.hist, wbBase: h.wbBase, wbK: h.wbK, adj: h.adj, autoFix: h.autoFix, rawImg: h.rawImg, oldColours: h.oldColours, sugg: h.sugg, adjOpen: false, mode: null, editingAlt: false, mainHold: null });
  ed.item.colours = h.colours;
  if (!quiet) {
    ed.status = "Second photo updated. Tap Save to keep it.";
    renderEdit();
  }
}
function fixWhite(ed, hex) {
  snapshot(ed);
  const [r, g, b] = [1, 3, 5].map((k2) => parseInt(hex.slice(k2, k2 + 2), 16));
  const m = (r + g + b) / 3;
  if (m < 40) {
    toast("That spot is too dark; pick something white or light grey");
    return;
  }
  const k = [m / Math.max(r, 1), m / Math.max(g, 1), m / Math.max(b, 1)];
  if (Math.max(...k) / Math.min(...k) > 2.2) {
    toast("That spot is too colourful to use; pick something white or grey");
    return;
  }
  ed.wbBase ||= ed.img;
  const km = (k[0] + k[1] + k[2]) / 3, hi = itemHighlight(ed.wbBase, ed.mask);
  const kn = k.map((v) => v / km), lift = Math.max(1, Math.min(1.6, 240 / m, 245 / (Math.max(...kn) * hi)));
  ed.wbK = kn.map((v) => v * lift);
  ed.adj = { b: 0, w: 0, t: 0, s: 0 };
  ed.adjOpen = true;
  redoWB(ed);
  ed.mode = null;
  ed.status = "Colour cast corrected. Use Brightness and Warmth below to match the piece, then Save.";
  renderEdit();
  toast("Colour corrected", 1400);
  ed.autoFix = null;
}
function redoWB(ed, quick = false) {
  ed.wbBase ||= ed.img;
  const a = ed.adj ||= { b: 0, w: 0, t: 0, s: 0 }, k = ed.wbK || [1, 1, 1], f2 = 1 + a.b / 100;
  const g = [k[0] * f2 * (1 + a.w / 150), k[1] * f2 * (1 - a.t / 150), k[2] * f2 * (1 - a.w / 150)];
  ed.img = applyAdjust(ed.wbBase, g, 1 + a.s / 100);
  ed.cut = renderCutout(ed.img, ed.mask);
  if (!quick && !ed.item.colours?.some((c) => c.picked)) ed.item.colours = coloursFromCutout(ed.img, ed.mask);
}
var ADJ = [["b", "Brightness", "Darker", "Lighter", -40, 30], ["w", "Warmth", "Cooler", "Warmer", -30, 30], ["t", "Tint", "Greener", "Pinker", -30, 30], ["s", "Colour strength", "Muted", "Vivid", -50, 50]];
function adjustHTML(ed) {
  if (!ed.img || !ed.adjOpen) return "";
  const a = ed.adj || {};
  return `<div class="card adjcard"><div class="row"><b class="grow">Adjust colour</b><button class="btn sm ghost" id="adjX">Done</button></div>
    <p class="small">Hold the item next to the screen in daylight and move these until they match.</p>
    ${ADJ.map(([k, n, lo, hi, mn, mx]) => `<div class="adjrow"><label for="adj_${k}">${n}</label><div class="adjs"><span class="small">${lo}</span><input type="range" id="adj_${k}" data-adj="${k}" min="${mn}" max="${mx}" step="2" value="${a[k] || 0}"><span class="small">${hi}</span></div></div>`).join("")}
    <div class="row" style="margin-top:6px"><button class="btn sm" id="adjReset">Reset sliders</button><button class="btn sm" id="wbUndo">Undo all colour changes</button></div></div>`;
}
async function saveItem(next, tcNext = false) {
  const ed = S.ed, it = ed.item;
  if (ed.editingAlt) endAltEdit(ed, true);
  if (!it.category) {
    toast("Pick a type first");
    return;
  }
  if (ed.isNew && !ed.dupOk) {
    const sim = similarOwned(it);
    if (sim.length) {
      const urls = await Promise.all(sim.slice(0, 3).map((s) => imgURL(s.id + "_thumb")));
      sheet(`<h2>Already have one like this?</h2><p class="small">You own ${sim.length === 1 ? "a piece" : sim.length + " pieces"} of the same kind in nearly the same colour:</p><div class="row" style="gap:8px;margin:10px 0">${urls.map((u) => `<img src="${u}" alt="" style="width:86px;height:110px;object-fit:contain;background:var(--tilebg);border-radius:12px">`).join("")}</div>
      <div class="row"><button class="btn" id="dupC">Don't add it</button><span class="grow"></span><button class="btn pri" id="dupS">Save anyway</button></div>`, (el, close) => {
        el.querySelector("#dupS").onclick = () => {
          close();
          ed.dupOk = true;
          saveItem(next);
        };
        el.querySelector("#dupC").onclick = () => {
          close();
          next && S.queue?.length ? nextInQueue() : history.back();
        };
      });
      return;
    }
  }
  if (ed.img) {
    const cut = ed.cut || ed.img;
    const tr = trimmed(cut, ed.mask, 800), th = trimmed(cut, ed.mask, 300);
    const mc = canvas(ed.img.width, ed.img.height), mx = mc.getContext("2d"), md = mx.createImageData(mc.width, mc.height);
    for (let p = 0; p < ed.mask.length; p++) {
      const v = Math.round(ed.mask[p] * 255);
      md.data[p * 4] = md.data[p * 4 + 1] = md.data[p * 4 + 2] = v;
      md.data[p * 4 + 3] = 255;
    }
    mx.putImageData(md, 0, 0);
    const [bCut, bTh, bOrig, bMask] = await Promise.all([toBlob(tr), toBlob(th, "image/webp", 0.8), toBlob(ed.img, "image/jpeg", 0.85), toBlob(mc, "image/png")]);
    await db.put("images", bCut, it.id + "_cut");
    await db.put("images", bTh, it.id + "_thumb");
    await db.put("images", bOrig, it.id + "_orig");
    await db.put("images", bMask, it.id + "_mask");
    ["cut", "thumb"].forEach((s) => dropURL(it.id + "_" + s));
    if (ed.alt) await saveAltPhoto(it, ed.alt);
    else if (ed.altRemoved && it.alt) {
      for (const s of ["alt_cut", "alt_thumb", "alt_orig", "alt_mask"]) {
        await db.del("images", it.id + "_" + s);
        dropURL(it.id + "_" + s);
      }
      delete it.alt;
    }
  }
  it.updated = Date.now();
  S.model = null;
  await db.put("items", it);
  const i = S.items.findIndex((x) => x.id === it.id);
  if (i >= 0) S.items[i] = it;
  else S.items.unshift(it);
  S.meta.lastTags = { warmth: it.warmth, dress: it.dress, seasons: it.seasons, occasions: it.occasions, fabric: it.fabric, pattern: it.pattern, fit: it.fit, extras: it.extras };
  saveMeta("lastTags");
  navigator.storage?.persist?.().catch(() => {
  });
  toast("Saved");
  if (ed.onSaved) {
    ed.onSaved(it);
    S.ed = null;
    history.back();
    return;
  }
  if (tcNext) {
    const nq = tagQueue().filter((i2) => i2.id !== it.id);
    if (nq.length) {
      S.replaceNav = true;
      S.ed = null;
      openItem(nq[0].id);
      return;
    }
    toast("That was the last one. All tagged.");
    S.tagCheck = false;
    history.back();
    return;
  }
  if (ed.isNew && S.queue.length) return nextInQueue();
  if (ed.isNew && S.stack.length) S.stack[S.stack.length - 1] = "closet";
  if (ed.isNew && next) {
    const f2 = await pick("#camIn");
    if (f2.length) {
      S.queue = f2;
      S.qTotal = 1;
      nextInQueue();
    } else history.back();
    return;
  }
  history.back();
}
async function renderMe() {
  $("#title").textContent = "Colour & me";
  const P2 = S.meta.palette, con = contrastLevel(S.meta.contrast), C = S.meta.contrast;
  const byRole = (r) => P2.cards.filter((c) => c.role === r);
  const cardHTML = (c) => `<div class="card"><div class="row"><b class="grow">${esc(c.name)}</b><span class="pill">${esc(Object.fromEntries(ROLES)[c.role])}</span></div>
    <div class="swgrid" style="margin-top:10px">${c.swatches.map((h, i) => `<button style="background:${esc(h)}" data-sw="${esc(c.id)}:${i}" aria-label="${esc(colourName(hexToLab(h)))}"></button>`).join("")}<button class="addsw" data-addsw="${esc(c.id)}" aria-label="Add swatch">+</button></div>
    <div class="chips" style="margin-top:10px">${ROLES.map(([k, n]) => `<button class="chip ${c.role === k ? "on" : ""}" data-role="${esc(c.id)}:${k}">${n}</button>`).join("")}</div>
    <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-ren="${esc(c.id)}">Rename</button><button class="btn sm ghost danger" data-delc="${esc(c.id)}">Remove group</button></div></div>`;
  view.innerHTML = `
    <div class="secthead"><h2>Your palette</h2><button class="btn sm" id="impPal">Read a palette file</button></div>
    <div class="tagrow"><label for="season">Season</label><input type="text" id="season" list="seasons12" value="${esc(S.meta.season || "")}" placeholder="e.g. Deep Autumn"><datalist id="seasons12">${SEASON12.map((s) => `<option value="${s}">`).join("")}</datalist></div>
    ${P2.cards.length ? "" : `<details class="tip"><summary>\u24D8 How this works</summary><p class="small">Upload your palette image or PDF. The app finds each group of swatches and you tell it which is your main palette, neutrals, colours to use with caution and colours to avoid. You can add, fix or remove any swatch later.</p></details>`}
    ${["main", "neutral", "caution", "avoid", "skip"].flatMap(byRole).map(cardHTML).join("")}
    <div class="row"><button class="btn sm" id="newGroup">New empty group</button></div>
    ${P2.cards.length ? `<label class="switch"><span>Score main palette and neutrals together<br><span class="small">Off: neutral-coloured items are compared only with your neutrals.</span></span><input type="checkbox" id="combine" ${P2.combine !== false ? "checked" : ""}></label>` : ""}

    <div class="secthead"><h2>Colour pairings</h2><button class="btn sm" id="addPair">Add</button></div>
    <div class="card">${(S.meta.pairs || []).length ? `<div class="row">${S.meta.pairs.map(([a, b], i) => `<button class="chip" data-rmpair="${i}"><i class="dot" style="background:${esc(a)}"></i><i class="dot" style="background:${esc(b)};margin-left:-4px"></i> \xD7</button>`).join("")}</div>` : '<details class="tip"><summary>\u24D8 How this works</summary><p class="small">Add pairs from your palette that you know look good together (like the pairing ideas on your palette card). Outfits with them score higher.</p></details>'}
      <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Also built in: well-known pairs (navy + camel, rust + teal, olive + burgundy, plum + forest green\u2026) and common clashes (two brights like red + pink, muddy brown + grey, navy + black). Denim counts as a neutral.</p></details></div>

    <div class="secthead"><h2>Contrast</h2><button class="btn sm" id="goCon">${C.skin ? "Resample" : "Sample from a photo"}</button></div>
    <div class="card">${C.skin ? `<div class="row">${[["skin", "Skin"], ["hair", "Hair"], ["eyes", "Eyes"]].map(([k, n]) => C[k] ? `<span class="row" style="gap:6px"><span class="sq sm" style="background:${esc(C[k])}"></span>${n}</span>` : "").join("")}</div>
      <p>Read from photo: <b>${con ? con.level : "\u2013"}</b> <span class="small">(lightness gap ${con?.value ?? "\u2013"})</span></p>` : '<p class="small">Tap your skin, hair and eyes on a photo of you to work out your contrast level.</p>'}
      <div class="chips">${[["", "Use photo reading"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]].map(([k, n]) => `<button class="chip ${(C.override || "") === k ? "on" : ""}" data-ov="${k}">${n}</button>`).join("")}</div>
      <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Contrast is the gap in lightness between your skin, hair and eyes. Photo lighting shifts it, so set it by hand if the reading looks off.</p></details></div>

    ${styleSettingsHTML()}

    <div class="secthead"><h2>What you rate highly</h2><button class="btn sm" id="anAll">Analyse all photos</button></div>
    <div class="card" id="insights"></div>

    <div class="secthead"><h2>Item types</h2><button class="btn sm" id="addType">Add</button></div>
    <div class="chips">${CATS.map(([k, n]) => `<button class="chip" data-ty="${esc(k)}">${esc(n)}${k.startsWith("c_") ? ` <span class="tag">like ${esc((CATNAME[ROLE[k]] || ROLE[k]).toLowerCase())}</span>` : ""}</button>`).join("")}</div>
    <p class="small">Tap one of your own types to rename or remove it. Built-in types stay.</p>

    <div class="secthead"><h2>Occasions</h2><button class="btn sm" id="addOcc">Add</button></div>
    <div class="chips">${S.meta.occasions.map((o, i) => `<button class="chip" data-occ="${i}">${esc(o)}</button>`).join("")}</div>
    <p class="small">Tap one to rename or remove it.</p>

    <h2>Backup</h2>
    <div class="card"><details class="tip"><summary>\u24D8 How this works</summary><p class="small">Everything lives only on this phone. Save a backup file now and then (photos included), and keep it somewhere safe. Restoring replaces what's here.</p></details>
      ${inFrame ? `<p class="small" style="color:var(--mixed)">This test preview can't save files. Backup and restore work in the installed version.</p>` : ""}
      <div class="row"><button class="btn" id="bkSave">Save backup file</button><button class="btn" id="bkLoad">Restore from file</button></div>
      <p class="small" id="storeInfo"></p><p class="small">App version 91</p></div>
    <h2>Item colours</h2>
    <div class="card"><p class="small">Re-read the colours of every item with the newer colour reading and lighting correction. Colours you picked yourself with the dropper are kept.</p><button class="btn" id="rereadAll">Re-read all item colours</button><p class="small" id="rereadInfo"></p></div>

    <details class="card"><summary>What the on-device models can and can't do</summary>
      <p><b>Background removal</b> (U\xB2-Net-p, 4.6 MB). Finds the main object in the photo. Works best on a hanger against a plain wall or door in even light. It can miss with white-on-white, sheer or lacy fabric, and it often keeps the hanger. Use Erase and Restore to fix it.</p>
      <p><b>Item-type guess</b> (MobileNetV2, 14 MB). A general image model that knows about 60 clothing and accessory classes, mapped to your ten types, plus a small shape hint. Good at dress vs pants vs shoes vs bag. Weaker at sweater vs top and jacket vs coat. It does not read cut, rise, neckline or sleeve length, so those are taps.</p>
      <p><b>Colours</b> are math, not a model: the cutout's pixels are grouped in CIELAB, and colours closer than \u0394E 8 are merged. Accurate to the photo, so the light you shoot in matters.</p>
      <p><b>Palette reading</b> is also math: it finds flat, evenly spaced blocks of colour and groups the ones that sit together in a grid. It checks empty-looking slots in each row so a swatch close to the background colour isn't missed.</p>
      <p><b>Scores</b>: for each item colour, the distance (\u0394E 2000) to your closest swatch, plus how its lightness, brightness and warmth sit against your palette's range. A colour near your avoid list is capped at 35; near caution, at 60.</p>
      <p class="small">Everything runs on this phone. Nothing is uploaded.</p></details>`;
  $("#impPal").onclick = importPalette;
  bindStyleSettings();
  $("#season").onchange = (e) => {
    S.meta.season = e.target.value.trim();
    saveMeta("season");
  };
  $("#combine") && ($("#combine").onchange = (e) => {
    P2.combine = e.target.checked;
    saveMeta("palette");
  });
  $("#newGroup").onclick = () => {
    P2.cards.push({ id: uid(), name: "New group", role: "main", swatches: [] });
    saveMeta("palette");
    render();
  };
  view.querySelectorAll("[data-role]").forEach((b) => b.onclick = () => {
    const [id, r] = b.dataset.role.split(":");
    P2.cards.find((c) => c.id === id).role = r;
    saveMeta("palette");
    render();
  });
  view.querySelectorAll("[data-sw]").forEach((b) => b.onclick = () => {
    const [id, i] = b.dataset.sw.split(":");
    editSwatch(id, +i);
  });
  view.querySelectorAll("[data-addsw]").forEach((b) => b.onclick = () => editSwatch(b.dataset.addsw, -1));
  view.querySelectorAll("[data-ren]").forEach((b) => b.onclick = () => renameSheet("Rename group", P2.cards.find((c) => c.id === b.dataset.ren).name, (v) => {
    P2.cards.find((c) => c.id === b.dataset.ren).name = v;
    saveMeta("palette");
    render();
  }));
  view.querySelectorAll("[data-delc]").forEach((b) => b.onclick = async () => {
    if (await ask("Remove this group?", "Its swatches will be removed from your palette.", "Remove", "Keep", true)) {
      P2.cards = P2.cards.filter((c) => c.id !== b.dataset.delc);
      saveMeta("palette");
      render();
    }
  });
  $("#goCon").onclick = () => go("contrast");
  view.querySelectorAll("[data-rmpair]").forEach((b) => b.onclick = async () => {
    S.meta.pairs.splice(+b.dataset.rmpair, 1);
    await saveMeta("pairs");
    render();
  });
  $("#addPair").onclick = () => {
    const all = [...new Set(S.meta.palette.cards.filter((c) => c.role === "main" || c.role === "neutral").flatMap((c) => c.swatches))];
    if (!all.length) {
      toast("Set up your palette first");
      return;
    }
    const pickd = [];
    sheet(`<h2>Add a pairing</h2><p class="small">Tap two colours that go together.</p><div class="swgrid" style="margin-top:10px">${all.map((h) => `<button style="background:${h}" data-ph="${h}" aria-label="${esc(colourName(hexToLab(h)))}"></button>`).join("")}</div>
      <div class="row" style="margin-top:14px"><span class="small grow" id="pairSel">0 of 2 picked</span><button class="btn" id="pairC">Cancel</button><button class="btn pri" id="pairS" disabled>Save</button></div>`, (el, close) => {
      el.querySelectorAll("[data-ph]").forEach((b) => b.onclick = () => {
        const h = b.dataset.ph;
        const i = pickd.indexOf(h);
        if (i >= 0) pickd.splice(i, 1);
        else if (pickd.length < 2) pickd.push(h);
        el.querySelectorAll("[data-ph]").forEach((x) => x.style.outline = pickd.includes(x.dataset.ph) ? "3px solid var(--acc)" : "");
        el.querySelector("#pairSel").textContent = pickd.length ? pickd.map((h2) => colourName(hexToLab(h2))).join(" + ") : "0 of 2 picked";
        el.querySelector("#pairS").disabled = pickd.length !== 2;
      });
      el.querySelector("#pairC").onclick = close;
      el.querySelector("#pairS").onclick = async () => {
        S.meta.pairs = [...S.meta.pairs || [], [...pickd]];
        await saveMeta("pairs");
        close();
        render();
      };
    });
  };
  view.querySelectorAll("[data-ov]").forEach((b) => b.onclick = () => {
    S.meta.contrast.override = b.dataset.ov || null;
    saveMeta("contrast");
    render();
  });
  $("#addType").onclick = () => newTypeSheet(() => render());
  view.querySelectorAll("[data-ty]").forEach((b) => b.onclick = () => {
    const k = b.dataset.ty;
    if (!k.startsWith("c_")) {
      toast("Built-in types can't be changed");
      return;
    }
    const c = S.meta.cats.find((x) => x.key === k);
    typeSheet(() => {
      S.model = null;
      render();
    }, c);
  });
  $("#addOcc").onclick = () => renameSheet("New occasion", "", (v) => {
    S.meta.occasions.push(v);
    saveMeta("occasions");
    render();
  });
  view.querySelectorAll("[data-occ]").forEach((b) => b.onclick = () => {
    const i = +b.dataset.occ;
    renameSheet("Rename occasion", S.meta.occasions[i], (v) => {
      const old = S.meta.occasions[i];
      S.meta.occasions[i] = v;
      saveMeta("occasions");
      renameOccInItems(old, v);
      render();
    }, () => {
      S.meta.occasions.splice(i, 1);
      saveMeta("occasions");
      render();
    });
  });
  {
    const m = model(), ins = insights(m), hi = ins.filter((i) => i.diff > 0), lo = ins.filter((i) => i.diff < 0).reverse();
    $("#insights").innerHTML = m.n < MIN_EXAMPLES ? `<p class="small">Rate ${MIN_EXAMPLES - m.n} more photo${MIN_EXAMPLES - m.n === 1 ? "" : "s"} or outfit${MIN_EXAMPLES - m.n === 1 ? "" : "s"} and patterns start showing here. ${m.n} so far.</p>` : `<p class="small">From ${m.n} ratings, average ${(m.mean * 2).toFixed(1)} out of 10. Only patterns seen at least 3 times show up.</p>
        ${hi.length ? `<h3>You rate higher</h3>${hi.map((i) => `<p>${esc(i.text)} <b class="great">+${i.diff}</b> <span class="small">(${i.n})</span></p>`).join("")}` : ""}
        ${lo.length ? `<h3>You rate lower</h3>${lo.map((i) => `<p>${esc(i.text)} <b class="off">${i.diff}</b> <span class="small">(${i.n})</span></p>`).join("")}` : ""}
        ${!ins.length ? '<p class="small">No clear patterns yet.</p>' : ""}`;
  }
  $("#anAll").onclick = async () => {
    const todo = S.outfits.flatMap((o) => (o.photos || []).map((p) => ({ o, p })));
    if (!todo.length) {
      toast("No outfit photos yet");
      return;
    }
    let i = 0;
    for (const { o, p } of todo) {
      toast(`Analysing photo ${++i} of ${todo.length}\u2026`, 1500);
      try {
        await analysePhoto(p);
      } catch (e) {
        p.analysis = { error: e.message };
      }
      await db.put("outfits", o);
    }
    autoLearnShape();
    S.model = null;
    toast("Done");
    render();
  };
  $("#bkSave").onclick = saveBackup;
  $("#rereadAll").onclick = async () => {
    const info = $("#rereadInfo"), list = S.items.filter((i) => roleOf(i.category) !== "hair");
    let n = 0, done = 0;
    for (const it of list) {
      done++;
      if (done % 3 === 0) info.textContent = `Reading ${done} of ${list.length}\u2026`;
      if (it.colours?.some((c) => c.picked)) continue;
      const bo = await db.get("images", it.id + "_orig"), bm = await db.get("images", it.id + "_mask");
      if (!bo) continue;
      const img = await loadImage(bo, 800), W = img.width, H = img.height;
      let mask = new Float32Array(W * H).fill(1);
      if (bm) {
        const mi = await loadImage(bm, 800), mc = canvas(W, H), mx = mc.getContext("2d", { willReadFrequently: true });
        mx.drawImage(mi, 0, 0, W, H);
        const md = mx.getImageData(0, 0, W, H).data;
        for (let p = 0; p < W * H; p++) mask[p] = md[p * 4] / 255;
      }
      const g = autoGains(img, mask), src = g ? applyGains(img, g) : img;
      const cs = coloursFromCutout(src, mask);
      if (!cs.length) continue;
      it.colours = cs;
      it.updated = Date.now();
      await db.put("items", it);
      n++;
    }
    S.model = null;
    info.textContent = `Done: ${n} item${n === 1 ? "" : "s"} updated.`;
    toast("Colours re-read");
  };
  $("#bkLoad").onclick = loadBackup;
  storageInfo();
}
async function renameOccInItems(a, b) {
  for (const it of S.items) if (it.occasions?.includes(a)) {
    it.occasions = it.occasions.map((o) => o === a ? b : o);
    await db.put("items", it);
  }
}
function renameSheet(title, val, onSave, onDelete) {
  sheet(`<h2>${esc(title)}</h2><input type="text" id="rnv" value="${esc(val)}"><div class="row" style="margin-top:14px">${onDelete ? '<button class="btn danger" id="rnd">Remove</button>' : ""}<span class="grow"></span><button class="btn" id="rnc">Cancel</button><button class="btn pri" id="rns">Save</button></div>`, (el, close) => {
    const inp = el.querySelector("#rnv");
    inp.focus();
    el.querySelector("#rnc").onclick = close;
    el.querySelector("#rns").onclick = () => {
      const v = inp.value.trim();
      if (v) {
        close();
        onSave(v);
      }
    };
    el.querySelector("#rnd") && (el.querySelector("#rnd").onclick = () => {
      close();
      onDelete();
    });
  });
}
async function storageInfo() {
  try {
    const e = await navigator.storage.estimate(), p = await navigator.storage.persisted?.();
    $("#storeInfo").textContent = `${S.items.length} items \xB7 about ${Math.round(e.usage / 1e6)} MB used${p ? " \xB7 storage is protected from automatic clearing" : ""}`;
  } catch {
  }
}
async function editSwatch(cardId, idx) {
  const P2 = S.meta.palette, card = P2.cards.find((c) => c.id === cardId);
  let hex = idx >= 0 ? card.swatches[idx] : "#808080";
  const src = card.src ? await db.get("images", card.src) : null;
  sheet(`<h2>${idx >= 0 ? "Edit swatch" : "Add a swatch"}</h2>
    <div class="row"><span class="sq" id="swPrev" style="width:64px;height:64px;background:${hex}"></span><div class="grow"><div id="swName">${esc(colourName(hexToLab(hex)))}</div><input type="text" id="swHex" value="${hex}" style="margin-top:6px"></div></div>
    <div class="row" style="margin-top:10px"><label class="btn sm">Colour wheel <input type="color" id="swCol" value="${hex}" style="width:30px;height:24px;border:0;padding:0;background:none"></label>
      <button class="btn sm" id="swPhoto">Pick from a photo</button></div>
    ${src ? `<p class="small" style="margin-top:10px">Or hold and drag on the palette file, and lift your finger on the colour you want:</p><div class="imgwrap"><canvas id="swSrc"></canvas></div>` : ""}
    <div class="tagrow"><label>Group</label><div class="chips">${P2.cards.map((c) => `<button class="chip ${c.id === cardId ? "on" : ""}" data-mv="${esc(c.id)}">${esc(c.name)}</button>`).join("")}</div></div>
    <div class="row" style="margin-top:14px">${idx >= 0 ? '<button class="btn danger" id="swDel">Delete</button>' : ""}<span class="grow"></span><button class="btn" id="swCancel">Cancel</button><button class="btn pri" id="swSave">Save</button></div>`, async (el, close) => {
    let target = cardId;
    const set = (h) => {
      if (!/^#[0-9a-f]{6}$/i.test(h)) return;
      hex = h.toLowerCase();
      el.querySelector("#swPrev").style.background = hex;
      el.querySelector("#swHex").value = hex;
      el.querySelector("#swCol").value = hex;
      el.querySelector("#swName").textContent = colourName(hexToLab(hex));
    };
    el.querySelector("#swHex").onchange = (e) => set(e.target.value.trim().startsWith("#") ? e.target.value.trim() : "#" + e.target.value.trim());
    el.querySelector("#swCol").oninput = (e) => set(e.target.value);
    const tapPick = (cvs, img) => dropper(cvs, () => img, (h) => set(h), { pxRadius: 2 });
    if (src) {
      const im = await loadImage(src, 1400), cv = el.querySelector("#swSrc");
      cv.width = im.width;
      cv.height = im.height;
      cv.getContext("2d").drawImage(im, 0, 0);
      tapPick(cv, im);
    }
    el.querySelector("#swPhoto").onclick = async () => {
      const [f2] = await pick("#photoIn");
      if (!f2) return;
      const im = await loadImage(f2, 1400);
      let cv = el.querySelector("#swSrc");
      if (!cv) {
        el.querySelector(".row").insertAdjacentHTML("afterend", '<p class="small" style="margin-top:10px">Hold and drag on the photo, and lift your finger on the colour you want:</p><div class="imgwrap"><canvas id="swSrc"></canvas></div>');
        cv = el.querySelector("#swSrc");
      }
      const c2 = cv.cloneNode();
      cv.replaceWith(c2);
      c2.width = im.width;
      c2.height = im.height;
      c2.getContext("2d").drawImage(im, 0, 0);
      tapPick(c2, im);
    };
    el.querySelectorAll("[data-mv]").forEach((b) => b.onclick = () => {
      target = b.dataset.mv;
      el.querySelectorAll("[data-mv]").forEach((x) => x.classList.toggle("on", x === b));
    });
    el.querySelector("#swCancel").onclick = close;
    el.querySelector("#swDel") && (el.querySelector("#swDel").onclick = () => {
      card.swatches.splice(idx, 1);
      saveMeta("palette");
      close();
      render();
    });
    el.querySelector("#swSave").onclick = () => {
      if (idx >= 0) card.swatches.splice(idx, 1);
      const t = P2.cards.find((c) => c.id === target);
      if (idx >= 0 && target === cardId) t.swatches.splice(idx, 0, hex);
      else t.swatches.push(hex);
      saveMeta("palette");
      close();
      render();
    };
  });
}
async function importPalette() {
  const [f2] = await pick("#palIn");
  if (!f2) return;
  toast("Reading swatches\u2026", 1500);
  let pages;
  try {
    pages = (f2.type === "application/pdf" ? await pdfPages(f2) : [await loadImage(f2, 2200)]).map(trimBorders);
  } catch (e) {
    toast("Could not open that file: " + e.message, 4e3);
    return;
  }
  const found = pages.map((p) => ({ img: p, groups: extractSwatches(p) }));
  const all = found.flatMap((pg, pi) => pg.groups.map((g) => ({ page: pi, g, swatches: g.swatches.map((s) => labToHex(s.lab)) })));
  const order = [...all].sort((a, b) => b.swatches.length - a.swatches.length);
  all.forEach((a) => a.role = "skip");
  const chromaOf = (g) => g.g.swatches.reduce((s, w) => s + Math.hypot(w.lab[1], w.lab[2]), 0) / g.g.swatches.length;
  const neu = [...all].filter((g) => g.swatches.length >= 3 && chromaOf(g) < 22).sort((a, b) => chromaOf(a) - chromaOf(b))[0];
  if (neu) neu.role = "neutral";
  order.filter((g) => g !== neu && g.swatches.length >= 6).slice(0, 2).forEach((g) => g.role = "main");
  if (!order.some((g) => g.role === "main") && order[0] && order[0] !== neu) order[0].role = "main";
  S.review = { file: f2, pages: found, groups: all, srcBlob: await toBlob(pages[0], "image/jpeg", 0.92) };
  go("palette-review");
}
var GCOL = ["#e0503a", "#2f7de1", "#2aa36b", "#c58a00", "#9b51e0", "#d1477f", "#1d9fb0", "#777"];
async function renderReview() {
  const R = S.review;
  if (!R) return setTab("me");
  $("#title").textContent = "Check your palette";
  view.innerHTML = `<p class="small">Found ${R.groups.length} group${R.groups.length === 1 ? "" : "s"} of swatches. Tell the app what each group is; groups you don't need can stay as Other. A swatch the same colour as the card behind it (like cream on cream) can be missed: add it after saving with + and the dropper.</p>
    ${R.pages.map((pg, pi) => `<div class="imgwrap" style="margin:10px 0" data-page="${pi}"><canvas></canvas>${R.groups.filter((g) => g.page === pi).map((g, gi) => g.g.swatches.map((s) => `<span class="groupbox" style="border-color:${GCOL[R.groups.indexOf(g) % GCOL.length]};left:${s.box[0] * 100}%;top:${s.box[1] * 100}%;width:${s.box[2] * 100}%;height:${s.box[3] * 100}%"></span>`).join("")).join("")}</div>`).join("")}
    ${R.groups.map((g, i) => `<div class="card" style="border-left:5px solid ${GCOL[i % GCOL.length]}"><div class="row"><b class="grow">Group ${i + 1}</b><span class="small">${g.swatches.length} swatches</span></div>
      <div class="swgrid" style="margin:8px 0">${g.swatches.map((h, j) => `<button style="background:${h}" data-rx="${i}:${j}" aria-label="Remove ${esc(colourName(hexToLab(h)))}"></button>`).join("")}</div>
      <div class="chips">${ROLES.map(([k, n]) => `<button class="chip ${g.role === k ? "on" : ""}" data-gr="${i}:${k}">${n}</button>`).join("")}</div></div>`).join("")}
    ${!R.groups.length ? `<p>No swatch grid was found. You can still add swatches by hand: save, then tap + in a group.</p>` : ""}
    <p class="small">Tap a swatch here to drop it if it read wrong.</p>
    <div class="foot"><button class="btn" id="rvCancel">Cancel</button><button class="btn pri" id="rvSave">Save palette</button></div>`;
  view.querySelectorAll("[data-page]").forEach((w) => {
    const pg = R.pages[+w.dataset.page].img, cv = w.querySelector("canvas");
    cv.width = pg.width;
    cv.height = pg.height;
    cv.getContext("2d").drawImage(pg, 0, 0);
  });
  view.querySelectorAll("[data-gr]").forEach((b) => b.onclick = () => {
    const [i, r] = b.dataset.gr.split(":");
    R.groups[+i].role = r;
    const y = scrollY;
    renderReview();
    scrollTo(0, y);
  });
  view.querySelectorAll("[data-rx]").forEach((b) => b.onclick = () => {
    const [i, j] = b.dataset.rx.split(":").map(Number);
    R.groups[i].swatches.splice(j, 1);
    R.groups[i].g.swatches.splice(j, 1);
    const y = scrollY;
    renderReview();
    scrollTo(0, y);
  });
  $("#rvCancel").onclick = () => {
    S.review = null;
    history.back();
  };
  $("#rvSave").onclick = async () => {
    const P2 = S.meta.palette;
    const replace = P2.cards.length ? await ask("Replace your current palette?", "Replace swaps in these groups. Add keeps your current groups too.", "Replace", "Add to it") : true;
    if (replace) P2.cards = [];
    const srcKey = "pal_" + uid();
    await db.put("images", R.srcBlob, srcKey);
    const names = { main: "Best colours", neutral: "Neutrals", caution: "Use with caution", avoid: "Avoid", skip: "Other swatches" };
    R.groups.filter((g) => g.swatches.length).forEach((g) => P2.cards.push({ id: uid(), name: names[g.role], role: g.role, swatches: g.swatches, src: srcKey }));
    await saveMeta("palette");
    S.meta.contrast.src = srcKey;
    await saveMeta("contrast");
    S.review = null;
    toast("Palette saved");
    history.back();
  };
}
async function renderContrast() {
  $("#title").textContent = "Contrast";
  const C = S.meta.contrast;
  S.cmode ||= "skin";
  const srcKey = C.photo || C.src;
  view.innerHTML = `<details class="tip"><summary>\u24D8 How this works</summary><p class="small">Pick Skin, Hair or Eyes, then hold and drag on the photo. A magnifier shows the exact spot; lift your finger to take the colour. Choose an even, daylight photo without heavy filters. For skin, tap the cheek or forehead away from shine.</p></details>
    <div class="row" style="margin:8px 0"><button class="btn sm" id="cPhoto">Choose a photo of me</button>${C.src && C.photo ? '<button class="btn sm" id="cUsePal">Use palette file photo</button>' : ""}</div>
    <div class="chips" style="margin:8px 0">${[["skin", "Skin"], ["hair", "Hair"], ["eyes", "Eyes"]].map(([k, n]) => `<button class="chip ${S.cmode === k ? "on" : ""}" data-cm="${k}">${C[k] ? `<i class="dot" style="background:${esc(C[k])}"></i> ` : ""}${n}</button>`).join("")}</div>
    <div class="imgwrap" id="cWrap">${srcKey ? `<canvas id="cCv"></canvas>` : '<p class="empty">Choose a photo to start.</p>'}</div>
    <div class="card" id="cRes"></div>
    <div class="foot"><button class="btn pri" id="cDone">Done</button></div>`;
  const showRes = () => {
    const r = contrastLevel(C);
    $("#cRes").innerHTML = r ? `<b>Contrast: ${r.level}</b> <span class="small">(lightness gap ${r.value})</span><p class="small">Under 25 reads as low, 25\u201345 medium, over 45 high.</p>` : '<span class="small">Sample skin and hair to see your level. Eyes are optional.</span>';
  };
  showRes();
  view.querySelectorAll("[data-cm]").forEach((b) => b.onclick = () => {
    S.cmode = b.dataset.cm;
    view.querySelectorAll("[data-cm]").forEach((x) => x.classList.toggle("on", x === b));
  });
  $("#cPhoto").onclick = async () => {
    const [f2] = await pickPhoto();
    if (!f2) return;
    const k = "me_" + uid();
    await db.put("images", f2, k);
    C.photo = k;
    await saveMeta("contrast");
    renderContrast();
  };
  $("#cUsePal") && ($("#cUsePal").onclick = async () => {
    C.photo = null;
    await saveMeta("contrast");
    renderContrast();
  });
  $("#cDone").onclick = () => history.back();
  if (srcKey) {
    const b = await db.get("images", srcKey);
    if (!b) return;
    const im = trimBorders(await loadImage(b, 2e3)), cv = $("#cCv");
    cv.width = im.width;
    cv.height = im.height;
    const x = cv.getContext("2d");
    x.drawImage(im, 0, 0);
    const marks = () => {
      x.drawImage(im, 0, 0);
      for (const k of ["skin", "hair", "eyes"]) {
        const p = C[k + "At"];
        if (p && C.atSrc === srcKey) {
          x.strokeStyle = "#fff";
          x.lineWidth = 3;
          x.beginPath();
          x.arc(p[0] * im.width, p[1] * im.height, Math.max(6, im.width * 0.012), 0, 7);
          x.stroke();
        }
      }
    };
    marks();
    dropper(cv, () => im, (hex, fx, fy) => {
      C[S.cmode] = hex;
      C[S.cmode + "At"] = [fx, fy];
      C.atSrc = srcKey;
      saveMeta("contrast");
      marks();
      showRes();
      view.querySelectorAll("[data-cm]").forEach((bt) => {
        if (bt.dataset.cm === S.cmode) bt.innerHTML = `<i class="dot" style="background:${C[S.cmode]}"></i> ${bt.textContent.trim()}`;
      });
      const nxt = { skin: "hair", hair: "eyes", eyes: "eyes" }[S.cmode];
      if (nxt !== S.cmode) {
        S.cmode = nxt;
        view.querySelectorAll("[data-cm]").forEach((bt) => bt.classList.toggle("on", bt.dataset.cm === nxt));
      }
    }, { pxRadius: 2 });
  }
}
async function saveBackup() {
  toast("Preparing backup\u2026", 1500);
  const blob = await exportAll(), d = /* @__PURE__ */ new Date();
  const name = `wardrobe-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
  const file = new File([blob], name, { type: "application/json" });
  const stamp = () => {
    S.meta.lastBackup = Date.now();
    saveMeta("lastBackup");
  };
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      stamp();
      if (S.tab === "closet") render();
      return;
    }
  } catch (e) {
    if (e.name === "AbortError") return;
  }
  stamp();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2e4);
  toast(`Saved ${name} (${Math.round(blob.size / 1e5) / 10} MB)`, 4e3);
}
async function loadBackup() {
  const [f2] = await pick("#bkIn");
  if (!f2) return;
  if (!await ask("Restore this backup?", "Everything currently in the app will be replaced with the backup.", "Restore", "Cancel", true)) return;
  try {
    const n = await importAll(f2, (p) => {
    });
    S.urls.forEach((u) => URL.revokeObjectURL(u));
    S.urls.clear();
    await loadAll();
    toast(`Restored ${n} items`);
    render();
  } catch (e) {
    toast("Restore failed: " + e.message, 5e3);
  }
}
(() => {
  let y0 = null, dy = 0, busy = false;
  const ind = document.createElement("div");
  ind.id = "ptr";
  ind.textContent = "\u21BB";
  document.body.append(ind);
  const set = (d) => {
    ind.style.transform = `translate(-50%, ${Math.min(d, 90) - 50}px) rotate(${d * 3}deg)`;
    ind.style.opacity = Math.min(1, d / 70);
    ind.classList.toggle("ready", d >= 70);
  };
  addEventListener("touchstart", (e) => {
    if (busy || scrollY > 0 || document.querySelector(".sheet, .scrim") || e.target.closest("canvas, .slot, .chips.scroll, input, textarea, select")) {
      y0 = null;
      return;
    }
    y0 = e.touches[0].clientY;
    dy = 0;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy < 0 || scrollY > 0) {
      y0 = null;
      set(0);
      return;
    }
    set(dy * 0.6);
  }, { passive: true });
  addEventListener("touchend", async () => {
    if (y0 == null) return;
    y0 = null;
    const go2 = dy * 0.6 >= 70;
    dy = 0;
    if (!go2) {
      set(0);
      return;
    }
    busy = true;
    ind.classList.add("spin");
    try {
      if (S.tab === "outfits" && (S.otab || "today") === "today") {
        (S.fresh || []).forEach((f2) => S.seen?.set.add(sig(f2.base)));
        if (S.seen) S.seen.savedOff = (S.seen.savedOff || 0) + 4;
      }
      if (!["edit", "fromphoto", "pick", "photo", "palette-review"].includes(S.tab)) await loadAll();
      navigator.serviceWorker?.getRegistration?.().then((r) => r?.update()).catch(() => {
      });
      await render();
    } finally {
      busy = false;
      ind.classList.remove("spin");
      set(0);
    }
  });
})();
var TAGNAME = { length: "Length", sleeve: "Sleeves", fit: "Fit", neckline: "Neckline", depth: "Neckline depth" };
var FITGROUP = ["Fitted", "Relaxed", "Oversized", "Flowy", "Wide / flared", "Slim"];
var PIECE_OF = (r) => ["top", "sweater", "cardigan", "jacket", "coat"].includes(r) ? "upper" : ["pants", "skirt"].includes(r) ? "lower" : r === "dress" ? "dress" : null;
async function readingFor(ed) {
  const role = roleOf(ed.item.category);
  if (!role || !PIECE_OF(role)) return null;
  if (ed.region?.lm) {
    const g = ed.region, r = readPiece(g.W, g.H, g.lm, g.mask, role);
    if (r) return { ...r, src: "the outfit photo" };
  }
  const wornImg = (ed.item.mainKind || "hanger") === "worn" ? ed.img : ed.alt?.kind === "worn" ? ed.alt.img : null;
  if (wornImg) {
    try {
      const pose = await detectPose(wornImg), f2 = findPieces(wornImg, pose, { skinHex: S.meta.contrast.skin, hairHex: S.meta.contrast.hair });
      const want = PIECE_OF(role), pc = f2.pieces?.find((p) => p.role === want) || f2.pieces?.find((p) => p.role === "dress" && want !== "shoes");
      if (pc) {
        const r = readPiece(wornImg.width, wornImg.height, pose.lm, pc.mask, role);
        if (r && Object.keys(r.tags).length) return { ...r, src: "your on-me photo" };
      }
    } catch (e) {
      console.warn(e);
    }
  }
  if ((ed.item.mainKind || "hanger") === "hanger" && ed.mask && ed.img) {
    const r = readHanger(ed.mask, ed.img.width, ed.img.height, role);
    if (r) return { ...r, src: "its outline" };
  }
  return null;
}
function readingTags(it, r) {
  const role = roleOf(it.category), t = r?.tags || {}, out = {};
  if (t.length && (LEN[role] || []).includes(t.length)) out.length = t.length;
  if (t.sleeve && ["top", "sweater", "cardigan", "dress", "jacket", "coat"].includes(role)) out.sleeve = t.sleeve;
  if (t.neckline && ["top", "sweater", "dress"].includes(role)) out.neckline = t.neckline;
  if (t.depth && ["top", "sweater", "dress"].includes(role)) out.depth = t.depth;
  const fv = t.fit || (t.flowy ? "Flowy" : null);
  if (fv && fitOpts(role).includes(fv)) out.fit = fv;
  return out;
}
var tagIsEmpty = (it, k) => k === "fit" ? !(it.fit || []).some((f2) => FITGROUP.includes(f2)) : !it[k];
function setTag(it, k, v) {
  if (k === "fit") it.fit = [...(it.fit || []).filter((f2) => !FITGROUP.includes(f2)), v];
  else it[k] = v;
}
function applyReading(ed, r) {
  const it = ed.item;
  for (const [k, v] of Object.entries(ed.sugg || {})) {
    if (k === "fit") it.fit = (it.fit || []).filter((f2) => f2 !== v);
    else if (it[k] === v) it[k] = null;
  }
  const s = {};
  for (const [k, v] of Object.entries(readingTags(it, r))) if (tagIsEmpty(it, k)) {
    setTag(it, k, v);
    s[k] = v;
  }
  ed.sugg = s;
  ed.suggSrc = r?.src;
  return s;
}
async function autoRead(ed) {
  if (!ed?.item?.category || ed.noAutoRead) return;
  const r = await readingFor(ed);
  if (S.ed !== ed) return;
  const s = applyReading(ed, r);
  if (Object.keys(s).length && S.tab === "edit") {
    const y = scrollY;
    renderEdit(true);
    scrollTo(0, y);
  }
}
async function readTagsSheet(ed) {
  toast("Reading the photo\u2026", 1500);
  const r = await readingFor(ed), rows = Object.entries(readingTags(ed.item, r));
  if (!rows.length) {
    toast("Nothing clear to read from this photo. An on-me photo, full length, reads best.", 4e3);
    return;
  }
  const cur = (k) => k === "fit" ? (ed.item.fit || []).filter((f2) => FITGROUP.includes(f2)).join(", ") : ed.item[k];
  sheet(`<h2>Read from ${esc(r.src)}</h2><p class="small">Tick what you want to use.</p>
    ${rows.map(([k, v]) => `<label class="switch"><span><b>${TAGNAME[k]}: ${esc(v)}</b>${cur(k) ? `<br><span class="small">now: ${esc(cur(k))}</span>` : ""}</span><input type="checkbox" data-rt="${k}" ${!cur(k) || cur(k) === v ? "checked" : ""}></label>`).join("")}
    <div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn" id="rtC">Cancel</button><button class="btn pri" id="rtA">Use these</button></div>`, (el, close) => {
    el.querySelector("#rtC").onclick = close;
    el.querySelector("#rtA").onclick = () => {
      const s = { ...ed.sugg || {} };
      el.querySelectorAll("[data-rt]").forEach((c) => {
        if (c.checked) {
          const v = rows.find(([k]) => k === c.dataset.rt)[1];
          setTag(ed.item, c.dataset.rt, v);
          s[c.dataset.rt] = v;
        }
      });
      ed.sugg = s;
      ed.suggSrc = r.src;
      close();
      const y = scrollY;
      renderEdit(true);
      scrollTo(0, y);
    };
  });
}
function outfitCheckHTML(pieces, a) {
  pieces = pieces.filter(Boolean);
  if (!pieces.length) return `<div class="card"><b>Why this score</b><p class="small">Pick or add the pieces above to get a score.</p></div>`;
  const ctx = { ...ctxFor(todayCtx()), occ: ANY, t: null };
  const r = scoreOutfit(pieces, ctx), st = styleRules(pieces, ctx.season, ctx.body, ctx.rules);
  const bad = new Set(st.minus), good = st.notes.filter((n) => !bad.has(n));
  const palNote = r.reasons.find((x) => /palette|near your face/.test(x));
  const palBad = palNote && /off your palette|scores low/.test(palNote);
  const plus = [...palNote && !palBad ? [palNote] : [], ...good], minus = [...palBad ? [palNote] : [], ...st.minus];
  const photo = a && !a.error ? [...(a.lines || []).map((l) => l.label), ...a.notes || []] : [];
  const li = (l) => l.map((n) => `<li>${esc(n[0].toUpperCase() + n.slice(1))}</li>`).join("");
  return `<div class="card ocheck"><b>Why this score</b> <span class="small">\xB7 ${r.score}</span>
    ${plus.length ? `<p class="ochd">What works</p><ul>${li(plus)}</ul>` : ""}
    ${minus.length ? `<p class="ochd">To think about</p><ul>${li(minus)}</ul>` : ""}
    ${!plus.length && !minus.length ? '<p class="small">No style notes yet. Tag length, rise and fit on the pieces for more.</p>' : ""}
    ${photo.length ? `<p class="ochd">From the photo</p><ul class="small">${li(photo)}</ul>` : ""}
    <p class="small">Uses your style rules on Colour & me${S.meta.body ? " and your shape" : ""}. Tagged length, rise and fit on each piece make it sharper.</p></div>`;
}
var BODYQ = [
  ["legTorso", "Legs and torso", [["longLegs", "Longer legs"], ["balanced", "Balanced"], ["longTorso", "Longer torso"]]],
  ["shoulderHip", "Shoulders and hips", [["shoulders", "Shoulders wider"], ["balanced", "About even"], ["hips", "Hips wider"]]],
  ["waist", "Waist", [["defined", "Defined"], ["some", "Some"], ["straight", "Straight"]]],
  ["height", "Height", [["petite", `Petite (under 160 cm / 5'3")`], ["average", "Average"], ["tall", `Tall (over 175 cm / 5'9")`]]],
  ["fitPref", "Fit you like", [["fitted", "Closer"], ["mix", "One close, one loose"], ["relaxed", "Relaxed"]]]
];
var BODYM = [
  ["highlight", "Like to show", [["waist", "Waist"], ["legs", "Legs"], ["shoulders", "Shoulders"], ["neck", "Neck and collarbones"]]],
  ["lowkey", "Rather keep low-key", [["midsection", "Midsection"], ["hips", "Hips"], ["arms", "Upper arms"], ["bust", "Bust"]]]
];
function shapeLearnedHTML(B) {
  const L = B.learned || {}, NAMES = { legTorso: "legs and torso", shoulderHip: "shoulders and hips", waist: "waist" };
  const fromPhoto = [...B.legSrc === "photo" && B.legTorso ? ["legTorso"] : [], ...Object.keys(L).filter((k) => B[k])];
  const R = ratingLessons(), mine = B.necklines || [];
  const nm = (x) => x.kind === "n" ? x.v + " necklines" : x.v.toLowerCase() + " fits";
  let h = "";
  if (fromPhoto.length) h += `<p class="small"><b>Learned from your photos:</b> ${fromPhoto.map((k) => NAMES[k]).join(", ")}. It updates as you add photos. Tap a different answer above and yours stays put.</p>`;
  if (R && (R.up.length || R.down.length)) {
    h += `<p class="small"><b>Learned from your ratings</b> (${R.n} rated outfits, average ${R.avg.toFixed(1)}):</p><ul class="small">
      ${R.up.slice(0, 4).map((x) => `<li>You rate outfits with ${esc(nm(x))} higher (+${x.d.toFixed(1)}, ${x.n} outfits)${x.kind === "n" && !mine.includes(x.v) ? ` <button class="chip sm" data-bn="${esc(x.v)}">Add to necklines you like</button>` : ""}</li>`).join("")}
      ${R.down.slice(0, 4).map((x) => `<li>You rate outfits with ${esc(nm(x))} lower (${x.d.toFixed(1)}, ${x.n} outfits)</li>`).join("")}</ul>
      <p class="small">These are patterns, not rules. Add a neckline above if you want it in the Styling score.</p>`;
  } else if (!R) h += '<p class="small">Rate 6 or more outfits (or rate them when you wear them) and patterns in what you rate higher show up here.</p>';
  return h ? `<div class="learned">${h}</div>` : "";
}
function styleSettingsHTML() {
  const SR = S.meta.styleRules || {}, B = S.meta.body || {}, ms = B.meas || {};
  const lvl = (k) => SR[k] || RULE_DEFAULTS[k] || "on";
  return `<div class="secthead"><h2>Style rules</h2></div>
    <details class="card fold" id="srF" ${S.rulesOpen ? "open" : ""}><summary><b>${STYLE_RULES.length} rules</b> <span class="small">\xB7 ${STYLE_RULES.filter(([k]) => lvl(k) === "soft").length} sometimes, ${STYLE_RULES.filter(([k]) => lvl(k) === "off").length} off</span> <span class="ctxchg">Change \u25BE</span></summary>${STYLE_RULES.map(([k, n, d]) => `<div class="srule"><b>${esc(n)}</b><p class="small">${esc(d)}</p><div class="chips">${[["on", "Always"], ["soft", "Sometimes"], ["off", "Off"]].map(([v, l]) => `<button class="chip ${lvl(k) === v ? "on" : ""}" data-sr="${k}:${v}">${l}</button>`).join("")}</div></div>`).join("")}
      <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Each rule nudges the Styling score of every outfit and adds a note saying why. Always counts fully, Sometimes counts half, Off is ignored. They read the length, rise, fit, neckline and shoe weight tags on your pieces.</p></details></details>
    <div class="secthead"><h2>Your shape <span class="small">\xB7 optional</span></h2></div>
    <details class="card fold" id="bdF" ${S.bodyOpen ? "open" : ""}><summary><b>${Object.keys(B).filter((k) => !["meas", "legSrc", "learned", "learnOff"].includes(k) && (Array.isArray(B[k]) ? B[k].length : B[k])).length ? "Set" : "Not set"}</b> <span class="small">\xB7 proportions, what you like to show</span> <span class="ctxchg">Change \u25BE</span></summary>${BODYQ.map(([k, n, opts]) => `<div class="tagrow"><label>${n}</label><div class="chips">${opts.map(([v, l]) => `<button class="chip ${B[k] === v ? "on" : ""}" data-bq="${k}:${v}">${esc(l)}</button>`).join("")}</div></div>`).join("")}
      ${BODYM.map(([k, n, opts]) => `<div class="tagrow"><label>${n} <span class="small">\xB7 pick any</span></label><div class="chips">${opts.map(([v, l]) => `<button class="chip ${(B[k] || []).includes(v) ? "on" : ""}" data-bm="${k}:${v}">${esc(l)}</button>`).join("")}</div></div>`).join("")}
      <div class="tagrow"><label>Necklines you like <span class="small">\xB7 pick any</span></label><div class="chips">${NECK.map((v) => `<button class="chip ${(B.necklines || []).includes(v) ? "on" : ""}" data-bn="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>
      <details class="fold" ${S.measOpen ? "open" : ""} id="measF"><summary>Fill from measurements or photos</summary>
        <div class="chips" style="margin:8px 0">${[["cm", "cm"], ["in", "inches"]].map(([v, l]) => `<button class="chip ${(ms.unit || "cm") === v ? "on" : ""}" data-mu="${v}">${l}</button>`).join("")}</div>
        <div class="measg">${[["height", "Height"], ["inseam", "Inseam"], ["bust", "Bust"], ["waist", "Waist"], ["hip", "Hips"]].map(([k, n]) => `<label>${n}<input type="number" inputmode="decimal" data-ms="${k}" value="${ms[k] ?? ""}"></label>`).join("")}</div>
        <div class="row" style="margin-top:8px"><button class="btn sm" id="measFill">Fill from measurements</button><button class="btn sm" id="photoFill">Read from my photos</button></div>
        <p class="small" id="measOut">${esc(S.measMsg || "")}</p>
        <p class="small">Measurements you enter win over the photo reading. Everything above stays editable.</p></details>
      ${shapeLearnedHTML(B)}
      ${Object.keys(B).some((k) => !["meas", "learnOff", "learned"].includes(k)) ? '<button class="btn sm ghost" id="bodyClr">Clear my shape</button>' : ""}
      <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Long-standing tailoring guidance, applied to you: interest goes on the narrower half, a higher waistline balances a longer torso, one colour top to bottom adds height, and what you like to show or keep low-key moves the score. Leave it empty and only the style rules count.</p></details></details>
    <div class="secthead"><h2>Check before you buy</h2></div>
    <div class="card"><p class="small">In Chrome, long-press a product photo and tap <b>Share \u2192 Wardrobe</b>, or share a screenshot. Or pick one here.</p>
      <div class="row"><button class="btn pri" id="ckPick">Check a product photo</button><button class="btn" id="ckOutfit">Check an outfit photo</button></div></div>`;
}
function bindStyleSettings() {
  const SR = () => S.meta.styleRules ||= {}, B = () => S.meta.body ||= {};
  const keep = (fn) => async () => {
    const y = scrollY;
    await fn();
    render();
    scrollTo(0, y);
  };
  view.querySelectorAll("[data-sr]").forEach((b) => b.onclick = keep(async () => {
    const [k, v] = b.dataset.sr.split(":");
    SR()[k] = v;
    await saveMeta("styleRules");
  }));
  view.querySelectorAll("[data-bq]").forEach((b) => b.onclick = keep(async () => {
    const [k, v] = b.dataset.bq.split(":");
    if (B().learned) delete B().learned[k];
    if (k === "legTorso") B().legSrc = "me";
    B()[k] = B()[k] === v ? void 0 : v;
    if (!B()[k]) delete B()[k];
    await saveMeta("body");
  }));
  view.querySelectorAll("[data-bm]").forEach((b) => b.onclick = keep(async () => {
    const [k, v] = b.dataset.bm.split(":");
    const l = B()[k] ||= [];
    B()[k] = l.includes(v) ? l.filter((x) => x !== v) : [...l, v];
    await saveMeta("body");
  }));
  view.querySelectorAll("[data-bn]").forEach((b) => b.onclick = keep(async () => {
    const v = b.dataset.bn, l = B().necklines ||= [];
    B().necklines = l.includes(v) ? l.filter((x) => x !== v) : [...l, v];
    await saveMeta("body");
  }));
  $("#measF").ontoggle = (e) => {
    S.measOpen = e.target.open;
  };
  $("#srF").ontoggle = (e) => {
    S.rulesOpen = e.target.open;
  };
  $("#bdF").ontoggle = (e) => {
    S.bodyOpen = e.target.open;
  };
  view.querySelectorAll("[data-mu]").forEach((b) => b.onclick = keep(async () => {
    (B().meas ||= {}).unit = b.dataset.mu;
    await saveMeta("body");
  }));
  view.querySelectorAll("[data-ms]").forEach((i) => i.onchange = async () => {
    const m = B().meas ||= {};
    const v = parseFloat(i.value);
    if (isNaN(v)) delete m[i.dataset.ms];
    else m[i.dataset.ms] = v;
    await saveMeta("body");
  });
  $("#measFill").onclick = keep(async () => {
    S.measMsg = fillFromMeasurements(B());
    await saveMeta("body");
  });
  $("#photoFill").onclick = keep(async () => {
    delete B().learnOff;
    S.measMsg = fillFromPhotos(B());
    await saveMeta("body");
  });
  $("#bodyClr") && ($("#bodyClr").onclick = keep(async () => {
    S.meta.body = { meas: S.meta.body.meas, learnOff: true };
    await saveMeta("body");
  }));
  $("#ckPick").onclick = async () => {
    const [f2] = await pickPhoto("Check a product photo");
    if (f2) startCheck(f2);
  };
  $("#ckOutfit").onclick = async () => {
    const [f2] = await pickPhoto("Check an outfit photo");
    if (f2) startFromPhoto(f2);
  };
}
function fillFromMeasurements(B) {
  const m = B.meas || {}, k = (m.unit || "cm") === "in" ? 2.54 : 1, v = (n) => m[n] ? m[n] * k : null, got = [];
  const h = v("height"), ins = v("inseam"), bu = v("bust"), wa = v("waist"), hi = v("hip");
  if (h) {
    B.height = h < 160 ? "petite" : h > 175 ? "tall" : "average";
    got.push("height");
  }
  if (h && ins) {
    const r = ins / h;
    B.legTorso = r > 0.47 ? "longLegs" : r < 0.435 ? "longTorso" : "balanced";
    B.legSrc = "meas";
    got.push(`legs and torso (inseam ${Math.round(r * 100)}% of height)`);
  }
  if (bu && hi) {
    B.shoulderHip = hi - bu > 5 ? "hips" : bu - hi > 5 ? "shoulders" : "balanced";
    got.push("shoulders and hips (bust vs hips)");
  }
  if (wa && (bu || hi)) {
    const d = Math.max(bu || 0, hi || 0) - wa;
    B.waist = d >= 23 ? "defined" : d >= 13 ? "some" : "straight";
    got.push("waist");
  }
  return got.length ? "Filled: " + got.join(", ") + "." : "Enter at least height, or two of bust, waist and hips.";
}
function fillFromPhotos(B, quiet = false) {
  const rs = S.outfits.flatMap((o) => o.photos || []).map((p) => p.analysis).filter((a) => a && !a.error && a.marks && !(a.est || []).length).map((a) => (a.marks.ank[1] - a.marks.hip[1]) / (a.marks.hip[1] - a.marks.sh[1])).filter((r) => r > 0.8 && r < 2.6).sort((a, b) => a - b);
  if (rs.length < 2) return "Need at least 2 analysed full-length photos with hips and ankles in view. Tap Analyse all photos above first.";
  const med = rs[rs.length >> 1];
  if (B.legSrc === "meas") return `Photos read ${med.toFixed(2)} (leg to torso, from ${rs.length} photos). Kept your measurement instead.` + outlineFill(B, quiet);
  if (B.legTorso && B.legSrc !== "photo" && quiet) return outlineFill(B, quiet);
  B.legTorso = med > 1.72 ? "longLegs" : med < 1.52 ? "longTorso" : "balanced";
  B.legSrc = "photo";
  return `Read from ${rs.length} photos: leg is ${med.toFixed(2)}\xD7 the torso. Angled or close-up photos skew this, so change it if it looks wrong.` + outlineFill(B, quiet);
}
function outlineFill(B, quiet = false) {
  const M = byId(), LOOSE = ["Oversized", "Relaxed", "Flowy", "Wide / flared"];
  const ws = S.outfits.filter((o) => !outfitPieces(o, M).some((p) => (p.fit || []).some((f2) => LOOSE.includes(f2)) || ["coat", "jacket"].includes(p.category))).flatMap((o) => o.photos || []).map((p) => p.analysis?.w).filter((w) => w && w.sh > 0.5 && w.hi > 0.5);
  if (ws.length < 2) return " Shoulders, waist and hips need 2 or more analysed photos in close-fitting clothes (nothing tagged relaxed, oversized or flowy).";
  const med = (k) => ws.map((w) => w[k]).sort((a, b) => a - b)[ws.length >> 1];
  const r = med("hi") / med("sh"), wr3 = med("wa") / Math.max(med("sh"), med("hi"));
  const msr = B.meas || {}, haveM = msr.bust && msr.hip, haveW = msr.waist && (msr.bust || msr.hip);
  const L = B.learned ||= {}, mine = (k) => quiet && B[k] && !L[k];
  if (!haveM && !mine("shoulderHip")) {
    B.shoulderHip = r > 1.04 ? "hips" : r < 0.94 ? "shoulders" : "balanced";
    L.shoulderHip = 1;
  }
  if (!haveW && !mine("waist")) {
    B.waist = wr3 < 0.78 ? "defined" : wr3 < 0.88 ? "some" : "straight";
    L.waist = 1;
  }
  return ` Outline from ${ws.length} photos: hips ${Math.round(r * 100)}% of shoulders, waist ${Math.round(wr3 * 100)}% of the wider of the two${haveM || haveW ? " (your measurements kept where entered)" : ""}.`;
}
async function startCheck(file) {
  S.ck = { file, status: "Removing background\u2026", cat: null };
  if (S.tab !== "check") go("check");
  else render();
  const ck = S.ck;
  try {
    ck.img = await loadImage(file, 1024);
    renderCheck();
    ck.mask = await removeBackground(ck.img);
    if (S.ck !== ck) return;
    ck.cut = renderCutout(ck.img, ck.mask);
    ck.colours = coloursFromCutout(ck.img, ck.mask);
    ck.status = "Guessing the item type\u2026";
    renderCheck();
    const g = await guessType(ck.cut, ck.mask);
    ck.cat = ck.cat || g.list[0]?.type || null;
    ck.status = "";
  } catch (e) {
    ck.status = "Could not read this picture: " + (e.message || e);
  }
  if (S.tab === "check" && S.ck === ck) renderCheck();
}
var PARTNERS = { top: ["pants", "skirt"], sweater: ["pants", "skirt"], pants: ["top", "sweater"], skirt: ["top", "sweater"], dress: ["shoes", "cardigan", "jacket", "coat"], cardigan: ["top", "dress", "sweater"], jacket: ["top", "dress", "sweater"], coat: ["top", "dress", "sweater"], shoes: ["pants", "skirt", "dress"], bag: ["top", "dress", "sweater", "pants", "skirt"], accessory: ["top", "dress", "sweater"] };
async function renderCheck() {
  const ck = S.ck;
  if (!ck) return history.back();
  $("#title").textContent = "Check before you buy";
  const role = ck.cat ? roleOf(ck.cat) : null;
  const fake = { id: "check", category: role, colours: ck.colours || [], dress: [0, 4] };
  const sc = ck.colours?.length ? scoreItem(fake, profile(), contrast()) : null;
  const live = Litems().filter((i) => !i.hidden && i.category);
  let verdict = "";
  if (role && ck.colours?.length) {
    const partners = live.filter((i) => (PARTNERS[role] || []).includes(roleOf(i.category)) && pairs(fake, i));
    const main = hexToLab(ck.colours[0].hex);
    const dupes = live.filter((i) => roleOf(i.category) === role && i.colours?.[0] && deltaE00(hexToLab(i.colours[0].hex), main) < 9);
    const an = ck.an ||= analyseCloset(Litems(), { prof: profile(), contrast: contrast(), occasions: S.meta.occasions });
    const need = { top: "top", sweater: "top", pants: "bottom", skirt: "bottom", shoes: "shoes" }[role];
    const gap = an.gaps.find((g) => g.need && g.need === need);
    const idea = an.ideas.find((i) => (i.cat === role || i.cat === "pants" && role === "skirt") && deltaE00(hexToLab(i.hex), main) < 14);
    const th = async (l) => (await Promise.all(l.slice(0, 8).map(async (i) => `<button class="sthumb" data-ckopen="${esc(i.id)}"><img src="${await imgURL(i.id + "_thumb")}" alt="${esc(i.name || "")}"></button>`))).join("");
    verdict = `<div class="card"><b>Goes with ${partners.length} piece${partners.length === 1 ? "" : "s"} you own</b>${partners.length ? `<div class="slot" style="margin-top:8px">${await th(partners)}</div>` : '<p class="small">Nothing you own pairs well with it by colour yet.</p>'}</div>
      <div class="card"><b>${idea ? "Fills a gap" : gap ? "Helps a gap" : "Gaps"}</b><p class="small">${idea ? esc(idea.text) : gap ? esc(gap.text) : "It doesn't fill one of your listed gaps."}</p></div>
      <div class="card"><b>${dupes.length ? `Close to ${dupes.length} you already own` : "Nothing like it in your closet"}</b>${dupes.length ? `<div class="slot" style="margin-top:8px">${await th(dupes)}</div>` : ""}</div>`;
  }
  view.innerHTML = `<div class="imgwrap ckimg"><canvas id="ckc"></canvas></div>
    ${ck.status ? `<p class="status">${esc(ck.status)}</p>` : ""}
    ${ck.colours?.length ? `<div class="card"><div class="row"><b class="grow">Palette fit</b>${sc ? `<b class="${klass(sc.score)}" style="font-size:22px">${sc.score}</b>` : ""}</div>
      ${sc ? `<p class="small">${esc(sc.label)}</p>` : '<p class="small">Set up your palette to get a score.</p>'}
      <div class="sw" style="flex-wrap:wrap;gap:8px;margin-top:6px">${(sc ? sc.colours : ck.colours).map((c) => `<span class="row" style="gap:6px"><span class="sq sm" style="background:${esc(c.hex)}"></span><span class="small">${esc(c.name || colourName(hexToLab(c.hex)))}${c.score != null ? ` \xB7 ${c.score}` : ""}</span></span>`).join("")}</div>
      ${sc?.faceNotes?.length ? sc.faceNotes.map((n) => `<p class="small" style="color:var(--mixed)">${esc(n)}</p>`).join("") : ""}</div>` : ""}
    ${ck.img && !ck.status ? `<div class="tagrow"><label>What is it? <span class="small">\xB7 tap to change</span></label><div class="chips">${CATS.filter(([k]) => k !== "hair").map(([k, n]) => `<button class="chip ${ck.cat === k ? "on" : ""}" data-ckcat="${esc(k)}">${esc(n)}</button>`).join("")}</div></div>` : ""}
    ${verdict}
    <details class="tip"><summary>\u24D8 How this works</summary><p class="small">Shop photos are lit and edited, so colours can be off by a shade. Screens shift them too. Nothing is saved unless you tap Add.</p></details>
    <div class="foot"><button class="btn" id="ckX">Close</button><button class="btn pri grow" id="ckAdd" ${ck.img ? "" : "disabled"}>Add to my closet</button></div>`;
  if (ck.img) {
    const cv = $("#ckc"), src = ck.cut || ck.img;
    cv.width = src.width;
    cv.height = src.height;
    cv.getContext("2d").drawImage(src, 0, 0);
  }
  view.querySelectorAll("[data-ckcat]").forEach((b) => b.onclick = () => {
    ck.cat = b.dataset.ckcat;
    const y = scrollY;
    renderCheck().then(() => scrollTo(0, y));
  });
  view.querySelectorAll("[data-ckopen]").forEach((b) => b.onclick = () => openItem(b.dataset.ckopen));
  $("#ckX").onclick = () => {
    S.ck = null;
    history.back();
  };
  $("#ckAdd").onclick = () => {
    const f2 = ck.file, cat = ck.cat;
    S.ck = null;
    S.tab = "closet";
    S.stack = [];
    S.queue = [f2];
    nextInQueue();
    if (cat && S.ed) S.ed.item.category ||= cat;
  };
}
async function takeShared() {
  const q = new URLSearchParams(location.search).get("share");
  if (!q) return;
  history.replaceState(null, "", location.pathname);
  if (q === "link") {
    toast("A link alone can't be read here. Share the product photo or a screenshot instead.", 5e3);
    return;
  }
  try {
    const c = await caches.open("share-inbox"), r = await c.match("shared-image");
    if (!r) return;
    const b = await r.blob();
    await c.delete("shared-image");
    startCheck(new File([b], "shared." + (b.type.split("/")[1] || "jpg"), { type: b.type || "image/jpeg" }));
  } catch (e) {
    toast("Could not open the shared picture");
  }
}
(async () => {
  try {
    await loadAll();
  } catch (e) {
    view.innerHTML = `<p>Storage is not available here: ${esc(e.message)}</p>`;
    return;
  }
  render();
  takeShared();
  if ("serviceWorker" in navigator && !inFrame && (location.protocol === "https:" || location.hostname === "localhost")) {
    let reloaded = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!reloaded && hadController) {
        reloaded = true;
        location.reload();
      }
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {
    });
  }
})();
