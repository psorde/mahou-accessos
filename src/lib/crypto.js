// Signatura i verificació dels QR, i tokens d'accés del personal.
// Només fa servir Web Crypto, que és a Cloudflare Workers i a Node 20+.
const enc = new TextEncoder();

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// QR personal: MHU1.<id en base 36>.<signatura de 10 bytes en base64url>
export async function makePayload(key, id) {
  const body = 'MHU1.' + Number(id).toString(36);
  const sig = (await hmac(key, body)).slice(0, 10);
  return body + '.' + b64url(sig);
}

// Retorna l'id si la signatura és vàlida i, si no, null.
export async function verifyPayload(key, payload) {
  const m = /^MHU1\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{14})$/.exec(String(payload || '').trim());
  if (!m) return null;
  const id = parseInt(m[1], 36);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const expected = await makePayload(key, id);
  return timingSafeEqual(expected, payload.trim()) ? id : null;
}

export async function sha256hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Token d'accés: <rol>.<caducitat en segons>.<signatura>
export async function makeToken(key, role, ttlSeconds = 12 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = role + '.' + exp;
  return body + '.' + b64url(await hmac(key + ':auth', body));
}

export async function verifyToken(key, token) {
  const m = /^(staff|admin)\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(token || ''));
  if (!m) return null;
  if (parseInt(m[2], 10) < Math.floor(Date.now() / 1000)) return null;
  const sig = b64url(await hmac(key + ':auth', m[1] + '.' + m[2]));
  return timingSafeEqual(sig, m[3]) ? m[1] : null;
}
