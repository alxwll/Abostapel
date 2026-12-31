'use strict';

/* Mail-Erinnerung über das eigene Google-Skript */
const readMail = () => {
  try { const m = JSON.parse(localStorage.getItem(MAIL)); return m && typeof m.url === 'string' && typeof m.to === 'string' && m.device ? m : null; } catch { return null; }
};
let mailSetup = readMail();
let mailBusy = false;
// Über Dropbox teilen sich alle Geräte eine Einrichtung und eine Kennung, sonst käme jede Mail doppelt.
const sharedMail = () => mailSetup ? { url: mailSetup.url, to: mailSetup.to, device: mailSetup.device, version: mailSetup.version || 1 } : null;
const adoptMail = (m) => {
  const before = mailSetup;
  storeMail(m);
  if (before && m && before.device !== m.device) callScript(before, { action: 'sync', reminders: [] }).catch(() => {});
};
const storeMail = (m) => { mailSetup = m; try { if (m) localStorage.setItem(MAIL, JSON.stringify(m)); else localStorage.removeItem(MAIL); } catch { /* beim nächsten Start neu eingeben */ } };
const mailReminders = () => items.filter((x) => x.mail && openRemind(x)).map((x) => {
  const r = reasonOf(x, x.remind), price = euro(myCents(x)), period = x.yearly ? 'pro Jahr' : 'pro Monat';
  return {
    id: x.id,
    date: x.remind,
    subject: 'Abo-Erinnerung: ' + x.name,
    text: x.name + ': ' + price + ' ' + period + '\n' + r.label + ': ' + german(r.day) + (r.question ? '\n\n' + r.question : ''),
    look: { name: x.name, price, period, label: r.label, day: german(r.day), question: r.question, color: colorOf(x), ink: inkOn(colorOf(x)) }
  };
});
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
    Cloud.changed();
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
    Cloud.changed();
    $('mail').close();
    renderHome();
    message('Mail-Erinnerung ausgeschaltet, geplante Mails sind gelöscht.');
  } catch (e) { mailStatus('Noch nicht ausgeschaltet. ' + e.message, true); }
  mailWorking(false);
};
$('mail-open').addEventListener('click', () => { $('settings').close(); openMail(); });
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
