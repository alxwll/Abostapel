'use strict';

const STORE = 'meine-abos-v1';
const DRAFT = 'meine-abos-entwurf';
const MAIL = 'abostapel-mail'; // Skript-Adresse und Mailadresse: nur auf diesem Gerät, nicht im Backup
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
  if (item.cancelled) return item.due; // gekündigt: das Datum ist das Ende, danach kommt nichts mehr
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
const isOver = (item) => item.cancelled && item.due < today();
const inSum = (item) => item.counted && !isOver(item);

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
const defaultLead = (yearly) => yearly ? 14 : 2;
const dayBefore = (item, days) => {
  const first = fromDay(toDay(nextDue(item)) - days);
  if (first >= today()) return first;
  return item.cancelled ? today() : fromDay(toDay(nextDue(item, today(), 1)) - days);
};
// Frühere Versionen speicherten Tage vor jeder Abbuchung und setzten 2 oder 14 von selbst.
// Nur ein davon abweichender Wert war sicher gewollt und wird zur einmaligen Erinnerung.
const oldRemind = (x) => Number.isInteger(x.lead) && x.lead >= 0 && x.lead <= 366 && x.lead !== defaultLead(x.yearly === true) ? dayBefore(x, x.lead) : '';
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
    remind: typeof x.remind === 'string' ? (isDate(x.remind) ? x.remind : '') : oldRemind(x),
    cancelled: x.cancelled === true,
    counted: x.counted !== false,
    mail: x.mail === true && isDate(x.remind),
    entered: x.entered === true && isDate(x.remind), // an Google Kalender übergeben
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
  syncMail();
  return true;
};
let items = readStore();
let yearView = false;
let draft = null;
let outdated = false;
const reloadIfIdle = () => { if (outdated && !draft && !document.querySelector('dialog[open]')) location.reload(); };
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('close', () => setTimeout(reloadIfIdle, 3000)));

/* Übersicht */
const german = (iso) => iso.split('-').reverse().join('.');
const BELL = 'M12 2a1.5 1.5 0 0 0-1.5 1.5v.7A6.5 6.5 0 0 0 5.5 10.5V15l-2 2.5V19h17v-1.5l-2-2.500v-4.500a6.500 6.500 0 0 0-5-6.300v-.7A1.500 1.500 0 0 0 12 2zM9.500 20.500a2.500 2.500 0 0 0 5 0z';
const ENVELOPE = 'M3 4h18a1.500 1.500 0 0 1 1.500 1.500v.6L12 13 1.500 6.100v-.6A1.500 1.500 0 0 1 3 4zM1.500 8.500 12 15.400l10.500-6.900v10A1.500 1.500 0 0 1 21 20H3a1.500 1.500 0 0 1-1.500-1.500z';
const CANCELLED = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM8.700 6.900 12 10.200l3.300-3.300 1.800 1.800L13.800 12l3.300 3.300-1.800 1.800L12 13.800l-3.300 3.300-1.800-1.800L10.200 12 6.900 8.700z';
const mark = (label, shape) => {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  Object.entries({ class: 'mark', viewBox: '0 0 24 24', fill: 'currentColor', role: 'img', 'aria-label': label }).forEach(([k, v]) => svg.setAttribute(k, v));
  p.setAttribute('d', shape);
  p.setAttribute('fill-rule', 'evenodd');
  svg.append(p);
  return svg;
};
// Eine vergangene Erinnerung ist erledigt
const openRemind = (x) => x.remind >= today() ? x.remind : '';
const message = (text) => { $('home-message').textContent = text; $('home-message').hidden = !text; };
const renderHome = () => {
  const factor = yearView ? 12 : 1;
  const sum = items.filter(inSum).reduce((t, x) => t + perMonth(x), 0);
  $('show-month').setAttribute('aria-pressed', String(!yearView));
  $('show-year').setAttribute('aria-pressed', String(yearView));
  $('total').textContent = euro(sum * factor);
  const next = items.filter((x) => !x.cancelled).map((x) => ({ name: x.name, due: nextDue(x) })).sort((a, b) => a.due < b.due ? -1 : 1)[0];
  $('next').textContent = next ? 'Als Nächstes: ' + next.name + ' ' + when(next.due) : 'Nichts steht an';
  $('empty').hidden = items.length > 0;
  $('backup-save').hidden = $('excel-save').hidden = items.length === 0;
  const make = (tag, cls, text) => { const el = document.createElement(tag); el.className = cls; if (text) el.textContent = text; return el; };
  const makeRow = (x) => {
    const color = colorOf(x);
    const row = make('button', 'row'), tile = make('span', 'tile'), text = make('span', 'row-text');
    row.type = 'button';
    row.style.height = Math.round(inSum(x) ? 60 + 170 * perMonth(x) / sum : 60) + 'px';
    row.style.background = color;
    row.style.color = inkOn(color);
    tile.setAttribute('aria-hidden', 'true');
    paintTile(tile, x);
    const due = make('span', 'row-due', isOver(x) ? 'Ausgelaufen am ' + german(x.due) : x.cancelled ? 'Läuft ' + when(x.due) + ' aus' : (x.yearly ? 'Jährlich, ' : 'Monatlich, ') + when(nextDue(x)));
    const marks = make('span', 'marks', '');
    if (x.cancelled) marks.append(mark('Gekündigt', CANCELLED));
    if (mailSetup && x.mail && openRemind(x)) marks.append(mark('Mail am ' + german(x.remind), ENVELOPE));
    if (x.entered && openRemind(x)) marks.append(mark('Erinnerung am ' + german(x.remind), BELL));
    if (marks.childNodes.length) due.append(' ', marks);
    text.append(make('span', 'row-name', x.name), due);
    row.append(tile, text, make('span', 'row-amount', euro(perMonth(x) * factor)));
    row.addEventListener('click', () => openForm(x));
    return row;
  };
  const sorted = [...items].sort((a, b) => perMonth(b) - perMonth(a)), rest = sorted.filter((x) => !inSum(x));
  $('stack').replaceChildren(...sorted.filter(inSum).map(makeRow), ...(rest.length ? [make('h2', 'stack-head', 'Nicht in der Summe')] : []), ...rest.map(makeRow));
};

/* Formular */
const blankDraft = () => {
  return { id: '', name: '', price: '', yearly: false, due: addMonths(today(), 1), remind: '', touched: false, entered: '', cancelled: false, counted: true, mail: false, custom: COLORS[items.length % COLORS.length][0], useBrand: true, brand: null, image: '' };
};
// Das Datum ist nur ein Vorschlag, bis man es ändert oder in den Kalender einträgt.
const suggest = (d) => { if (!d.touched && isDate(d.due)) d.remind = dayBefore(d, defaultLead(d.yearly)); };
const draftFrom = (x) => {
  const due = nextDue(x);
  return { ...x, price: (x.cents / 100).toFixed(2).replace('.', ','), due, shownDue: due, remind: openRemind(x), touched: !!openRemind(x), mail: x.mail && !!openRemind(x), entered: x.entered ? openRemind(x) : '' };
};
const calendarLink = (d) => {
  const cents = parseCents(d.price);
  if (!d.name.trim() || !cents || !isDate(d.remind) || d.remind < today()) return '';
  const compact = (iso) => iso.replace(/-/g, '');
  const query = {
    action: 'TEMPLATE',
    text: 'Abo ' + d.name.trim() + ': ' + euro(cents) + (d.yearly ? ' pro Jahr' : ' pro Monat'),
    dates: compact(d.remind) + '/' + compact(fromDay(toDay(d.remind) + 1)),
    details: d.cancelled ? 'Gekündigt, läuft aus am ' + german(d.due) + '.' : (isDate(d.due) ? 'Nächste Abbuchung: ' + german(nextDue(d, d.remind)) + '. ' : '') + 'Brauchst du das Abo noch?'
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
  $('cancelled').checked = !!d.cancelled;
  $('cancelled-hint').hidden = !d.cancelled || d.counted === false;
  $('counted').checked = d.counted !== false;
  $('due-label').textContent = d.cancelled ? 'Läuft aus am' : 'Nächste Abbuchung';
  $('monthly').setAttribute('aria-pressed', String(!d.yearly));
  $('yearly').setAttribute('aria-pressed', String(d.yearly));
  $('cost').textContent = !cents ? '' : d.yearly ? euro(cents / 12) + ' pro Monat gerechnet' : euro(cents * 12) + ' pro Jahr gerechnet';
  $('calendar').hidden = !link;
  if (link) $('calendar').href = link; else $('calendar').removeAttribute('href');
  $('calendar-hint').hidden = !link || !!d.entered;
  $('calendar-missing').hidden = !!link;
  $('mail-row').hidden = !mailSetup;
  $('by-mail').checked = !!d.mail;
  $('mail-hint').hidden = !d.mail;
  $('mail-hint').textContent = mailSetup && isDate(d.remind) ? 'Mail am ' + german(d.remind) + ' an ' + mailSetup.to + ', sobald du das Abo speicherst.' : 'Wähle oben ein Datum bei „Erinnern am“.';
  $('calendar-edit').hidden = $('remind-remove').hidden = !d.entered;
  $('calendar-edit').textContent = !d.entered ? '' : d.entered === d.remind
    ? 'Erinnerung am ' + german(d.entered) + ' an Google Kalender übergeben. Änderst oder entfernst du sie hier, pass auch den Termin im Kalender an.'
    : 'Im Kalender steht noch der ' + german(d.entered) + '. Trage das neue Datum ein und lösche dort den alten Termin.';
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
  suggest(d);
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
  reloadIfIdle();
};
const leaveForm = () => { if (history.state && history.state.form) history.back(); else showHome(); };
window.addEventListener('popstate', () => { if (draft) showHome(); });

const saveForm = () => {
  const d = draft, cents = parseCents(d.price);
  const fail = (text, field) => { formError(text); $(field).focus(); };
  if (!d.name.trim()) return fail('Gib einen Namen ein.', 'name');
  if (!cents) return fail('Gib einen Preis ein, z. B. 9,99.', 'price');
  if (!isDate(d.due)) return fail(d.cancelled ? 'Wähle, wann das Abo ausläuft.' : 'Wähle die nächste Abbuchung.', 'due');
  if (d.touched && d.remind && d.remind < today()) return fail('Dieses Erinnerungsdatum ist schon vorbei. Wähle ein späteres oder leere das Feld.', 'remind');
  if (mailSetup && d.mail && !isDate(d.remind)) return fail('Für die Mail fehlt das Datum bei „Erinnern am“.', 'remind');
  const old = items.find((x) => x.id === d.id);
  // Nur bei geändertem Datum neu speichern, sonst würde aus dem 31. mit der Zeit der 28.
  const due = old && !d.cancelled && !old.cancelled && d.due === d.shownDue ? old.due : d.due;
  const item = cleanItem({ ...d, id: d.id || newId(), cents, due, remind: d.touched ? d.remind : '', entered: !!d.entered && d.entered === d.remind });
  if (!commit(old ? items.map((x) => x.id === item.id ? item : x) : [...items, item])) return formError('Der Speicher ist voll. Entferne ein eigenes Logo und versuche es noch einmal.');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  leaveForm();
};

/* Rückfrage */
let onYes = null, onOther = null;
const ask = (title, text, yes, action, other = '', otherAction = null) => {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-other').textContent = other;
  $('confirm-other').hidden = !other;
  $('confirm').querySelector('.dialog-buttons').classList.toggle('three', !!other);
  onYes = action;
  onOther = otherAction;
  $('confirm').showModal();
};
$('confirm-no').addEventListener('click', () => $('confirm').close());
$('confirm-yes').addEventListener('click', () => { const action = onYes; $('confirm').close(); if (action) action(); });
$('confirm-other').addEventListener('click', () => { const action = onOther; $('confirm').close(); if (action) action(); });
$('confirm').addEventListener('close', () => { onYes = onOther = null; });

/* Dateien: am Handy über „Teilen“, sonst als Download */
const offerFile = async (blob, name, done) => {
  const file = new File([blob], name, { type: blob.type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  message(done + ' als ' + name + ' gespeichert.');
};
const count = (n) => n === 1 ? '1 Abo' : n + ' Abos';

/* Mail-Erinnerung über das eigene Google-Skript */
const readMail = () => {
  try { const m = JSON.parse(localStorage.getItem(MAIL)); return m && typeof m.url === 'string' && typeof m.to === 'string' && m.device ? m : null; } catch { return null; }
};
let mailSetup = readMail();
let mailBusy = false;
const storeMail = (m) => { mailSetup = m; try { if (m) localStorage.setItem(MAIL, JSON.stringify(m)); else localStorage.removeItem(MAIL); } catch { /* beim nächsten Start neu eingeben */ } };
const mailReminders = () => items.filter((x) => x.mail && openRemind(x)).map((x) => ({
  id: x.id,
  date: x.remind,
  subject: 'Abo-Erinnerung: ' + x.name,
  text: x.name + ': ' + euro(x.cents) + (x.yearly ? ' pro Jahr' : ' pro Monat') + '\n'
    + (x.cancelled ? 'Gekündigt, läuft aus am ' : 'Nächste Abbuchung: ') + german(nextDue(x, x.remind)) + (x.cancelled ? '' : '\n\nBrauchst du das Abo noch?'),
  look: {
    name: x.name,
    price: euro(x.cents),
    period: x.yearly ? 'pro Jahr' : 'pro Monat',
    label: x.cancelled ? 'Gekündigt, läuft aus am' : 'Nächste Abbuchung',
    day: german(nextDue(x, x.remind)),
    question: x.cancelled ? '' : 'Brauchst du das Abo noch?',
    color: colorOf(x),
    ink: inkOn(colorOf(x))
  }
}));
const MAIL_VERSION = 2; // steht auch in mail-skript.txt
const OLD_SCRIPT = 'Dein Google-Skript ist noch die erste Fassung, die Mails kommen als einfacher Text. Wie du es austauschst, steht unter „Skript einrichten“.';
const MAIL_ERRORS = {
  mail: 'Diese Mailadresse nimmt das Skript nicht an.',
  einrichten: 'Im Skript fehlt noch Schritt 3: Führe dort einmal „einrichten“ aus.'
};
const callScript = async (setup, body) => {
  let data;
  try {
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 30000);
    // Als einfacher Text ohne eigene Kopfzeilen, sonst lehnt Google die Anfrage ab
    const res = await fetch(setup.url, { method: 'POST', body: JSON.stringify({ ...body, device: setup.device, to: setup.to }), credentials: 'omit', signal: abort.signal });
    data = await res.json();
    clearTimeout(timer);
  } catch { throw new Error('Das Skript antwortet nicht. Prüfe Internet und Adresse, und ob beim Bereitstellen als Zugriff „Jeder“ gewählt ist.'); }
  if (!data || !data.ok) throw new Error(MAIL_ERRORS[data && data.error] || 'Das Skript meldet einen Fehler. Kopiere es neu und stelle es noch einmal bereit.');
  return data.version || 1;
};
// Überträgt nur, wenn sich etwas geändert hat. Klappt es nicht, folgt der nächste Versuch beim Öffnen oder sobald wieder Internet da ist.
const syncMail = async () => {
  if (!mailSetup || mailBusy) return;
  const setup = mailSetup, reminders = mailReminders(), state = JSON.stringify([setup.to, reminders]);
  if (setup.synced === state) return;
  mailBusy = true;
  let done = false;
  try {
    const version = await callScript(setup, { action: 'sync', reminders });
    done = true;
    if (mailSetup === setup) storeMail({ ...setup, version, synced: state });
  } catch (e) {
    if (mailSetup === setup && !draft) message('Mail-Erinnerungen noch nicht übertragen, die App versucht es später noch einmal. ' + e.message);
  } finally { mailBusy = false; }
  if (done || mailSetup !== setup) syncMail(); // in der Zwischenzeit geändert?
};
const mailIdle = async () => { while (mailBusy) await new Promise((r) => setTimeout(r, 100)); };
const mailStatus = (text, error) => { $('mail-status').textContent = text; $('mail-status').hidden = !text; $('mail-status').classList.toggle('error', !!error); };
const mailWorking = (on) => ['mail-save', 'mail-off'].forEach((id) => { $(id).disabled = on; });
const openMail = () => {
  message('');
  $('mail-to').value = mailSetup ? mailSetup.to : '';
  $('mail-url').value = mailSetup ? mailSetup.url : '';
  $('mail-off').hidden = !mailSetup;
  $('mail-guide').open = !mailSetup;
  const n = mailReminders().length, current = mailSetup && mailSetup.synced === JSON.stringify([mailSetup.to, mailReminders()]);
  const old = mailSetup && (mailSetup.version || 1) < MAIL_VERSION ? ' ' + OLD_SCRIPT : '';
  mailStatus(!mailSetup ? '' : (!current ? 'Eingerichtet, aber noch nicht alles übertragen.' : n ? 'Aktiv: ' + (n === 1 ? '1 Mail' : n + ' Mails') + ' geplant.' : 'Aktiv. Noch bei keinem Abo angehakt.') + old);
  $('mail').showModal();
};
const saveMail = async () => {
  const to = $('mail-to').value.trim(), url = $('mail-url').value.trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) { mailStatus('Gib eine gültige Mailadresse ein.', true); return $('mail-to').focus(); }
  if (!/^https:\/\/script\.google\.com\/(a\/)?macros\/([\w.-]+\/)?s\/[\w-]+\/exec$/.test(url)) { mailStatus('Das ist nicht die Web-App-URL. Sie beginnt mit „https://script.google.com/macros/s/“ und endet mit „/exec“.', true); return $('mail-url').focus(); }
  const setup = { url, to, device: mailSetup ? mailSetup.device : newId().replace(/[^a-z0-9]/g, '') };
  mailWorking(true);
  mailStatus('Testmail wird gesendet …');
  try {
    setup.version = await callScript(setup, { action: 'test' });
    await mailIdle();
    // Ein früher eingetragenes Skript soll nichts mehr doppelt schicken
    if (mailSetup && mailSetup.url !== url) await callScript(mailSetup, { action: 'sync', reminders: [] }).catch(() => {});
    storeMail(setup);
    $('mail-off').hidden = false;
    $('mail-guide').open = false;
    mailStatus('Testmail an ' + to + ' ist unterwegs. Schau auch im Spam nach. Im Abo kannst du jetzt „Zusätzlich per Mail erinnern“ anhaken.' + (setup.version < MAIL_VERSION ? ' ' + OLD_SCRIPT : ''));
    renderHome();
    syncMail();
  } catch (e) { mailStatus(e.message, true); }
  mailWorking(false);
};
const stopMail = async () => {
  mailWorking(true);
  mailStatus('Geplante Mails werden gelöscht …');
  try {
    await mailIdle();
    await callScript(mailSetup, { action: 'sync', reminders: [] });
    storeMail(null);
    $('mail').close();
    renderHome();
    message('Mail-Erinnerung ausgeschaltet, geplante Mails sind gelöscht.');
  } catch (e) { mailStatus('Noch nicht ausgeschaltet. ' + e.message, true); }
  mailWorking(false);
};
$('mail-open').addEventListener('click', openMail);
$('mail-close').addEventListener('click', () => $('mail').close());
$('mail-off').addEventListener('click', stopMail);
$('mail-form').addEventListener('submit', (e) => { e.preventDefault(); if (!$('mail-save').disabled) saveMail(); });
$('script-copy').addEventListener('click', async () => {
  try {
    const res = await fetch('mail-skript.txt');
    if (!res.ok) throw new Error(res.status);
    await navigator.clipboard.writeText(await res.text());
    mailStatus('Skript kopiert.');
  } catch { mailStatus('Kopieren hat nicht geklappt. Öffne ' + APP_URL + 'mail-skript.txt und kopiere den Text von dort.', true); }
});
window.addEventListener('online', () => syncMail());
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncMail(); });

/* Excel */
const SAMPLE = 'Muster: Netflix';
const APP_URL = 'https://alxwll.github.io/Abostapel/';
const COLUMNS = [['Name', 32, 9], ['Preis in Euro', 16, 2], ['Abrechnung', 16, 0], ['Nächste Abbuchung', 22, 3], ['Erinnern am', 18, 3], ['Gekündigt', 13, 0], ['Mitrechnen', 13, 0], ['Per Mail', 11, 0]];
const EXCEL_STYLES = '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts>'
  + '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF8A4B00"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF4D5A75"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>'
  + '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14213D"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE8B8"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">'
  // Stil: 0 normal, 1 Kopf, 2 Preis, 3 Datum, 4–6 Muster (Text, Preis, Datum), 7 Hinweis, 8 ganze Zahl, 9 Text, 10 Link
  + [[0, 0, 0], [0, 1, 2], [164, 0, 0], [14, 0, 0], [0, 2, 3], [164, 2, 3], [14, 2, 3], [0, 3, 0], [1, 0, 0], [49, 0, 0], [0, 4, 0]].map(([fmt, font, fill]) => `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`).join('')
  + '</cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles>';
// Excel zählt Tage ab dem 30.12.1899
const EXCEL_ZERO = toDay('1899-12-30');
const makeExcel = (rows, hints) => {
  const lines = [COLUMNS.map(([title]) => [title, 1]), ...rows], size = COLUMNS.length;
  hints.forEach((text, i) => { const line = lines[i] = lines[i] || []; for (let x = line.length; x <= size; x++) line[x] = null; line[size + 1] = [text, i ? 7 : 10]; });
  return Xlsx.write({ name: 'Abos', columns: [...COLUMNS.map(([, width, style]) => [width, style]), [4, 0], [90, 7]], rows: lines, styles: EXCEL_STYLES, lists: [['C2:C1000', ['monatlich', 'jährlich']], ['F2:H1000', ['ja', 'nein']]], link: [String.fromCharCode(66 + size) + '1', APP_URL] });
};
const HINTS = [
  'Zur App: ' + APP_URL,
  'Ein Abo pro Zeile. Die Überschriften bitte nicht ändern.',
  'Abrechnung: monatlich oder jährlich.',
  'Nächste Abbuchung: ein Datum wie 15.03.2027.',
  'Erinnern am: freiwillig, ein Datum ab heute. Leer heißt keine Erinnerung.',
  'Damit die Erinnerung kommt, öffne das Abo in der App und trage den Termin in Google Kalender ein.',
  'Gekündigt: ja oder nein. Bei ja steht unter „Nächste Abbuchung“, wann das Abo ausläuft.',
  'Mitrechnen: nein nimmt den Eintrag aus der Gesamtsumme, z. B. für Strom. Leer heißt ja.',
  'Per Mail: ja schickt am Tag von „Erinnern am“ eine Mail, wenn du das in der App eingerichtet hast.',
  'Logo und Farbe findet die App über den Namen.'
];
const excelRow = (name, cents, yearly, due, remind, cancelled, counted, mail, s) => [[name, s[0]], [cents / 100, s[1]], [yearly ? 'jährlich' : 'monatlich', s[2]], [toDay(due) - EXCEL_ZERO, s[3]], remind ? [toDay(remind) - EXCEL_ZERO, s[4]] : null, [cancelled ? 'ja' : 'nein', s[2]], [counted ? 'ja' : 'nein', s[2]], [mail ? 'ja' : 'nein', s[2]]];
const saveExcel = () => offerFile(makeExcel(items.map((x) => excelRow(x.name, x.cents, x.yearly, nextDue(x), openRemind(x), x.cancelled, x.counted, x.mail && !!openRemind(x), [9, 2, 0, 3, 3])), HINTS), 'abostapel-' + today() + '.xlsx', 'Excel-Datei');
const saveTemplate = () => offerFile(makeExcel([excelRow(SAMPLE, 1499, false, addMonths(today(), 1), fromDay(toDay(addMonths(today(), 1)) - 2), false, true, false, [4, 5, 4, 6, 6])], [...HINTS, 'Die farbige Musterzeile kannst du stehen lassen, die App überspringt sie. Deine Abos beginnen in Zeile 3.']), 'abostapel-vorlage.xlsx', 'Vorlage');

const excelDate = (v, date1904) => {
  if (typeof v === 'number') return v >= 1 && v < 2900000 ? fromDay(Math.floor(v) + EXCEL_ZERO + (date1904 ? 1462 : 0)) : '';
  const text = String(v).trim(), m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(text);
  const iso = m ? (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : text.slice(0, 10);
  return isDate(iso) ? iso : '';
};
// true, false oder null, wenn etwas anderes als ja/nein dasteht
const yesNo = (v, empty) => { const t = norm(String(v)); return t === '' ? empty : /^(ja?|x|1|wahr|true)$/.test(t) ? true : /^(n|nein|0|falsch|false)$/.test(t) ? false : null; };
const parseExcel = ({ sheets, date1904 }) => {
  const wanted = { name: /^name/, price: /^preis/, cycle: /^abrechnung/, due: /^nachste abbuchung/, remind: /^erinnern am/, lead: /^erinnerung/, cancelled: /^gekundigt/, counted: /^mitrechnen/, mail: /^per mail/ };
  for (const rows of sheets) {
    for (const head of rows.slice(0, 20)) {
      const titles = Array.from(head.cells, (c) => norm(String(c ?? ''))), at = {};
      for (const [key, test] of Object.entries(wanted)) at[key] = titles.findIndex((t) => test.test(t));
      if ([at.name, at.price, at.cycle, at.due].includes(-1)) continue;
      const found = [], problems = [], broken = new Set();
      for (const { number, cells } of rows.slice(rows.indexOf(head) + 1)) {
        const get = (key) => { const v = cells[at[key]]; return typeof v === 'string' ? v.trim() : v ?? ''; };
        const name = String(get('name')).slice(0, 60), price = get('price'), cycle = norm(String(get('cycle'))), lead = get('lead'), wish = get('remind');
        if (norm(name) === norm(SAMPLE) || (!name && price === '' && !cycle && get('due') === '' && lead === '' && wish === '')) continue;
        const cents = typeof price === 'number' ? Math.round(price * 100) : parseCents(price);
        const yearly = /^(jahr|jaehr)/.test(cycle), due = excelDate(get('due'), date1904);
        // Die erste Vorlage hatte statt „Erinnern am“ die Spalte „Erinnerung (Tage vorher)“
        const days = Number(lead), remind = excelDate(wish, date1904), cancelled = yesNo(get('cancelled'), false), counted = yesNo(get('counted'), true), mail = yesNo(get('mail'), false);
        const wrong = !name ? 'Name fehlt' : !(cents > 0) ? 'Preis fehlt oder ist ungültig' : !yearly && !/^monat/.test(cycle) ? 'Abrechnung muss monatlich oder jährlich sein'
          : !due ? 'Datum fehlt oder ist ungültig' : wish !== '' && !remind ? 'Datum bei „Erinnern am“ ist ungültig'
          : cancelled === null ? 'Gekündigt muss ja oder nein sein' : counted === null ? 'Mitrechnen muss ja oder nein sein' : mail === null ? 'Per Mail muss ja oder nein sein' : mail && !remind ? 'Für „Per Mail“ fehlt das Datum bei „Erinnern am“'
          : !(Number.isInteger(days) && days >= 0 && days <= 366) ? 'Erinnerung muss eine Zahl von 0 bis 366 sein' : '';
        if (wrong) { problems.push('Zeile ' + number + ': ' + wrong); broken.add(norm(name)); } else {
          const row = { name, cents, yearly, due };
          // Fehlt eine Spalte ganz, bleibt der vorhandene Wert unangetastet
          if (at.cancelled >= 0) row.cancelled = cancelled;
          if (at.counted >= 0) row.counted = counted;
          if (at.mail >= 0) row.mail = mail;
          if (at.remind >= 0) row.remind = openRemind({ remind }); else if (at.lead >= 0) row.remind = lead === '' ? '' : dayBefore(row, days);
          found.push(row);
        }
      }
      return { found, problems, broken };
    }
  }
  return null;
};
// Gleichnamige Abos behalten Farbe, Logo und Kennung
const mergeExcel = ({ found, broken }, replace) => {
  const pool = [...items], updated = new Map(), added = [];
  for (const row of found) {
    const same = pool.filter((x) => norm(x.name) === norm(row.name)), old = same.find((x) => x.yearly === row.yearly) || same[0];
    if (!old) {
      const brand = findBrand(row.name);
      added.push(cleanItem({ ...row, custom: COLORS[(items.length + added.length) % COLORS.length][0], brand: brand && { ...brand, path: paths.get(brand.slug) || '' } }));
      continue;
    }
    pool.splice(pool.indexOf(old), 1);
    // Gehört das Datum zur bisherigen Serie, bleibt ihr Anfang, sonst würde aus dem 31. mit der Zeit der 28.
    const kept = !old.cancelled && !row.cancelled && old.yearly === row.yearly && row.due <= nextDue(old) && nextDue(old, row.due) === row.due;
    const entered = old.entered && (row.remind === undefined || row.remind === old.remind);
    updated.set(old.id, cleanItem({ ...old, ...row, entered, due: kept ? old.due : row.due }));
  }
  // Abos mit fehlerhafter Zeile stehen in der Datei und werden deshalb nie entfernt
  const missing = new Set(pool.filter((x) => !broken.has(norm(x.name))).map((x) => x.id));
  const next = items.filter((x) => !replace || !missing.has(x.id)).map((x) => updated.get(x.id) || x).concat(added);
  return { next, updated: updated.size, added: added.length, missing: missing.size };
};
const loadExcel = async (file) => {
  if (typeof DecompressionStream === 'undefined') return message('Dieser Browser ist zu alt für Excel-Dateien. Aktualisiere ihn und versuche es noch einmal.');
  let result;
  try { result = parseExcel(await Xlsx.read(file)); } catch { return message('Diese Datei lässt sich nicht lesen. Speichere sie in Excel als „Excel-Arbeitsmappe (.xlsx)“.'); }
  if (!result) return message('Die Spalten der Vorlage fehlen in dieser Datei. Lade die leere Vorlage herunter und fülle sie aus.');
  const { found, problems } = result;
  const skipped = problems.length ? (problems.length === 1 ? '1 Zeile wird' : problems.length + ' Zeilen werden') + ' ausgelassen:\n' + problems.slice(0, 5).join('\n') + (problems.length > 5 ? '\nund ' + (problems.length - 5) + ' weitere' : '') : '';
  if (!found.length) return message(problems.length ? 'Kein Abo geladen. ' + problems[0] + '.' : 'In dieser Datei stehen noch keine Abos.');
  await brandsReady;
  await Promise.all(found.map((x) => { const b = findBrand(x.name); return b && b.slug ? loadPath(b.slug) : ''; }));
  const apply = (replace) => () => {
    const r = mergeExcel(result, replace);
    if (!commit(r.next)) return message('Der Speicher ist voll. Die Excel-Datei wurde nicht geladen.');
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    renderHome();
    const gone = found.filter((x) => x.cancelled).length, out = found.filter((x) => x.counted === false).length;
    const mails = found.filter((x) => x.mail && x.remind).length;
    const open = items.filter((x) => openRemind(x) && !x.entered && !(mailSetup && x.mail) && found.some((f) => norm(f.name) === norm(x.name))).map((x) => x.name);
    message([r.added && count(r.added) + ' hinzugefügt', r.updated && count(r.updated) + ' aktualisiert', replace && r.missing && count(r.missing) + ' entfernt'].filter(Boolean).join(', ') + '.'
      + (gone || out ? ' Laut Datei ' + [gone && gone + ' gekündigt', out && out + ' nicht in der Summe'].filter(Boolean).join(', ') + '.' : '')
      + (mails && !mailSetup ? ' Für Mails richte unten die Mail-Erinnerung ein.' : '')
      + (open.length ? ' Erinnerung noch in den Kalender eintragen: ' + open.slice(0, 5).join(', ') + (open.length > 5 ? ' und ' + (open.length - 5) + ' weitere' : '') + '.' : ''));
  };
  if (!items.length) {
    if (skipped) ask(count(found.length) + ' laden?', skipped, 'Laden', apply(false)); else apply(false)();
    return;
  }
  const { missing } = mergeExcel(result, false);
  if (!missing) return ask(count(found.length) + ' laden?', ['Gleichnamige Abos werden aktualisiert, neue kommen dazu.', skipped].filter(Boolean).join('\n\n'), 'Laden', apply(false));
  ask(count(found.length) + ' laden?', ['Von deinen Abos ' + (missing === 1 ? 'steht 1' : 'stehen ' + missing) + ' nicht in der Datei. Behalten oder löschen?', skipped].filter(Boolean).join('\n\n'),
    'Laden und Rest behalten', apply(false), 'Laden und Rest löschen', apply(true));
};

/* Backup */
const saveBackup = () => offerFile(new Blob([JSON.stringify({ app: 'abostapel', version: 1, items }, null, 2)], { type: 'application/json' }), 'abostapel-' + today() + '.json', 'Backup');
const loadBackup = async (file) => {
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { raw = null; }
  if (!raw || !['abostapel', 'meine-abos'].includes(raw.app) || !Array.isArray(raw.items)) return message('Das ist kein Backup dieser App. Wähle eine Datei, die mit „abostapel“ beginnt.');
  const next = cleanList(raw.items);
  if (!next.length) return message('In diesem Backup sind keine Abos.');
  const skipped = raw.items.length - next.length;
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
$('data-open').addEventListener('click', () => { message(''); $('data').showModal(); });
$('data-close').addEventListener('click', () => $('data').close());
[['backup-save', saveBackup], ['excel-save', saveExcel], ['excel-template', saveTemplate], ['backup-load', () => $('backup-file').click()], ['excel-load', () => $('excel-file').click()]]
  .forEach(([id, action]) => $(id).addEventListener('click', () => { $('data').close(); action(); }));
$('excel-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadExcel(f); e.target.value = ''; });
$('backup-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadBackup(f); e.target.value = ''; });

const edit = (id, apply) => $(id).addEventListener('input', (e) => { apply(e.target.value); formError(''); renderForm(); });
edit('name', (v) => { draft.name = v; matchBrand(); });
edit('price', (v) => { draft.price = v; });
$('cancelled').addEventListener('change', (e) => {
  draft.cancelled = e.target.checked;
  // Läuft es doch weiter, zählt wieder die nächste Abbuchung ab heute.
  if (!draft.cancelled && isDate(draft.due)) draft.due = nextDue(draft);
  suggest(draft);
  formError('');
  renderForm();
});
$('by-mail').addEventListener('change', (e) => { draft.mail = e.target.checked; if (draft.mail) draft.touched = true; formError(''); renderForm(); });
$('counted').addEventListener('change', (e) => { draft.counted = e.target.checked; renderForm(); });
edit('due', (v) => { draft.due = v; suggest(draft); });
edit('remind', (v) => { draft.remind = v; draft.touched = true; });
// Bei gespeicherten Abos gilt die Erinnerung sofort, auch wenn man danach nicht mehr speichert.
const storeRemind = () => { const d = draft; if (d.id) commit(items.map((x) => x.id === d.id ? { ...x, remind: d.touched ? d.remind : '', entered: !!d.entered } : x)); };
$('remind-remove').addEventListener('click', () => {
  Object.assign(draft, { entered: '', touched: !!draft.mail });
  suggest(draft);
  storeRemind();
  formError('');
  renderForm();
});
const setYearly = (yearly) => {
  draft.yearly = yearly;
  suggest(draft);
  renderForm();
};
$('monthly').addEventListener('click', () => setYearly(false));
$('yearly').addEventListener('click', () => setYearly(true));
$('brand-toggle').addEventListener('click', () => { draft.useBrand = !draft.useBrand; renderForm(); });
$('image-pick').addEventListener('click', () => { if (draft.image) { draft.image = ''; renderForm(); } else $('image-file').click(); });
$('image-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) pickImage(f); e.target.value = ''; });
// Falls das Handy die App beim Wechsel in den Kalender beendet, ist die Eingabe danach noch da.
$('calendar').addEventListener('click', () => { Object.assign(draft, { entered: draft.remind, touched: true }); storeRemind(); renderForm(); try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch { /* Entwurf ist nur ein Komfort */ } });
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
syncMail();
const restoreDraft = () => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT));
    if (!d || typeof d.name !== 'string' || typeof d.price !== 'string' || !isHex(d.custom)) return false;
    if (typeof d.entered !== 'string') Object.assign(d, { entered: '', touched: false });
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

// Eine neue Version wird sofort übernommen, aber nie mitten in einer Eingabe.
// Chrome auf Android meldet der installierten App manchmal eine zu große Höhe, vor allem nach einem Neuladen.
// Dann läge der Knopf unten halb hinter der Navigationsleiste. Deshalb hier auf die sichtbare Höhe begrenzen.
const fitHeight = () => {
  const root = document.documentElement;
  root.style.removeProperty('--visible-height');
  const full = document.querySelector('.screen:not([hidden])').offsetHeight;
  let height = full;
  const view = window.visualViewport;
  // Ein deutlich kleinerer Ausschnitt ist die Tastatur, die soll das Layout nicht stauchen.
  if (view && view.scale === 1 && full - view.height < 120) height = Math.min(height, Math.floor(view.height));
  // Höher als der Bildschirm geht nicht: dann ist die Statusleiste doppelt gezählt.
  if (height > screen.height) height -= parseFloat(getComputedStyle(document.querySelector('.summary')).paddingTop) - 20;
  if (height < full) root.style.setProperty('--visible-height', height + 'px');
};
fitHeight();
window.addEventListener('resize', fitHeight);
window.addEventListener('pageshow', fitHeight);
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitHeight);
document.addEventListener('visibilitychange', () => { if (!document.hidden) fitHeight(); });

if ('serviceWorker' in navigator) {
  let known = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!known) { known = true; return; }
    outdated = true;
    reloadIfIdle();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
