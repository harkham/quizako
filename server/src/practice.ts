import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { isMatch } from './matching.js'
import { normalizeText } from './generation.js'

const DEFAULT_COUNT = 10
const MAX_COUNT = 20

// La même question (même fait) peut exister dans plusieurs parties : on déduplique par fact_key.
const DEDUP_KEY = "CASE WHEN q.fact_key != '' THEN q.fact_key ELSE 'q' || q.id END"

export function registerPracticeRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/practice/overview', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const themes = db
      .prepare(
        `SELECT g.theme, COUNT(DISTINCT ${DEDUP_KEY}) AS count
         FROM questions q JOIN games g ON g.id = q.game_id
         WHERE g.status = 'finished'
         GROUP BY g.theme_normalized
         ORDER BY count DESC, g.theme`
      )
      .all() as { theme: string; count: number }[]
    const revision = db
      .prepare(
        `SELECT COUNT(DISTINCT ${DEDUP_KEY}) AS count
         FROM questions q
         JOIN games g ON g.id = q.game_id
         JOIN answers a ON a.question_id = q.id
         WHERE g.status = 'finished' AND a.user_id = ? AND a.status = 'rejected'`
      )
      .get(user.id) as { count: number }
    return reply.send({
      totalQuestions: themes.reduce((sum, t) => sum + t.count, 0),
      revisionCount: revision.count,
      themes,
    })
  })

  app.get('/api/practice/questions', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const query = req.query as { mode?: string; theme?: string; count?: string }
    const mode = query.mode === 'revision' ? 'revision' : 'training'
    const theme = normalizeText(query.theme ?? '')
    const parsed = Number(query.count ?? DEFAULT_COUNT)
    const count = Number.isFinite(parsed) ? Math.min(Math.max(Math.floor(parsed), 1), MAX_COUNT) : DEFAULT_COUNT

    // Une seule question par fait (MAX(q.id) : version la plus récente), tirage aléatoire.
    // Aucune écriture : l'entraînement ne pollue ni l'anti-répétition ni les stats.
    const questions =
      mode === 'revision'
        ? (db
            .prepare(
              `SELECT MAX(q.id) AS id, q.text, g.theme, q.domain
               FROM questions q
               JOIN games g ON g.id = q.game_id
               JOIN answers a ON a.question_id = q.id
               WHERE g.status = 'finished' AND a.user_id = ? AND a.status = 'rejected'
                 AND (? = '' OR g.theme_normalized = ?)
               GROUP BY ${DEDUP_KEY}
               ORDER BY RANDOM() LIMIT ?`
            )
            .all(user.id, theme, theme, count) as { id: number; text: string; theme: string; domain: string }[])
        : (db
            .prepare(
              `SELECT MAX(q.id) AS id, q.text, g.theme, q.domain
               FROM questions q JOIN games g ON g.id = q.game_id
               WHERE g.status = 'finished' AND (? = '' OR g.theme_normalized = ?)
               GROUP BY ${DEDUP_KEY}
               ORDER BY RANDOM() LIMIT ?`
            )
            .all(theme, theme, count) as { id: number; text: string; theme: string; domain: string }[])
    return reply.send({ questions })
  })

  app.post('/api/practice/check', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const body = (req.body ?? {}) as { questionId?: number; text?: string }
    const questionId = Number(body.questionId)
    if (!Number.isInteger(questionId)) return reply.code(400).send({ error: 'Question invalide.' })
    const question = db
      .prepare(
        `SELECT q.answer, q.accepted FROM questions q
         JOIN games g ON g.id = q.game_id
         WHERE q.id = ? AND g.status = 'finished'`
      )
      .get(questionId) as { answer: string; accepted: string } | undefined
    if (!question) return reply.code(404).send({ error: 'Question introuvable.' })
    const text = typeof body.text === 'string' ? body.text : ''
    const accepted = JSON.parse(question.accepted) as string[]
    return reply.send({ correct: isMatch(text, question.answer, accepted), answer: question.answer })
  })
}
