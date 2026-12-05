// Utilitats comunes: crida a l'API, sessió i format d'hores.
export const $ = (id) => document.getElementById(id);
export const KINDS = { ok: 'Entrada', late: 'Entrada tardana', manual: 'Entrada manual', dup: 'QR repetit', conflict: 'Doble lectura', invalid: 'QR no vàlid', nolist: 'No és a la llista', early: 'Abans d\'hora', full: 'Aforament', erase: 'Dades esborrades' };

export function session() {
  try { return JSON.parse(localStorage.getItem('mhu_session')) || null; } catch { return null; }
}
export function setSession(s) {
  try { if (s) localStorage.setItem('mhu_session', JSON.stringify(s)); else localStorage.removeItem('mhu_session'); } catch { /* sense emmagatzematge */ }
}

export async function api(path, { method = 'GET', body, token, timeout = 8000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(path, {
      method, signal: ctl.signal, cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    if (!r.ok) { const e = new Error(data.error || 'error'); e.status = r.status; e.data = data; throw e; }
    return data;
  } finally { clearTimeout(timer); }
}

export const hhmm = (iso) => new Intl.DateTimeFormat('ca-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
export const madridNow = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
export const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

export function esc(s) { const d = document.createElement('div'); d.textContent = String(s ?? ''); return d.innerHTML; }

// Dibuixa un QR com a SVG amb la llibreria qrcode-generator (global `qrcode`).
export function qrSvg(text, cell = 6) {
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: cell, margin: 4, scalable: true });
}

export async function sha256hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
