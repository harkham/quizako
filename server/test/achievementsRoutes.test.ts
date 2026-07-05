import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'

let app: FastifyInstance
let db: DB
let cookie: string

beforeEach(async () => {
  db = openDb(':memory:')
  app = buildApp(db)
  await app.ready()
  const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'alice', password: 'secret123' } })
  cookie = String(reg.headers['set-cookie']).split(';')[0]
})

describe('GET /api/achievements', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/achievements' })).statusCode).toBe(401)
  })

  it('liste le catalogue complet, tout verrouillé par défaut', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/achievements', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { achievements } = res.json() as { achievements: { key: string; unlockedAt: string | null }[] }
    expect(achievements.map((a) => a.key)).toEqual([
      'first_correct',
      'fast_correct',
      'streak_3',
      'total_correct_10',
      'first_win',
      'win_streak_3',
      'win_streak_5',
    ])
    expect(achievements.every((a) => a.unlockedAt === null)).toBe(true)
  })

  it('renvoie la date de déblocage pour un haut fait déjà obtenu', async () => {
    db.prepare("INSERT INTO player_achievements (user_id, achievement_key) VALUES (1, 'first_correct')").run()
    const res = await app.inject({ method: 'GET', url: '/api/achievements', headers: { cookie } })
    const { achievements } = res.json() as { achievements: { key: string; unlockedAt: string | null }[] }
    const first = achievements.find((a) => a.key === 'first_correct')!
    expect(first.unlockedAt).not.toBeNull()
    expect(achievements.find((a) => a.key === 'streak_3')!.unlockedAt).toBeNull()
  })
})
