import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'

let app: FastifyInstance
let db: DB
let cookie: string

function seedFinishedGame(db: DB, code: string, players: { userId: number; score: number; rank: number }[]) {
  const g = db
    .prepare("INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES (?, 'test', ?, 'finished', 2)")
    .run(code, players[0].userId)
  for (const p of players) {
    db.prepare('INSERT INTO game_players (game_id, user_id, score, rank) VALUES (?, ?, ?, ?)').run(
      Number(g.lastInsertRowid), p.userId, p.score, p.rank
    )
  }
}

beforeEach(async () => {
  db = openDb(':memory:')
  app = buildApp(db)
  await app.ready()
  const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'alice', password: 'secret123' } })
  cookie = String(reg.headers['set-cookie']).split(';')[0] // header brut : préserve la signature
  db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('bob', 'h')").run()
  seedFinishedGame(db, 'AAAA', [
    { userId: 1, score: 1800, rank: 1 },
    { userId: 2, score: 900, rank: 2 },
  ])
  seedFinishedGame(db, 'BBBB', [
    { userId: 2, score: 2000, rank: 1 },
    { userId: 1, score: 1500, rank: 2 },
  ])
  // partie non terminée : ne doit compter nulle part
  db.prepare("INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES ('CCCC', 'x', 1, 'lobby', 2)").run()
  db.prepare('INSERT INTO game_players (game_id, user_id, score) VALUES (3, 1, 0)').run()
})

describe('GET /api/history', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/history' })).statusCode).toBe(401)
  })
  it('liste les parties terminées du joueur', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/history', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { games } = res.json() as { games: { code: string; score: number; rank: number }[] }
    expect(games).toHaveLength(2)
    expect(games.map((g) => g.code).sort()).toEqual(['AAAA', 'BBBB'])
  })
})

describe('GET /api/leaderboard', () => {
  it('classe par score cumulé avec victoires', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/leaderboard' })
    expect(res.statusCode).toBe(200)
    const { players } = res.json() as { players: { pseudo: string; totalScore: number; wins: number; gamesPlayed: number }[] }
    expect(players[0]).toMatchObject({ pseudo: 'alice', totalScore: 3300, wins: 1, gamesPlayed: 2 })
    expect(players[1]).toMatchObject({ pseudo: 'bob', totalScore: 2900, wins: 1, gamesPlayed: 2 })
  })
})
