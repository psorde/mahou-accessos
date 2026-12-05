import { $, api, qrSvg } from '/common.js';
let p = location.hash.slice(1);
if (!p) { try { p = localStorage.getItem('mhu_ticket') || ''; } catch { p = ''; } }
(async () => {
  if (!p) { $('msg').textContent = 'No hi ha cap QR en aquest dispositiu. Registra\'t des de la pàgina principal.'; return; }
  try {
    const { guest } = await api('/api/ticket?p=' + encodeURIComponent(p));
    $('who').textContent = guest.name; $('co').textContent = guest.company;
    const svg = qrSvg(p, 6); $('qr').innerHTML = svg;
    $('stripe').textContent = 'Carnet ' + guest.stripe; $('stripe').className = 'stripe ' + guest.stripe;
    $('turn').textContent = 'T' + guest.turn + ' a les ' + guest.turnTime;
    $('dl').href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    $('mail').href = 'mailto:?subject=' + encodeURIComponent('El meu QR · La revelación') + '&body=' + encodeURIComponent('El meu accés: ' + location.origin + '/ticket.html#' + p);
    $('msg').classList.add('hidden'); $('ok').classList.remove('hidden');
  } catch { $('msg').textContent = 'Aquest QR no és vàlid.'; }
})();
