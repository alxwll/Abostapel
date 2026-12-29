'use strict';

/* ---------- Excel ---------- */
const SAMPLE = 'Muster: Netflix';
const COLUMNS = [['Name', 28, 9], ['Preis in Euro', 15, 2], ['Abrechnung', 13, 0], ['Personen', 11, 8], ['Mein Anteil', 13, 2], ['Geteilt mit', 26, 9], ['Nächste Abbuchung', 20, 3], ['Vertragsende', 15, 3], ['Kündigungsfrist', 16, 9], ['Verlängerung', 15, 9], ['Gekündigt', 12, 0], ['Mitrechnen', 12, 0], ['Erinnern am', 15, 3], ['Per Mail', 11, 0], ['Website', 24, 9]];
const EXCEL_STYLES = '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts>'
  + '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF8A4B00"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF4D5A75"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>'
  + '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14213D"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE8B8"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">'
  // Stil: 0 normal, 1 Kopf, 2 Preis, 3 Datum, 4–6 Muster (Text, Preis, Datum), 7 Hinweis, 8 ganze Zahl, 9 Text, 10 Link
  + [[0, 0, 0], [0, 1, 2], [164, 0, 0], [14, 0, 0], [0, 2, 3], [164, 2, 3], [14, 2, 3], [0, 3, 0], [1, 0, 0], [49, 0, 0], [0, 4, 0]].map(([fmt, font, fill]) => `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`).join('')
  + '</cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles>';
const EXCEL_ZERO = toDay('1899-12-30'); // Excel zählt Tage ab hier
const HINTS = [
  'Zur App: ' + APP_URL,
  'Ein Abo pro Zeile. Die Überschriften bitte nicht ändern.',
  'Pflicht sind nur Name, Preis und Abrechnung (monatlich oder jährlich). Alles andere darf leer bleiben.',
  'Personen: Zahl der Mitglieder, dich mitgezählt. Der Preis ist immer der Vollpreis.',
  'Mein Anteil: nur ausfüllen, wenn nicht alle gleich viel zahlen.',
  'Geteilt mit: Namen, durch Komma getrennt.',
  'Kündigungsfrist: z. B. 1 Monat, 2 Wochen oder 14 Tage.',
  'Verlängerung: monatlich, 3, 6, 12 oder 24 Monate, oder endet.',
  'Gekündigt: Bei ja ist das Vertragsende der Tag, an dem das Abo ausläuft.',
  'Mitrechnen: nein nimmt den Eintrag aus der Gesamtsumme.',
  'Erinnern am: ein Datum ab heute. Öffne das Abo danach in der App und trage den Termin in deinen Kalender ein.',
  'Per Mail: ja schickt an diesem Tag eine Mail, wenn du das in der App eingerichtet hast.',
  'Logo und Farbe findet die App bei bekannten Marken über den Namen.'
];
const UNITS = { d: ['Tag', 'Tage'], w: ['Woche', 'Wochen'], m: ['Monat', 'Monate'] };
const excelRow = (x, sample) => {
  const text = sample ? 4 : 9, price = sample ? 5 : 2, date = sample ? 6 : 3, normal = sample ? 4 : 0, day = (iso) => iso ? [toDay(iso) - EXCEL_ZERO, date] : null;
  return [[x.name, text], [x.cents / 100, price], [x.yearly ? 'jährlich' : 'monatlich', normal], [x.members, sample ? 4 : 8], x.own === null ? null : [x.own / 100, price], [x.names.filter(Boolean).join(', '), text],
    day(nextDue(x)), day(x.end), [x.notice ? x.notice + ' ' + UNITS[x.unit][x.notice === 1 ? 0 : 1] : '', text], [x.end ? (x.renew === 0 ? 'endet' : x.renew === 1 ? 'monatlich' : x.renew + ' Monate') : '', text],
    [x.cancelled ? 'ja' : 'nein', normal], [x.counted ? 'ja' : 'nein', normal], day(openRemind(x)), [x.mail && openRemind(x) ? 'ja' : 'nein', normal], [x.web, text]];
};
const makeExcel = (rows, hints) => {
  const lines = [COLUMNS.map(([title]) => [title, 1]), ...rows], size = COLUMNS.length;
  hints.forEach((text, i) => { const line = lines[i] = lines[i] || []; for (let x = line.length; x <= size; x++) line[x] = null; line[size + 1] = [text, i ? 7 : 10]; });
  return Xlsx.write({ name: 'Abos', columns: [...COLUMNS.map(([, width, style]) => [width, style]), [4, 0], [90, 7]], rows: lines, styles: EXCEL_STYLES,
    lists: [['C2:C1000', ['monatlich', 'jährlich']], ['J2:J1000', ['monatlich', '3 Monate', '6 Monate', '12 Monate', '24 Monate', 'endet']], ['K2:L1000', ['ja', 'nein']], ['N2:N1000', ['ja', 'nein']]], link: [String.fromCharCode(66 + size) + '1', APP_URL] });
};
const saveExcel = () => offerFile(makeExcel(items.map((x) => excelRow(x)), HINTS), 'abostapel-' + today() + '.xlsx', 'Excel-Datei');
const saveTemplate = () => offerFile(makeExcel([excelRow(cleanItem({ name: SAMPLE, cents: 1999, members: 4, names: ['Anna', 'Ben', 'Cem'], web: 'netflix.com' }), true)],
  [...HINTS, 'Die farbige Musterzeile kannst du stehen lassen, die App überspringt sie.']), 'abostapel-vorlage.xlsx', 'Vorlage');

const excelDate = (v, date1904) => {
  if (typeof v === 'number') return v >= 1 && v < 2900000 ? fromDay(Math.floor(v) + EXCEL_ZERO + (date1904 ? 1462 : 0)) : '';
  const text = String(v).trim(), m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(text);
  const iso = m ? (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : text.slice(0, 10);
  return isDate(iso) ? iso : '';
};
// true, false oder null, wenn etwas anderes als ja/nein dasteht
const yesNo = (v, empty) => { const t = norm(String(v)); return t === '' ? empty : /^(ja?|x|1|wahr|true)$/.test(t) ? true : /^(n|nein|0|falsch|false)$/.test(t) ? false : null; };
const excelCents = (v) => typeof v === 'number' ? Math.round(v * 100) : parseCents(v);
const parseExcel = ({ sheets, date1904 }) => {
  const wanted = { name: /^name/, price: /^(preis|vollpreis)/, cycle: /^abrechnung/, members: /^personen/, own: /^mein anteil/, names: /^geteilt mit/, due: /^nachste abbuchung/, end: /^vertragsende/, notice: /^kundigungsfrist/, renew: /^verlangerung/, cancelled: /^gekundigt/, counted: /^mitrechnen/, remind: /^erinnern am/, mail: /^per mail/, days: /^erinnerung/, web: /^website/ };
  for (const rows of sheets) {
    for (const head of rows.slice(0, 20)) {
      const titles = Array.from(head.cells, (c) => norm(String(c ?? ''))), at = {};
      for (const [key, test] of Object.entries(wanted)) at[key] = titles.findIndex((t) => test.test(t));
      if ([at.name, at.price, at.cycle].includes(-1)) continue;
      const found = [], problems = [], broken = new Set();
      for (const { number, cells } of rows.slice(rows.indexOf(head) + 1)) {
        const get = (key) => { const v = at[key] < 0 ? '' : cells[at[key]]; return typeof v === 'string' ? v.trim() : v ?? ''; };
        const name = String(get('name')).slice(0, 60), price = get('price'), cycle = norm(String(get('cycle')));
        if (norm(name) === norm(SAMPLE) || (!name && price === '')) continue;
        const wrong = [], row = { name, cents: excelCents(price), yearly: /^(jahr|jaehr)/.test(cycle) };
        const take = (key, valid, value, text) => { if (at[key] < 0) return; if (valid) row[key] = value; else wrong.push(text); };
        const date = (key, text) => { const v = get(key), iso = v === '' ? '' : excelDate(v, date1904); take(key, v === '' || iso, iso, text + ' ist kein gültiges Datum'); };
        if (!name) wrong.push('Name fehlt');
        if (!(row.cents > 0)) wrong.push('Preis fehlt oder ist ungültig');
        if (!row.yearly && !/^monat/.test(cycle)) wrong.push('Abrechnung muss monatlich oder jährlich sein');
        const members = get('members') === '' ? 1 : Number(get('members'));
        take('members', whole(members, 1, MAX_MEMBERS, 0), members, 'Personen muss eine Zahl von 1 bis ' + MAX_MEMBERS + ' sein');
        const own = get('own') === '' ? null : excelCents(get('own'));
        take('own', own === null || (own >= 0 && own <= row.cents), own, 'Mein Anteil ist ungültig');
        take('names', true, String(get('names')).split(',').map((n) => n.trim()).filter(Boolean));
        date('due', 'Nächste Abbuchung');
        date('end', 'Vertragsende');
        const n = /^(\d{1,3})\s*(tag|woche|monat)?/.exec(norm(String(get('notice'))));
        take('notice', get('notice') === '' || n, n ? Number(n[1]) : 0, 'Kündigungsfrist bitte wie „1 Monat“ eintragen');
        if (at.notice >= 0) row.unit = n && n[2] ? { t: 'd', w: 'w', m: 'm' }[n[2][0]] : 'm';
        const r = norm(String(get('renew'))), months = parseInt(r, 10);
        take('renew', !r || /^(monat|end)/.test(r) || (months >= 0 && months <= 120), /^end/.test(r) ? 0 : months >= 0 ? months : 1, 'Verlängerung ist ungültig');
        ['cancelled', 'counted'].forEach((key) => { const v = yesNo(get(key), key === 'counted'); take(key, v !== null, v, titles[at[key]] + ' muss ja oder nein sein'); });
        take('web', get('web') === '' || parseWeb(get('web')), parseWeb(get('web')), 'Website ist ungültig');
        date('remind', 'Erinnern am');
        if (row.remind) row.remind = openRemind(row);
        const mail = yesNo(get('mail'), false);
        take('mail', mail !== null && (!mail || get('remind') !== ''), mail, mail ? 'Für „Per Mail“ fehlt das Datum bei „Erinnern am“' : 'Per Mail muss ja oder nein sein');
        // Die erste Vorlage hatte statt „Erinnern am“ die Spalte „Erinnerung (Tage vorher)“
        if (at.remind < 0 && at.days >= 0) {
          const days = Number(get('days'));
          if (!whole(days, 0, 366, 0) && days !== 0) wrong.push('Erinnerung muss eine Zahl von 0 bis 366 sein');
          else row.remind = get('days') === '' || !row.due ? '' : row.cancelled ? daysBefore(row.due, days) : openRemind({ remind: beforeDue(row, days) });
        }
        // Vorlage bis Version 11: Bei Gekündigtem stand das Ende unter „Nächste Abbuchung“
        if (at.end < 0 && row.cancelled) { row.end = row.due || ''; row.due = ''; }
        if (wrong.length) { problems.push('Zeile ' + number + ': ' + wrong[0]); broken.add(norm(name)); } else found.push(row);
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
      added.push(cleanItem({ members: 1, ...row, custom: COLORS[(items.length + added.length) % COLORS.length], brand: brand && { ...brand, path: paths.get(brand.slug) || '' } }));
      continue;
    }
    pool.splice(pool.indexOf(old), 1);
    // Unverändertes Datum: Anfang der Serie behalten, sonst würde aus dem 31. mit der Zeit der 28.
    const kept = row.due === undefined || (old.yearly === row.yearly && row.due && row.due <= nextDue(old) && nextDue(old, row.due) === row.due);
    const entered = old.entered && (row.remind === undefined || row.remind === old.remind);
    updated.set(old.id, cleanItem({ ...old, ...row, entered, due: kept ? old.due : row.due }));
  }
  const missing = new Set(pool.filter((x) => !broken.has(norm(x.name))).map((x) => x.id));
  const next = items.filter((x) => !replace || !missing.has(x.id)).map((x) => updated.get(x.id) || x).concat(added);
  return { next, updated: updated.size, added: added.length, missing: missing.size };
};
const loadExcel = async (file) => {
  if (typeof DecompressionStream === 'undefined') return message('Dieser Browser ist zu alt für Excel-Dateien. Aktualisiere ihn und versuche es noch einmal.');
  let result;
  try { result = parseExcel(await Xlsx.read(file)); } catch { return message('Diese Datei lässt sich nicht lesen. Speichere sie in Excel als „Excel-Arbeitsmappe (.xlsx)“.'); }
  if (!result) return message('In dieser Datei fehlen die Spalten der Vorlage. Lade die leere Vorlage herunter und fülle sie aus.');
  const { found, problems } = result;
  const skipped = problems.length ? (problems.length === 1 ? '1 Zeile wird' : problems.length + ' Zeilen werden') + ' ausgelassen:\n' + problems.slice(0, 5).join('\n') + (problems.length > 5 ? '\nund ' + (problems.length - 5) + ' weitere' : '') : '';
  if (!found.length) return message(problems.length ? 'Kein Abo geladen. ' + problems[0] + '.' : 'In dieser Datei stehen noch keine Abos.');
  await brandsReady;
  await Promise.all(found.map((x) => { const b = findBrand(x.name); return b && b.slug ? loadPath(b.slug) : ''; }));
  const apply = (replace) => () => {
    const r = mergeExcel(result, replace);
    if (!commit(r.next)) return message('Der Speicher ist voll. Die Excel-Datei wurde nicht geladen.');
    renderHome();
    const open = items.filter((x) => openRemind(x) && !x.entered && !(mailSetup && x.mail) && found.some((f) => norm(f.name) === norm(x.name))).map((x) => x.name);
    const mails = !mailSetup && found.some((x) => x.mail && x.remind);
    message([r.added && count(r.added) + ' hinzugefügt', r.updated && count(r.updated) + ' aktualisiert', replace && r.missing && count(r.missing) + ' entfernt'].filter(Boolean).join(', ') + '.'
      + (mails ? ' Für Mails richte in den Einstellungen die Mail-Erinnerung ein.' : '')
      + (open.length ? ' Erinnerung noch in den Kalender eintragen: ' + open.slice(0, 5).join(', ') + (open.length > 5 ? ' und ' + (open.length - 5) + ' weitere' : '') + '.' : ''), mails || open.length > 0);
  };
  if (!items.length && !skipped) return apply(false)();
  const { missing } = mergeExcel(result, false), title = count(found.length) + ' laden?';
  if (!missing) return ask(title, [items.length && 'Gleichnamige Abos werden aktualisiert, neue kommen dazu.', skipped].filter(Boolean).join('\n\n'), 'Laden', apply(false));
  ask(title, ['Von deinen Abos ' + (missing === 1 ? 'steht 1' : 'stehen ' + missing) + ' nicht in der Datei.', skipped].filter(Boolean).join('\n\n'), 'Laden und Rest behalten', apply(false), { other: 'Laden und Rest löschen', otherAction: apply(true) });
};

/* ---------- Backup ---------- */
const backupData = () => ({ app: 'abostapel', version: 2, saved: new Date().toISOString(), items });
const saveBackup = () => offerFile(new Blob([JSON.stringify(backupData(), null, 2)], { type: 'application/json' }), 'abostapel-' + today() + '.json', 'Backup');
const loadBackup = async (file) => {
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { raw = null; }
  if (!raw || !['abostapel', 'meine-abos'].includes(raw.app) || !Array.isArray(raw.items)) return message('Das ist kein Backup dieser App. Wähle eine Datei, die mit „abostapel“ beginnt.');
  const next = cleanList(raw.items);
  if (!next.length) return message('In diesem Backup sind keine Abos.');
  const apply = () => {
    if (!commit(next)) return message('Der Speicher ist voll. Das Backup wurde nicht geladen.');
    renderHome();
    message(count(next.length) + ' geladen.');
  };
  if (items.length) ask('Backup laden?', 'Deine Liste (' + count(items.length) + ') wird durch das Backup (' + count(next.length) + ') ersetzt.', 'Ersetzen', apply); else apply();
};
