'use strict';

const STORE = 'meine-abos-v1';
const DRAFT = 'meine-abos-entwurf';
const DAY = 86400000;
const COLORS = [['#5B3FD6', 'Violett'], ['#F26B1D', 'Orange'], ['#0B7A5B', 'Dunkelgrün'], ['#F7A8C9', 'Rosa'], ['#8A1C4A', 'Beere'], ['#A9B8D0', 'Graublau']];

// Marken, die in Simple Icons fehlen oder unter anderem Namen laufen: Name, Farbe, optional Logo.
const EXTRA_BRANDS = [
  ['Disney+', '#113CCF'], ['Disney Plus', '#113CCF'], ['Amazon Prime', '#00A8E1'], ['Prime Video', '#00A8E1'], ['Amazon', '#FF9900'],
  ['ADAC', '#FFCC00'], ['Telekom', '#E20074'], ['MagentaTV', '#E20074'], ['Adobe', '#FF0000'], ['Microsoft', '#0078D4'], ['Office 365', '#D83B01'],
  ['Xbox', '#107C10'], ['Nintendo', '#E60012'], ['OpenAI', '#0D8267'], ['ChatGPT', '#0D8267'], ['Canva', '#00C4CC'],
  ['iCloud+', '#3693F3', 'icloud'], ['WOW', '#5B1FE0'], ['Joyn', '#1A1A1A'], ['RTL+', '#D9042B']
];

const $ = (id) => document.getElementById(id);

/* Datum: alles als JJJJ-MM-TT, gerechnet in UTC, damit die Zeitumstellung nichts verschiebt */
const toDay = (iso) => Date.parse(iso + 'T00:00:00Z') / DAY;
const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(toDay(s)) && fromDay(toDay(s)) === s;
const today = () => { const d = new Date(); return fromDay(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
const addMonths = (iso, count) => {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + count, 0)).getUTCDate();
  return fromDay(Date.UTC(y, m - 1 + count, Math.min(d, last)) / DAY);
};
// n-te Abbuchung ab heute (0 = die nächste)
const nextDue = (item, from = today(), skip = 0) => {
  const step = item.yearly ? 12 : 1;
  const [y, m] = item.due.split('-').map(Number), [fy, fm] = from.split('-').map(Number);
  let k = Math.max(0, Math.floor(((fy - y) * 12 + fm - m) / step));
  while (addMonths(item.due, k * step) < from) k++;
  return addMonths(item.due, (k + skip) * step);
};
const when = (iso) => {
  const n = toDay(iso) - toDay(today());
  if (n === 0) return 'heute';
  if (n === 1) return 'morgen';
  if (n > 1 && n <= 31) return 'in ' + n + ' Tagen';
  const far = iso.slice(0, 4) !== today().slice(0, 4) && n > 300;
  return 'am ' + new Date(toDay(iso) * DAY).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: far ? 'numeric' : undefined, timeZone: 'UTC' });
};

/* Geld: gespeichert in Cent */
const parseCents = (text) => {
  let t = String(text).replace(/[\s€]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '');
  t = t.replace(',', '.');
  return /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : 0;
};
const euro = (cents) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const perMonth = (item) => item.yearly ? item.cents / 12 : item.cents;

/* Farben und Marken */
const isHex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
const inkOn = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
};
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const brands = new Map();
EXTRA_BRANDS.forEach(([name, hex, slug]) => brands.set(norm(name), { hex, slug: slug || '' }));
const brandsReady = fetch('data/marken.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((rows) => {
  const add = (name, brand) => { const key = norm(name); if (key && !brands.has(key)) brands.set(key, brand); };
  rows.forEach(([title, slug, hex]) => add(title, { hex: '#' + hex, slug }));
  rows.forEach(([, slug, hex, ...aliases]) => aliases.forEach((a) => add(a, { hex: '#' + hex, slug })));
}).catch(() => {});
// „Spotify Family“ findet auch „Spotify“
const findBrand = (name) => {
  const words = norm(name).split(' ');
  while (words.length && words[0]) {
    const hit = brands.get(words.join(' '));
    if (hit) return hit;
    words.pop();
  }
  return null;
};
// Logos liegen gebündelt nach Anfangsbuchstaben: logos/n.json enthält Netflix, Notion usw.
const paths = new Map();
const bundles = new Map();
const loadPath = async (slug) => {
  if (!/^[a-z0-9][a-z0-9_]*$/.test(slug)) return '';
  if (paths.has(slug)) return paths.get(slug);
  const key = slug[0];
  if (!bundles.has(key)) {
    bundles.set(key, fetch('logos/' + key + '.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));
  }
  try {
    const d = (await bundles.get(key))[slug] || '';
    if (d) paths.set(slug, d);
    return d;
  } catch {
    bundles.delete(key);
    return '';
  }
};
const colorOf = (x) => x.useBrand && x.brand ? x.brand.hex : x.custom;
const paintTile = (tile, x) => {
  const color = colorOf(x), ink = inkOn(color);
  const path = x.useBrand && x.brand ? x.brand.path : '';
  tile.replaceChildren();
  tile.style.background = ink;
  tile.style.color = color;
  if (path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    p.setAttribute('d', path);
    svg.append(p);
    tile.append(svg);
  } else if (x.image) {
    const img = new Image();
    img.src = x.image;
    img.alt = '';
    tile.style.background = '#ffffff';
    tile.append(img);
  } else {
    tile.textContent = (Array.from(x.name.trim())[0] || '?').toUpperCase();
  }
};

/* Speicher */
const cleanItem = (x) => {
  if (!x || typeof x !== 'object' || typeof x.name !== 'string' || !x.name.trim() || !isDate(x.due)) return null;
  if (!Number.isInteger(x.cents) || x.cents <= 0) return null;
  const b = x.brand;
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId(),
    name: x.name.trim().slice(0, 60),
    cents: x.cents,
    yearly: x.yearly === true,
    due: x.due,
    lead: Number.isInteger(x.lead) && x.lead >= 0 && x.lead <= 366 ? x.lead : 2,
    custom: isHex(x.custom) ? x.custom : COLORS[0][0],
    useBrand: x.useBrand !== false,
    brand: b && isHex(b.hex) ? { hex: b.hex, slug: String(b.slug || ''), path: typeof b.path === 'string' ? b.path : '' } : null,
    image: typeof x.image === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(x.image) ? x.image : ''
  };
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const cleanList = (list) => {
  const seen = new Set();
  return list.map(cleanItem).filter(Boolean).map((x) => { if (seen.has(x.id)) x.id = newId(); seen.add(x.id); return x; });
};
const readStore = () => {
  try { const data = JSON.parse(localStorage.getItem(STORE)); return data && Array.isArray(data.items) ? cleanList(data.items) : []; } catch { return []; }
};
const commit = (next) => {
  try {
    localStorage.setItem(STORE, JSON.stringify({ version: 1, items: next }));
  } catch { return false; }
  items = next;
  return true;
};
let items = readStore();
let yearView = false;
let draft = null;

/* Übersicht */
const message = (text) => { $('home-message').textContent = text; $('home-message').hidden = !text; };
const renderHome = () => {
  const factor = yearView ? 12 : 1;
  const sum = items.reduce((t, x) => t + perMonth(x), 0);
  $('show-month').setAttribute('aria-pressed', String(!yearView));
  $('show-year').setAttribute('aria-pressed', String(yearView));
  $('total').textContent = euro(sum * factor);
  const next = items.map((x) => ({ name: x.name, due: nextDue(x) })).sort((a, b) => a.due < b.due ? -1 : 1)[0];
  $('next').textContent = next ? 'Als Nächstes: ' + next.name + ' ' + when(next.due) : 'Nichts steht an';
  $('empty').hidden = items.length > 0;
  $('backup-save').hidden = items.length === 0;
  $('stack').replaceChildren(...[...items].sort((a, b) => perMonth(b) - perMonth(a)).map((x) => {
    const color = colorOf(x);
    const make = (tag, cls, text) => { const el = document.createElement(tag); el.className = cls; if (text) el.textContent = text; return el; };
    const row = make('button', 'row'), tile = make('span', 'tile'), text = make('span', 'row-text');
    row.type = 'button';
    row.style.height = Math.round(60 + 170 * perMonth(x) / sum) + 'px';
    row.style.background = color;
    row.style.color = inkOn(color);
    tile.setAttribute('aria-hidden', 'true');
    paintTile(tile, x);
    text.append(make('span', 'row-name', x.name), make('span', 'row-due', (x.yearly ? 'Jährlich, ' : 'Monatlich, ') + when(nextDue(x))));
    row.append(tile, text, make('span', 'row-amount', euro(perMonth(x) * factor)));
    row.addEventListener('click', () => openForm(x));
    return row;
  }));
};

/* Formular */
const defaultLead = (yearly) => yearly ? 14 : 2;
const blankDraft = () => {
  const due = addMonths(today(), 1);
  return { id: '', name: '', price: '', yearly: false, due, remind: fromDay(toDay(due) - 2), remindTouched: false, custom: COLORS[items.length % COLORS.length][0], useBrand: true, brand: null, image: '' };
};
const draftFrom = (x) => {
  const due = nextDue(x);
  return { ...x, price: (x.cents / 100).toFixed(2).replace('.', ','), due, shownDue: due, remind: fromDay(toDay(due) - x.lead), remindTouched: true };
};
const calendarLink = (d) => {
  const cents = parseCents(d.price);
  if (!d.name.trim() || !cents || !isDate(d.remind)) return '';
  // Liegt die Erinnerung schon zurück, beginnt die Serie mit der nächsten.
  let start = d.remind;
  for (let k = 1; start < today(); k++) start = addMonths(d.remind, k * (d.yearly ? 12 : 1));
  const day = Number(d.remind.slice(8));
  // Den 29. bis 31. gibt es nicht in jedem Monat: dann gilt der letzte passende Tag.
  const late = !d.yearly && day > 28 ? ';BYMONTHDAY=' + [28, 29, 30, 31].filter((n) => n <= day).join(',') + ';BYSETPOS=-1' : '';
  const compact = (iso) => iso.replace(/-/g, '');
  const query = {
    action: 'TEMPLATE',
    text: 'Abo ' + d.name.trim() + ': ' + euro(cents) + (d.yearly ? ' pro Jahr' : ' pro Monat'),
    dates: compact(start) + '/' + compact(fromDay(toDay(start) + 1)),
    details: 'Dieses Abo wird bald abgebucht. Brauchst du es noch?',
    recur: 'RRULE:FREQ=' + (d.yearly ? 'YEARLY' : 'MONTHLY') + late
  };
  return 'https://calendar.google.com/calendar/render?' + Object.entries(query).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
};
const formError = (text) => { $('form-error').textContent = text; $('form-error').hidden = !text; };
const setValue = (el, value) => { if (el.value !== value) el.value = value; };
const renderForm = () => {
  const d = draft, color = colorOf(d), cents = parseCents(d.price), link = calendarLink(d);
  const own = !(d.useBrand && d.brand);
  $('form-head').style.background = color;
  $('form-head').style.color = inkOn(color);
  document.querySelector('meta[name="theme-color"]').content = color;
  $('remove').hidden = !d.id;
  setValue($('name'), d.name);
  setValue($('price'), d.price);
  setValue($('due'), d.due);
  setValue($('remind'), d.remind);
  paintTile($('form-tile'), d);
  $('look').hidden = !own && !!d.brand.slug;
  $('swatches').hidden = !own;
  $('image-pick').textContent = d.image ? 'Eigenes Logo entfernen' : 'Eigenes Logo wählen';
  $('brand-toggle').hidden = !d.brand;
  $('brand-toggle').textContent = d.useBrand ? 'Farbe und Logo selbst wählen' : 'Markenfarbe verwenden';
  $('swatches').replaceChildren(...COLORS.map(([hex, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = hex;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-pressed', String(d.custom === hex));
    b.addEventListener('click', () => { draft.custom = hex; renderForm(); $('swatches').querySelector('[aria-pressed="true"]').focus(); });
    return b;
  }));
  $('monthly').setAttribute('aria-pressed', String(!d.yearly));
  $('yearly').setAttribute('aria-pressed', String(d.yearly));
  $('cost').textContent = !cents ? '' : d.yearly ? euro(cents / 12) + ' pro Monat gerechnet' : euro(cents * 12) + ' pro Jahr gerechnet';
  $('calendar').hidden = !link;
  if (link) $('calendar').href = link; else $('calendar').removeAttribute('href');
  $('calendar-hint').hidden = !link;
  $('calendar-missing').hidden = !!link;
  $('calendar-edit').hidden = !d.id || !link;
};
const matchBrand = async () => {
  const d = draft;
  await brandsReady;
  if (draft !== d) return;
  const hit = findBrand(d.name);
  if (hit && d.brand && d.brand.slug === hit.slug && d.brand.hex === hit.hex && (d.brand.path || !hit.slug)) return;
  const found = d.brand = hit ? { ...hit, path: paths.get(hit.slug) || '' } : null;
  renderForm();
  if (found && found.slug && !found.path) {
    found.path = await loadPath(found.slug);
    if (draft === d && d.brand === found) renderForm();
  }
};
const showForm = (d) => {
  draft = d;
  message('');
  formError('');
  $('home').hidden = true;
  $('form').hidden = false;
  $('form').querySelector('.scroll').scrollTop = 0;
  renderForm();
  matchBrand();
};
const openForm = (item) => {
  history.pushState({ form: true }, '');
  showForm(item ? draftFrom(item) : blankDraft());
  if (!item) $('name').focus();
};
const showHome = () => {
  draft = null;
  localStorage.removeItem(DRAFT);
  $('form').hidden = true;
  $('home').hidden = false;
  document.querySelector('meta[name="theme-color"]').content = '#ffffff';
  renderHome();
};
const leaveForm = () => { if (history.state && history.state.form) history.back(); else showHome(); };
window.addEventListener('popstate', () => { if (draft) showHome(); });

const saveForm = () => {
  const d = draft, cents = parseCents(d.price);
  const fail = (text, field) => { formError(text); $(field).focus(); };
  if (!d.name.trim()) return fail('Gib einen Namen ein.', 'name');
  if (!cents) return fail('Gib einen Preis ein, z. B. 9,99.', 'price');
  if (!isDate(d.due)) return fail('Wähle die nächste Abbuchung.', 'due');
  if (!isDate(d.remind)) return fail('Wähle ein Datum für die Erinnerung.', 'remind');
  const lead = toDay(d.due) - toDay(d.remind);
  if (lead < 0) return fail('Die Erinnerung muss vor der Abbuchung liegen.', 'remind');
  if (lead > 366) return fail('Die Erinnerung darf höchstens ein Jahr vor der Abbuchung liegen.', 'remind');
  const old = items.find((x) => x.id === d.id);
  // Nur bei geändertem Datum neu speichern, sonst würde aus dem 31. mit der Zeit der 28.
  const due = old && d.due === d.shownDue ? old.due : d.due;
  const item = cleanItem({ ...d, id: d.id || newId(), cents, due, lead });
  if (!commit(old ? items.map((x) => x.id === item.id ? item : x) : [...items, item])) return formError('Der Speicher ist voll. Entferne ein eigenes Logo und versuche es noch einmal.');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  leaveForm();
};

/* Rückfrage */
let onYes = null;
const ask = (title, text, yes, action) => {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  onYes = action;
  $('confirm').showModal();
};
$('confirm-no').addEventListener('click', () => $('confirm').close());
$('confirm-yes').addEventListener('click', () => { const action = onYes; $('confirm').close(); if (action) action(); });
$('confirm').addEventListener('close', () => { onYes = null; });

/* Backup */
const saveBackup = async () => {
  const name = 'abostapel-' + today() + '.json';
  const file = new File([JSON.stringify({ app: 'abostapel', version: 1, items }, null, 2)], name, { type: 'application/json' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  message('Backup als ' + name + ' gespeichert.');
};
const loadBackup = async (file) => {
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { raw = null; }
  if (!raw || !['abostapel', 'meine-abos'].includes(raw.app) || !Array.isArray(raw.items)) return message('Das ist kein Backup dieser App. Wähle eine Datei, die mit „abostapel“ beginnt.');
  const next = cleanList(raw.items);
  if (!next.length) return message('In diesem Backup sind keine Abos.');
  const skipped = raw.items.length - next.length;
  const count = (n) => n === 1 ? '1 Abo' : n + ' Abos';
  const apply = () => {
    if (!commit(next)) return message('Der Speicher ist voll. Das Backup wurde nicht geladen.');
    renderHome();
    message(count(next.length) + ' geladen.' + (skipped ? ' ' + count(skipped) + ' unvollständig und ausgelassen.' : ''));
  };
  if (items.length) ask('Backup laden?', 'Deine Liste (' + count(items.length) + ') wird durch das Backup (' + count(next.length) + ') ersetzt.', 'Ersetzen', apply);
  else apply();
};

/* Eigenes Logo: verkleinern, damit es in den Speicher passt */
const pickImage = async (file) => {
  const d = draft;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (draft !== d) return;
    d.image = canvas.toDataURL('image/png');
    formError('');
    renderForm();
  } catch { formError('Dieses Bild lässt sich nicht öffnen. Nimm ein PNG oder JPG.'); }
};

/* Bedienung */
$('show-month').addEventListener('click', () => { yearView = false; renderHome(); });
$('show-year').addEventListener('click', () => { yearView = true; renderHome(); });
$('add').addEventListener('click', () => openForm(null));
$('backup-save').addEventListener('click', saveBackup);
$('backup-load').addEventListener('click', () => $('backup-file').click());
$('backup-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadBackup(f); e.target.value = ''; });

const edit = (id, apply) => $(id).addEventListener('input', (e) => { apply(e.target.value); formError(''); renderForm(); });
edit('name', (v) => { draft.name = v; matchBrand(); });
edit('price', (v) => { draft.price = v; });
edit('due', (v) => {
  const lead = isDate(draft.due) && isDate(draft.remind) ? toDay(draft.due) - toDay(draft.remind) : defaultLead(draft.yearly);
  draft.due = v;
  if (isDate(v)) draft.remind = fromDay(toDay(v) - Math.max(0, lead));
});
edit('remind', (v) => { draft.remind = v; draft.remindTouched = true; });
const setYearly = (yearly) => {
  draft.yearly = yearly;
  if (!draft.remindTouched && isDate(draft.due)) draft.remind = fromDay(toDay(draft.due) - defaultLead(yearly));
  renderForm();
};
$('monthly').addEventListener('click', () => setYearly(false));
$('yearly').addEventListener('click', () => setYearly(true));
$('brand-toggle').addEventListener('click', () => { draft.useBrand = !draft.useBrand; renderForm(); });
$('image-pick').addEventListener('click', () => { if (draft.image) { draft.image = ''; renderForm(); } else $('image-file').click(); });
$('image-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) pickImage(f); e.target.value = ''; });
// Falls das Handy die App beim Wechsel in den Kalender beendet, ist die Eingabe danach noch da.
$('calendar').addEventListener('click', () => { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch { /* Entwurf ist nur ein Komfort */ } });
$('back').addEventListener('click', leaveForm);
$('remove').addEventListener('click', () => {
  const d = draft;
  ask(d.name.trim() + ' löschen?', 'Das Abo verschwindet aus der Liste. Einen Termin im Kalender löschst du dort selbst.', 'Löschen', () => {
    if (!commit(items.filter((x) => x.id !== d.id))) return formError('Das Abo konnte nicht gelöscht werden.');
    leaveForm();
  });
});
$('form').addEventListener('submit', (e) => { e.preventDefault(); saveForm(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !draft) renderHome(); });

/* Start */
const restoreDraft = () => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT));
    if (!d || typeof d.name !== 'string' || typeof d.price !== 'string' || !isHex(d.custom)) return false;
    if (d.id && !items.some((x) => x.id === d.id)) return false;
    history.replaceState(null, '');
    history.pushState({ form: true }, '');
    showForm(d);
    return true;
  } catch { return false; }
};
if (!restoreDraft()) { history.replaceState(null, ''); showHome(); }

// Logos nachladen, die beim Speichern nicht verfügbar waren
Promise.all(items.filter((x) => x.brand && x.brand.slug && !x.brand.path).map(async (x) => { x.brand.path = await loadPath(x.brand.slug); return x.brand.path; }))
  .then((loaded) => { if (loaded.some(Boolean)) { commit(items); if (!draft) renderHome(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
