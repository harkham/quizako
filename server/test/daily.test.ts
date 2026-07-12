import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'

// On mocke uniquement la génération (qui lance la CLI claude) et on garde le reste du module intact.
vi.mock('../src/generation.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/generation.js')>()
  return { ...actual, generateQuestions: vi.fn() }
})

import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'
import { generateQuestions } from '../src/generation.js'

const genMock = vi.mocked(generateQuestions)

let app: FastifyInstance
let db: DB
let cookie: string

// Même clé que le serveur : le créneau du défi va de midi à midi (horloge reculée de 12 h).
const today = (db: DB) => (db.prepare("SELECT date('now','localtime','-12 hours') AS d").get() as { d: string }).d

function seedChallenge(db: DB, date: string, status = 'ready', theme = 'Culture générale') {
  db.prepare('INSERT INTO daily_challenges (date, theme, status) VALUES (?, ?, ?)').run(date, theme, status)
}
function seedQuestion(db: DB, date: string, idx: number, text: string, answer: string, accepted: string[] = []) {
  return Number(
    db
      .prepare('INSERT INTO daily_questions (date, idx, text, answer, accepted, fact_key) VALUES (?, ?, ?, ?, ?, ?)')
      .run(date, idx, text, answer, JSON.stringify(accepted), `${answer}_key`).lastInsertRowid
  )
}
function seedResult(db: DB, date: string, userId: number, correct: number, totalMs: number) {
  db.prepare('INSERT INTO daily_results (date, user_id, correct_count, total_ms) VALUES (?, ?, ?, ?)').run(
    date, userId, correct, totalMs
  )
}

beforeEach(async () => {
  db = openDb(':memory:')
  app = buildApp(db)
  await app.ready()
  const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'alice', password: 'secret123' } })
  cookie = String(reg.headers['set-cookie']).split(';')[0]
  db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('bob', 'h')").run()
  genMock.mockReset()
})

describe('auth', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/daily/today' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/daily/answer' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'GET', url: '/api/daily/history' })).statusCode).toBe(401)
  })
})

describe('GET /api/daily/today — génération paresseuse', () => {
  it('génère le défi au premier appel, sans réponses, puis le sert depuis la base', async () => {
    genMock.mockResolvedValue([
      { text: 'Capitale de la France ?', answer: 'Paris', accepted: [], factKey: 'k1' },
      { text: 'Plus long fleuve ?', answer: 'La Loire', accepted: ['Loire'], factKey: 'k2' },
    ])
    const res = await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { alreadyPlayed: boolean; questions: Record<string, unknown>[]; total: number }
    expect(body.alreadyPlayed).toBe(false)
    expect(body.total).toBe(2)
    expect(body.questions).toHaveLength(2)
    expect(body.questions[0]).not.toHaveProperty('answer')
    expect(body.questions[0]).not.toHaveProperty('accepted')

    // second appel : pas de nouvelle génération
    await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })
    expect(genMock).toHaveBeenCalledTimes(1)
  })

  it('ne génère qu’une fois pour deux appels concurrents (verrou par date)', async () => {
    genMock.mockResolvedValue([{ text: 'Q ?', answer: 'A', accepted: [], factKey: 'k' }])
    await Promise.all([
      app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } }),
      app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } }),
    ])
    expect(genMock).toHaveBeenCalledTimes(1)
  })

  it('exclut les faits et réponses (avec variantes) des défis passés et des parties classiques', async () => {
    seedChallenge(db, '2020-01-01')
    seedQuestion(db, '2020-01-01', 0, 'Plus grande île de France métropolitaine ?', 'La Corse', ['Corse'])
    const gameId = Number(
      db.prepare("INSERT INTO games (code, theme, host_user_id, num_questions) VALUES ('ABCD', 'cinéma', 1, 1)").run()
        .lastInsertRowid
    )
    db.prepare(
      `INSERT INTO questions (game_id, idx, text, answer, accepted, fact_key, answer_normalized)
       VALUES (?, 0, 'Qui a réalisé Titanic ?', 'James Cameron', ?, 'titanic|realisateur|james_cameron', 'james cameron')`
    ).run(gameId, JSON.stringify(['Cameron']))
    genMock.mockResolvedValue([{ text: 'Q ?', answer: 'A', accepted: [], factKey: 'k' }])
    await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })
    expect(genMock).toHaveBeenCalledTimes(1)
    const exclude = genMock.mock.calls[0][2]!
    expect(exclude.factKeys).toContain('La Corse_key') // défi passé
    expect(exclude.factKeys).toContain('titanic|realisateur|james_cameron') // partie classique
    expect(exclude.answers).toEqual(expect.arrayContaining(['La Corse', 'Corse', 'James Cameron', 'Cameron']))
  })

  it('renvoie 503 et nettoie la ligne si la génération échoue (nouvelle tentative possible)', async () => {
    genMock.mockRejectedValueOnce(new Error('boom'))
    const fail = await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })
    expect(fail.statusCode).toBe(503)
    expect(db.prepare('SELECT COUNT(*) AS n FROM daily_challenges').get()).toEqual({ n: 0 })
    // retente et réussit
    genMock.mockResolvedValue([{ text: 'Q ?', answer: 'A', accepted: [], factKey: 'k' }])
    const ok = await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })
    expect(ok.statusCode).toBe(200)
  })
})

describe('POST /api/daily/answer', () => {
  let q1: number
  let q2: number
  beforeEach(() => {
    const d = today(db)
    seedChallenge(db, d)
    q1 = seedQuestion(db, d, 0, 'Capitale de la France ?', 'Paris')
    q2 = seedQuestion(db, d, 1, 'Plus long fleuve ?', 'La Loire', ['Loire'])
  })

  const answer = (questionId: number, text: string, responseMs: number) =>
    app.inject({ method: 'POST', url: '/api/daily/answer', headers: { cookie }, payload: { questionId, text, responseMs } })

  it('corrige chaque réponse à la volée et fige le résultat à la dernière', async () => {
    const r1 = await answer(q1, 'paris', 2000)
    expect(r1.statusCode).toBe(200)
    expect(r1.json()).toMatchObject({ correct: true, answer: 'Paris', done: false })
    // Le résultat du jour n'existe pas encore.
    expect(db.prepare('SELECT COUNT(*) AS n FROM daily_results').get()).toEqual({ n: 0 })
    // Partie interrompue : /today permet de reprendre avec le chrono cumulé.
    const mid = (await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })).json() as {
      alreadyPlayed: boolean
      answeredQuestionIds: number[]
      elapsedMs: number
    }
    expect(mid.alreadyPlayed).toBe(false)
    expect(mid.answeredQuestionIds).toEqual([q1])
    expect(mid.elapsedMs).toBe(2000)

    const r2 = await answer(q2, 'Lyon', 3000)
    expect(r2.statusCode).toBe(200)
    const body = r2.json() as {
      correct: boolean
      answer: string
      done: boolean
      result: { correctCount: number; totalMs: number; rank: number }
      review: { correct?: boolean }[]
    }
    expect(body).toMatchObject({ correct: false, answer: 'La Loire', done: true })
    expect(body.result).toMatchObject({ correctCount: 1, totalMs: 5000, rank: 1 })
    expect(body.review.map((r) => r.correct)).toEqual([true, false])

    const recap = (await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })).json() as {
      alreadyPlayed: boolean
      review: { given?: string }[]
    }
    expect(recap.alreadyPlayed).toBe(true)
    expect(recap.review.map((r) => r.given)).toEqual(['paris', 'Lyon'])
  })

  it('verrouille chaque réponse (pas de retentative) et refuse de jouer après le résultat', async () => {
    await answer(q1, 'paris', 1000)
    expect((await answer(q1, 'Marseille', 1000)).statusCode).toBe(409)
    await answer(q2, 'Loire', 1000)
    expect((await answer(q2, 'autre', 1000)).statusCode).toBe(409) // résultat déjà figé
  })

  const start = (questionId: number) =>
    app.inject({ method: 'POST', url: '/api/daily/start', headers: { cookie }, payload: { questionId } })

  it('marque la question fausse si le forfait est signalé (triche détectée), même réponse juste', async () => {
    const r = await app.inject({
      method: 'POST', url: '/api/daily/answer', headers: { cookie },
      payload: { questionId: q1, text: 'paris', responseMs: 1000, forfeit: true },
    })
    expect(r.statusCode).toBe(200)
    expect(r.json()).toMatchObject({ correct: false, answer: 'Paris', done: false })
  })

  it('marque la question fausse si la réponse arrive après le délai serveur (20 s + marge)', async () => {
    // /start horodate le début ; on recule le timestamp pour simuler une réponse tardive.
    await start(q1)
    db.prepare('UPDATE daily_question_starts SET started_at_ms = started_at_ms - ? WHERE question_id = ?').run(25_000, q1)
    const r = await answer(q1, 'paris', 1000)
    expect(r.json()).toMatchObject({ correct: false, answer: 'Paris' })
  })

  it('accepte la réponse juste dans le délai après /start, et /start est idempotent', async () => {
    const first = await start(q1)
    expect(first.statusCode).toBe(200)
    expect((first.json() as { remainingMs: number }).remainingMs).toBeGreaterThan(0)
    // Second /start (rechargement) : ne réinitialise pas le chrono.
    const before = (db.prepare('SELECT started_at_ms AS ms FROM daily_question_starts WHERE question_id = ?').get(q1) as { ms: number }).ms
    await start(q1)
    const after = (db.prepare('SELECT started_at_ms AS ms FROM daily_question_starts WHERE question_id = ?').get(q1) as { ms: number }).ms
    expect(after).toBe(before)
    expect((await answer(q1, 'paris', 1000)).json()).toMatchObject({ correct: true })
  })

  it('débloque les hauts faits du défi en figeant le résultat (premier défi, sans-faute)', async () => {
    await answer(q1, 'paris', 1000)
    const r = await answer(q2, 'Loire', 1000)
    const { achievements } = r.json() as { achievements: { key: string }[] }
    expect(achievements.map((a) => a.key)).toEqual(expect.arrayContaining(['daily_first', 'daily_perfect']))
    const rows = db.prepare('SELECT achievement_key FROM player_achievements WHERE user_id = 1').all() as {
      achievement_key: string
    }[]
    expect(rows.map((row) => row.achievement_key)).toEqual(expect.arrayContaining(['daily_first', 'daily_perfect']))
  })

  it('pas de « Journée parfaite » avec une erreur, pas de re-déblocage d’un haut fait déjà obtenu', async () => {
    db.prepare("INSERT INTO player_achievements (user_id, achievement_key) VALUES (1, 'daily_first')").run()
    await answer(q1, 'paris', 1000)
    const r = await answer(q2, 'Lyon', 1000)
    const { achievements } = r.json() as { achievements: { key: string }[] }
    expect(achievements.map((a) => a.key)).not.toContain('daily_perfect')
    expect(achievements.map((a) => a.key)).not.toContain('daily_first')
  })

  it('débloque « Trois jours de suite » quand les deux veilles ont été jouées', async () => {
    const d = today(db)
    const dayBefore = (n: number) =>
      (db.prepare("SELECT date(?, '-' || ? || ' days') AS d").get(d, n) as { d: string }).d
    seedChallenge(db, dayBefore(1))
    seedChallenge(db, dayBefore(2))
    seedResult(db, dayBefore(1), 1, 3, 10_000)
    seedResult(db, dayBefore(2), 1, 2, 12_000)
    await answer(q1, 'paris', 1000)
    const r = await answer(q2, 'Loire', 1000)
    const { achievements } = r.json() as { achievements: { key: string }[] }
    expect(achievements.map((a) => a.key)).toContain('daily_streak_3')
    expect(achievements.map((a) => a.key)).not.toContain('daily_streak_7')
  })

  it('un trou dans la série remet le compteur à zéro (pas de haut fait de série)', async () => {
    const d = today(db)
    const dayBefore = (n: number) =>
      (db.prepare("SELECT date(?, '-' || ? || ' days') AS d").get(d, n) as { d: string }).d
    // Avant-veille jouée mais pas la veille : série de 1 seulement.
    seedChallenge(db, dayBefore(2))
    seedResult(db, dayBefore(2), 1, 2, 12_000)
    await answer(q1, 'paris', 1000)
    const r = await answer(q2, 'Loire', 1000)
    const { achievements } = r.json() as { achievements: { key: string }[] }
    expect(achievements.map((a) => a.key)).not.toContain('daily_streak_3')
  })

  it('404 si le défi n’est pas prêt ou si la question n’est pas celle du jour', async () => {
    expect((await answer(999_999, 'x', 1000)).statusCode).toBe(404)
    const fresh = openDb(':memory:')
    const freshApp = buildApp(fresh)
    await freshApp.ready()
    const reg = await freshApp.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'zoe', password: 'secret123' } })
    const c = String(reg.headers['set-cookie']).split(';')[0]
    const res = await freshApp.inject({
      method: 'POST', url: '/api/daily/answer', headers: { cookie: c },
      payload: { questionId: 1, text: 'x', responseMs: 1000 },
    })
    expect(res.statusCode).toBe(404)
  })
})

describe('classement et historique', () => {
  it('classe par bonnes réponses puis par temps, et surligne l’utilisateur via son rang', async () => {
    const d = today(db)
    seedChallenge(db, d)
    seedQuestion(db, d, 0, 'Q ?', 'A')
    seedResult(db, d, 2, 3, 8000) // bob : 3 bonnes, 8 s
    seedResult(db, d, 1, 3, 5000) // alice : 3 bonnes, 5 s → devant bob
    const res = await app.inject({ method: 'GET', url: '/api/daily/today', headers: { cookie } })
    const body = res.json() as { alreadyPlayed: boolean; result: { rank: number }; leaderboard: { pseudo: string }[] }
    expect(body.alreadyPlayed).toBe(true)
    expect(body.leaderboard.map((p) => p.pseudo)).toEqual(['alice', 'bob'])
    expect(body.result.rank).toBe(1)
  })

  it('récapitule les jours passés avec le résultat et le rang du joueur', async () => {
    seedChallenge(db, '2020-01-01')
    seedQuestion(db, '2020-01-01', 0, 'Q ?', 'A')
    seedResult(db, '2020-01-01', 1, 4, 6000)
    seedResult(db, '2020-01-01', 2, 5, 9000) // bob devant
    const res = await app.inject({ method: 'GET', url: '/api/daily/history', headers: { cookie } })
    const { days } = res.json() as { days: { date: string; played: boolean; rank: number | null; players: number; correctCount: number | null }[] }
    const day = days.find((x) => x.date === '2020-01-01')!
    expect(day.played).toBe(true)
    expect(day.rank).toBe(2)
    expect(day.players).toBe(2)
    expect(day.correctCount).toBe(4)
  })
})
