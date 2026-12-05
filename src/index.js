import { makePayload, verifyPayload, sha256hex, makeToken, verifyToken, timingSafeEqual } from './lib/crypto.js';
import { pickTurn, timeStatus, madridHHMM, validateRegistration, fakeGuests, TURN_TIMES } from './lib/logic.js';

const cfgOf = (env) => ({
  team: parseInt(env.TEAM || '29', 10),
  capacity: parseInt(env.CAPACITY || '185', 10),
  guestMax: parseInt(env.GUEST_MAX || '150', 10),
  enforceHours: env.ENFORCE_HOURS === '1',
  doorsOpen: env.DOORS_OPEN || '18:30',
  lateFrom: env.LATE_FROM || '19:00',
  lateUntil: env.LATE_UNTIL || '19:40',
});

const SEC = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: SEC });
const fail = (status, error, extra = {}) => json({ error, ...extra }, status);

const pub = (g) => ({ id: g.id, name: g.name, company: g.company, stripe: g.stripe, turn: g.turn, turnTime: TURN_TIMES[g.turn - 1], needs: g.needs || '', allergies: g.allergies || '' });

async function auth(env, request, need) {
  const h = request.headers.get('authorization') || '';
  const role = await verifyToken(env.SIGN_KEY, h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!role) return null;
  if (need === 'admin' && role !== 'admin') return null;
  return role;
}

async function tooMany(env, key, max, windowSec) {
  const since = Math.floor(Date.now() / 1000) - windowSec;
  await env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since).run();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at >= ?').bind(key, since).first();
  return r.n >= max;
}
const noteAttempt = (env, key) => env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(key, Math.floor(Date.now() / 1000)).run();

async function logEvent(env, { at, reader, kind, guestId = null, detail = '' }) {
  await env.DB.prepare('INSERT INTO events (at, reader, kind, guest_id, detail) VALUES (?, ?, ?, ?, ?)').bind(at, reader || '', kind, guestId, detail).run();
}

// Lectura d'un QR (o entrada manual). És l'únic lloc on es decideix si algú entra.
async function doScan(env, cfg, q) {
  const now = new Date();
  let at = q.at ? new Date(q.at) : now;
  if (Number.isNaN(at.getTime()) || at > now) at = now;
  const atIso = at.toISOString();
  const reader = String(q.reader || '?').slice(0, 12);
  const ev = (kind, guestId, detail) => logEvent(env, { at: atIso, reader, kind, guestId, detail });

  let id = q.guestId ?? null;
  if (id === null) {
    id = await verifyPayload(env.SIGN_KEY, q.payload);
    if (!id) { await ev('invalid', null, String(q.payload || '').slice(0, 40)); return { result: 'invalid' }; }
  }
  const g = await env.DB.prepare('SELECT * FROM guests WHERE id = ?').bind(id).first();
  if (!g) { await ev('nolist', null, 'id ' + id); return { result: 'nolist' }; }

  const ts = timeStatus(madridHHMM(at), cfg);
  if (ts === 'early') { await ev('early', g.id, ''); return { result: 'early', guest: pub(g), doorsOpen: cfg.doorsOpen }; }

  const prev = await env.DB.prepare('SELECT at, reader FROM checkins WHERE guest_id = ?').bind(g.id).first();
  if (prev) {
    await ev(q.offline ? 'conflict' : 'dup', g.id, JSON.stringify(prev));
    return { result: 'dup', guest: pub(g), first: prev, conflict: !!q.offline };
  }
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM checkins').first()).n;
  if (n + cfg.team >= cfg.capacity) { await ev('full', g.id, ''); return { result: 'full', guest: pub(g) }; }

  const method = q.guestId !== undefined && q.guestId !== null ? 'manual' : 'qr';
  const r = await env.DB.prepare('INSERT OR IGNORE INTO checkins (guest_id, at, reader, method, offline) VALUES (?, ?, ?, ?, ?)')
    .bind(g.id, atIso, reader, method, q.offline ? 1 : 0).run();
  if (r.meta.changes === 0) { // dos lectors han llegit el mateix QR alhora
    const first = await env.DB.prepare('SELECT at, reader FROM checkins WHERE guest_id = ?').bind(g.id).first();
    await ev('dup', g.id, JSON.stringify(first));
    return { result: 'dup', guest: pub(g), first };
  }
  await ev(method === 'manual' ? 'manual' : 'ok', g.id, q.offline ? 'offline' : '');
  return { result: ts === 'late' ? 'late' : 'ok', guest: pub(g), at: atIso, lateUntil: cfg.lateUntil, method };
}

// Tot el tauler surt d'una sola anada i tornada a D1 (batch): set consultes, una latència.
async function stats(env, cfg) {
  const t0 = Date.now();
  const q = (sql) => env.DB.prepare(sql);
  const [cIn, cTot, per, kinds, recent, arr, rd] = await env.DB.batch([
    q('SELECT COUNT(*) AS n FROM checkins'),
    q('SELECT COUNT(*) AS n FROM guests'),
    q('SELECT g.turn AS turn, COUNT(*) AS registered, COUNT(c.guest_id) AS inside FROM guests g LEFT JOIN checkins c ON c.guest_id = g.id GROUP BY g.turn'),
    q('SELECT kind, COUNT(*) AS n FROM events GROUP BY kind'),
    q('SELECT e.id, e.at, e.reader, e.kind, e.detail, g.name FROM events e LEFT JOIN guests g ON g.id = e.guest_id ORDER BY e.id DESC LIMIT 30'),
    q('SELECT at FROM checkins ORDER BY at'),
    q("SELECT reader, COUNT(*) AS n, SUM(kind IN ('dup','conflict','invalid','nolist','full')) AS bad, SUM(detail = 'offline') AS offline, MAX(at) AS last FROM events WHERE reader NOT IN ('', 'admin') GROUP BY reader ORDER BY reader"),
  ]);
  const dbMs = Date.now() - t0;
  const inside = cIn.results[0].n;
  const perTurn = [1, 2, 3, 4, 5].map((t) => { const r = per.results.find((x) => x.turn === t); return { turn: t, time: TURN_TIMES[t - 1], registered: r ? r.registered : 0, inside: r ? r.inside : 0 }; });
  return {
    inside, total: cTot.results[0].n, guestMax: cfg.guestMax, team: cfg.team, capacity: cfg.capacity, used: inside + cfg.team, perTurn,
    kinds: Object.fromEntries(kinds.results.map((k) => [k.kind, k.n])), recent: recent.results,
    arrivals: arr.results.map((r) => r.at), readers: rd.results, dbMs, now: new Date().toISOString(),
  };
}

const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (!env.SIGN_KEY || !env.STAFF_PIN || !env.ADMIN_PIN) return fail(500, 'config', { message: 'Falten els secrets SIGN_KEY, STAFF_PIN i ADMIN_PIN.' });
    const cfg = cfgOf(env);
    const m = request.method;
    const ip = request.headers.get('cf-connecting-ip') || 'local';
    let body = {};
    if (m === 'POST') { try { body = await request.json(); } catch { body = {}; } }

    try {
      if (path === '/api/health') return json({ ok: true });

      if (path === '/api/login' && m === 'POST') {
        if (await tooMany(env, 'l:' + ip, 10, 600)) return fail(429, 'massa-intents');
        const pin = String(body.pin || '');
        let role = null;
        if (timingSafeEqual(pin, env.ADMIN_PIN)) role = 'admin';
        else if (timingSafeEqual(pin, env.STAFF_PIN)) role = 'staff';
        if (!role) { await noteAttempt(env, 'l:' + ip); return fail(401, 'pin-incorrecte'); }
        return json({ role, token: await makeToken(env.SIGN_KEY, role), config: cfg });
      }

      if (path === '/api/register' && m === 'POST') {
        const err = validateRegistration(body);
        if (err.web) return json({ ok: true }); // trampa per a bots: es fa veure que ha anat bé
        if (Object.keys(err).length) return fail(400, 'dades', { fields: err });
        if (await tooMany(env, 'r:' + ip, 20, 3600)) return fail(429, 'massa-intents');
        await noteAttempt(env, 'r:' + ip);
        const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM guests').first()).n;
        if (count >= cfg.guestMax) return fail(409, 'ple');
        const rows = (await env.DB.prepare('SELECT turn, company FROM guests').all()).results;
        const turn = pickTurn(rows, body.company);
        if (!turn) return fail(409, 'ple');
        const nowIso = new Date().toISOString();
        let res;
        try {
          res = await env.DB.prepare('INSERT INTO guests (name, company, email, needs, allergies, turn, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(String(body.name).trim(), String(body.company).trim(), String(body.email).trim().toLowerCase(), String(body.needs || '').trim(), String(body.allergies || '').trim(), turn, nowIso, nowIso).run();
        } catch (e) {
          if (String(e).includes('UNIQUE')) return fail(409, 'ja-registrat');
          throw e;
        }
        const id = res.meta.last_row_id;
        const g = await env.DB.prepare('SELECT * FROM guests WHERE id = ?').bind(id).first();
        return json({ ok: true, payload: await makePayload(env.SIGN_KEY, id), guest: pub(g) }, 201);
      }

      if (path === '/api/ticket' && m === 'GET') {
        const id = await verifyPayload(env.SIGN_KEY, url.searchParams.get('p'));
        if (!id) return fail(404, 'no-trobat');
        const g = await env.DB.prepare('SELECT * FROM guests WHERE id = ?').bind(id).first();
        if (!g) return fail(404, 'no-trobat');
        const { needs, allergies, ...safe } = pub(g);
        return json({ guest: safe });
      }

      // A partir d'aquí cal estar identificat com a personal.
      const role = await auth(env, request, 'staff');
      if (!role) return fail(401, 'no-autoritzat');

      if (path === '/api/scan' && m === 'POST') return json(await doScan(env, cfg, { payload: body.payload, guestId: body.guestId ?? null, reader: body.reader, at: null, offline: false }));

      if (path === '/api/sync' && m === 'POST') {
        const items = Array.isArray(body.items) ? body.items.slice(0, 500) : [];
        const results = [];
        for (const it of items) results.push({ key: it.key, ...(await doScan(env, cfg, { payload: it.payload, guestId: it.guestId ?? null, reader: it.reader, at: it.at, offline: true })) });
        return json({ results });
      }

      if (path === '/api/roster' && m === 'GET') {
        const gs = (await env.DB.prepare('SELECT * FROM guests ORDER BY id').all()).results;
        const guests = [];
        for (const g of gs) guests.push({ h: await sha256hex(await makePayload(env.SIGN_KEY, g.id)), ...pub(g) });
        const cks = (await env.DB.prepare('SELECT guest_id, at, reader FROM checkins').all()).results;
        return json({ guests, checkins: Object.fromEntries(cks.map((c) => [c.guest_id, { at: c.at, reader: c.reader }])), config: cfg, generatedAt: new Date().toISOString() });
      }

      if (path === '/api/stats' && m === 'GET') {
        const s = await stats(env, cfg);
        const r = json(s); r.headers.set('server-timing', 'd1;desc="D1 batch";dur=' + s.dbMs); return r;
      }

      // Només administració.
      if (path.startsWith('/api/admin/') || path === '/api/export.csv' || path === '/api/guests') {
        if (!(await auth(env, request, 'admin'))) return fail(403, 'nomes-admin');

        if (path === '/api/guests' && m === 'GET') {
          const gs = (await env.DB.prepare('SELECT g.*, c.at AS in_at, c.reader AS in_reader FROM guests g LEFT JOIN checkins c ON c.guest_id = g.id ORDER BY g.id').all()).results;
          const out = [];
          for (const g of gs) out.push({ ...pub(g), email: g.email, isDemo: !!g.is_demo, inAt: g.in_at, inReader: g.in_reader, payload: await makePayload(env.SIGN_KEY, g.id) });
          return json({ guests: out });
        }
        if (path === '/api/admin/stripe' && m === 'POST') {
          if (!['vermella', 'ocre'].includes(body.stripe)) return fail(400, 'dades');
          await env.DB.prepare('UPDATE guests SET stripe = ? WHERE id = ?').bind(body.stripe, body.id).run();
          return json({ ok: true });
        }
        if (path === '/api/admin/seed' && m === 'POST') {
          const rows = (await env.DB.prepare('SELECT turn, company FROM guests').all()).results;
          const want = Math.max(0, Math.min(cfg.guestMax - rows.length, parseInt(body.n || cfg.guestMax, 10)));
          const stmts = []; const nowIso = new Date().toISOString();
          const existing = new Set((await env.DB.prepare('SELECT email FROM guests').all()).results.map((r) => r.email));
          let made = 0;
          for (const f of fakeGuests(cfg.guestMax)) {
            if (made >= want) break;
            if (existing.has(f.email)) continue;
            const turn = pickTurn(rows, f.company); if (!turn) break;
            rows.push({ turn, company: f.company });
            stmts.push(env.DB.prepare('INSERT INTO guests (name, company, email, needs, allergies, stripe, turn, consent_at, created_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)').bind(f.name, f.company, f.email, f.needs, f.allergies, f.stripe, turn, nowIso, nowIso));
            made++;
          }
          if (stmts.length) await env.DB.batch(stmts);
          return json({ ok: true, created: made });
        }
        if (path === '/api/admin/reset-checkins' && m === 'POST') {
          await env.DB.batch([env.DB.prepare('DELETE FROM checkins'), env.DB.prepare('DELETE FROM events')]);
          return json({ ok: true });
        }
        if (path === '/api/admin/erase' && m === 'POST') {
          if (body.confirm !== 'ESBORRAR') return fail(400, 'confirmacio');
          const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM guests').first()).n;
          await env.DB.batch([env.DB.prepare('DELETE FROM checkins'), env.DB.prepare('DELETE FROM guests'), env.DB.prepare('DELETE FROM events'), env.DB.prepare('DELETE FROM attempts'), env.DB.prepare("DELETE FROM sqlite_sequence WHERE name = 'guests'")]);
          await logEvent(env, { at: new Date().toISOString(), reader: 'admin', kind: 'erase', detail: n + ' registres esborrats' });
          return json({ ok: true, erased: n });
        }
        if (path === '/api/export.csv' && m === 'GET') {
          const rows = (await env.DB.prepare('SELECT e.at, e.reader, e.kind, e.detail, g.name, g.company FROM events e LEFT JOIN guests g ON g.id = e.guest_id ORDER BY e.id').all()).results;
          const head = ['hora (Madrid)', 'lector', 'resultat', 'nom', 'empresa', 'detall'].map(csvCell).join(';');
          const lines = rows.map((r) => [new Intl.DateTimeFormat('ca-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(r.at)), r.reader, r.kind, r.name, r.company, r.detail].map(csvCell).join(';'));
          return new Response('﻿' + [head, ...lines].join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="registre_accessos.csv"', 'cache-control': 'no-store' } });
        }
      }
      return fail(404, 'no-existeix');
    } catch (e) {
      console.error(e);
      return fail(500, 'error-intern');
    }
  },
};
