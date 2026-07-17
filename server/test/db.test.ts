import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { openDb } from '../src/db.js'

describe('openDb', () => {
  it('crée toutes les tables du schéma', () => {
    const db = openDb(':memory:')
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => (r as { name: string }).name)
      .sort()
    expect(tables).toEqual([
      'answers',
      'daily_answers',
      'daily_challenges',
      'daily_question_starts',
      'daily_questions',
      'daily_results',
      'game_players',
      'games',
      'player_achievements',
      'questions',
      'revision_clears',
      'sessions',
      'settings',
      'users',
    ])
  })

  it('est idempotent (réouverture du même fichier)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'quiz-db-'))
    const path = join(dir, 'test.db')
    const db = openDb(path)
    db.exec("INSERT INTO users (pseudo, password_hash) VALUES ('a', 'h')")
    db.close()

    let db2: ReturnType<typeof openDb> | undefined
    expect(() => {
      db2 = openDb(path)
    }).not.toThrow()
    const users = db2!.prepare('SELECT pseudo FROM users').all()
    expect(users).toEqual([{ pseudo: 'a' }])
    db2!.close()

    rmSync(dir, { recursive: true, force: true })
  })

  it('ajoute mode, initial_ms et lives aux anciennes bases sans les perdre', () => {
    const dir = mkdtempSync(join(tmpdir(), 'quiz-db-'))
    const path = join(dir, 'test.db')
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        theme TEXT NOT NULL,
        host_user_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'generating',
        num_questions INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    legacy.exec("INSERT INTO games (code, theme, host_user_id, num_questions) VALUES ('AAAA', 't', 1, 5)")
    legacy.close()

    const db = openDb(path)
    const row = db.prepare('SELECT mode, initial_ms, lives FROM games WHERE code = ?').get('AAAA') as {
      mode: string
      initial_ms: number | null
      lives: number | null
    }
    expect(row).toEqual({ mode: 'normal', initial_ms: null, lives: null })
    db.close()

    rmSync(dir, { recursive: true, force: true })
  })

  it('ajoute theme_normalized, fact_key et answer_normalized aux anciennes bases sans les perdre', () => {
    const dir = mkdtempSync(join(tmpdir(), 'quiz-db-'))
    const path = join(dir, 'test.db')
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        theme TEXT NOT NULL,
        host_user_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'generating',
        num_questions INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id INTEGER NOT NULL,
        idx INTEGER NOT NULL,
        text TEXT NOT NULL,
        answer TEXT NOT NULL,
        accepted TEXT NOT NULL DEFAULT '[]'
      );
    `)
    legacy.exec("INSERT INTO games (code, theme, host_user_id, num_questions) VALUES ('AAAA', 't', 1, 5)")
    legacy.exec("INSERT INTO questions (game_id, idx, text, answer) VALUES (1, 0, 'Q ?', 'R')")
    legacy.close()

    const db = openDb(path)
    const gameRow = db.prepare('SELECT theme_normalized FROM games WHERE code = ?').get('AAAA') as {
      theme_normalized: string
    }
    expect(gameRow).toEqual({ theme_normalized: '' })
    const questionRow = db.prepare('SELECT fact_key, answer_normalized FROM questions WHERE idx = 0').get() as {
      fact_key: string
      answer_normalized: string
    }
    expect(questionRow).toEqual({ fact_key: '', answer_normalized: '' })
    db.close()

    rmSync(dir, { recursive: true, force: true })
  })

  it('ajoute la colonne image_url à questions', () => {
    const db = openDb(':memory:')
    const cols = (db.prepare('PRAGMA table_info(questions)').all() as { name: string }[]).map((c) => c.name)
    expect(cols).toContain('image_url')
  })
})
