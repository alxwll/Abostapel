'use strict';

const STORE = 'meine-abos-v1';
const DRAFT = 'meine-abos-entwurf';
const MAIL = 'abostapel-mail'; // Skript-Adresse und Mailadresse: nur auf diesem Gerät, nicht im Backup
const APP_URL = 'https://alxwll.github.io/Abostapel/';
const DAY = 86400000;
const COLORS = ['#5B3FD6', '#F26B1D', '#0B7A5B', '#F7A8C9', '#8A1C4A', '#A9B8D0', '#D92D20', '#FFC933', '#1F6FEB', '#12A5A5', '#6B4F3A', '#1F2937'];
const MAX_MEMBERS = 12;
const Handy = window.AbostapelApp || null; // Brücke zur Android-App „Abostapel APK“, im Browser leer

// Gängige Namen, die im Logo-Paket anders heißen oder dort fehlen: Name, Farbe, optional Logo.
// Das Paket ist Simple Icons, ergänzt um Marken aus den älteren Fassungen 9.21 und 11.15 (Amazon, Microsoft, Adobe usw.).
// Disney+ stammt aus „Custom Brand Icons“ (MIT, https://github.com/elax46/custom-brand-icons).
const EXTRA_BRANDS = [
  ['Amazon Prime', '#00A8E1', 'amazon'], ['Prime Video', '#00A8E1', 'amazon'], ['Amazon', '#FF9900', 'amazon'],
  ['Kindle', '#FF9900', 'amazon'], ['ADAC', '#FFCC00'], ['Telekom', '#E20074', 'deutschetelekom'], ['MagentaTV', '#E20074', 'deutschetelekom'], ['Adobe', '#FF0000', 'adobe'],
  ['Microsoft', '#0078D4', 'microsoft'], ['Microsoft 365', '#D83B01', 'microsoftoffice'], ['Microsoft Office', '#D83B01', 'microsoftoffice'], ['MS Office', '#D83B01', 'microsoftoffice'],
  ['MS 365', '#D83B01', 'microsoftoffice'], ['M365', '#D83B01', 'microsoftoffice'], ['Office', '#D83B01', 'microsoftoffice'], ['Office 365', '#D83B01', 'microsoftoffice'],
  ['Outlook', '#0078D4', 'microsoftoutlook'], ['OneDrive', '#0078D4', 'microsoftonedrive'], ['Xbox', '#107C10', 'xbox'], ['Game Pass', '#107C10', 'xbox'], ['Nintendo', '#E60012', 'nintendoswitch'],
  ['OpenAI', '#0D8267', 'openai'], ['ChatGPT', '#0D8267', 'openai'], ['Canva', '#00C4CC', 'canva'],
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
const german = (iso) => iso.split('-').reverse().join('.');
const longDate = (iso) => new Date(toDay(iso) * DAY).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: iso.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric', timeZone: 'UTC' });
const inDays = (iso) => { const n = toDay(iso) - toDay(today()); return n === 0 ? 'heute' : n === 1 ? 'morgen' : 'in ' + n + ' Tagen'; };
const when = (iso) => { const n = toDay(iso) - toDay(today()); return n >= 0 && n <= 31 ? inDays(iso) : 'am ' + longDate(iso); };
// n-te Abbuchung ab heute (0 = die nächste), aus dem einmal eingetragenen Datum weitergerechnet
const nextDue = (x, from = today(), skip = 0) => {
  if (!isDate(x.due)) return '';
  const step = x.yearly ? 12 : 1;
  const [y, m] = x.due.split('-').map(Number), [fy, fm] = from.split('-').map(Number);
  let k = Math.max(0, Math.floor(((fy - y) * 12 + fm - m) / step));
  while (addMonths(x.due, k * step) < from) k++;
  return addMonths(x.due, (k + skip) * step);
};

/* Geld: gespeichert in Cent */
const parseCents = (text) => {
  let t = String(text).replace(/[\s€]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '');
  t = t.replace(',', '.');
  return /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
};
const euro = (cents) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const plain = (cents) => (cents / 100).toFixed(2).replace('.', ',');
// Mein Anteil: von Hand eingetragen oder Vollpreis durch Personen
const myCents = (x) => x.members < 2 ? x.cents : x.own !== null ? x.own : x.cents / x.members;
const perMonth = (x) => myCents(x) / (x.yearly ? 12 : 1);
const isOver = (x) => isDate(x.end) && x.end < today() && (x.cancelled || x.renew === 0);
const inSum = (x) => x.counted && !isOver(x);

/* Vertrag: bis wann muss gekündigt werden? */
const beforeEnd = (end, n, unit) => !n ? end : unit === 'm' ? addMonths(end, -n) : fromDay(toDay(end) - n * (unit === 'w' ? 7 : 1));
const contractOf = (x) => {
  if (x.cancelled || !isDate(x.end)) return null;
  if (x.renew === 0) return { ends: x.end };
  let k = 0, end = x.end;
  while (beforeEnd(end, x.notice, x.unit) < today()) end = addMonths(x.end, ++k * x.renew);
  if (k && x.renew === 1) return { open: true }; // Mindestlaufzeit vorbei
  return { end, deadline: beforeEnd(end, x.notice, x.unit) };
};
const isDueSoon = (x) => { const c = contractOf(x); return !!c && !!c.deadline && toDay(c.deadline) - toDay(today()) <= x.lead; };

/* Erinnerung: ein einmaliges Datum für Kalender und Mail */
const defaultLead = (yearly) => yearly ? 14 : 2;
// Eine vergangene Erinnerung ist erledigt
const openRemind = (x) => x.remind >= today() ? x.remind : '';
const daysBefore = (day, n) => { const first = fromDay(toDay(day) - n); return first >= today() ? first : day >= today() ? today() : ''; };
const beforeDue = (x, n) => {
  const due = nextDue(x);
  if (!due) return '';
  const first = fromDay(toDay(due) - n);
  return first >= today() ? first : fromDay(toDay(nextDue(x, today(), 1)) - n);
};
// Vorschlag: vor der Kündigungsfrist, sonst vor dem Ende, sonst vor der nächsten Abbuchung
const suggestRemind = (x) => {
  const c = contractOf(x);
  if (c && c.deadline) return daysBefore(c.deadline, x.lead);
  if (x.cancelled || (c && c.ends)) return isDate(x.end) ? daysBefore(x.end, defaultLead(x.yearly)) : '';
  return beforeDue(x, defaultLead(x.yearly));
};
// Worum es an diesem Tag geht, für Kalender und Mail
const reasonOf = (x, day) => {
  const c = contractOf(x), question = 'Brauchst du das Abo noch?';
  if (c && c.deadline && day <= c.deadline) return { label: 'Kündigen möglich bis', day: c.deadline, question };
  if (x.cancelled && isDate(x.end)) return { label: 'Gekündigt, läuft aus am', day: x.end, question: '' };
  if (c && c.ends) return { label: 'Endet am', day: c.ends, question: '' };
  const due = x.cancelled ? '' : nextDue(x, day);
  return due ? { label: 'Nächste Abbuchung', day: due, question } : { label: 'Erinnerung vom', day, question: x.cancelled ? '' : question };
};
// Frühere Versionen speicherten Tage vor jeder Abbuchung und setzten 2 oder 14 von selbst.
// Nur ein davon abweichender Wert war sicher gewollt und wird zur einmaligen Erinnerung.
const oldRemind = (x) => !isDate(x.due) || !Number.isInteger(x.lead) || x.lead < 0 || x.lead > 366 || x.lead === defaultLead(x.yearly === true) ? ''
  : x.cancelled === true ? daysBefore(x.due, x.lead) : beforeDue(x, x.lead);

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
// „Spotify Family“ findet auch „Spotify“, „Microsoft/Office“ und „GoogleOne“ werden wie einzelne Wörter gelesen
const findBrand = (name) => {
  const spaced = (s) => s.replace(/[^\p{L}\p{N}+.]+/gu, ' ');
  for (const text of [name, spaced(name), spaced(name.replace(/(\p{Ll}{2})(\p{Lu})/gu, '$1 $2'))]) {
    const words = norm(text).split(' ');
    while (words.length && words[0]) {
      const hit = brands.get(words.join(' '));
      if (hit) return hit;
      words.pop();
    }
  }
  return null;
};
// Logos liegen gebündelt nach Anfangsbuchstaben: logos/n.json enthält Netflix, Notion usw.
const paths = new Map(), bundles = new Map();
const loadPath = async (slug) => {
  if (!/^[a-z0-9][a-z0-9_]*$/.test(slug)) return '';
  if (paths.has(slug)) return paths.get(slug);
  const key = slug[0];
  if (!bundles.has(key)) bundles.set(key, fetch('logos/' + key + '.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));
  try {
    const d = (await bundles.get(key))[slug] || '';
    if (d) paths.set(slug, d);
    return d;
  } catch { bundles.delete(key); return ''; }
};
const colorOf = (x) => !x.ownColor && x.brand ? x.brand.hex : x.custom;
const NS = 'http://www.w3.org/2000/svg';
const svgOf = (d, attrs = {}) => {
  const svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  Object.entries({ viewBox: '0 0 24 24', fill: 'currentColor', ...attrs }).forEach(([k, v]) => svg.setAttribute(k, v));
  p.setAttribute('d', d);
  svg.append(p);
  return svg;
};
const paintTile = (tile, x) => {
  const color = colorOf(x), ink = inkOn(color), letter = (Array.from(x.name.trim())[0] || '?').toUpperCase();
  tile.replaceChildren();
  tile.style.background = ink;
  tile.style.color = color;
  if (x.image) {
    const img = new Image();
    img.alt = '';
    img.onerror = () => { tile.style.background = ink; tile.textContent = letter; };
    img.src = x.image;
    tile.style.background = '#ffffff';
    tile.append(img);
  } else if (x.useBrand && x.brand && x.brand.path) tile.append(svgOf(x.brand.path));
  else tile.textContent = letter;
};

/* Speicher */
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isImage = (s) => typeof s === 'string' && (/^data:image\/(png|jpeg|webp);base64,/.test(s) || /^https:\/\/www\.google\.com\/s2\/favicons\?/.test(s));
const whole = (n, min, max, or) => Number.isInteger(n) && n >= min && n <= max ? n : or;
const cleanWeb = (s) => typeof s === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s) ? s.slice(0, 200) : '';
const cleanItem = (x) => {
  if (!x || typeof x !== 'object' || typeof x.name !== 'string' || !x.name.trim()) return null;
  if (!Number.isInteger(x.cents) || x.cents <= 0) return null;
  const b = x.brand, due = isDate(x.due) ? x.due : '', members = whole(x.members, 1, MAX_MEMBERS, 1);
  // Daten bis Version 11: Bei Gekündigtem war „due“ das Ende.
  const old = x.members === undefined && x.end === undefined;
  const remind = typeof x.remind === 'string' ? (isDate(x.remind) ? x.remind : '') : old ? oldRemind(x) : '';
  // Bis Version 11 hatte das Markenlogo Vorrang vor einem eigenen Bild
  const hiddenImage = old && x.useBrand !== false && b && b.slug;
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId(),
    name: x.name.trim().slice(0, 60),
    cents: x.cents,
    yearly: x.yearly === true,
    counted: x.counted !== false,
    members,
    own: members > 1 ? whole(x.own, 0, 1e9, null) : null,
    names: (Array.isArray(x.names) ? x.names : []).slice(0, members - 1).map((n) => String(n ?? '').trim().slice(0, 40)),
    due: old && x.cancelled ? '' : due,
    cancelled: x.cancelled === true,
    start: isDate(x.start) ? x.start : '',
    term: whole(x.term, 1, 120, 0),
    end: isDate(x.end) ? x.end : old && x.cancelled === true ? due : '',
    notice: whole(x.notice, 0, 999, 0),
    unit: ['d', 'w', 'm'].includes(x.unit) ? x.unit : 'm',
    renew: whole(x.renew, 0, 120, 1),
    lead: old ? 14 : whole(x.lead, 1, 366, 14),
    remind,
    mail: x.mail === true && !!remind,
    entered: x.entered === true && !!remind, // an den Kalender übergeben
    web: cleanWeb(x.web),
    custom: isHex(x.custom) ? x.custom : COLORS[0],
    ownColor: typeof x.ownColor === 'boolean' ? x.ownColor : x.useBrand === false,
    useBrand: x.useBrand !== false,
    brand: b && isHex(b.hex) ? { hex: b.hex, slug: String(b.slug || ''), path: typeof b.path === 'string' ? b.path : '' } : null,
    image: isImage(x.image) && !hiddenImage ? x.image : '',
    at: whole(x.at, 0, 1e14, 0) // zuletzt geändert, entscheidet beim Abgleich zwischen zwei Geräten
  };
};
const cleanList = (list) => {
  const seen = new Set();
  return list.map(cleanItem).filter(Boolean).map((x) => { if (seen.has(x.id)) x.id = newId(); seen.add(x.id); return x; });
};
const readStore = () => {
  try { const data = JSON.parse(localStorage.getItem(STORE)); return data && Array.isArray(data.items) ? cleanList(data.items) : []; } catch { return []; }
};
let items = readStore();
let yearView = false, draft = null, snapshot = '', outdated = false;
// fromCloud: Der Stand kommt aus Dropbox und muss nicht wieder hochgeladen werden.
const commit = (next, fromCloud = false) => {
  if (!fromCloud) {
    const before = new Map(items.map((x) => [x.id, x]));
    next = next.map((x) => before.has(x.id) && Merge.same(x, before.get(x.id)) ? x : { ...x, at: Date.now() });
  }
  try { localStorage.setItem(STORE, JSON.stringify({ version: 2, items: next })); } catch { return false; }
  items = next;
  if (!fromCloud) Cloud.changed();
  syncMail();
  syncPush();
  return true;
};
const reloadIfIdle = () => { if (outdated && !draft && !document.querySelector('dialog[open]')) location.reload(); };

/* Übersicht */
const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text) el.textContent = text; return el; };
const count = (n) => n === 1 ? '1 Abo' : n + ' Abos';
let messageTimer = 0;
const message = (text, stay = false) => {
  clearTimeout(messageTimer);
  $('home-message').textContent = text;
  $('home-message').hidden = !text;
  if (text && !stay) messageTimer = setTimeout(() => { $('home-message').hidden = true; }, 8000);
};
const PEOPLE = 'M9 11.500a3.750 3.750 0 1 0 0-7.500 3.750 3.750 0 0 0 0 7.500zM1.500 20c0-3.900 3.200-6.500 7.500-6.500s7.500 2.600 7.500 6.500zM16.500 11.500a3.200 3.200 0 1 0-1.300-6.100 5.600 5.600 0 0 1-.3 5.700c.5.300 1 .4 1.600.4zM18.300 20h4.200c0-3.500-2.500-5.700-5.900-5.900 1.200 1.500 1.700 3.400 1.700 5.900z';
const BELL = 'M12 2a1.500 1.500 0 0 0-1.500 1.500v.7A6.500 6.500 0 0 0 5.500 10.500V15l-2 2.500V19h17v-1.500l-2-2.500v-4.500a6.500 6.500 0 0 0-5-6.300v-.7A1.500 1.500 0 0 0 12 2zM9.500 20.500a2.500 2.500 0 0 0 5 0z';
const ENVELOPE = 'M3 4h18a1.500 1.500 0 0 1 1.500 1.500v.6L12 13 1.500 6.100v-.6A1.500 1.500 0 0 1 3 4zM1.500 8.500 12 15.400l10.500-6.900v10A1.500 1.500 0 0 1 21 20H3a1.500 1.500 0 0 1-1.500-1.500z';
const mark = (label, shape) => svgOf(shape, { class: 'mark', role: 'img', 'aria-label': label });
const rowText = (x) => {
  const parts = [x.yearly ? 'Jährlich' : 'Monatlich'], c = contractOf(x), due = nextDue(x);
  if (isOver(x)) return ['Ausgelaufen am ' + german(x.end)];
  if (x.cancelled) return [x.end ? 'Gekündigt, läuft ' + when(x.end) + ' aus' : 'Gekündigt'];
  if (c && c.ends) parts.push('endet ' + when(c.ends));
  else if (due) parts.push(when(due));
  return parts;
};
const renderHome = () => {
  const factor = yearView ? 12 : 1, active = items.filter(inSum);
  const sum = active.reduce((t, x) => t + perMonth(x), 0);
  $('show-month').setAttribute('aria-pressed', String(!yearView));
  $('show-year').setAttribute('aria-pressed', String(yearView));
  $('total').textContent = euro(sum * factor);
  $('facts').textContent = !items.length ? 'Alle Abos auf einen Blick' : count(active.length) + '\n' + (yearView ? euro(sum) + ' im Monat' : euro(sum * 12) + ' im Jahr');
  const next = items.filter((x) => !x.cancelled && !isOver(x) && nextDue(x)).map((x) => ({ name: x.name, due: nextDue(x) })).sort((a, b) => a.due < b.due ? -1 : 1)[0];
  $('next').textContent = next ? 'Als Nächstes: ' + next.name + ' ' + when(next.due) : '';
  $('next').hidden = !next;
  $('empty').hidden = items.length > 0;
  const makeRow = (x) => {
    const color = colorOf(x), row = make('button', 'row'), tile = make('span', 'tile'), text = make('span', 'row-text');
    row.type = 'button';
    // Je teurer, desto höher die Zeile
    row.style.minHeight = Math.round(inSum(x) && sum ? 64 + 166 * perMonth(x) / sum : 60) + 'px';
    row.style.background = color;
    row.style.color = inkOn(color);
    tile.setAttribute('aria-hidden', 'true');
    paintTile(tile, x);
    const info = make('span', 'row-info', rowText(x).join(', '));
    const marks = make('span', 'marks');
    if (mailSetup && x.mail && openRemind(x)) marks.append(mark('Mail am ' + german(x.remind), ENVELOPE));
    if ((x.entered || Handy) && openRemind(x)) marks.append(mark('Erinnerung am ' + german(x.remind), BELL));
    if (marks.childNodes.length) info.append(' ', marks);
    text.append(make('span', 'row-name', x.name), info);
    if (x.members > 1) {
      const known = x.names.filter(Boolean), share = make('span', 'row-info share');
      share.append(svgOf(PEOPLE, { class: 'mark', 'aria-hidden': 'true' }), make('span', '', (known.length ? 'mit ' + known.join(', ') : x.members + ' Personen') + ', voll ' + euro(x.cents / (x.yearly ? 12 : 1) * factor)));
      text.append(share);
    }
    row.append(tile, text, make('span', 'row-amount', euro(perMonth(x) * factor)));
    row.addEventListener('click', () => openForm(x));
    return row;
  };
  const sorted = [...items].sort((a, b) => perMonth(b) - perMonth(a) || a.name.localeCompare(b.name, 'de')), rest = sorted.filter((x) => !inSum(x));
  $('stack').replaceChildren(...sorted.filter(inSum).map(makeRow), ...(rest.length ? [make('h2', 'stack-head', 'Nicht in der Summe')] : []), ...rest.map(makeRow));
  $('alerts').replaceChildren(...items.filter(isDueSoon).map((x) => ({ x, day: contractOf(x).deadline })).sort((a, b) => a.day < b.day ? -1 : 1).map(({ x, day }) => {
    const b = make('button', 'alert');
    b.type = 'button';
    b.append(make('strong', '', x.name + ' kündigen?'), make('span', '', 'Möglich bis ' + longDate(day) + ', ' + inDays(day)));
    b.addEventListener('click', () => { openForm(x); $('contract').open = true; });
    return b;
  }));
};

/* Formular */
const blankDraft = () => ({
  id: '', name: '', price: '', yearly: false, counted: true, members: 1, own: '', names: [], due: '', cancelled: false, start: '', term: 0, end: '', notice: '', unit: 'm', renew: 1, lead: 14, remind: '', touched: false, entered: '', mail: false,
  web: '', custom: COLORS[items.length % COLORS.length], ownColor: false, useBrand: true, brand: null, image: ''
});
const draftFrom = (x) => ({ ...x, names: [...x.names], price: plain(x.cents), own: x.own === null ? '' : plain(x.own), notice: x.notice ? String(x.notice) : '', due: nextDue(x), shownDue: nextDue(x),
  remind: openRemind(x), touched: !!openRemind(x), mail: x.mail && !!openRemind(x), entered: x.entered ? openRemind(x) : '' });
// Entwurf so umrechnen, dass alle Rechenwege der Übersicht auch im Formular gelten
const asItem = (d) => ({ ...d, cents: parseCents(d.price) || 0, own: d.own.trim() === '' || isNaN(parseCents(d.own)) ? null : parseCents(d.own), notice: /^\d+$/.test(d.notice.trim()) ? Number(d.notice) : 0 });
const formError = (text) => { $('form-error').textContent = text; $('form-error').hidden = !text; };
const setValue = (el, value) => { if (el.value !== String(value)) el.value = value; };
const setSelect = (el, value) => {
  // Aus Excel können auch andere Werte kommen, z. B. 9 Monate
  if (![...el.options].some((o) => o.value === String(value))) el.add(new Option(value + ' Monate', value));
  el.value = String(value);
};
const themeColor = (color) => { document.querySelector('meta[name="theme-color"]').content = color; if (Handy) Handy.color(color); };

const calendarEvent = (d) => {
  const x = asItem(d), name = x.name.trim();
  if (!name || !x.cents || !isDate(d.remind) || d.remind < today()) return null;
  const r = reasonOf(x, d.remind), cost = euro(myCents(x)) + (x.yearly ? ' pro Jahr' : ' pro Monat');
  const deadline = r.label.startsWith('Kündigen');
  return {
    day: d.remind,
    title: deadline ? name + ' kündigen? Möglich bis ' + german(r.day) : 'Abo ' + name + ': ' + cost,
    text: (deadline ? 'Das Abo kostet ' + cost + '.' : r.label + ': ' + german(r.day) + '.') + (r.question ? ' ' + r.question : '')
  };
};
const calendarLink = (e) => {
  const compact = (iso) => iso.replace(/-/g, '');
  return 'https://calendar.google.com/calendar/render?' + Object.entries({ action: 'TEMPLATE', text: e.title, dates: compact(e.day) + '/' + compact(fromDay(toDay(e.day) + 1)), details: e.text }).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
};
const calendarFile = (e) => {
  const esc = (s) => s.replace(/([\\;,])/g, '\\$1');
  const compact = (iso) => iso.replace(/-/g, '');
  return new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Abostapel//DE', 'BEGIN:VEVENT', 'UID:' + newId() + '@abostapel', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
    'DTSTART;VALUE=DATE:' + compact(e.day), 'DTEND;VALUE=DATE:' + compact(fromDay(toDay(e.day) + 1)), 'SUMMARY:' + esc(e.title), 'DESCRIPTION:' + esc(e.text),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(e.title), 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')], { type: 'text/calendar' });
};

const renderNames = () => {
  const wanted = draft.members - 1, box = $('names');
  while (box.children.length > wanted) box.lastChild.remove();
  while (box.children.length < wanted) {
    const i = box.children.length, label = make('label', 'field', 'Name ' + (i + 1) + ' (freiwillig) '), input = make('input');
    input.maxLength = 40;
    input.autocomplete = 'off';
    input.addEventListener('input', () => { draft.names[i] = input.value; renderForm(); });
    label.append(input);
    box.append(label);
  }
  [...box.children].forEach((label, i) => setValue(label.querySelector('input'), draft.names[i] || ''));
};
// Das Datum ist nur ein Vorschlag, bis man es ändert oder in den Kalender einträgt.
const suggest = (d) => { if (!d.touched) d.remind = suggestRemind(asItem(d)); };
const renderForm = () => {
  suggest(draft);
  const d = draft, x = asItem(d), color = colorOf(d), shared = d.members > 1, unit = d.yearly ? ' im Jahr' : ' im Monat';
  $('form-head').style.background = color;
  $('form-head').style.color = inkOn(color);
  themeColor(color);
  $('remove').hidden = !d.id;
  setValue($('name'), d.name);
  setValue($('price'), d.price);
  $('price-label').textContent = shared ? 'Vollpreis in Euro' : 'Preis in Euro';
  paintTile($('form-tile'), d);
  $('color-chip').style.background = color;
  $('monthly').setAttribute('aria-pressed', String(!d.yearly));
  $('yearly').setAttribute('aria-pressed', String(d.yearly));
  const mine = perMonth(x);
  $('cost').textContent = !x.cents ? '' : (shared ? 'Dein Anteil: ' + euro(myCents(x)) + unit + ', ' : 'Das sind ') + (d.yearly ? euro(mine) + ' im Monat' : euro(mine * 12) + ' im Jahr');

  $('members').textContent = d.members;
  $('members-less').disabled = d.members <= 1;
  $('members-more').disabled = d.members >= MAX_MEMBERS;
  $('share-more').hidden = !shared;
  $('share-info').textContent = !shared ? 'niemandem' : (d.members - 1 === 1 ? '1 Person' : d.members - 1 + ' Personen') + (x.cents ? ', ' + euro(myCents(x)) : '');
  setValue($('own'), d.own);
  $('own').placeholder = x.cents && shared ? plain(x.cents / d.members) : '';
  renderNames();

  $('cancelled').checked = d.cancelled;
  setValue($('start'), d.start);
  setSelect($('term'), d.term || '');
  setValue($('end'), d.end);
  $('term-row').hidden = $('notice-rows').hidden = d.cancelled;
  $('end-label').textContent = d.cancelled ? 'Läuft aus am' : 'Vertragsende';
  $('end-hint').textContent = d.cancelled ? (d.end ? 'Bis dahin zählt das Abo noch mit, danach fällt es von selbst aus der Summe.' : 'Mit Datum fällt das Abo danach von selbst aus der Summe, ohne zählt es weiter mit.') : 'Wird aus Beginn und Laufzeit berechnet, du kannst es auch direkt eintragen.';
  setValue($('notice'), d.notice);
  setSelect($('notice-unit'), d.unit);
  setSelect($('renew'), d.renew);
  setSelect($('lead'), d.lead);
  const c = contractOf(x), event = calendarEvent(d);
  $('deadline').hidden = !c || !c.deadline;
  $('deadline-text').textContent = c && c.deadline ? 'Kündigen bis ' + longDate(c.deadline) + ' (' + inDays(c.deadline) + ')' : '';
  setValue($('remind'), d.remind);
  $('remember-info').textContent = d.touched && isDate(d.remind) ? 'am ' + german(d.remind) : '';
  $('calendar').hidden = $('ics').hidden = !event;
  $('calendar-hint').hidden = !event || !!d.entered;
  $('calendar-missing').hidden = !!event;
  $('calendar-edit').hidden = !d.entered;
  $('remind-remove').hidden = !d.entered && !(Handy && d.id && d.touched && d.remind);
  $('push-hint').hidden = !Handy || !event;
  $('push-hint').textContent = !event ? '' : 'Push-Benachrichtigung am ' + german(d.remind) + ' gegen ' + PUSH_HOUR + ' Uhr' + (d.touched ? ', sobald das Abo gespeichert ist.' : ', wenn du dieses Datum übernimmst.');
  $('push-take').hidden = !Handy || !event || d.touched;
  $('calendar-edit').textContent = !d.entered ? '' : d.entered === d.remind
    ? 'Erinnerung am ' + german(d.entered) + ' an den Kalender übergeben. Änderst oder entfernst du sie hier, pass auch den Termin im Kalender an.'
    : 'Im Kalender steht noch der ' + german(d.entered) + '. Trage das neue Datum ein und lösche dort den alten Termin.';
  $('mail-row').hidden = !mailSetup;
  $('by-mail').checked = d.mail;
  $('mail-hint').hidden = !d.mail;
  $('mail-hint').textContent = mailSetup && isDate(d.remind) ? 'Mail am ' + german(d.remind) + ' an ' + mailSetup.to + ', sobald du das Abo speicherst.' : 'Wähle noch ein Datum bei „Erinnern am“.';
  if (event) $('calendar').href = calendarLink(event); else $('calendar').removeAttribute('href');
  $('contract-info').textContent = d.cancelled ? (d.end ? 'bis ' + german(d.end) : 'gekündigt') : !c ? '' : c.open ? 'monatlich kündbar' : c.ends ? 'endet ' + german(c.ends) : 'Frist ' + german(c.deadline);

  $('counted').checked = d.counted;
  setValue($('due'), d.due);
  setValue($('web'), d.web);
  const web = parseWeb(d.web);
  $('web-link').hidden = !web;
  if (web) $('web-link').href = 'https://' + web; else $('web-link').removeAttribute('href');
  $('more-info').textContent = !d.counted ? 'zählt nicht mit' : isDate(d.due) ? 'Abbuchung ' + german(d.due) : '';
};
// Adresse ohne https:// und www., oder leer, wenn es keine ist
const parseWeb = (text) => {
  const t = String(text).trim().replace(/^[a-z]+:\/\//i, '');
  if (!t || /\s/.test(t)) return '';
  try {
    const u = new URL('https://' + t);
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(u.hostname) ? u.hostname + (u.pathname === '/' ? '' : u.pathname) : '';
  } catch { return ''; }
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
// Nur was man selbst eingibt, gilt als Änderung, nicht die automatisch gefundene Marke
const stateOf = (d) => JSON.stringify({ ...d, brand: null, remind: d.touched ? d.remind : '', names: d.names.filter(Boolean) });
const showForm = (d) => {
  draft = d;
  snapshot = stateOf(d);
  message('');
  formError('');
  $('home').hidden = true;
  $('form').hidden = false;
  ['share', 'contract', 'remember', 'more'].forEach((id) => { $(id).open = false; });
  renderForm();
  $('form').scrollTop = 0;
  matchBrand();
};
const openForm = (item) => {
  history.pushState({ form: true }, '');
  showForm(item ? draftFrom(item) : blankDraft());
  if (!item) $('name').focus();
};
const homeColor = () => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
const showHome = () => {
  draft = null;
  localStorage.removeItem(DRAFT);
  $('form').hidden = true;
  $('home').hidden = false;
  themeColor(homeColor());
  renderHome();
  Cloud.idle();
  reloadIfIdle();
};
const closeForm = () => { draft = null; if (history.state && history.state.form) history.back(); else showHome(); };
const discard = () => ask('Änderungen verwerfen?', 'Deine Eingaben sind noch nicht gespeichert.', 'Verwerfen', closeForm, { no: 'Weiter bearbeiten' });
$('back').addEventListener('click', () => { if (stateOf(draft) !== snapshot) discard(); else closeForm(); });
window.addEventListener('popstate', () => {
  if ($('form').hidden) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  if (draft && stateOf(draft) !== snapshot) { history.pushState({ form: true }, ''); discard(); } else showHome();
});

const saveForm = () => {
  const d = draft, cents = parseCents(d.price);
  const fail = (text, field, card) => { if (card) $(card).open = true; formError(text); $(field).focus(); $(field).scrollIntoView({ block: 'center' }); };
  if (!d.name.trim()) return fail('Gib einen Namen ein.', 'name');
  if (!cents) return fail('Gib einen Preis ein, z. B. 9,99.', 'price');
  if (d.members > 1 && d.own.trim() && isNaN(parseCents(d.own))) return fail('Gib deinen Anteil als Betrag ein, z. B. 4,50.', 'own', 'share');
  if (d.members > 1 && d.own.trim() && parseCents(d.own) > cents) return fail('Dein Anteil ist höher als der Vollpreis.', 'own', 'share');
  if (d.notice.trim() && !/^\d+$/.test(d.notice.trim())) return fail('Gib die Kündigungsfrist als ganze Zahl ein.', 'notice', 'contract');
  if (d.web.trim() && !parseWeb(d.web)) return fail('Diese Website-Adresse stimmt nicht. Beispiel: netflix.com', 'web', 'more');
  if (d.touched && d.remind && d.remind < today()) return fail('Dieses Erinnerungsdatum ist schon vorbei. Wähle ein späteres oder leere das Feld.', 'remind', 'remember');
  if (mailSetup && d.mail && !isDate(d.remind)) return fail('Für die Mail fehlt das Datum bei „Erinnern am“.', 'remind', 'remember');
  const old = items.find((x) => x.id === d.id);
  // Nur bei geändertem Datum neu speichern, sonst würde aus dem 31. mit der Zeit der 28.
  const due = old && d.due === d.shownDue ? old.due : d.due;
  const item = cleanItem({ ...asItem(d), id: d.id || newId(), due, web: parseWeb(d.web), remind: d.touched ? d.remind : '', entered: !!d.entered && d.entered === d.remind });
  if (!commit(old ? items.map((x) => x.id === item.id ? item : x) : [...items, item])) return formError('Der Speicher ist voll. Entferne ein eigenes Logo und versuche es noch einmal.');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  closeForm();
};

/* Rückfrage */
let onYes = null, onOther = null;
const ask = (title, text, yes, action, { other = '', otherAction = null, no = 'Abbrechen' } = {}) => {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-other').textContent = other;
  $('confirm-other').hidden = !other;
  $('confirm-no').textContent = no;
  onYes = action;
  onOther = otherAction;
  if (!$('confirm').open) $('confirm').showModal();
};
$('confirm-no').addEventListener('click', () => $('confirm').close());
$('confirm-yes').addEventListener('click', () => { const action = onYes; $('confirm').close(); if (action) action(); });
$('confirm-other').addEventListener('click', () => { const action = onOther; $('confirm').close(); if (action) action(); });

/* Dateien: am Handy über „Teilen“, sonst als Download */
const offerFile = async (blob, name, done) => {
  if (Handy) return Handy.save(name, blob.type, await toBase64(blob));
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  message(done + ' als ' + name + ' gespeichert.');
};
