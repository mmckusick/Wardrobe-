// Try-on board: lays your clothing cutouts onto a simple figure, or places jackets, bags,
// jewellery and scarves onto a photo of you using the body points found in it.
// It's a flat preview: cutouts are hanger photos, so angles and drape won't match a mirror.

const FIG = { W: 600, H: 1000 };
const LEN_Y = { Mini: 0.58, Knee: 0.68, Midi: 0.79, Maxi: 0.93 };
function figBox(it) {
  const c = it.category, L = it.length, k = it.kind;
  switch (c) {
    case 'top': case 'sweater': case 'cardigan': return [0.30, 0.15, 0.70, L === 'Cropped' ? 0.42 : L === 'Long' ? 0.58 : L === 'Waist' ? 0.46 : 0.51];
    case 'dress': return [0.27, 0.15, 0.73, LEN_Y[L] || 0.72];
    case 'pants': return [0.33, 0.44, 0.67, L === 'Shorts' ? 0.62 : L === 'Cropped' ? 0.86 : 0.95];
    case 'skirt': return [0.30, 0.44, 0.70, LEN_Y[L] || 0.70];
    case 'jacket': return [0.25, 0.14, 0.75, L === 'Cropped' ? 0.44 : L === 'Long' ? 0.70 : 0.57];
    case 'coat': return [0.24, 0.14, 0.76, L === 'Hip' ? 0.57 : L === 'Knee' ? 0.73 : 0.86];
    case 'shoes': return [0.31, 0.90, 0.69, 0.995];
    case 'bag': return [0.72, 0.40, 0.95, 0.63];
    case 'hair': return [0.33, -0.005, 0.67, 0.17];
  }
  return ({ Earrings: 'ears', Necklace: [0.42, 0.15, 0.58, 0.29], Scarf: [0.35, 0.12, 0.65, 0.40], Belt: [0.33, 0.425, 0.67, 0.47], Hat: [0.37, 0.0, 0.63, 0.085],
    Glasses: [0.43, 0.065, 0.57, 0.11], Bracelet: [0.17, 0.48, 0.26, 0.54], Watch: [0.17, 0.48, 0.26, 0.54], 'Hair accessory': [0.45, 0.015, 0.55, 0.06] })[k] || [0.76, 0.66, 0.92, 0.80];
}
const ORDER = ['hair', 'pants', 'skirt', 'shoes', 'top', 'dress', 'sweater', 'cardigan', 'Belt', 'jacket', 'coat', 'Scarf', 'Necklace', 'Earrings', 'Hat', 'Glasses', 'Hair accessory', 'bag', 'Bracelet', 'Watch', 'accessory'];
const rank = it => { const i = ORDER.indexOf(it.category === 'accessory' ? (it.kind || 'accessory') : it.category); return i < 0 ? 99 : i; };

// Draw img to fit inside box [x0,y0,x1,y1] (pixels), top-aligned by default.
function contain(x, img, [x0, y0, x1, y1], align = 'top') {
  const bw = x1 - x0, bh = y1 - y0, s = Math.min(bw / img.width, bh / img.height);
  const w = img.width * s, h = img.height * s;
  x.drawImage(img, x0 + (bw - w) / 2, align === 'top' ? y0 : y0 + (bh - h) / 2, w, h);
}
function earrings(x, img, pts, size) {
  // A pair photographed side by side is split in two; a single earring is drawn at both ears.
  const pair = img.width / img.height > 1.2;
  pts.forEach((p, i) => {
    const sx = pair ? (i ? img.width / 2 : 0) : 0, sw = pair ? img.width / 2 : img.width;
    const s = size / Math.max(sw, img.height), w = sw * s, h = img.height * s;
    x.drawImage(img, sx, 0, sw, img.height, p.x - w / 2, p.y, w, h);
  });
}

function drawFigure(x) {
  const { W, H } = FIG, dark = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  x.fillStyle = dark ? '#33383a' : '#e6e2db';
  x.beginPath(); x.arc(W * 0.5, H * 0.075, W * 0.065, 0, 7); x.fill();
  x.fillRect(W * 0.47, H * 0.12, W * 0.06, H * 0.04);
  x.beginPath(); x.moveTo(W * 0.33, H * 0.16); x.lineTo(W * 0.67, H * 0.16); x.lineTo(W * 0.63, H * 0.45); x.lineTo(W * 0.37, H * 0.45); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(W * 0.33, H * 0.165); x.lineTo(W * 0.27, H * 0.33); x.lineTo(W * 0.22, H * 0.52); x.lineTo(W * 0.25, H * 0.525); x.lineTo(W * 0.31, H * 0.34); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(W * 0.67, H * 0.165); x.lineTo(W * 0.73, H * 0.33); x.lineTo(W * 0.78, H * 0.52); x.lineTo(W * 0.75, H * 0.525); x.lineTo(W * 0.69, H * 0.34); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(W * 0.37, H * 0.44); x.lineTo(W * 0.63, H * 0.44); x.lineTo(W * 0.62, H * 0.93); x.lineTo(W * 0.53, H * 0.93); x.lineTo(W * 0.5, H * 0.55); x.lineTo(W * 0.47, H * 0.93); x.lineTo(W * 0.38, H * 0.93); x.closePath(); x.fill();
}

// pieces: [{ item, img }] (img = loaded cutout image)
export function renderFigure(cv, pieces) {
  const { W, H } = FIG; cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); x.clearRect(0, 0, W, H); drawFigure(x);
  for (const { item, img } of [...pieces].sort((a, b) => rank(a.item) - rank(b.item))) {
    const b = figBox(item);
    if (b === 'ears') { earrings(x, img, [{ x: W * 0.437, y: H * 0.085 }, { x: W * 0.563, y: H * 0.085 }], W * 0.06); continue; }
    contain(x, img, [b[0] * W, b[1] * H, b[2] * W, b[3] * H], ['bag', 'accessory', 'hair'].includes(item.category) && item.kind !== 'Scarf' ? 'center' : 'top');
  }
}

// On a photo of you: only the swap pieces (layer, shoes, bag, jewellery) are added; the rest is already on you.
export function renderOnPhoto(cv, photo, a, pieces) {
  const W = photo.width, H = photo.height; cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); x.drawImage(photo, 0, 0);
  if (!a?.lm) return 'no-landmarks';
  const P = i => ({ x: a.lm[i][0] * W, y: a.lm[i][1] * H, ok: a.lm[i][2] > 0.5 && a.lm[i][1] > 0 && a.lm[i][1] < 1 });
  const shL = P(11), shR = P(12); if (!shL.ok || !shR.ok) return 'no-shoulders';
  const sh = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2 }, sw = Math.hypot(shL.x - shR.x, shL.y - shR.y);
  const hipL = P(23), hipR = P(24), hip = hipL.ok && hipR.ok ? { x: (hipL.x + hipR.x) / 2, y: (hipL.y + hipR.y) / 2 } : { x: sh.x, y: sh.y + 1.25 * sw };
  const kn = P(25).ok && P(26).ok ? (P(25).y + P(26).y) / 2 : hip.y + 1.05 * (hip.y - sh.y);
  const mouth = P(9).ok ? P(9) : null, eyes = P(2).ok && P(5).ok ? { x: (P(2).x + P(5).x) / 2, y: (P(2).y + P(5).y) / 2 } : null;
  const neckY = mouth ? (mouth.y + sh.y) / 2 + 0.05 * sw : sh.y - 0.2 * sw;
  const box = (cx, y0, w, h) => [cx - w / 2, y0, cx + w / 2, y0 + h];
  const skipped = [];
  for (const { item, img } of [...pieces].sort((p, q) => rank(p.item) - rank(q.item))) {
    const c = item.category, k = item.kind;
    if (c === 'hair') continue;   // already on you in the photo
    if (c === 'jacket' || c === 'sweater' || c === 'cardigan') contain(x, img, box(sh.x, sh.y - 0.18 * sw, 1.55 * sw, (hip.y - sh.y) + (item.length === 'Cropped' ? -0.2 : 0.25) * sw));
    else if (c === 'coat') contain(x, img, box(sh.x, sh.y - 0.18 * sw, 1.6 * sw, (item.length === 'Hip' ? hip.y + 0.2 * sw : kn + 0.1 * sw) - sh.y + 0.18 * sw));
    else if (c === 'bag') { const sx = Math.max(hipL.x || 0, hipR.x || 0, sh.x + 0.5 * sw); contain(x, img, box(sx + 0.2 * sw, hip.y - 0.35 * sw, 0.65 * sw, 0.65 * sw), 'center'); }
    else if (c === 'shoes') { const aL = P(27), aR = P(28); if (aL.ok && aR.ok) contain(x, img, box((aL.x + aR.x) / 2, Math.min(aL.y, aR.y) - 0.05 * sw, 0.8 * sw, 0.35 * sw)); else skipped.push('shoes'); }
    else if (k === 'Earrings') { const eL = P(7), eR = P(8); if (eL.ok || eR.ok) earrings(x, img, [eL, eR].filter(e => e.ok).map(e => ({ x: e.x, y: e.y + 0.14 * sw })), 0.24 * sw); else skipped.push('earrings'); }
    else if (k === 'Necklace') contain(x, img, box(sh.x, neckY, 0.5 * sw, sh.y + 0.4 * sw - neckY));
    else if (k === 'Scarf') contain(x, img, box(sh.x, neckY - 0.05 * sw, 0.85 * sw, sh.y + 0.8 * sw - neckY));
    else if (k === 'Belt') contain(x, img, box(hip.x, sh.y + 0.62 * (hip.y - sh.y), 0.95 * sw, 0.15 * sw), 'center');
    else if (k === 'Hat' && eyes) contain(x, img, box(eyes.x, eyes.y - 0.75 * sw, 0.8 * sw, 0.5 * sw), 'center');
    else if (k === 'Glasses' && eyes) contain(x, img, box(eyes.x, eyes.y - 0.1 * sw, 0.5 * sw, 0.2 * sw), 'center');
    else if ((k === 'Bracelet' || k === 'Watch') && (P(15).ok || P(16).ok)) { const w = P(15).ok ? P(15) : P(16); contain(x, img, box(w.x, w.y - 0.1 * sw, 0.22 * sw, 0.2 * sw), 'center'); }
    else skipped.push((k || CAT_WORD[c] || c).toLowerCase());
  }
  return skipped;
}
const CAT_WORD = { accessory: 'accessory' };
