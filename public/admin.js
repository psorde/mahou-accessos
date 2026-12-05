import { $, api, session, setSession, esc, hhmm, KINDS, qrSvg } from '/common.js';
let token = null, GL = [], timer = null;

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
  token = s.token; $('login').classList.add('hidden'); $('app').classList.remove('hidden');
  poll(); timer = setInterval(poll, 3000);
}
function out() { setSession(null); clearInterval(timer); location.reload(); }

async function poll() {
  try {
    const d = await api('/api/stats', { token });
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
  const rows = GL.filter((g) => !q || (g.name + ' ' + g.company + ' ' + g.email).toLowerCase().includes(q));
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
