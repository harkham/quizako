import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { isMatch } from './matching.js'
import { getAnswerTolerance } from './settings.js'
import { normalizeText } from './generation.js'

// La même question (même fait) peut exister dans plusieurs parties : on déduplique par fact_key.
const DEDUP_KEY = "CASE WHEN q.fact_key != '' THEN q.fact_key ELSE 'q' || q.id END"

// Un fait est "à réviser" tant qu'il a une réponse rejetée plus récente que son dernier
// décompte en révision (revision_clears). Réussir en révision le retire de la liste ;
// le rater dans une partie ultérieure l'y fait réapparaître.
const REVISION_FROM = `
  FROM questions q
  JOIN games g ON g.id = q.game_id
  JOIN answers a ON a.question_id = q.id
  LEFT JOIN revision_clears rc ON rc.user_id = a.user_id AND rc.dedup_key = ${DEDUP_KEY}
  WHERE g.status = 'finished' AND a.user_id = ? AND a.status = 'rejected'
    AND a.id > COALESCE(rc.cleared_answer_id, 0)`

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
      .prepare(`SELECT COUNT(DISTINCT ${DEDUP_KEY}) AS count ${REVISION_FROM}`)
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
    const query = req.query as { mode?: string; theme?: string }
    const mode = query.mode === 'revision' ? 'revision' : 'training'
    const theme = normalizeText(query.theme ?? '')

    // Une seule question par fait (MAX(q.id) : version la plus récente), tirage aléatoire,
    // sans limite : on enchaîne toute la liste.
    const questions =
      mode === 'revision'
        ? (db
            .prepare(
              `SELECT MAX(q.id) AS id, q.text, g.theme, q.domain
               ${REVISION_FROM}
               GROUP BY ${DEDUP_KEY}
               ORDER BY RANDOM()`
            )
            .all(user.id) as { id: number; text: string; theme: string; domain: string }[])
        : (db
            .prepare(
              `SELECT MAX(q.id) AS id, q.text, g.theme, q.domain
               FROM questions q JOIN games g ON g.id = q.game_id
               WHERE g.status = 'finished' AND (? = '' OR g.theme_normalized = ?)
               GROUP BY ${DEDUP_KEY}
               ORDER BY RANDOM()`
            )
            .all(theme, theme) as { id: number; text: string; theme: string; domain: string }[])
    return reply.send({ questions })
  })

  app.post('/api/practice/check', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const body = (req.body ?? {}) as { questionId?: number; text?: string; mode?: string }
    const questionId = Number(body.questionId)
    if (!Number.isInteger(questionId)) return reply.code(400).send({ error: 'Question invalide.' })
    const question = db
      .prepare(
        `SELECT q.answer, q.accepted, ${DEDUP_KEY} AS dedupKey FROM questions q
         JOIN games g ON g.id = q.game_id
         WHERE q.id = ? AND g.status = 'finished'`
      )
      .get(questionId) as { answer: string; accepted: string; dedupKey: string } | undefined
    if (!question) return reply.code(404).send({ error: 'Question introuvable.' })
    const text = typeof body.text === 'string' ? body.text : ''
    const accepted = JSON.parse(question.accepted) as string[]
    const correct = isMatch(text, question.answer, accepted, getAnswerTolerance(db))
    // Bonne réponse en révision : on décompte le fait de la liste (jusqu'à sa prochaine
    // réponse rejetée, dont l'id dépassera cleared_answer_id).
    if (correct && body.mode === 'revision') {
      db.prepare(
        `INSERT INTO revision_clears (user_id, dedup_key, cleared_answer_id)
         SELECT ?, ?, COALESCE(MAX(a.id), 0)
         FROM answers a
         JOIN questions q ON q.id = a.question_id
         JOIN games g ON g.id = q.game_id
         WHERE g.status = 'finished' AND a.user_id = ? AND a.status = 'rejected'
           AND ${DEDUP_KEY} = ?
         ON CONFLICT(user_id, dedup_key) DO UPDATE SET cleared_answer_id = excluded.cleared_answer_id`
      ).run(user.id, question.dedupKey, user.id, question.dedupKey)
    }
    return reply.send({ correct, answer: question.answer })
  })
}
