import Database from 'better-sqlite3'

export type DB = Database.Database

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pseudo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  avatar TEXT,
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
  theme_normalized TEXT NOT NULL DEFAULT '',
  host_user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'generating',
  num_questions INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'normal',
  initial_ms INTEGER,
  lives INTEGER,
  jokers_config TEXT,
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
  accepted TEXT NOT NULL DEFAULT '[]',
  fact_key TEXT NOT NULL DEFAULT '',
  answer_normalized TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT ''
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
CREATE TABLE IF NOT EXISTS player_achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  achievement_key TEXT NOT NULL,
  game_id INTEGER REFERENCES games(id),
  unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, achievement_key)
);
CREATE TABLE IF NOT EXISTS daily_challenges (
  date TEXT PRIMARY KEY,
  theme TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'generating',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS daily_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL REFERENCES daily_challenges(date),
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  answer TEXT NOT NULL,
  accepted TEXT NOT NULL DEFAULT '[]',
  fact_key TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS revision_clears (
  user_id INTEGER NOT NULL REFERENCES users(id),
  dedup_key TEXT NOT NULL,
  cleared_answer_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, dedup_key)
);
CREATE TABLE IF NOT EXISTS daily_answers (
  date TEXT NOT NULL REFERENCES daily_challenges(date),
  user_id INTEGER NOT NULL REFERENCES users(id),
  question_id INTEGER NOT NULL REFERENCES daily_questions(id),
  text TEXT NOT NULL,
  response_ms INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  PRIMARY KEY (date, user_id, question_id)
);
CREATE TABLE IF NOT EXISTS daily_results (
  date TEXT NOT NULL REFERENCES daily_challenges(date),
  user_id INTEGER NOT NULL REFERENCES users(id),
  correct_count INTEGER NOT NULL,
  total_ms INTEGER NOT NULL DEFAULT 0,
  played_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (date, user_id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_question_starts (
  date TEXT NOT NULL REFERENCES daily_challenges(date),
  user_id INTEGER NOT NULL REFERENCES users(id),
  question_id INTEGER NOT NULL REFERENCES daily_questions(id),
  started_at_ms INTEGER NOT NULL,
  PRIMARY KEY (date, user_id, question_id)
);
`

export function openDb(path: string): DB {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  const userColumns = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name)
  if (!userColumns.includes('avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT')
  if (!userColumns.includes('win_streak')) db.exec('ALTER TABLE users ADD COLUMN win_streak INTEGER NOT NULL DEFAULT 0')
  const gameColumns = (db.prepare('PRAGMA table_info(games)').all() as { name: string }[]).map((c) => c.name)
  if (!gameColumns.includes('mode')) db.exec("ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'normal'")
  if (!gameColumns.includes('initial_ms')) db.exec('ALTER TABLE games ADD COLUMN initial_ms INTEGER')
  if (!gameColumns.includes('lives')) db.exec('ALTER TABLE games ADD COLUMN lives INTEGER')
  if (!gameColumns.includes('theme_normalized')) db.exec("ALTER TABLE games ADD COLUMN theme_normalized TEXT NOT NULL DEFAULT ''")
  if (!gameColumns.includes('jokers_config')) db.exec('ALTER TABLE games ADD COLUMN jokers_config TEXT')
  const questionColumns = (db.prepare('PRAGMA table_info(questions)').all() as { name: string }[]).map((c) => c.name)
  if (!questionColumns.includes('fact_key')) db.exec("ALTER TABLE questions ADD COLUMN fact_key TEXT NOT NULL DEFAULT ''")
  if (!questionColumns.includes('answer_normalized'))
    db.exec("ALTER TABLE questions ADD COLUMN answer_normalized TEXT NOT NULL DEFAULT ''")
  if (!questionColumns.includes('domain')) db.exec("ALTER TABLE questions ADD COLUMN domain TEXT NOT NULL DEFAULT ''")
  if (!questionColumns.includes('image_url')) db.exec("ALTER TABLE questions ADD COLUMN image_url TEXT NOT NULL DEFAULT ''")
  db.exec('CREATE INDEX IF NOT EXISTS idx_games_theme_normalized ON games(theme_normalized)')
  return db
}
