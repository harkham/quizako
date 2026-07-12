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
      'fast_correct_1500',
      'fast_correct_1000',
      'streak_3',
      'streak_5',
      'streak_10',
      'total_correct_10',
      'total_correct_50',
      'total_correct_200',
      'total_correct_1000',
      'games_10',
      'games_50',
      'games_200',
      'total_score_2500',
      'total_score_10000',
      'total_score_50000',
      'first_win',
      'win_count_5',
      'win_count_20',
      'win_count_50',
      'win_streak_3',
      'win_streak_5',
      'win_streak_10',
      'perfect_game',
      'vote_validated',
      'joker_used',
      'no_joker_win',
      'rarity_win',
      'survival_win',
      'survival_win_10',
      'flawless_win',
      'board_win',
      'board_win_10',
      'steal_1',
      'steal_3',
      'bank_full',
      'run_streak_10',
      'run_correct_15',
      'clock_win',
      'clock_win_10',
      'clock_win_reserve',
      'clock_correct_10',
      'daily_first',
      'daily_10',
      'daily_50',
      'daily_perfect',
      'daily_streak_3',
      'daily_streak_7',
      'daily_streak_30',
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
