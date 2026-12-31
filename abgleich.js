'use strict';

/* Zusammenführen von zwei Geräten: Verglichen wird mit dem letzten gemeinsamen Stand (base).
   Von ihm werden nur Prüfsummen gespeichert, je Abo eine pro Themenblock. So überleben Änderungen an verschiedenen
   Abos und auch an verschiedenen Blöcken desselben Abos. Haben beide denselben Block geändert, gilt die spätere Änderung. */
const Merge = (() => {
  const BLOCKS = [['name', 'web'], ['cents', 'yearly', 'members', 'own', 'names', 'counted'], ['due'], ['cancelled', 'start', 'term', 'end', 'notice', 'unit', 'renew', 'lead'],
    ['remind', 'mail', 'entered'], ['custom', 'ownColor', 'useBrand', 'brand', 'image']];
  const hash = (text) => {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  // Die Logo-Form lädt jedes Gerät selbst nach, sie zählt nicht als Änderung
  const mark = (x) => BLOCKS.map((keys) => hash(JSON.stringify(keys.map((k) => k === 'brand' ? x.brand && [x.brand.hex, x.brand.slug] : x[k]))));
  const equal = (a, b) => a.every((h, i) => h === b[i]);
  const same = (x, y) => equal(mark(x), mark(y));
  const marks = (list) => Object.fromEntries(list.map((x) => [x.id, mark(x)]));
  const sameList = (a, b) => { const m = marks(b); return a.length === b.length && a.every((x) => m[x.id] && equal(mark(x), m[x.id])); };

  const mergeItem = (l, r, b, known) => {
    const lm = mark(l), rm = mark(r);
    if (equal(lm, rm)) return l.at > r.at ? l : r;
    if (!b) return l.at !== r.at ? (l.at > r.at ? l : r) : known ? l : r;
    const out = { ...r, at: Math.max(l.at, r.at) };
    BLOCKS.forEach((keys, i) => { if (lm[i] !== b[i] && (rm[i] === b[i] || l.at >= r.at)) keys.forEach((k) => { out[k] = l[k]; }); });
    return cleanItem(out);
  };
  // known: Dieses Gerät war schon einmal mit der Datei abgeglichen
  const lists = (local, remote, base, known) => {
    const L = new Map(local.map((x) => [x.id, x])), R = new Map(remote.map((x) => [x.id, x])), was = (x) => base && base[x.id];
    const untouched = (x) => was(x) && equal(mark(x), was(x));
    const twin = (x) => remote.some((r) => !L.has(r.id) && norm(r.name) === norm(x.name) && r.cents === x.cents && r.yearly === x.yearly);
    // Fehlt ein Abo auf einer Seite, wurde es dort gelöscht. Hat die andere Seite es inzwischen geändert, bleibt es.
    return [...remote.filter((r) => L.has(r.id) || !untouched(r)).map((r) => L.has(r.id) ? mergeItem(L.get(r.id), r, was(r), known) : r),
      ...local.filter((l) => !R.has(l.id) && !untouched(l) && (known || !twin(l)))];
  };

  /* Mail-Einrichtung: undefined heißt, die Datei stammt von einer Version, die sie noch nicht kennt */
  const mailMark = (m) => m ? hash(JSON.stringify([m.url, m.to, m.device])) : '-';
  const cleanMail = (m) => m === null ? null : m && /^https:\/\/script\.google\.com\//.test(m.url) && typeof m.to === 'string' && /^[a-z0-9]{6,40}$/.test(m.device)
    ? { url: m.url, to: m.to, device: m.device, version: whole(m.version, 1, 99, 1) } : undefined;
  const mails = (l, r, b) => r === undefined ? l : b === undefined ? r || l : mailMark(l) !== b && mailMark(r) === b ? l : r;
  return { same, marks, sameList, lists, mailMark, cleanMail, mails };
})();
