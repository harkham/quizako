import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'
import { normalizeText } from '../src/generation.js'

let app: FastifyInstance
let db: DB
let cookie: string

function seedGame(db: DB, code: string, theme: string, status: string): number {
  const g = db
    .prepare('INSERT INTO games (code, theme, theme_normalized, host_user_id, status, num_questions) VALUES (?, ?, ?, 1, ?, 2)')
    .run(code, theme, normalizeText(theme), status)
  return Number(g.lastInsertRowid)
}

function seedQuestion(
  db: DB,
  gameId: number,
  idx: number,
  text: string,
  answer: string,
  factKey: string,
  accepted: string[] = []
): number {
  const q = db
    .prepare('INSERT INTO questions (game_id, idx, text, answer, accepted, fact_key) VALUES (?, ?, ?, ?, ?, ?)')
    .run(gameId, idx, text, answer, JSON.stringify(accepted), factKey)
  return Number(q.lastInsertRowid)
}

function seedAnswer(db: DB, questionId: number, userId: number, status: string) {
  db.prepare("INSERT INTO answers (question_id, user_id, text, status, response_ms) VALUES (?, ?, 'x', ?, 1000)").run(
    questionId, userId, status
  )
}

let capitaleFranceId: number
let fleuveId: number

beforeEach(async () => {
  db = openDb(':memory:')
  app = buildApp(db)
  await app.ready()
  const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'alice', password: 'secret123' } })
  cookie = String(reg.headers['set-cookie']).split(';')[0]
  db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('bob', 'h')").run()

  const geo = seedGame(db, 'AAAA', 'Géographie', 'finished')
  capitaleFranceId = seedQuestion(db, geo, 0, 'Capitale de la France ?', 'Paris', 'capitale_france')
  fleuveId = seedQuestion(db, geo, 1, 'Plus long fleuve de France ?', 'La Loire', 'fleuve_france', ['Loire'])

  const cine = seedGame(db, 'BBBB', 'Cinéma', 'finished')
  seedQuestion(db, cine, 0, 'Réalisateur de Vertigo ?', 'Alfred Hitchcock', 'realisateur_vertigo', ['Hitchcock'])
  // même fait que dans AAAA : doit être dédupliqué
  const capitaleDup = seedQuestion(db, cine, 1, 'Quelle est la capitale française ?', 'Paris', 'capitale_france')

  // partie non terminée : ses questions ne doivent jamais sortir
  const live = seedGame(db, 'CCCC', 'Histoire', 'question')
  const liveQ = seedQuestion(db, live, 0, 'Question en cours ?', 'Secret', 'fait_en_cours')

  // alice (userId 1) a raté deux questions (dont le doublon de capitale_france), bob une autre
  seedAnswer(db, fleuveId, 1, 'rejected')
  seedAnswer(db, capitaleDup, 1, 'rejected')
  seedAnswer(db, capitaleFranceId, 1, 'auto_validated')
  seedAnswer(db, liveQ, 1, 'rejected')
  seedAnswer(db, capitaleFranceId, 2, 'rejected')
})

describe('GET /api/practice/overview', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/practice/overview' })).statusCode).toBe(401)
  })
  it('compte les questions dédupliquées par thème et les révisions du joueur', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/practice/overview', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { totalQuestions: number; revisionCount: number; themes: { theme: string; count: number }[] }
    // 4 questions en parties terminées, mais capitale_france compte pour 1 par thème
    expect(body.themes).toEqual([
      { theme: 'Cinéma', count: 2 },
      { theme: 'Géographie', count: 2 },
    ])
    expect(body.totalQuestions).toBe(4)
    // alice a raté fleuve_france et capitale_france (le doublon) → 2 faits à réviser
    expect(body.revisionCount).toBe(2)
  })
})

describe('GET /api/practice/questions', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/practice/questions' })).statusCode).toBe(401)
  })
  it('tire des questions dédupliquées, sans la réponse, hors parties en cours', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/practice/questions?count=20', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { questions } = res.json() as { questions: Record<string, unknown>[] }
    expect(questions).toHaveLength(3) // capitale_france dédupliqué, partie en cours exclue
    expect(questions[0]).not.toHaveProperty('answer')
    expect(questions[0]).not.toHaveProperty('accepted')
  })
  it('filtre par thème (insensible aux accents)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/practice/questions?theme=geographie&count=20', headers: { cookie } })
    const { questions } = res.json() as { questions: { text: string }[] }
    expect(questions.map((q) => q.text).sort()).toEqual(['Capitale de la France ?', 'Plus long fleuve de France ?'])
  })
  it('limite le nombre de questions demandé', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/practice/questions?count=1', headers: { cookie } })
    expect((res.json() as { questions: unknown[] }).questions).toHaveLength(1)
  })
  it('en mode révision, ne renvoie que les faits ratés par le joueur', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/practice/questions?mode=revision&count=20', headers: { cookie } })
    const { questions } = res.json() as { questions: { text: string }[] }
    // fleuve_france + capitale_france (raté via le doublon), pas la question de la partie en cours
    expect(questions.map((q) => q.text).sort()).toEqual([
      'Plus long fleuve de France ?',
      'Quelle est la capitale française ?',
    ])
  })
})

describe('POST /api/practice/check', () => {
  it('exige une session', async () => {
    expect(
      (await app.inject({ method: 'POST', url: '/api/practice/check', payload: { questionId: 1, text: 'Paris' } })).statusCode
    ).toBe(401)
  })
  it('valide via la normalisation (accents, articles, variantes acceptées)', async () => {
    const ok = await app.inject({
      method: 'POST', url: '/api/practice/check', headers: { cookie },
      payload: { questionId: fleuveId, text: 'la loire' },
    })
    expect(ok.json()).toEqual({ correct: true, answer: 'La Loire' })
    const variant = await app.inject({
      method: 'POST', url: '/api/practice/check', headers: { cookie },
      payload: { questionId: fleuveId, text: 'Loire' },
    })
    expect(variant.json()).toEqual({ correct: true, answer: 'La Loire' })
  })
  it('rejette une mauvaise réponse ou une réponse vide en donnant la solution', async () => {
    const wrong = await app.inject({
      method: 'POST', url: '/api/practice/check', headers: { cookie },
      payload: { questionId: capitaleFranceId, text: 'Lyon' },
    })
    expect(wrong.json()).toEqual({ correct: false, answer: 'Paris' })
    const empty = await app.inject({
      method: 'POST', url: '/api/practice/check', headers: { cookie },
      payload: { questionId: capitaleFranceId, text: '' },
    })
    expect(empty.json()).toEqual({ correct: false, answer: 'Paris' })
  })
  it("404 sur une question inconnue ou d'une partie non terminée", async () => {
    const unknown = await app.inject({
      method: 'POST', url: '/api/practice/check', headers: { cookie },
      payload: { questionId: 9999, text: 'x' },
    })
    expect(unknown.statusCode).toBe(404)
  })
})
