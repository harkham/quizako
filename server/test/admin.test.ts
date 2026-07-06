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

describe('GET /api/admin/questions', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/questions' })).statusCode).toBe(401)
  })

  it('renvoie les parties et défis quotidiens avec leurs questions', async () => {
    db.prepare(
      "INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES ('ABCD', 'Espace', 1, 'finished', 2)"
    ).run()
    db.prepare(
      `INSERT INTO questions (game_id, idx, text, answer, accepted, domain) VALUES
       (1, 0, 'Planète rouge ?', 'Mars', '["mars"]', 'astronomie'),
       (1, 1, 'Étoile du système solaire ?', 'Le Soleil', '["soleil"]', 'astronomie')`
    ).run()
    db.prepare("INSERT INTO daily_challenges (date, theme, status) VALUES ('2026-07-06', 'Cinéma', 'ready')").run()
    db.prepare(
      "INSERT INTO daily_questions (date, idx, text, answer) VALUES ('2026-07-06', 0, 'Réalisateur de Vertigo ?', 'Hitchcock')"
    ).run()

    const res = await app.inject({ method: 'GET', url: '/api/admin/questions', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as {
      games: { code: string; theme: string; status: string; questions: { idx: number; text: string; answer: string }[] }[]
      daily: { date: string; theme: string; questions: { text: string }[] }[]
    }
    expect(body.games).toHaveLength(1)
    expect(body.games[0].code).toBe('ABCD')
    expect(body.games[0].questions.map((q) => q.answer)).toEqual(['Mars', 'Le Soleil'])
    expect(body.daily).toHaveLength(1)
    expect(body.daily[0].questions[0].text).toBe('Réalisateur de Vertigo ?')
  })
})

// Deux parties sur le même thème + un défi du jour, avec un fait répété et une réponse répétée.
function seedDuplicates(database: DB) {
  database
    .prepare(
      `INSERT INTO games (code, theme, theme_normalized, host_user_id, status, num_questions) VALUES
       ('AAAA', 'Espace', 'espace', 1, 'finished', 2),
       ('BBBB', 'Espace', 'espace', 1, 'finished', 2),
       ('CCCC', 'Cinéma', 'cinema', 1, 'finished', 1)`
    )
    .run()
  database
    .prepare(
      `INSERT INTO questions (game_id, idx, text, answer, fact_key, answer_normalized, domain) VALUES
       (1, 0, 'Planète rouge ?', 'Mars', 'mars|couleur|rouge', 'mars', 'sciences'),
       (1, 1, 'Étoile la plus proche ?', 'Le Soleil', 'soleil|proximite|terre', 'le soleil', 'sciences'),
       (2, 0, 'Quelle planète est surnommée la planète rouge ?', 'Mars', 'mars|couleur|rouge', 'mars', 'sciences'),
       (2, 1, 'Astre du jour ?', 'Le soleil', 'soleil|astre|jour', 'le soleil', 'sciences'),
       (3, 0, 'Réalisateur de Titanic ?', 'James Cameron', 'titanic|realisateur|james_cameron', 'james cameron', 'cinema')`
    )
    .run()
  database.prepare("INSERT INTO daily_challenges (date, theme, status) VALUES ('2026-07-06', 'Sciences', 'ready')").run()
  database
    .prepare(
      `INSERT INTO daily_questions (date, idx, text, answer, fact_key) VALUES
       ('2026-07-06', 0, 'La planète rouge du système solaire ?', 'Mars', 'mars|couleur|rouge')`
    )
    .run()
}

describe('GET /api/admin/search', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/search?q=mars' })).statusCode).toBe(401)
  })

  it('cherche dans texte, réponse et factKey, insensible aux accents, toutes sources confondues', async () => {
    seedDuplicates(db)
    const res = await app.inject({ method: 'GET', url: '/api/admin/search?q=' + encodeURIComponent('étoile'), headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { results } = res.json() as { results: { text: string; source: string }[] }
    expect(results).toHaveLength(1)
    expect(results[0].text).toBe('Étoile la plus proche ?')

    const byAnswer = await app.inject({ method: 'GET', url: '/api/admin/search?q=mars', headers: { cookie } })
    const answers = (byAnswer.json() as { results: { source: string }[] }).results
    expect(answers).toHaveLength(3)
    expect(answers.map((r) => r.source)).toContain('daily')
  })

  it('renvoie une liste vide pour une requête trop courte', async () => {
    seedDuplicates(db)
    const res = await app.inject({ method: 'GET', url: '/api/admin/search?q=m', headers: { cookie } })
    expect((res.json() as { results: unknown[] }).results).toEqual([])
  })
})

describe('POST /api/admin/reset', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/admin/reset' })).statusCode).toBe(401)
  })

  it('vide toutes les données mais conserve les comptes et remet le win_streak à zéro', async () => {
    seedDuplicates(db)
    db.prepare('INSERT INTO game_players (game_id, user_id, score) VALUES (1, 1, 42)').run()
    db.prepare("INSERT INTO answers (question_id, user_id, text, status, response_ms) VALUES (1, 1, 'Mars', 'correct', 1200)").run()
    db.prepare("INSERT INTO player_achievements (user_id, achievement_key, game_id) VALUES (1, 'win_streak_3', 1)").run()
    db.prepare("INSERT INTO daily_results (date, user_id, correct_count) VALUES ('2026-07-06', 1, 3)").run()
    db.prepare('UPDATE users SET win_streak = 4 WHERE id = 1').run()

    const res = await app.inject({ method: 'POST', url: '/api/admin/reset', headers: { cookie } })
    expect(res.statusCode).toBe(204)

    for (const table of [
      'games',
      'questions',
      'game_players',
      'answers',
      'player_achievements',
      'daily_challenges',
      'daily_questions',
      'daily_results',
    ]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 })
    }
    const user = db.prepare('SELECT pseudo, win_streak AS winStreak FROM users WHERE id = 1').get()
    expect(user).toEqual({ pseudo: 'alice', winStreak: 0 })
    // La session survit : l'utilisateur reste connecté après le reset.
    expect((await app.inject({ method: 'GET', url: '/api/admin/questions', headers: { cookie } })).statusCode).toBe(200)
  })
})

describe('GET /api/admin/duplicates', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/duplicates' })).statusCode).toBe(401)
  })

  it('groupe par factKey (toutes sources) et par réponse au sein du même thème', async () => {
    seedDuplicates(db)
    const res = await app.inject({ method: 'GET', url: '/api/admin/duplicates', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as {
      factKeys: { label: string; count: number; entries: { source: string }[] }[]
      answers: { label: string; count: number }[]
    }
    // "mars|couleur|rouge" apparaît dans 2 parties + 1 défi du jour.
    expect(body.factKeys).toHaveLength(1)
    expect(body.factKeys[0].label).toBe('mars|couleur|rouge')
    expect(body.factKeys[0].count).toBe(3)
    expect(body.factKeys[0].entries.map((e) => e.source).sort()).toEqual(['daily', 'game', 'game'])
    // « Mars » (2 fois sur le thème espace) et « Le soleil » (2 fois, casse différente,
    // libellé pris sur l'occurrence la plus récente) ; le « Mars » du défi (thème sciences)
    // ne rejoint pas le groupe du thème espace.
    expect(body.answers.map((g) => g.label).sort()).toEqual(['Espace · Le soleil', 'Espace · Mars'])
  })

  it('ne signale rien sans doublon', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/duplicates', headers: { cookie } })
    const body = res.json() as { factKeys: unknown[]; answers: unknown[] }
    expect(body.factKeys).toEqual([])
    expect(body.answers).toEqual([])
  })
})
