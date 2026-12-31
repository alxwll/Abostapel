'use strict';

/* Push-Benachrichtigungen gibt es nur in der Android-App „Abostapel APK“. Sie plant sie selbst auf dem Handy, ohne Server.
   Jede gespeicherte Erinnerung („Erinnern am“) löst eine aus, egal ob sie auch im Kalender steht oder als Mail kommt. */
const PUSH_HOUR = 9; // steht auch in Alarms.java
const pushList = () => items.filter((x) => openRemind(x)).map((x) => ({ x, e: calendarEvent(draftFrom(x)) })).filter(({ e }) => e)
  .map(({ x, e }) => ({ id: x.id, day: e.day, title: e.title, text: e.text }));
const syncPush = () => { if (Handy) Handy.push(JSON.stringify(pushList())); };
const toBase64 = (blob) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result.split(',')[1] || ''); r.onerror = fail; r.readAsDataURL(blob); });
const renderPush = () => {
  $('push-section').hidden = !Handy;
  if (!Handy) return;
  const allowed = Handy.allowed(), n = pushList().length;
  $('push-text').textContent = !allowed ? 'Android zeigt noch keine Benachrichtigungen von dieser App. Erlaube sie, damit deine Erinnerungen ankommen.'
    : (n ? (n === 1 ? '1 Erinnerung' : n + ' Erinnerungen') + ' geplant, jeweils gegen ' + PUSH_HOUR + ' Uhr.' : 'Noch keine Erinnerung geplant. Trage bei einem Abo unter „Erinnerung“ ein Datum ein.');
  $('push-allow').hidden = allowed;
  $('push-test').hidden = !allowed;
  $('apk-version').textContent = ', APK ' + Handy.version();
};
$('push-allow').addEventListener('click', () => Handy.allow());
$('push-test').addEventListener('click', () => Handy.test());
if (Handy) {
  $('calendar-hint').textContent = 'Der Kalender ist zusätzlich möglich. Der Termin ist fertig ausgefüllt, du speicherst ihn nur noch.';
  // Diese Funktionen ruft die Android-App auf
  window.appLogin = () => { Cloud.login(); };
  window.appResume = () => { if ($('settings').open) renderPush(); };
  window.appBack = () => { const d = [...document.querySelectorAll('dialog[open]')].pop(); if (d) d.close(); return !!d; };
}
