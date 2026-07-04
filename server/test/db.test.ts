import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../src/db.js'

describe('openDb', () => {
  it('crée toutes les tables du schéma', () => {
    const db = openDb(':memory:')
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => (r as { name: string }).name)
      .sort()
    expect(tables).toEqual(['answers', 'game_players', 'games', 'questions', 'sessions', 'users'])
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
})
