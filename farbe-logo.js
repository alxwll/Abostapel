'use strict';

/* ---------- Farbwähler ---------- */
const hsvToHex = ({ h, s, v }) => {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); };
  return ('#' + f(5) + f(3) + f(1)).toUpperCase();
};
const hexToHsv = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), c = v - Math.min(r, g, b);
  const h = !c ? 0 : v === r ? ((g - b) / c + 6) % 6 : v === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return { h: h * 60, s: v ? c / v : 0, v };
};
let hsv = { h: 0, s: 1, v: 1 }, picked = '#000000', logoColor = '';
const paintPicker = (skipHex = false) => {
  $('pad').style.backgroundColor = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  $('pad-knob').style.left = hsv.s * 100 + '%';
  $('pad-knob').style.top = (1 - hsv.v) * 100 + '%';
  $('pad-knob').style.background = picked;
  $('pad').setAttribute('aria-valuetext', 'Sättigung ' + Math.round(hsv.s * 100) + ' Prozent, Helligkeit ' + Math.round(hsv.v * 100) + ' Prozent');
  $('pad').setAttribute('aria-valuenow', Math.round(hsv.v * 100));
  $('hue').value = Math.round(hsv.h) % 360;
  if (!skipHex) $('hex').value = picked;
  $('color-preview').style.background = picked;
  $('color-preview').style.color = inkOn(picked);
  paintTile($('color-tile'), { ...draft, custom: picked, ownColor: true });
  $('swatches').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hex === picked)));
};
const pickHsv = (next) => { hsv = { ...hsv, ...next }; picked = hsvToHex(hsv); paintPicker(); };
const pickHex = (hex, skipHex) => { picked = hex.toUpperCase(); const next = hexToHsv(picked); hsv = next.s && next.v ? next : { ...next, h: hsv.h }; paintPicker(skipHex); };
const openColor = () => {
  // Zuerst passende Farben: Marke, Logo und was schon im Stapel vorkommt
  const special = [[draft.brand && draft.brand.hex, 'Markenfarbe'], [logoColor, 'Farbe aus dem Logo']].filter(([hex]) => hex).map(([hex, label]) => [hex.toUpperCase(), label]);
  const seen = new Set(), all = [...special, ...COLORS.map((hex) => [hex.toUpperCase(), 'Farbe ' + hex])].filter(([hex]) => !seen.has(hex) && seen.add(hex)).slice(0, 12);
  $('swatches').replaceChildren(...all.map(([hex, label]) => {
    const b = make('button');
    b.type = 'button';
    b.dataset.hex = hex;
    b.style.background = hex;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => pickHex(hex));
    return b;
  }));
  $('color-name').textContent = draft.name.trim() || 'Dein Abo';
  $('color').showModal();
  pickHex(colorOf(draft));
};
$('color-open').addEventListener('click', openColor);
$('hue').addEventListener('input', (e) => pickHsv({ h: Number(e.target.value), ...(hsv.s < 0.05 ? { s: 0.7 } : {}), ...(hsv.v < 0.05 ? { v: 0.7 } : {}) }));
$('hex').addEventListener('input', (e) => { const t = e.target.value.trim(), hex = t.startsWith('#') ? t : '#' + t; if (isHex(hex)) pickHex(hex, true); });
$('hex').addEventListener('change', () => { $('hex').value = picked; });
const padAt = (e) => {
  const r = $('pad').getBoundingClientRect(), part = (v) => Math.min(1, Math.max(0, v));
  pickHsv({ s: part((e.clientX - r.left) / r.width), v: 1 - part((e.clientY - r.top) / r.height) });
};
$('pad').addEventListener('pointerdown', (e) => { $('pad').setPointerCapture(e.pointerId); padAt(e); });
$('pad').addEventListener('pointermove', (e) => { if ($('pad').hasPointerCapture(e.pointerId)) padAt(e); });
$('pad').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (!step) return;
  e.preventDefault();
  const part = (v) => Math.min(1, Math.max(0, v));
  pickHsv({ s: part(hsv.s + step[0] * 0.04), v: part(hsv.v + step[1] * 0.04) });
});
$('color-ok').addEventListener('click', () => {
  // Genau die Markenfarbe gewählt: dann folgt die Farbe weiter der Marke
  if (draft.brand && draft.brand.hex.toUpperCase() === picked) draft.ownColor = false;
  else Object.assign(draft, { custom: picked, ownColor: true });
  $('color').close();
  renderForm();
});

/* ---------- Logo ---------- */
// Bild verkleinern, damit es in den Speicher und ins Backup passt
const shrink = async (blob) => {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 128, h = img.naturalHeight || 128, scale = Math.min(1, 128 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { image: canvas.toDataURL('image/png'), size: Math.max(w, h), color: mainColor(canvas) };
  } finally { URL.revokeObjectURL(url); }
};
// Häufigste kräftige Farbe im Logo, sonst die häufigste dunkle
const mainColor = (canvas) => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]], max = Math.max(r, g, b), sat = max ? (max - Math.min(r, g, b)) / max : 0;
    if (max > 235 && sat < 0.12) continue;
    const key = (r >> 4) + ',' + (g >> 4) + ',' + (b >> 4), bin = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    bin.n += 0.15 + sat; bin.r += r; bin.g += g; bin.b += b; bin.c = (bin.c || 0) + 1;
    bins.set(key, bin);
  }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  return top ? '#' + ['r', 'g', 'b'].map((k) => Math.round(top[k] / top.c).toString(16).padStart(2, '0')).join('').toUpperCase() : '';
};
const googleIcon = (host) => 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=128';
// Diese Dienste geben das Bild frei, sodass es dauerhaft mitgespeichert werden kann. Der erste scharfe Treffer gewinnt.
const ICONS = [
  (host) => 'https://icon.horse/icon/' + host,
  (host) => 'https://unavatar.io/' + host + '?fallback=false',
  (host) => 'https://icons.duckduckgo.com/ip3/' + host + '.ico',
  googleIcon
];
const fetchIcon = async (host) => {
  let best = null;
  for (const url of ICONS) {
    try {
      const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 7000);
      const res = await fetch(url(host), { signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).finally(() => clearTimeout(timer));
      // Icon Horse malt zu unbekannten Adressen selbst einen grauen Buchstaben, das ist kein Logo
      if (!res.ok || res.headers.get('x-icon-fallback') === 'true') continue;
      const hit = await shrink(await res.blob());
      if (!best || hit.size > best.size) best = hit;
      if (best.size >= 64) return best;
    } catch { /* nächster Dienst */ }
  }
  if (best) return best;
  // Letzter Weg: Bild nur verlinken. Ein 16er-Bild ist bei Google die Weltkugel für „nichts gefunden“.
  const image = googleIcon(host);
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img.naturalWidth > 16 ? { image, size: img.naturalWidth, color: '' } : null);
    img.onerror = () => done(null);
    img.src = image;
  });
};
const logoStatus = (text, error) => { $('logo-status').textContent = text; $('logo-status').hidden = !text; $('logo-status').classList.toggle('error', !!error); };
const useImage = ({ image, color }) => {
  draft.image = image;
  logoColor = color;
  // Ohne bekannte Marke und ohne eigene Wahl passt sich die Farbe dem Logo an
  if (color && !draft.brand && !draft.ownColor) draft.custom = color;
  formError('');
  $('logo').close();
  renderForm();
};
const openLogo = () => {
  logoStatus('');
  $('logo-web').value = draft.web;
  $('logo-brand').hidden = !(draft.brand && draft.brand.slug) || (draft.useBrand && !draft.image);
  $('logo-none').hidden = !draft.image && !(draft.useBrand && draft.brand && draft.brand.slug);
  $('logo').showModal();
};
$('logo-open').addEventListener('click', openLogo);
$('form-tile').addEventListener('click', openLogo);
$('logo-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('logo-fetch').disabled) return;
  const web = parseWeb($('logo-web').value), d = draft;
  if (!web) { logoStatus('Gib die Adresse so ein: netflix.com', true); return $('logo-web').focus(); }
  $('logo-fetch').disabled = true;
  logoStatus('Logo wird gesucht …');
  const host = web.split('/')[0].replace(/^www\./, '');
  const hit = await fetchIcon(host).catch(() => null);
  $('logo-fetch').disabled = false;
  if (draft !== d || !$('logo').open) return;
  d.web = web;
  if (hit) useImage(hit);
  else { renderForm(); logoStatus(navigator.onLine === false ? 'Du bist offline. Versuche es später noch einmal.' : 'Zu ' + host + ' gibt es kein Logo. Prüfe die Adresse oder wähle ein Bild.', true); }
});
$('logo-file').addEventListener('click', () => $('image-file').click());
$('image-file').addEventListener('change', async (e) => {
  const f = e.target.files[0], d = draft;
  e.target.value = '';
  if (!f) return;
  try { const hit = await shrink(f); if (draft === d) useImage(hit); } catch { logoStatus('Dieses Bild lässt sich nicht öffnen. Nimm ein PNG oder JPG.', true); }
});
$('logo-brand').addEventListener('click', () => { Object.assign(draft, { image: '', useBrand: true }); $('logo').close(); renderForm(); });
$('logo-none').addEventListener('click', () => { Object.assign(draft, { image: '', useBrand: false }); $('logo').close(); renderForm(); });
