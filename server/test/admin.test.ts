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
    db.prepare("INSERT INTO revision_clears (user_id, dedup_key, cleared_answer_id) VALUES (1, 'mars', 1)").run()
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
      'revision_clears',
    ]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 })
    }
    const user = db.prepare('SELECT pseudo, win_streak AS winStreak FROM users WHERE id = 1').get()
    expect(user).toEqual({ pseudo: 'alice', winStreak: 0 })
    // La session survit : l'utilisateur reste connecté après le reset.
    expect((await app.inject({ method: 'GET', url: '/api/admin/questions', headers: { cookie } })).statusCode).toBe(200)
  })
})

describe('GET /api/admin/users', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/users' })).statusCode).toBe(401)
  })

  it('liste les comptes avec leurs stats', async () => {
    await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'bob', password: 'secret123' } })
    db.prepare(
      "INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES ('ABCD', 'Espace', 1, 'finished', 1)"
    ).run()
    db.prepare('INSERT INTO game_players (game_id, user_id, score) VALUES (1, 2, 10)').run()

    const res = await app.inject({ method: 'GET', url: '/api/admin/users', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { users } = res.json() as { users: { id: number; pseudo: string; gamesPlayed: number }[] }
    expect(users.map((u) => u.pseudo).sort()).toEqual(['alice', 'bob'])
    expect(users.find((u) => u.pseudo === 'bob')?.gamesPlayed).toBe(1)
    expect(users.find((u) => u.pseudo === 'alice')?.gamesPlayed).toBe(0)
  })
})

describe('DELETE /api/admin/users/:id', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'DELETE', url: '/api/admin/users/2' })).statusCode).toBe(401)
  })

  it('refuse de supprimer son propre compte', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/admin/users/1', headers: { cookie } })
    expect(res.statusCode).toBe(400)
  })

  it('renvoie 404 pour un compte inconnu', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/admin/users/99', headers: { cookie } })
    expect(res.statusCode).toBe(404)
  })

  it('supprime le compte, ses données et ses parties hébergées, sans toucher au reste', async () => {
    // bob (id 2) participe ; carol (id 3) héberge une partie avec bob.
    await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'bob', password: 'secret123' } })
    const regCarol = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'carol', password: 'secret123' } })
    const carolCookie = String(regCarol.headers['set-cookie']).split(';')[0]
    db.prepare(
      `INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES
       ('AAAA', 'Espace', 3, 'finished', 1), ('BBBB', 'Cinéma', 1, 'finished', 1)`
    ).run()
    db.prepare(
      `INSERT INTO questions (game_id, idx, text, answer) VALUES
       (1, 0, 'Planète rouge ?', 'Mars'), (2, 0, 'Réalisateur de Vertigo ?', 'Hitchcock')`
    ).run()
    db.prepare('INSERT INTO game_players (game_id, user_id, score) VALUES (1, 2, 10), (1, 3, 20), (2, 1, 30)').run()
    db.prepare(
      `INSERT INTO answers (question_id, user_id, text, status, response_ms) VALUES
       (1, 2, 'Mars', 'correct', 1000), (1, 3, 'Vénus', 'wrong', 2000), (2, 1, 'Hitchcock', 'correct', 1500)`
    ).run()
    db.prepare(
      `INSERT INTO player_achievements (user_id, achievement_key, game_id) VALUES
       (2, 'first_win', 1), (3, 'first_win', 1)`
    ).run()
    db.prepare("INSERT INTO daily_challenges (date, theme, status) VALUES ('2026-07-06', 'Sciences', 'ready')").run()
    db.prepare("INSERT INTO daily_results (date, user_id, correct_count) VALUES ('2026-07-06', 3, 5)").run()
    db.prepare("INSERT INTO revision_clears (user_id, dedup_key, cleared_answer_id) VALUES (3, 'mars', 2)").run()

    const res = await app.inject({ method: 'DELETE', url: '/api/admin/users/3', headers: { cookie } })
    expect(res.statusCode).toBe(204)

    expect(db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = 3').get()).toEqual({ n: 0 })
    // La partie hébergée par carol et tout son contenu ont disparu ; celle d'alice reste.
    expect(db.prepare('SELECT code FROM games').all()).toEqual([{ code: 'BBBB' }])
    expect(db.prepare('SELECT COUNT(*) AS n FROM questions').get()).toEqual({ n: 1 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM answers').get()).toEqual({ n: 1 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM game_players').get()).toEqual({ n: 1 })
    // Le succès de bob gagné dans la partie supprimée est conservé, détaché de la partie.
    expect(db.prepare('SELECT user_id AS userId, game_id AS gameId FROM player_achievements').all()).toEqual([
      { userId: 2, gameId: null },
    ])
    expect(db.prepare('SELECT COUNT(*) AS n FROM daily_results').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM revision_clears').get()).toEqual({ n: 0 })
    // La session de carol est invalidée.
    expect(
      (await app.inject({ method: 'GET', url: '/api/admin/questions', headers: { cookie: carolCookie } })).statusCode
    ).toBe(401)
  })
})

describe('GET /api/admin/db', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/db' })).statusCode).toBe(401)
  })

  it('liste les tables avec leurs colonnes et leur nombre de lignes', async () => {
    seedDuplicates(db)
    const res = await app.inject({ method: 'GET', url: '/api/admin/db', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { tables } = res.json() as {
      tables: { name: string; rowCount: number; columns: { name: string; type: string; pk: boolean }[] }[]
    }
    const names = tables.map((t) => t.name)
    for (const expected of ['users', 'games', 'questions', 'daily_questions']) expect(names).toContain(expected)
    const games = tables.find((t) => t.name === 'games')!
    expect(games.rowCount).toBe(3)
    expect(games.columns.map((c) => c.name)).toContain('code')
    expect(games.columns.find((c) => c.name === 'id')?.pk).toBe(true)
  })
})

describe('GET /api/admin/db/:table', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/db/users' })).statusCode).toBe(401)
  })

  it('refuse une table hors du schéma', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/db/nimporte_quoi', headers: { cookie } })
    expect(res.statusCode).toBe(404)
  })

  it('renvoie les lignes paginées, les plus récentes en premier', async () => {
    seedDuplicates(db)
    const res = await app.inject({ method: 'GET', url: '/api/admin/db/questions?limit=2&offset=1', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as {
      columns: { name: string }[]
      rows: { id: number; answer: string }[]
      total: number
      limit: number
      offset: number
    }
    expect(body.total).toBe(5)
    expect(body.limit).toBe(2)
    expect(body.offset).toBe(1)
    expect(body.columns.map((c) => c.name)).toContain('answer')
    // 5 questions insérées : ordre décroissant, la page saute la plus récente (id 5).
    expect(body.rows.map((r) => r.id)).toEqual([4, 3])
  })

  it('masque les colonnes sensibles', async () => {
    const users = await app.inject({ method: 'GET', url: '/api/admin/db/users', headers: { cookie } })
    expect((users.json() as { rows: { pseudo: string; password_hash: string }[] }).rows[0]).toMatchObject({
      pseudo: 'alice',
      password_hash: '•••',
    })
    const sessions = await app.inject({ method: 'GET', url: '/api/admin/db/sessions', headers: { cookie } })
    expect((sessions.json() as { rows: { token: string }[] }).rows[0].token).toBe('•••')
  })
})

describe('GET /api/admin/duplicates', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/duplicates' })).statusCode).toBe(401)
  })

  it('groupe par factKey et par réponse, toutes sources et tous thèmes confondus', async () => {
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
    // Contrat anti-répétition global : « Mars » regroupe les 2 parties ET le défi du jour
    // (3 occurrences, thèmes différents), « Le soleil » les 2 parties (casse différente,
    // libellé pris sur l'occurrence la plus récente).
    const answers = [...body.answers].sort((a, b) => a.label.localeCompare(b.label))
    expect(answers.map((g) => ({ label: g.label, count: g.count }))).toEqual([
      { label: 'Le soleil', count: 2 },
      { label: 'Mars', count: 3 },
    ])
  })

  it('ne signale rien sans doublon', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/duplicates', headers: { cookie } })
    const body = res.json() as { factKeys: unknown[]; answers: unknown[] }
    expect(body.factKeys).toEqual([])
    expect(body.answers).toEqual([])
  })
})

describe('réglages (/api/admin/settings)', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/settings' })).statusCode).toBe(401)
    expect(
      (await app.inject({ method: 'PUT', url: '/api/admin/settings', payload: { answerTolerance: 0 } })).statusCode
    ).toBe(401)
  })

  it('renvoie la tolérance par défaut (équilibrée) puis persiste la nouvelle valeur', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ answerTolerance: 1 })
    const put = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie },
      payload: { answerTolerance: 2 },
    })
    expect(put.statusCode).toBe(200)
    expect(put.json()).toEqual({ answerTolerance: 2 })
    const again = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie } })
    expect(again.json()).toEqual({ answerTolerance: 2 })
  })

  it('refuse une valeur hors 0, 1 ou 2', async () => {
    for (const answerTolerance of [5, -1, 1.5, 'large', null]) {
      const put = await app.inject({
        method: 'PUT',
        url: '/api/admin/settings',
        headers: { cookie },
        payload: { answerTolerance },
      })
      expect(put.statusCode).toBe(400)
    }
  })
})
