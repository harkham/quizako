import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { normalizeText } from './generation.js'

const SEARCH_LIMIT = 100

// Une question à plat avec son contexte (partie ou défi du jour), pour la recherche et la
// détection de doublons sur la page de debug.
type QuestionEntry = {
  id: number
  source: 'game' | 'daily'
  gameCode: string | null
  theme: string
  themeNormalized: string
  date: string
  idx: number
  text: string
  answer: string
  factKey: string
  domain: string
}

function loadAllEntries(db: DB): QuestionEntry[] {
  const gameRows = db
    .prepare(
      `SELECT q.id, q.idx, q.text, q.answer, q.fact_key AS factKey, q.domain,
              g.code AS gameCode, g.theme, g.theme_normalized AS themeNormalized, g.created_at AS date
       FROM questions q JOIN games g ON g.id = q.game_id`
    )
    .all() as Omit<QuestionEntry, 'source'>[]
  const dailyRows = db
    .prepare(
      `SELECT dq.id, dq.idx, dq.text, dq.answer, dq.fact_key AS factKey, dq.date, dc.theme
       FROM daily_questions dq JOIN daily_challenges dc ON dc.date = dq.date`
    )
    .all() as { id: number; idx: number; text: string; answer: string; factKey: string; date: string; theme: string }[]
  return [
    ...gameRows.map((r) => ({ ...r, source: 'game' as const })),
    ...dailyRows.map((r) => ({
      ...r,
      source: 'daily' as const,
      gameCode: null,
      themeNormalized: normalizeText(r.theme),
      domain: '',
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
}

type DuplicateGroup = { label: string; count: number; entries: QuestionEntry[] }

function groupDuplicates(
  entries: QuestionEntry[],
  keyOf: (e: QuestionEntry) => string,
  labelOf: (entries: QuestionEntry[]) => string
): DuplicateGroup[] {
  const map = new Map<string, QuestionEntry[]>()
  for (const e of entries) {
    const key = keyOf(e)
    if (!key) continue
    map.set(key, [...(map.get(key) ?? []), e])
  }
  return [...map.values()]
    .filter((group) => group.length > 1)
    .map((group) => ({ label: labelOf(group), count: group.length, entries: group }))
    .sort((a, b) => b.count - a.count || (a.entries[0].date < b.entries[0].date ? 1 : -1))
}

// Page de debug (dev) : inspection des questions générées en base, ouverte à tout utilisateur connecté.
export function registerAdminRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/admin/questions', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })

    const games = db
      .prepare(
        `SELECT id, code, theme, status, mode, num_questions AS numQuestions, created_at AS date
         FROM games ORDER BY created_at DESC, id DESC LIMIT 50`
      )
      .all() as {
      id: number
      code: string
      theme: string
      status: string
      mode: string
      numQuestions: number
      date: string
    }[]
    const questionsStmt = db.prepare(
      `SELECT id, idx, text, answer, accepted, answer_normalized AS answerNormalized, domain, fact_key AS factKey
       FROM questions WHERE game_id = ? ORDER BY idx`
    )

    const daily = db
      .prepare(`SELECT date, theme, status FROM daily_challenges ORDER BY date DESC LIMIT 30`)
      .all() as { date: string; theme: string; status: string }[]
    const dailyQuestionsStmt = db.prepare(
      `SELECT id, idx, text, answer, accepted, fact_key AS factKey FROM daily_questions WHERE date = ? ORDER BY idx`
    )

    return reply.send({
      games: games.map(({ id, ...g }) => ({ ...g, questions: questionsStmt.all(id) })),
      daily: daily.map((d) => ({ ...d, questions: dailyQuestionsStmt.all(d.date) })),
    })
  })

  // Recherche plein texte insensible aux accents/casse (même normalisation que l'anti-répétition)
  // sur l'énoncé, la réponse et le factKey, toutes sources confondues.
  app.get('/api/admin/search', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const { q } = req.query as { q?: string }
    const needle = normalizeText(q ?? '')
    if (needle.length < 2) return reply.send({ results: [], truncated: false })
    const matches = loadAllEntries(db).filter((e) =>
      normalizeText(`${e.text} ${e.answer} ${e.factKey}`).includes(needle)
    )
    return reply.send({ results: matches.slice(0, SEARCH_LIMIT), truncated: matches.length > SEARCH_LIMIT })
  })

  // Remise à zéro complète de la base : tout est supprimé sauf les comptes joueurs (users,
  // sessions). Le win_streak, dérivé des parties, est remis à zéro. Les parties en cours en
  // mémoire ne sont pas touchées : à utiliser hors partie.
  app.post('/api/admin/reset', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    db.transaction(() => {
      // Ordre imposé par les clés étrangères : les tables filles d'abord.
      for (const table of [
        'revision_clears', // pointe (sans FK) vers answers : purgée avec, sinon la révision croit ces faits déjà revus
        'answers',
        'questions',
        'game_players',
        'player_achievements',
        'games',
        'daily_answers',
        'daily_results',
        'daily_questions',
        'daily_challenges',
      ]) {
        db.prepare(`DELETE FROM ${table}`).run()
      }
      db.prepare('UPDATE users SET win_streak = 0').run()
    })()
    return reply.code(204).send()
  })

  // Liste des comptes joueurs avec quelques stats, pour la page d'admin.
  app.get('/api/admin/users', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const users = db
      .prepare(
        `SELECT u.id, u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar, u.created_at AS createdAt,
                u.win_streak AS winStreak,
                (SELECT COUNT(*) FROM game_players gp WHERE gp.user_id = u.id) AS gamesPlayed
         FROM users u ORDER BY u.created_at DESC, u.id DESC`
      )
      .all()
    return reply.send({ users })
  })

  // Suppression définitive d'un compte et de toutes ses données. Les parties qu'il a hébergées
  // sont supprimées aussi (host_user_id est NOT NULL), y compris pour les autres participants ;
  // leurs succès gagnés dans ces parties sont conservés (game_id remis à NULL).
  app.delete('/api/admin/users/:id', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const id = Number((req.params as { id: string }).id)
    if (!Number.isInteger(id)) return reply.code(400).send({ error: 'Identifiant invalide.' })
    if (id === user.id) return reply.code(400).send({ error: 'Impossible de supprimer son propre compte.' })
    if (!db.prepare('SELECT id FROM users WHERE id = ?').get(id))
      return reply.code(404).send({ error: 'Compte introuvable.' })
    const hostedGames = 'SELECT id FROM games WHERE host_user_id = ?'
    db.transaction(() => {
      // Parties hébergées par le compte : les tables filles d'abord (clés étrangères).
      db.prepare(
        `DELETE FROM answers WHERE question_id IN (SELECT id FROM questions WHERE game_id IN (${hostedGames}))`
      ).run(id)
      db.prepare(`DELETE FROM questions WHERE game_id IN (${hostedGames})`).run(id)
      db.prepare(`DELETE FROM game_players WHERE game_id IN (${hostedGames})`).run(id)
      db.prepare(`UPDATE player_achievements SET game_id = NULL WHERE game_id IN (${hostedGames})`).run(id)
      db.prepare('DELETE FROM games WHERE host_user_id = ?').run(id)
      // Données propres au compte.
      for (const table of ['answers', 'game_players', 'player_achievements', 'revision_clears', 'daily_answers', 'daily_results', 'sessions']) {
        db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(id)
      }
      db.prepare('DELETE FROM users WHERE id = ?').run(id)
    })()
    return reply.code(204).send()
  })

  // Doublons vis-à-vis du contrat anti-répétition : même factKey (interdit globalement) ou même
  // réponse au sein d'un même thème. Les fenêtres d'exclusion étant bornées (800 factKeys, 100
  // réponses/thème), un doublon très espacé dans le temps peut être « normal » : les dates
  // affichées permettent d'en juger.
  app.get('/api/admin/duplicates', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const entries = loadAllEntries(db)
    return reply.send({
      factKeys: groupDuplicates(
        entries,
        (e) => normalizeText(e.factKey),
        (group) => group[0].factKey
      ),
      answers: groupDuplicates(
        entries,
        (e) => (normalizeText(e.answer) ? `${e.themeNormalized}|${normalizeText(e.answer)}` : ''),
        (group) => `${group[0].theme} · ${group[0].answer}`
      ),
    })
  })
}
