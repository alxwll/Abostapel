'use strict';

/* Sicherung in Dropbox: Anmeldung mit OAuth und PKCE direkt aus dem Browser, ohne eigenen Server.
   Es gibt eine Datei im App-Ordner. Hochgeladen wird nur auf den Stand, den dieses Gerät kennt, sonst kommt eine Rückfrage. */
const Cloud = (() => {
  const KEY = 'abostapel-dropbox', PKCE = 'abostapel-dropbox-pkce';
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* Speicher voll */ } };
  let st = read(KEY), busy = false, again = false, error = '', needLogin = false, timer = 0, changes = 0;
  if (st && (!st.rt || !CONFIG.dropboxKey)) st = null;
  const save = () => write(KEY, st);
  const time = (ms) => { const d = new Date(ms), t = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? 'heute um ' + t : 'am ' + d.toLocaleDateString('de-DE') + ' um ' + t; };
  const home = () => location.origin + location.pathname.replace(/index\.html$/, '');

  const render = () => {
    $('cloud-section').hidden = !CONFIG.dropboxKey;
    $('cloud-text').textContent = !st ? (error || 'Einmal anmelden. Danach wird jede Änderung automatisch gesichert und auf deinen anderen Geräten geladen.')
      : (busy ? 'Wird gesichert …' : error ? error : st.dirty ? 'Die letzte Änderung wird gleich gesichert.' : 'Neue Einträge und Änderungen werden automatisch gesichert.');
    $('cloud-last').textContent = st ? 'Letzte Sicherung: ' + (st.last ? time(st.last) : 'noch keine') : '';
    $('cloud-last').hidden = !st;
    $('cloud-text').classList.toggle('error', !!error && !busy);
    $('cloud-connect').hidden = !!st && !needLogin;
    $('cloud-connect').textContent = needLogin ? 'Neu anmelden' : 'Mit Dropbox verbinden';
    $('cloud-now').hidden = !st || needLogin;
    $('cloud-now').disabled = busy;
    $('cloud-off').hidden = !st;
    $('settings-dot').hidden = !error;
    $('settings-open').setAttribute('aria-label', 'Einstellungen' + (error ? ', Dropbox braucht deine Aufmerksamkeit' : ''));
  };

  /* Anmeldung */
  const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const connect = async () => {
    const verifier = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(16)));
    const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    write(PKCE, { verifier, state });
    location.href = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: CONFIG.dropboxKey, response_type: 'code', redirect_uri: home(), code_challenge: challenge, code_challenge_method: 'S256', state, token_access_type: 'offline' });
  };
  const askToken = async (fields) => {
    const res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: CONFIG.dropboxKey, ...fields }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw Object.assign(new Error('login'), { login: res.status >= 400 && res.status < 500 && res.status !== 429 });
    return data;
  };
  const expiry = (data) => Date.now() + ((data.expires_in || 3600) - 60) * 1000;
  // Rückkehr von Dropbox: Code gegen Zugang tauschen
  const finishLogin = async () => {
    const q = new URLSearchParams(location.search), code = q.get('code');
    if (!code && !q.get('error')) return;
    const pkce = read(PKCE);
    write(PKCE, null);
    history.replaceState(null, '', location.pathname);
    if (!code) return message('Dropbox-Anmeldung abgebrochen.');
    if (!pkce || pkce.state !== q.get('state')) return message('Die Dropbox-Anmeldung passt nicht zu diesem Gerät. Versuche es noch einmal.');
    try {
      const data = await askToken({ code, grant_type: 'authorization_code', redirect_uri: home(), code_verifier: pkce.verifier });
      st = { at: data.access_token, exp: expiry(data), rt: data.refresh_token, rev: '', dirty: items.length > 0, last: 0 };
      needLogin = false;
      error = '';
      save();
      message('Mit Dropbox verbunden.');
    } catch { message('Die Dropbox-Anmeldung hat nicht geklappt. Versuche es noch einmal.', true); }
  };
  const token = async () => {
    if (st.at && Date.now() < st.exp) return st.at;
    const data = await askToken({ grant_type: 'refresh_token', refresh_token: st.rt });
    Object.assign(st, { at: data.access_token, exp: expiry(data) });
    save();
    return st.at;
  };

  /* Datei */
  const call = async (url, headers, body) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + await token(), ...headers }, body });
    if (res.status === 409) return null;
    if (!res.ok) {
      const why = await res.text().catch(() => ''), scope = /required[ _]scope\W+([a-z_.]+)/i.exec(why);
      if (res.status === 401) { st.at = ''; save(); }
      // Fehlt der Dropbox-App eine Berechtigung, kommt je nach Fall 400 oder 401 zurück
      if (scope || /missing_scope/.test(why)) throw Object.assign(new Error('scope'), { scope: scope ? scope[1].replace(/\.$/, '') : '' });
      throw Object.assign(new Error('http'), { status: res.status, why: why.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) });
    }
    return res;
  };
  const meta = async () => { const r = await call('https://api.dropboxapi.com/2/files/get_metadata', { 'Content-Type': 'application/json' }, JSON.stringify({ path: CONFIG.dropboxFile })); return r && r.json(); };
  const download = async () => {
    const r = await call('https://content.dropboxapi.com/2/files/download', { 'Dropbox-API-Arg': JSON.stringify({ path: CONFIG.dropboxFile }) });
    if (!r) throw new Error('weg');
    const data = await r.json();
    if (!data || data.app !== 'abostapel' || !Array.isArray(data.items)) throw new Error('format');
    return cleanList(data.items);
  };
  // rev leer: nur anlegen, wenn es noch keine Datei gibt. Liefert false, wenn Dropbox inzwischen einen anderen Stand hat.
  const upload = async (rev) => {
    const at = changes;
    const mode = rev ? { '.tag': 'update', update: rev } : 'add';
    const r = await call('https://content.dropboxapi.com/2/files/upload', { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: CONFIG.dropboxFile, mode, autorename: false, mute: true }) }, JSON.stringify(backupData()));
    if (!r) return false;
    if (!st) return true;
    Object.assign(st, { rev: (await r.json()).rev, dirty: changes !== at, last: Date.now() });
    save();
    return true;
  };
  const takeRemote = (list, m) => {
    if (!commit(list, true)) throw new Error('voll');
    Object.assign(st, { rev: m.rev, dirty: false, last: Date.parse(m.server_modified) || Date.now() });
    save();
    if (!draft) renderHome();
  };

  const syncOnce = async () => {
    const m = await meta();
    if (!st) return;
    if (!m) { if (items.length || st.rev) await upload(''); return; }
    if (m.rev === st.rev) { if (st.dirty && !await upload(st.rev)) again = true; return; }
    const before = changes, list = await download();
    if (!st) return;
    const same = JSON.stringify(list) === JSON.stringify(cleanList(items));
    if ((!st.dirty && changes === before) || !items.length && !st.rev || same) {
      const news = !same;
      takeRemote(list, m);
      if (news && !draft) message(count(list.length) + ' aus Dropbox geladen.');
      return;
    }
    // Beide Seiten geändert: nie still überschreiben. Das Formular wird nicht unterbrochen, die Frage kommt danach.
    if (draft || document.querySelector('dialog[open]:not(#settings)')) { error = 'Dropbox hat einen anderen Stand als dieses Gerät.'; return; }
    ask('Welcher Stand soll gelten?', 'Dieses Gerät: ' + count(items.length) + '\nDropbox: ' + count(list.length) + ', geändert ' + time(Date.parse(m.server_modified)) + '\n\nDer andere Stand wird ersetzt.',
      'Stand aus Dropbox laden', () => { if (st) { takeRemote(list, m); error = ''; render(); message(count(list.length) + ' aus Dropbox geladen.'); } },
      { other: 'Stand dieses Geräts behalten', otherAction: () => { if (st) { Object.assign(st, { rev: m.rev, dirty: true }); save(); sync(); } }, no: 'Später entscheiden' });
    error = 'Dropbox hat einen anderen Stand als dieses Gerät. Tippe auf „Jetzt abgleichen“.';
  };
  const sync = async () => {
    if (!st) return;
    if (busy) { again = true; return; }
    clearTimeout(timer);
    busy = true;
    error = '';
    render();
    try { await syncOnce(); needLogin = false; } catch (e) {
      if (e.login) { needLogin = true; error = 'Deine Dropbox-Anmeldung ist abgelaufen. Deine Abos sind auf diesem Gerät gespeichert.'; }
      else if (e.message === 'scope') { needLogin = true; error = 'Deiner Dropbox-App fehlt eine Berechtigung' + (e.scope ? ' (' + e.scope + ')' : '') + '. Setze im Reiter „Permissions“ die Haken bei files.content.write und files.content.read, drücke „Submit“ und tippe dann hier auf „Neu anmelden“. Deine Abos sind auf diesem Gerät gespeichert.'; }
      else error = e.message === 'http' ? 'Dropbox lehnt die Anfrage ab (Fehler ' + e.status + (e.why ? ': ' + e.why : '') + '). Deine Abos sind auf diesem Gerät gespeichert.' : e.message === 'format' ? 'Die Datei in Dropbox lässt sich nicht lesen. Sie wurde nicht verändert.' : e.message === 'voll' ? 'Der Speicher auf diesem Gerät ist voll.' : 'Dropbox ist gerade nicht erreichbar. Deine Abos sind auf diesem Gerät gespeichert.';
    }
    busy = false;
    render();
    if (again) { again = false; timer = setTimeout(sync, 1000); }
  };
  const changed = () => {
    changes++;
    if (!st) return;
    st.dirty = true;
    save();
    render();
    clearTimeout(timer);
    timer = setTimeout(sync, 1500);
  };
  const disconnect = () => ask('Dropbox trennen?', 'Deine Abos bleiben auf diesem Gerät, die Datei in Dropbox bleibt auch bestehen. Neue Änderungen werden nicht mehr gesichert.', 'Trennen', () => {
    clearTimeout(timer);
    st = null; error = ''; needLogin = false;
    save();
    render();
  });
  $('cloud-connect').addEventListener('click', connect);
  $('cloud-now').addEventListener('click', sync);
  $('cloud-off').addEventListener('click', disconnect);
  // Beim Verlassen der App sofort sichern, falls noch etwas offen ist
  document.addEventListener('visibilitychange', () => { if (!document.hidden || (st && st.dirty)) sync(); });
  window.addEventListener('online', sync);
  const start = async () => { render(); if (!CONFIG.dropboxKey) return; await finishLogin(); render(); await sync(); };
  return { changed, start, render, on: () => !!st };
})();
