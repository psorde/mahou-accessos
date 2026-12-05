import { $, api } from '/common.js';
const MSG = { 'ja-registrat': 'Aquest correu ja està registrat. Obre l\'enllaç amb el teu QR que vas rebre o demana-ho a l\'organització.', ple: 'Ja no queden places. Ens posarem en contacte si se n\'allibera alguna.', 'massa-intents': 'Massa intents seguits. Torna-ho a provar d\'aquí una estona.' };
$('f').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  for (const id of document.querySelectorAll('.err')) id.textContent = '';
  $('send').disabled = true;
  try {
    const r = await api('/api/register', { method: 'POST', body: { name: $('name').value, company: $('company').value, email: $('email').value, needs: $('needs').value, allergies: $('allergies').value, consent: $('consent').checked, web: $('web').value } });
    if (r.payload) {
      try { localStorage.setItem('mhu_ticket', r.payload); } catch { /* sense emmagatzematge */ }
      location.href = '/ticket.html#' + r.payload;
    } else { $('e-form').textContent = 'Registre rebut.'; }
  } catch (e) {
    const f = e.data && e.data.fields;
    if (f) { for (const k of Object.keys(f)) { const el = $('e-' + k); if (el) el.textContent = f[k]; } const first = document.querySelector('.err:not(:empty)'); if (first) first.previousElementSibling && first.previousElementSibling.focus && first.previousElementSibling.focus(); }
    else $('e-form').textContent = MSG[e.message] || 'No s\'ha pogut enviar. Revisa la connexió i torna-ho a provar.';
  } finally { $('send').disabled = false; }
});
