// Proves d'extrem a extrem contra un servidor en marxa (npm run dev). Fa servir les claus de .dev.vars.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePayload } from '../src/lib/crypto.js';

const BASE = process.env.BASE || 'http://localhost:8787';
const vars = Object.fromEntries(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => l.split('=')));
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j };
};
let admin, staff;

test('login: PIN correcte i incorrecte', async () => {
  assert.equal((await call('/api/login', { method: 'POST', body: { pin: 'xxxx' } })).status, 401);
  admin = (await call('/api/login', { method: 'POST', body: { pin: vars.ADMIN_PIN } })).body.token;
  staff = (await call('/api/login', { method: 'POST', body: { pin: vars.STAFF_PIN } })).body.token;
  assert.ok(admin && staff);
});
test('sense token no es pot veure res del personal', async () => {
  assert.equal((await call('/api/roster')).status, 401);
  assert.equal((await call('/api/stats', { token: 'staff.1.xx' })).status, 401);
  assert.equal((await call('/api/guests', { token: staff })).status, 403);
});
test('esborrar i registrar un convidat real', async () => {
  assert.equal((await call('/api/admin/erase', { method: 'POST', token: admin, body: { confirm: 'ESBORRAR' } })).body.ok, true);
  const bad = await call('/api/register', { method: 'POST', body: { name: 'A', company: '', email: 'x', consent: false } });
  assert.equal(bad.status, 400); assert.ok(bad.body.fields.consent);
  const r = await call('/api/register', { method: 'POST', body: { name: 'Marta Soler Puig', company: 'Cafès del Born', email: 'Marta@Exemple.cat', needs: 'Ruta sense esglaons', consent: true } });
  assert.equal(r.status, 201); assert.match(r.body.payload, /^MHU1\./);
  globalThis.P1 = r.body.payload;
  assert.equal((await call('/api/register', { method: 'POST', body: { name: 'Marta Soler', company: 'X', email: 'marta@exemple.cat', consent: true } })).status, 409);
  const t = await call('/api/ticket?p=' + encodeURIComponent(P1));
  assert.equal(t.body.guest.name, 'Marta Soler Puig'); assert.equal(t.body.guest.needs, undefined);
  assert.equal((await call('/api/ticket?p=' + encodeURIComponent(P1.slice(0, -1) + 'x'))).status, 404);
});
test('lectura: ok, repetit, falsificat, fora de llista', async () => {
  const a = await call('/api/scan', { method: 'POST', token: staff, body: { payload: P1, reader: 'A' } });
  assert.equal(a.body.result, 'ok'); assert.equal(a.body.guest.needs, 'Ruta sense esglaons');
  const b = await call('/api/scan', { method: 'POST', token: staff, body: { payload: P1, reader: 'B' } });
  assert.equal(b.body.result, 'dup'); assert.equal(b.body.first.reader, 'A');
  assert.equal((await call('/api/scan', { method: 'POST', token: staff, body: { payload: 'MHU1.1.AAAAAAAAAAAAAA', reader: 'A' } })).body.result, 'invalid');
  const ghost = await makePayload(vars.SIGN_KEY, 999);
  assert.equal((await call('/api/scan', { method: 'POST', token: staff, body: { payload: ghost, reader: 'A' } })).body.result, 'nolist');
});
test('dues lectures alhora del mateix QR: només una entra', async () => {
  const r = await call('/api/register', { method: 'POST', body: { name: 'Jordi Ferrer Vila', company: 'Grup Alba', email: 'jordi@exemple.cat', consent: true } });
  const rs = await Promise.all([1, 2, 3, 4].map((i) => call('/api/scan', { method: 'POST', token: staff, body: { payload: r.body.payload, reader: 'R' + i } })));
  const kinds = rs.map((x) => x.body.result).sort();
  assert.deepEqual(kinds, ['dup', 'dup', 'dup', 'ok']);
});
test('sincronització sense connexió: nova lectura i doble lectura', async () => {
  const r = await call('/api/register', { method: 'POST', body: { name: 'Laia Roca Mas', company: 'Bars del Port', email: 'laia@exemple.cat', consent: true } });
  const earlier = new Date(Date.now() - 60000).toISOString();
  const s = await call('/api/sync', { method: 'POST', token: staff, body: { items: [{ key: 'k1', payload: r.body.payload, reader: 'A', at: earlier }, { key: 'k2', payload: r.body.payload, reader: 'B', at: earlier }, { key: 'k3', payload: P1, reader: 'B', at: earlier }] } });
  assert.deepEqual(s.body.results.map((x) => x.result), ['ok', 'dup', 'dup']);
  assert.equal(s.body.results[1].conflict, true);
});
test('llista per al mode sense connexió: no porta el QR sinó el seu hash', async () => {
  const r = await call('/api/roster', { token: staff });
  assert.equal(r.body.guests.length, 3);
  assert.match(r.body.guests[0].h, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(r.body).includes(P1), false);
  assert.ok(r.body.checkins['1']);
});
test('convidats de prova, aforament i torns equilibrats', async () => {
  const s = await call('/api/admin/seed', { method: 'POST', token: admin, body: { n: 150 } });
  assert.equal(s.body.created, 147);
  const st = (await call('/api/stats', { token: staff })).body;
  assert.equal(st.total, 150); assert.deepEqual(st.perTurn.map((t) => t.registered), [30, 30, 30, 30, 30]);
  assert.equal((await call('/api/register', { method: 'POST', body: { name: 'Pau Gil Sanz', company: 'Z', email: 'pau@exemple.cat', consent: true } })).status, 409);
  assert.equal(st.used, st.inside + 29);
  assert.equal(st.arrivals.length, st.inside);
  assert.ok(st.readers.length >= 1 && typeof st.dbMs === 'number');
  const gl = (await call('/api/guests', { token: admin })).body.guests;
  assert.ok(gl.some((x) => x.needs) && gl.some((x) => x.allergies) && gl.some((x) => x.stripe === 'ocre'));
});
test('exportació CSV i esborrat RGPD', async () => {
  const c = await fetch(BASE + '/api/export.csv', { headers: { authorization: 'Bearer ' + admin } });
  const txt = await c.text(); assert.ok(txt.includes('Marta Soler Puig')); assert.ok(txt.includes('conflict'));
  assert.equal((await call('/api/admin/erase', { method: 'POST', token: admin, body: { confirm: 'no' } })).status, 400);
  const e = await call('/api/admin/erase', { method: 'POST', token: admin, body: { confirm: 'ESBORRAR' } });
  assert.equal(e.body.erased, 150);
  assert.equal((await call('/api/roster', { token: staff })).body.guests.length, 0);
});
test('límit d\'intents de PIN', async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await call('/api/login', { method: 'POST', body: { pin: 'mal' + i } });
  assert.equal(last.status, 429);
});
