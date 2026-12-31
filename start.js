'use strict';

/* Übersicht */
$('show-month').addEventListener('click', () => { yearView = false; renderHome(); });
$('show-year').addEventListener('click', () => { yearView = true; renderHome(); });
$('add').addEventListener('click', () => openForm(null));
const openSettings = () => { message(''); $('excel-save').disabled = $('backup-save').disabled = !items.length; Cloud.render(); renderPush(); $('settings').showModal(); };
$('settings-open').addEventListener('click', openSettings);
$('empty-restore').addEventListener('click', openSettings);
[['backup-save', saveBackup], ['excel-save', saveExcel], ['excel-template', saveTemplate], ['backup-load', () => $('backup-file').click()], ['excel-load', () => $('excel-file').click()]]
  .forEach(([id, action]) => $(id).addEventListener('click', () => { $('settings').close(); action(); }));
$('excel-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadExcel(f); e.target.value = ''; });
$('backup-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadBackup(f); e.target.value = ''; });

/* Dialoge: Schließen-Knopf, Tippen daneben */
document.querySelectorAll('dialog').forEach((d) => {
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  let outside = false;
  d.addEventListener('pointerdown', (e) => { outside = e.target === d; });
  if (d.id !== 'confirm') d.addEventListener('click', (e) => { if (outside && e.target === d) d.close(); });
  d.addEventListener('close', () => setTimeout(reloadIfIdle, 3000));
});

/* Formular */
const edit = (id, apply, type = 'input') => $(id).addEventListener(type, (e) => { apply(e.target.type === 'checkbox' ? e.target.checked : e.target.value); formError(''); renderForm(); });
edit('name', (v) => { draft.name = v; matchBrand(); });
edit('price', (v) => { draft.price = v; });
edit('own', (v) => { draft.own = v; });
edit('due', (v) => { draft.due = v; });
edit('web', (v) => { draft.web = v; });
edit('counted', (v) => { draft.counted = v; }, 'change');
edit('cancelled', (v) => { draft.cancelled = v; }, 'change');
const endFromTerm = () => { if (isDate(draft.start) && draft.term) draft.end = fromDay(toDay(addMonths(draft.start, draft.term)) - 1); };
edit('start', (v) => { draft.start = v; endFromTerm(); });
edit('term', (v) => { draft.term = Number(v); endFromTerm(); }, 'change');
edit('end', (v) => { draft.end = v; draft.term = 0; });
edit('notice', (v) => { draft.notice = v; });
edit('notice-unit', (v) => { draft.unit = v; }, 'change');
edit('renew', (v) => { draft.renew = Number(v); }, 'change');
edit('lead', (v) => { draft.lead = Number(v); }, 'change');
const setMembers = (n) => { draft.members = Math.min(MAX_MEMBERS, Math.max(1, n)); formError(''); renderForm(); };
$('members-less').addEventListener('click', () => setMembers(draft.members - 1));
$('members-more').addEventListener('click', () => setMembers(draft.members + 1));
$('monthly').addEventListener('click', () => { draft.yearly = false; renderForm(); });
$('yearly').addEventListener('click', () => { draft.yearly = true; renderForm(); });
$('push-take').addEventListener('click', () => { draft.touched = true; formError(''); renderForm(); });
edit('remind', (v) => { draft.remind = v; draft.touched = true; });
edit('by-mail', (v) => {
  draft.mail = v;
  if (!v) return;
  draft.touched = true;
  if (!isDate(draft.remind)) $('remember').open = true; // ohne Datum gibt es keine Mail
}, 'change');
// Bei gespeicherten Abos gilt die Erinnerung sofort, auch wenn man danach nicht mehr speichert.
const storeRemind = () => {
  const d = draft, part = { remind: d.touched ? d.remind : '', entered: !!d.entered };
  if (!d.id || !commit(items.map((x) => x.id === d.id ? { ...x, ...part, mail: x.mail && !!part.remind } : x))) return;
  snapshot = JSON.stringify({ ...JSON.parse(snapshot), remind: part.remind, touched: d.touched, entered: d.entered });
};
const handOver = () => {
  Object.assign(draft, { entered: draft.remind, touched: true });
  storeRemind();
  renderForm();
  // Falls das Handy die App beim Wechsel in den Kalender beendet, ist die Eingabe danach noch da.
  try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch { /* Entwurf ist nur ein Komfort */ }
};
$('calendar').addEventListener('click', handOver);
$('ics').addEventListener('click', () => {
  const e = calendarEvent(draft);
  if (!e) return;
  if (Handy) Handy.calendar(e.day, e.title, e.text); else offerFile(calendarFile(e), 'abo-erinnerung.ics', 'Kalendertermin');
  handOver();
});
$('remind-remove').addEventListener('click', () => {
  Object.assign(draft, { entered: '', touched: draft.mail });
  storeRemind();
  formError('');
  renderForm();
});
$('remove').addEventListener('click', () => {
  const d = draft;
  ask((d.name.trim() || 'Abo') + ' löschen?', 'Das Abo verschwindet aus der Liste. Einen Termin im Kalender löschst du dort selbst.', 'Löschen', () => {
    if (!commit(items.filter((x) => x.id !== d.id))) return formError('Das Abo konnte nicht gelöscht werden.');
    closeForm();
  });
});
$('form').addEventListener('submit', (e) => { e.preventDefault(); saveForm(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !draft) renderHome(); });
// Zweites Fenster derselben App
window.addEventListener('storage', (e) => { if (e.key === STORE) { items = readStore(); if (!draft) renderHome(); } });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!draft) themeColor(homeColor()); });

/* Start */
syncMail();
syncPush();
const restoreDraft = () => {
  let d;
  try { d = JSON.parse(localStorage.getItem(DRAFT)); } catch { return false; }
  // Entwürfe bis Version 11 kennen „own“ noch nicht
  if (!d || typeof d.name !== 'string' || typeof d.price !== 'string' || typeof d.own !== 'string' || !Array.isArray(d.names) || !isHex(d.custom)) return false;
  if (d.id && !items.some((x) => x.id === d.id)) return false;
  history.replaceState(null, '');
  history.pushState({ form: true }, '');
  showForm({ ...blankDraft(), ...d });
  $('remember').open = true;
  // Mit dem gespeicherten Stand vergleichen, damit ungesicherte Eingaben nicht still verschwinden
  const saved = items.find((x) => x.id === d.id);
  snapshot = saved ? stateOf(draftFrom(saved)) : '';
  return true;
};
if (!new URLSearchParams(location.search).has('state') && restoreDraft()) Cloud.start();
else { history.replaceState(null, ''); showHome(); Cloud.start(); }

// Logos nachladen, die beim Speichern nicht verfügbar waren oder erst später ins Paket kamen
brandsReady.then(() => Promise.all(items.map(async (x) => {
  if (!x.useBrand || (x.brand && x.brand.path)) return false;
  const hit = x.brand && x.brand.slug ? x.brand : findBrand(x.name), path = hit && hit.slug ? await loadPath(hit.slug) : '';
  if (path) x.brand = { ...hit, path };
  return !!path;
}))).then((loaded) => { if (loaded.some(Boolean)) { commit(items, true); if (!draft) renderHome(); } });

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
  if (height > screen.height) height -= parseFloat(getComputedStyle(document.querySelector('.summary')).paddingTop) - 12;
  if (height < full) root.style.setProperty('--visible-height', height + 'px');
};
fitHeight();
window.addEventListener('resize', fitHeight);
window.addEventListener('pageshow', fitHeight);
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitHeight);
document.addEventListener('visibilitychange', () => { if (!document.hidden) fitHeight(); });

// Eine neue Version wird sofort übernommen, aber nie mitten in einer Eingabe.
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
