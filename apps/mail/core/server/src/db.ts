// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import Database from 'better-sqlite3'
import path from 'node:path'
import { config } from './config'

export const db = new Database(path.join(config.dataDir, 'danaco-mail.db'))
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT,
  pin_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  device_name TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  challenge TEXT NOT NULL,
  kind TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT '',
  reply_to TEXT NOT NULL DEFAULT '',
  imap_host TEXT NOT NULL, imap_port INTEGER NOT NULL, imap_secure INTEGER NOT NULL DEFAULT 1,
  smtp_host TEXT NOT NULL, smtp_port INTEGER NOT NULL, smtp_secure INTEGER NOT NULL DEFAULT 0, smtp_starttls INTEGER NOT NULL DEFAULT 1,
  username TEXT NOT NULL,
  secret_enc TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#0b3d2e',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  send_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sched_due ON scheduled_messages(status, send_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_accounts_user ON email_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_wac_user ON webauthn_credentials(user_id);
`)

// ---------- migracje addytywne (tylko dodawanie kolumn; istniejące dane nie są zmieniane) ----------
function hasColumn(table: string, col: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(c => c.name === col)
}
for (const [col, ddl] of [
  ['attempts', 'attempts INTEGER NOT NULL DEFAULT 0'],
  ['last_error', 'last_error TEXT'],
  ['retry_at', 'retry_at TEXT'],
  ['updated_at', 'updated_at TEXT'],
] as const) {
  if (!hasColumn('scheduled_messages', col)) db.exec(`ALTER TABLE scheduled_messages ADD COLUMN ${ddl}`)
}

// Gdy baza jest chwilowo zajęta (np. kopia), zapytanie czeka do 5 s zamiast kończyć się błędem SQLITE_BUSY.
db.pragma('busy_timeout = 5000')
db.pragma('synchronous = NORMAL')

/** Usuwa wygasłe sesje i wyzwania WebAuthn (wcześniej rosły bez końca). */
export function purgeExpired(): { sessions: number; challenges: number } {
  const now = new Date().toISOString()
  const s = db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now).changes
  const c = db.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').run(now).changes
  return { sessions: s, challenges: c }
}
