import { $, api, session, setSession, esc, hhmm, KINDS, qrSvg, uid } from '/common.js';
let token = null, GL = [], timer = null;
const LAT = []; // últimes latències de /api/stats (ms), per a la mediana
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const ago = (s) => s < 60 ? Math.round(s) + ' s' : Math.round(s / 60) + ' min';

// Gràfic SVG sense llibreries (la CSP no deixa carregar res de fora): entrades acumulades i histograma.
function flowSvg(arr, max, nowIso) {
  if (!arr.length) return '<p class="hint">Encara no ha entrat ningú.</p>';
  const W = 1000, H = 240, L = 44, R = 14, T = 14, B = 30, PW = W - L - R, PH = H - T - B;
  const ts = arr.map((a) => Date.parse(a)), t0 = ts[0], now = Date.parse(nowIso);
  const t1 = Math.max(now, ts[ts.length - 1], t0 + 60000), span = t1 - t0;
  const X = (t) => L + (t - t0) / span * PW, Y = (n) => T + (1 - n / max) * PH;
  const nb = 30, bw = span / nb, bins = Array(nb).fill(0);
  for (const t of ts) bins[Math.min(nb - 1, Math.floor((t - t0) / bw))]++;
  const bmax = Math.max(...bins, 1);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Arial" font-size="13">`;
  for (const g of [0, 0.5, 1]) s += `<line x1="${L}" x2="${W - R}" y1="${Y(max * g)}" y2="${Y(max * g)}" stroke="#cdbfa5"/><text x="${L - 6}" y="${Y(max * g) + 4}" text-anchor="end">${Math.round(max * g)}</text>`;
  bins.forEach((n, i) => { const h = n / bmax * PH * 0.45; if (n) s += `<rect x="${L + i * PW / nb + 1}" y="${T + PH - h}" width="${PW / nb - 2}" height="${h}" fill="#E0A83A" opacity=".7"><title>${n} entrades</title></rect>`; });
  let p = `M${X(t0)},${Y(0)}`;
  ts.forEach((t, i) => { p += `H${X(t).toFixed(1)}V${Y(i + 1).toFixed(1)}`; });
  p += `H${X(t1)}`;
  s += `<path d="${p}" fill="none" stroke="#2F7D5B" stroke-width="3"/>`;
  s += `<line x1="${L}" x2="${W - R}" y1="${Y(max)}" y2="${Y(max)}" stroke="#C8102E" stroke-dasharray="6 5" stroke-width="2"/><text x="${W - R}" y="${Y(max) - 5}" text-anchor="end" fill="#C8102E" font-weight="700">${max} convidats</text>`;
  s += `<text x="${L}" y="${H - 8}">${hhmm(new Date(t0).toISOString())}</text><text x="${W - R}" y="${H - 8}" text-anchor="end">${hhmm(new Date(t1).toISOString())}</text>`;
  s += `<text x="${L + PW / 2}" y="${H - 8}" text-anchor="middle" fill="#3a342e">línia verda: acumulat · barres: entrades per interval</text>`;
  return s + '</svg>';
}

$('btnLogin').onclick = async () => {
  $('e-login').textContent = '';
  try { const r = await api('/api/login', { method: 'POST', body: { pin: $('pin').value } }); if (r.role !== 'admin') { $('e-login').textContent = 'Aquest PIN no és d\'administració.'; return; } setSession({ token: r.token, role: r.role }); start(); }
  catch (e) { $('e-login').textContent = e.status === 401 ? 'PIN incorrecte.' : e.status === 429 ? 'Massa intents. Espera uns minuts.' : 'No s\'ha pogut connectar.'; }
};
$('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnLogin').click(); });

const TABS = ['live', 'guests', 'tools'];
for (const t of TABS) $('t-' + t).onclick = () => { for (const x of TABS) { $('t-' + x).setAttribute('aria-selected', x === t); $('p-' + x).classList.toggle('hidden', x !== t); } if (t === 'guests') loadGuests(); if (t === 'tools') tools(); };

function start() {
  const s = session(); if (!s || s.role !== 'admin') return;
  token = s.token; $('login').classList.add('hidden'); $('app').classList.remove('hidden'); $('proj').classList.remove('hidden');
  poll(); timer = setInterval(poll, 2000);
}

// Mode projector: pantalla completa i xifres grans per ensenyar el tauler a la sala.
$('proj').onclick = async () => {
  const on = !document.body.classList.contains('proj');
  document.body.classList.toggle('proj', on); $('proj').setAttribute('aria-pressed', on);
  $('proj').textContent = on ? 'Sortir del projector' : 'Mode projector';
  if (on) { $('t-live').click(); try { await document.documentElement.requestFullscreen(); } catch { /* el navegador no ho permet */ } }
  else if (document.fullscreenElement) document.exitFullscreen();
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('proj')) $('proj').click(); });

// Simulador: fa passar 150 convidats per l'API real (els mateixos endpoints que l'escàner).
let simStop = false;
$('simStop').onclick = () => { simStop = true; };
$('sim').onclick = async () => {
  const dur = parseInt($('simDur').value, 10) * 1000;
  const say = (t) => { $('simMsg').textContent = t; };
  simStop = false; $('sim').disabled = true; $('simStop').classList.remove('hidden');
  try {
    say('Preparant: esborro les lectures anteriors…');
    await api('/api/admin/reset-checkins', { method: 'POST', token });
    let d = await api('/api/guests', { token });
    if (d.guests.length < 150) { await api('/api/admin/seed', { method: 'POST', token, body: { n: 150 } }); d = await api('/api/guests', { token }); }
    const gs = shuffle(d.guests.map((g) => g.payload));
    const bell = () => (Math.random() + Math.random() + Math.random()) / 3; // la majoria arriba al mig
    const off = gs.slice(0, 12), on = gs.slice(12), plan = [];
    for (const p of on) plan.push({ t: bell() * dur * 0.85, reader: Math.random() < 0.5 ? 'A' : 'B', payload: p });
    for (const p of off) plan.push({ t: (0.2 + 0.45 * Math.random()) * dur, reader: 'C', payload: p, offline: true });
    for (const p of off.slice(0, 2)) plan.push({ t: 0.75 * dur, reader: 'B', payload: p }); // mateix QR llegit per B mentre C no té xarxa
    for (const x of shuffle(plan.filter((s) => !s.offline)).slice(0, 5)) plan.push({ t: x.t + 3000 + Math.random() * 4000, reader: x.reader === 'A' ? 'B' : 'A', payload: x.payload }); // QR passat a un altre
    for (const p of gs.slice(20, 23)) plan.push({ t: Math.random() * dur * 0.8, reader: 'A', payload: p.slice(0, -2) + (p.endsWith('AA') ? 'BB' : 'AA') }); // QR falsificat
    plan.push({ t: 0.88 * dur, sync: true });
    plan.sort((a, b) => a.t - b.t);
    const queue = [], start = performance.now(); let done = 0, conflicts = 0;
    for (const s of plan) {
      if (simStop) break;
      const wait = s.t - (performance.now() - start); if (wait > 0) await sleep(wait);
      if (s.sync) {
        say('El lector C recupera la xarxa i sincronitza ' + queue.length + ' lectures…');
        const r = await api('/api/sync', { method: 'POST', token, body: { items: queue.splice(0) } });
        conflicts = r.results.filter((x) => x.result === 'dup').length;
        continue;
      }
      if (s.offline) queue.push({ key: uid(), payload: s.payload, reader: 'C', at: new Date().toISOString() });
      else api('/api/scan', { method: 'POST', token, body: { payload: s.payload, reader: s.reader } }).catch(() => {});
      done++;
      say('Lectures: ' + done + ' de ' + (plan.length - 1) + ' · lector C sense connexió, ' + queue.length + ' a la cua');
    }
    say(simStop ? 'Simulació aturada.' : 'Fet: ' + done + ' lectures, ' + conflicts + ' dobles lectures detectades en sincronitzar el lector C.');
    poll();
  } catch (e) { say('La simulació ha fallat: ' + (e.status || e.message)); }
  finally { $('sim').disabled = false; $('simStop').classList.add('hidden'); }
};
function out() { setSession(null); clearInterval(timer); location.reload(); }

async function poll() {
  try {
    const t = performance.now();
    const d = await api('/api/stats', { token });
    LAT.push(performance.now() - t); if (LAT.length > 20) LAT.shift();
    $('mLat').textContent = Math.round(median(LAT)) + ' ms'; $('mDb').textContent = 'D1 (7 consultes en 1 batch): ' + d.dbMs + ' ms';
    const now = Date.parse(d.now);
    const rate = d.arrivals.filter((a) => now - Date.parse(a) <= 60000).length;
    $('mRate').textContent = rate;
    const left = d.guestMax - d.inside;
    if (left <= 0) { $('mEta').textContent = 'Complet'; $('mEtaD').textContent = 'tots els convidats a dins'; }
    else if (rate > 0) { const min = left / rate; $('mEta').textContent = min < 1 ? '< 1 min' : '~' + Math.ceil(min) + ' min'; $('mEtaD').textContent = 'per als ' + left + ' que falten, al ritme actual'; }
    else { $('mEta').textContent = '—'; $('mEtaD').textContent = left + ' convidats per arribar'; }
    $('flow').innerHTML = flowSvg(d.arrivals, d.guestMax, d.now);
    $('readers').innerHTML = d.readers.length ? d.readers.map((r) => { const age = (now - Date.parse(r.last)) / 1000; return '<div><span class="dot ' + (age < 30 ? 'on' : 'idle') + '"></span><b>Lector ' + esc(r.reader) + '</b><br>' + r.n + ' lectures · ' + r.bad + ' incidències' + (r.offline ? ' · ' + r.offline + ' sense connexió' : '') + '<br><span class="hint">Última lectura fa ' + ago(age) + '</span></div>'; }).join('') : '<p class="hint">Encara no hi ha lectors actius.</p>';
    $('kIn').textContent = d.inside + ' / ' + d.guestMax; $('bIn').style.width = (d.inside / d.guestMax * 100) + '%';
    $('kCap').textContent = d.used + ' / ' + d.capacity; $('bCap').style.width = (d.used / d.capacity * 100) + '%';
    $('kTeam').textContent = d.team + ' persones d\'equip i proveïdors, més els convidats que han entrat.';
    const inc = (d.kinds.dup || 0) + (d.kinds.conflict || 0) + (d.kinds.invalid || 0) + (d.kinds.nolist || 0);
    $('kInc').textContent = inc; $('kIncD').textContent = 'QR repetits: ' + (d.kinds.dup || 0) + ' · dobles lectures: ' + (d.kinds.conflict || 0) + ' · no vàlids: ' + (d.kinds.invalid || 0) + ' · fora de llista: ' + (d.kinds.nolist || 0);
    $('turns').innerHTML = d.perTurn.map((t) => '<div>T' + t.turn + ' · ' + t.time + '<b>' + t.inside + '/' + t.registered + '</b>dins / registrats</div>').join('');
    $('feed').innerHTML = d.recent.map((e) => { const bad = ['dup', 'conflict', 'invalid', 'nolist', 'full'].includes(e.kind); return '<tr><td>' + hhmm(e.at) + '</td><td>' + esc(e.reader) + '</td><td><span class="chip ' + (e.kind === 'ok' || e.kind === 'manual' || e.kind === 'late' ? 'ok' : bad ? 'bad' : 'off') + '">' + esc(KINDS[e.kind] || e.kind) + '</span></td><td>' + esc(e.name || e.detail || '') + '</td></tr>'; }).join('') || '<tr><td colspan="4" class="hint">Encara no hi ha lectures.</td></tr>';
    $('upd').textContent = 'Actualitzat a les ' + hhmm(d.now);
  } catch (e) { if (e.status === 401 || e.status === 403) out(); else $('upd').textContent = 'Sense connexió amb el servidor'; }
}

async function loadGuests() {
  const d = await api('/api/guests', { token }); GL = d.guests; renderGuests();
}
$('gq').oninput = renderGuests;
function renderGuests() {
  const q = $('gq').value.trim().toLowerCase();
  const rows = GL.filter((g) => !q || [g.name, g.company, g.email, g.needs, g.allergies, g.stripe === 'ocre' ? 'premsa' : ''].join(' ').toLowerCase().includes(q));
  $('gcount').textContent = rows.length + ' de ' + GL.length + ' convidats';
  $('gl').innerHTML = rows.slice(0, 200).map((g) => '<tr><td><b>' + esc(g.name) + '</b>' + (g.isDemo ? ' <span class="chip">prova</span>' : '') + '<br><span class="hint">' + esc(g.email) + '</span></td><td>' + esc(g.company) + '</td><td><select data-stripe="' + g.id + '" aria-label="Carnet de ' + esc(g.name) + '" style="width:auto;padding:4px"><option value="vermella"' + (g.stripe === 'vermella' ? ' selected' : '') + '>vermella</option><option value="ocre"' + (g.stripe === 'ocre' ? ' selected' : '') + '>ocre (premsa)</option></select></td><td>T' + g.turn + ' ' + esc(g.turnTime) + '</td><td>' + (g.inAt ? '<span class="chip ok">Dins ' + hhmm(g.inAt) + ' · ' + esc(g.inReader) + '</span>' : 'Pendent') + '</td><td>' + esc([g.needs, g.allergies].filter(Boolean).join(' · ')) + '</td><td><a href="/ticket.html#' + encodeURIComponent(g.payload) + '" target="_blank" rel="noopener">QR</a></td></tr>').join('');
}
$('gl').onchange = async (e) => { const s = e.target.closest('select[data-stripe]'); if (s) { await api('/api/admin/stripe', { method: 'POST', token, body: { id: parseInt(s.dataset.stripe, 10), stripe: s.value } }); await loadGuests(); } };

function msg(t) { $('toolMsg').textContent = t; }
function tools() {
  const url = location.origin + '/scan.html';
  $('scanQr').innerHTML = qrSvg(url, 5); $('scanUrl').textContent = url;
}
$('seed').onclick = async () => { const r = await api('/api/admin/seed', { method: 'POST', token, body: { n: parseInt($('nSeed').value, 10) || 150 } }); msg('Creats ' + r.created + ' convidats de prova.'); poll(); };
$('resetCk').onclick = async () => { await api('/api/admin/reset-checkins', { method: 'POST', token }); msg('Lectures esborrades. Els convidats es mantenen.'); poll(); };
$('csv').onclick = async () => {
  const r = await fetch('/api/export.csv', { headers: { authorization: 'Bearer ' + token } });
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'registre_accessos.csv'; a.click();
};
$('erase').onclick = async () => { try { const r = await api('/api/admin/erase', { method: 'POST', token, body: { confirm: $('conf').value } }); msg('Esborrats ' + r.erased + ' registres de convidats i tot el registre de lectures.'); $('conf').value = ''; poll(); } catch { msg('Escriu ESBORRAR tal com surt per confirmar.'); } };
$('print').onclick = async () => {
  const d = await api('/api/guests', { token }); const g = $('qrgrid'); g.innerHTML = '';
  for (const x of d.guests.slice(0, 12)) { const div = document.createElement('div'); div.innerHTML = qrSvg(x.payload, 6) + '<div>' + esc(x.name) + '<br>' + esc(x.payload) + '</div>'; g.appendChild(div); }
  window.print();
};
start();
