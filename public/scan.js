import { $, api, session, setSession, esc, hhmm, madridNow, toMin, sha256hex, uid } from '/common.js';

// ---------- Emmagatzematge local (IndexedDB): llista de convidats i lectures pendents ----------
const dbp = new Promise((res, rej) => { const r = indexedDB.open('mhu', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const kvGet = async (k) => { const db = await dbp; return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
const kvSet = async (k, v) => { const db = await dbp; return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };

const S = { token: null, role: null, roster: null, byHash: new Map(), byId: new Map(), queue: [], localSeen: {}, online: true, busy: false, last: '', lastT: 0 };
const TURNS = ['20:30', '20:50', '21:10', '21:30', '21:50'];
const reader = () => $('reader').value;
const forcedOffline = () => $('sim').checked;

// ---------- Sessió ----------
$('btnLogin').onclick = async () => {
  $('e-login').textContent = '';
  try { const r = await api('/api/login', { method: 'POST', body: { pin: $('pin').value } }); setSession({ token: r.token, role: r.role }); await boot(); }
  catch (e) { $('e-login').textContent = e.status === 401 ? 'PIN incorrecte.' : e.status === 429 ? 'Massa intents. Espera uns minuts.' : 'No s\'ha pogut connectar.'; }
};
$('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnLogin').click(); });
$('logout').onclick = () => { setSession(null); location.reload(); };

async function boot() {
  const s = session();
  if (!s) { $('login').classList.remove('hidden'); $('app').classList.add('hidden'); return; }
  S.token = s.token; S.role = s.role;
  $('login').classList.add('hidden'); $('app').classList.remove('hidden'); $('who').textContent = s.role === 'admin' ? 'Administració' : 'Personal';
  try { $('reader').value = localStorage.getItem('mhu_reader') || 'A'; } catch { /* res */ }
  S.queue = (await kvGet('queue')) || []; S.localSeen = (await kvGet('localSeen')) || {};
  const cached = await kvGet('roster'); if (cached) setRoster(cached);
  await refreshRoster(); render(); startCamera();
  setInterval(tick, 6000);
}
$('reader').onchange = () => { try { localStorage.setItem('mhu_reader', reader()); } catch { /* res */ } };

function setRoster(r) {
  S.roster = r; S.byHash = new Map(r.guests.map((g) => [g.h, g])); S.byId = new Map(r.guests.map((g) => [g.id, g]));
}
async function refreshRoster() {
  if (forcedOffline()) return;
  try {
    const r = await api('/api/roster', { token: S.token, timeout: 6000 });
    setRoster(r); await kvSet('roster', r); S.online = true;
    // el que ja sabem del servidor substitueix el que teníem apuntat en local
    for (const id of Object.keys(S.localSeen)) if (r.checkins[id]) delete S.localSeen[id];
  } catch (e) { if (e.status === 401) { setSession(null); location.reload(); } else S.online = false; }
  render();
}
async function tick() { if (forcedOffline()) { render(); return; } if (S.queue.length) await sync(); else await refreshRoster(); }

// ---------- Lectura ----------
function seenOf(id) { return (S.roster && S.roster.checkins[id]) || S.localSeen[id] || null; }
function countInside() { const ids = new Set([...(S.roster ? Object.keys(S.roster.checkins) : []), ...Object.keys(S.localSeen)]); return ids.size; }

async function handle(payload, guestId = null) {
  if (S.busy) return; S.busy = true;
  let res;
  if (!forcedOffline()) {
    try { res = await api('/api/scan', { method: 'POST', token: S.token, body: guestId ? { guestId, reader: reader() } : { payload, reader: reader() }, timeout: 4000 }); S.online = true; if (res.result === 'ok' || res.result === 'late') { S.roster && (S.roster.checkins[res.guest.id] = { at: res.at, reader: reader() }); } else if (res.first && res.guest) { S.roster && (S.roster.checkins[res.guest.id] = res.first); } }
    catch (e) { if (e.status === 401) { setSession(null); location.reload(); return; } S.online = false; res = null; }
  }
  if (!res) res = await offlineScan(payload, guestId);
  showResult(res); render();
}

async function offlineScan(payload, guestId) {
  if (!S.roster) return { result: 'invalid', offline: true };
  const cfg = S.roster.config;
  const g = guestId ? S.byId.get(guestId) : S.byHash.get(await sha256hex(String(payload || '').trim()));
  if (!g) return { result: 'invalid', offline: true };
  const t = madridNow();
  if (cfg.enforceHours && toMin(t) < toMin(cfg.doorsOpen)) return { result: 'early', guest: g, doorsOpen: cfg.doorsOpen, offline: true };
  const prev = seenOf(g.id);
  if (prev) return { result: 'dup', guest: g, first: prev, offline: true };
  if (countInside() + cfg.team >= cfg.capacity) return { result: 'full', guest: g, offline: true };
  const at = new Date().toISOString();
  S.queue.push({ key: uid(), gid: g.id, payload: guestId ? undefined : String(payload).trim(), guestId: guestId || undefined, reader: reader(), at, name: g.name });
  S.localSeen[g.id] = { at, reader: reader() };
  await kvSet('queue', S.queue); await kvSet('localSeen', S.localSeen);
  const late = toMin(t) >= toMin(cfg.lateFrom) && toMin(t) < toMin(cfg.lateUntil);
  return { result: late ? 'late' : 'ok', guest: g, at, lateUntil: cfg.lateUntil, pending: true, offline: true };
}

async function sync() {
  if (!S.queue.length || forcedOffline()) return;
  const items = S.queue.slice();
  try {
    const r = await api('/api/sync', { method: 'POST', token: S.token, body: { items: items.map((i) => ({ key: i.key, payload: i.payload, guestId: i.guestId, reader: i.reader, at: i.at })) }, timeout: 15000 });
    const done = new Set(r.results.map((x) => x.key));
    S.queue = S.queue.filter((i) => !done.has(i.key)); S.localSeen = Object.fromEntries(S.queue.map((i) => [i.gid, { at: i.at, reader: i.reader }]));
    await kvSet('queue', S.queue); await kvSet('localSeen', S.localSeen);
    const conf = r.results.filter((x) => x.result === 'dup');
    const okN = r.results.length - conf.length;
    $('syncMsg').textContent = 'Sincronitzat: ' + okN + ' lectures' + (conf.length ? '. Dobles lectures (revisar amb el DNI): ' + conf.map((c) => c.guest.name).join(', ') : '.');
    S.online = true; await refreshRoster();
  } catch (e) { S.online = false; }
  render();
}
$('syncNow').onclick = sync;
$('sim').onchange = async () => { if (!forcedOffline()) { await sync(); await refreshRoster(); } render(); };
window.addEventListener('online', () => { if (!forcedOffline()) sync(); });

// ---------- Resultat a pantalla ----------
function beep(ok) { if (!$('sound').checked) return; try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(); o.frequency.value = ok ? 880 : 220; o.connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close(); }, ok ? 120 : 400); } catch { /* sense so */ } }
let closeTimer = null;
function showResult(r) {
  const ov = $('ov'); const g = r.guest; const good = r.result === 'ok' || r.result === 'late';
  const T = { ok: 'Entrada permesa', late: 'Entra, però espera', dup: 'QR ja llegit', invalid: r.offline ? 'QR no reconegut' : 'QR no vàlid', nolist: 'No és a la llista', early: 'Les portes encara no han obert', full: 'Aforament complet' };
  const D = {
    ok: '', late: 'Que esperi a la Sala Gaudí fins a les ' + (r.lateUntil || '19:40') + ' perquè no interrompi la presentació.',
    dup: r.first ? 'Primera lectura a les ' + hhmm(r.first.at) + ' al lector ' + r.first.reader + '. Demana el DNI: pot ser un QR passat a una altra persona.' : '',
    invalid: 'No entra. Busca el nom a la llista de suport i demana el DNI.',
    nolist: 'No entra. Truca a COM: només s\'afegeix amb autorització escrita i sense passar de l\'aforament.',
    early: 'Obren a les ' + (r.doorsOpen || '18:30') + '. No s\'ha registrat l\'entrada.', full: 'No pot entrar ningú més.' };
  let h = '<h2>' + esc(T[r.result]) + '</h2>';
  if (g) h += '<p class="who">' + esc(g.name) + '</p><p>' + esc(g.company) + ' · Carnet <b>' + esc(g.stripe) + '</b> · Taller T' + g.turn + ' a les ' + esc(g.turnTime || TURNS[g.turn - 1]) + '</p>';
  if (D[r.result]) h += '<p>' + esc(D[r.result]) + '</p>';
  if (good && g && g.needs) h += '<p class="need">Necessitats: ' + esc(g.needs) + '</p>';
  if (good && g && g.allergies) h += '<p class="need">Al·lèrgies: ' + esc(g.allergies) + '</p>';
  if (r.pending) h += '<p>Sense connexió: lectura guardada al lector, pendent de sincronitzar.</p>';
  h += '<button id="ovOk">Continuar</button>';
  ov.className = r.result; ov.innerHTML = h;
  try { navigator.vibrate && navigator.vibrate(good ? 60 : [200, 100, 200]); } catch { /* res */ }
  beep(good);
  const close = () => { clearTimeout(closeTimer); ov.className = 'hidden'; S.busy = false; };
  $('ovOk').onclick = close; $('ovOk').focus();
  if (r.result === 'ok' && !r.pending) closeTimer = setTimeout(close, 2200);
}

// ---------- Càmera ----------
async function startCamera() {
  const v = $('video'), cv = $('cv'), ctx = cv.getContext('2d', { willReadFrequently: true });
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
    v.srcObject = stream; await v.play(); $('camMsg').textContent = 'Apunta la càmera al QR del convidat.';
  } catch { $('camMsg').textContent = 'No s\'ha pogut obrir la càmera. Dona el permís al navegador o escriu el codi a mà.'; return; }
  setInterval(() => {
    if (S.busy || v.videoWidth === 0) return;
    const w = Math.min(640, v.videoWidth), h = Math.round(w * v.videoHeight / v.videoWidth);
    cv.width = w; cv.height = h; ctx.drawImage(v, 0, 0, w, h);
    const q = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
    if (q && q.data && (q.data !== S.last || Date.now() - S.lastT > 3000)) { S.last = q.data; S.lastT = Date.now(); handle(q.data); }
  }, 120);
}
$('goManual').onclick = () => { const v = $('manual').value.trim(); if (v) { $('manual').value = ''; handle(v); } };
$('manual').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('goManual').click(); });

// ---------- Llista de suport i estat ----------
$('q').oninput = renderList; $('dni').onchange = renderList;
$('list').onclick = (e) => { const b = e.target.closest('button[data-id]'); if (b) { $('dni').checked = false; handle(null, parseInt(b.dataset.id, 10)); } };
function renderList() {
  if (!S.roster) { $('list').innerHTML = '<tr><td>Encara no hi ha llista descarregada.</td></tr>'; return; }
  const q = $('q').value.trim().toLowerCase();
  const rows = S.roster.guests.filter((g) => !q || (g.name + ' ' + g.company).toLowerCase().includes(q)).slice(0, 30);
  $('list').innerHTML = rows.map((g) => { const s = seenOf(g.id); return '<tr><td><b>' + esc(g.name) + '</b><br><span class="hint">' + esc(g.company) + ' · T' + g.turn + '</span></td><td>' + (s ? '<span class="chip ok">Dins ' + esc(hhmm(s.at)) + '</span>' : '<button class="sec" data-id="' + g.id + '" ' + ($('dni').checked ? '' : 'disabled') + '>Entrada manual</button>') + '</td></tr>'; }).join('') || '<tr><td>Cap resultat.</td></tr>';
}
function render() {
  const off = forcedOffline() || !S.online;
  $('net').textContent = off ? 'Sense connexió · lectura local' : 'Amb connexió'; $('net').className = 'chip ' + (off ? 'off' : 'ok');
  $('pend').textContent = S.queue.length + ' pendents'; $('pend').className = 'chip' + (S.queue.length ? ' off' : '');
  const cfg = S.roster ? S.roster.config : { team: 29, capacity: 185, guestMax: 150 };
  const n = countInside(); $('count').textContent = 'Dins ' + n + ' / ' + cfg.guestMax + ' · Aforament ' + (n + cfg.team) + ' / ' + cfg.capacity;
  renderList();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
