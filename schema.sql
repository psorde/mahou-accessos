-- Esquema de la base de dades (Cloudflare D1, que és SQLite).
CREATE TABLE IF NOT EXISTS guests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  company     TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE,
  needs       TEXT NOT NULL DEFAULT '',
  allergies   TEXT NOT NULL DEFAULT '',
  stripe      TEXT NOT NULL DEFAULT 'vermella' CHECK (stripe IN ('vermella','ocre')),
  turn        INTEGER NOT NULL CHECK (turn BETWEEN 1 AND 5),
  consent_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  is_demo     INTEGER NOT NULL DEFAULT 0
);
-- Una sola fila per convidat: la clau primària és el que impedeix entrar dues vegades.
CREATE TABLE IF NOT EXISTS checkins (
  guest_id    INTEGER PRIMARY KEY REFERENCES guests(id) ON DELETE CASCADE,
  at          TEXT NOT NULL,
  reader      TEXT NOT NULL,
  method      TEXT NOT NULL DEFAULT 'qr',
  offline     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT NOT NULL,
  reader      TEXT,
  kind        TEXT NOT NULL,
  guest_id    INTEGER,
  detail      TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS attempts (
  ip          TEXT NOT NULL,
  at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_id ON events(id DESC);
