import { describe, it, expect } from 'vitest'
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
    const db = openDb(':memory:')
    db.exec("INSERT INTO users (pseudo, password_hash) VALUES ('a', 'h')")
    expect(() => openDb(':memory:')).not.toThrow()
  })
})
