import Database from 'better-sqlite3'

export type DB = Database.Database

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pseudo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  theme TEXT NOT NULL,
  host_user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'generating',
  num_questions INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'normal',
  initial_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS game_players (
  game_id INTEGER NOT NULL REFERENCES games(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  score INTEGER NOT NULL DEFAULT 0,
  rank INTEGER,
  PRIMARY KEY (game_id, user_id)
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id),
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  answer TEXT NOT NULL,
  accepted TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  status TEXT NOT NULL,
  response_ms INTEGER NOT NULL,
  points INTEGER NOT NULL DEFAULT 0
);
`

export function openDb(path: string): DB {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  const gameColumns = (db.prepare('PRAGMA table_info(games)').all() as { name: string }[]).map((c) => c.name)
  if (!gameColumns.includes('mode')) db.exec("ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'normal'")
  if (!gameColumns.includes('initial_ms')) db.exec('ALTER TABLE games ADD COLUMN initial_ms INTEGER')
  return db
}
