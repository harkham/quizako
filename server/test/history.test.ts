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
  // partie solo : rank = 1 mais ne doit pas compter comme une victoire
  seedFinishedGame(db, 'DDDD', [{ userId: 2, score: 5000, rank: 1 }])
  // 2e victoire d'alice avec un petit score : doit primer sur le score cumulé de bob
  seedFinishedGame(db, 'EEEE', [
    { userId: 1, score: 100, rank: 1 },
    { userId: 2, score: 50, rank: 2 },
  ])
})

describe('GET /api/history', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/history' })).statusCode).toBe(401)
  })
  it('liste les parties terminées du joueur', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/history', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { games } = res.json() as {
      games: { code: string; score: number; rank: number; opponents: { pseudo: string; avatar: string; winStreak: number }[] }[]
    }
    expect(games).toHaveLength(3)
    expect(games.map((g) => g.code).sort()).toEqual(['AAAA', 'BBBB', 'EEEE'])
    const aaaa = games.find((g) => g.code === 'AAAA')
    expect(aaaa?.opponents).toEqual([{ pseudo: 'bob', avatar: 'bob', winStreak: 0 }])
  })
})

describe('GET /api/history/:code', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/history/AAAA' })).statusCode).toBe(401)
  })
  it('404 si la partie est inconnue ou non terminée', async () => {
    expect(
      (await app.inject({ method: 'GET', url: '/api/history/ZZZZ', headers: { cookie } })).statusCode
    ).toBe(404)
    expect(
      (await app.inject({ method: 'GET', url: '/api/history/CCCC', headers: { cookie } })).statusCode
    ).toBe(404)
  })
  it("403 si l'utilisateur n'a pas participé à la partie", async () => {
    // DDDD n'a que bob (userId 2) comme joueur
    expect(
      (await app.inject({ method: 'GET', url: '/api/history/DDDD', headers: { cookie } })).statusCode
    ).toBe(403)
  })
  it('renvoie le classement et le détail des questions/réponses', async () => {
    const g = db.prepare("SELECT id FROM games WHERE code = 'AAAA'").get() as { id: number }
    const q = db
      .prepare(
        "INSERT INTO questions (game_id, idx, text, answer) VALUES (?, 0, 'Capitale de la France ?', 'Paris')"
      )
      .run(g.id)
    db.prepare(
      "INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, 1, 'Paris', 'auto_validated', 1200, 100)"
    ).run(Number(q.lastInsertRowid))
    db.prepare(
      "INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, 2, 'Lyon', 'rejected', 900, 0)"
    ).run(Number(q.lastInsertRowid))

    const res = await app.inject({ method: 'GET', url: '/api/history/AAAA', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as {
      game: { code: string; theme: string }
      ranking: { userId: number; pseudo: string; rank: number }[]
      review: { index: number; text: string; answer: string; answers: { pseudo: string; text: string; correct: boolean; points: number }[] }[]
    }
    expect(body.game.code).toBe('AAAA')
    expect(body.ranking.map((r) => r.pseudo)).toEqual(['alice', 'bob'])
    expect(body.review).toHaveLength(1)
    expect(body.review[0].answer).toBe('Paris')
    expect(body.review[0].answers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ pseudo: 'alice', text: 'Paris', correct: true, points: 100 }),
        expect.objectContaining({ pseudo: 'bob', text: 'Lyon', correct: false, points: 0 }),
      ])
    )
  })
})

describe('GET /api/leaderboard', () => {
  it('classe par nombre de victoires (le score cumulé ne sert que de départage)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/leaderboard' })
    expect(res.statusCode).toBe(200)
    const { players } = res.json() as {
      players: { pseudo: string; totalScore: number; wins: number; gamesPlayed: number; winRate: number }[]
    }
    // alice a 2 victoires (AAAA, EEEE) contre 1 pour bob (BBBB) : elle passe devant
    // malgré un score cumulé bien plus faible (3400 < 7950).
    expect(players[0]).toMatchObject({ pseudo: 'alice', totalScore: 3400, wins: 2, gamesPlayed: 3, winRate: 67 })
    // la victoire "solo" de bob (DDDD, seul dans la partie) ne compte pas comme une victoire.
    expect(players[1]).toMatchObject({ pseudo: 'bob', totalScore: 7950, wins: 1, gamesPlayed: 4, winRate: 25 })
  })
})
