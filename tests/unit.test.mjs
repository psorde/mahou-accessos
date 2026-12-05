import test from 'node:test';
import assert from 'node:assert/strict';
import { makePayload, verifyPayload, sha256hex, makeToken, verifyToken } from '../src/lib/crypto.js';
import { pickTurn, timeStatus, validateRegistration, fakeGuests, TURN_SIZE } from '../src/lib/logic.js';

const KEY = 'clau-de-prova';
const CFG = { enforceHours: true, doorsOpen: '18:30', lateFrom: '19:00', lateUntil: '19:40' };

test('un QR signat es verifica i torna el mateix id', async () => {
  for (const id of [1, 7, 150, 99999]) assert.equal(await verifyPayload(KEY, await makePayload(KEY, id)), id);
});
test('un QR amb la signatura canviada o d\'un altre id no es verifica', async () => {
  const p = await makePayload(KEY, 5);
  assert.equal(await verifyPayload(KEY, p.slice(0, -1) + (p.endsWith('A') ? 'B' : 'A')), null);
  assert.equal(await verifyPayload(KEY, p.replace('MHU1.5.', 'MHU1.6.')), null);
  assert.equal(await verifyPayload('una-altra-clau', p), null);
  assert.equal(await verifyPayload(KEY, 'MHU-0001-ABCD'), null);
  assert.equal(await verifyPayload(KEY, ''), null);
});
test('el hash del QR és estable i no deixa veure el QR', async () => {
  const p = await makePayload(KEY, 3);
  assert.equal(await sha256hex(p), await sha256hex(p));
  assert.equal((await sha256hex(p)).length, 64);
});
test('els tokens caduquen i no es poden canviar de rol', async () => {
  const t = await makeToken(KEY, 'staff');
  assert.equal(await verifyToken(KEY, t), 'staff');
  assert.equal(await verifyToken(KEY, t.replace('staff', 'admin')), null);
  assert.equal(await verifyToken(KEY, await makeToken(KEY, 'admin', -10)), null);
});
test('els torns del taller queden equilibrats i mai passen de 30', () => {
  const rows = [];
  for (const g of fakeGuests(150)) rows.push({ company: g.company, turn: pickTurn(rows, g.company) });
  const per = [0, 0, 0, 0, 0]; rows.forEach((r) => per[r.turn - 1]++);
  assert.deepEqual(per, [30, 30, 30, 30, 30]);
  assert.equal(pickTurn(rows, 'Altra'), null);
  assert.ok(Math.max(...per) <= TURN_SIZE);
});
test('la mateixa empresa es reparteix entre torns', () => {
  const rows = [];
  for (let i = 0; i < 5; i++) rows.push({ company: 'Acme', turn: pickTurn(rows, 'Acme') });
  assert.deepEqual(rows.map((r) => r.turn).sort(), [1, 2, 3, 4, 5]);
});
test('regles d\'hora: abans d\'obrir, arribada tardana i normal', () => {
  assert.equal(timeStatus('18:10', CFG), 'early');
  assert.equal(timeStatus('18:30', CFG), 'normal');
  assert.equal(timeStatus('19:10', CFG), 'late');
  assert.equal(timeStatus('19:40', CFG), 'normal');
  assert.equal(timeStatus('18:10', { ...CFG, enforceHours: false }), 'normal');
});
test('validació del registre', () => {
  const ok = { name: 'Marta Soler', company: 'Cafès del Born', email: 'marta@exemple.cat', consent: true };
  assert.deepEqual(validateRegistration(ok), {});
  assert.ok(validateRegistration({ ...ok, consent: false }).consent);
  assert.ok(validateRegistration({ ...ok, email: 'no-és-un-correu' }).email);
  assert.ok(validateRegistration({ ...ok, web: 'spam' }).web);
});

test('convidats de prova amb casuístiques: accessibilitat, al·lèrgies, premsa i empreses repetides', () => {
  const g = fakeGuests(150);
  assert.ok(g.filter((x) => x.needs).length >= 20);
  assert.ok(g.filter((x) => x.allergies).length >= 25);
  assert.ok(g.some((x) => /sense gluten/i.test(x.allergies)));
  const press = g.filter((x) => x.stripe === 'ocre');
  assert.ok(press.length >= 7 && press.every((x) => x.company.startsWith('Premsa')));
  const byCo = {}; for (const x of g) byCo[x.company] = (byCo[x.company] || 0) + 1;
  assert.ok(Object.values(byCo).some((n) => n >= 5));
});
