import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { isMatch } from './matching.js'
import { generateQuestions, type ExcludeHistory } from './generation.js'

const NUM_QUESTIONS = 10
const DEFAULT_THEME = 'Culture générale'
// Fenêtre d'anti-répétition : on interdit au défi du jour de retomber sur des faits/réponses
// déjà servis par les défis précédents ou par les parties classiques récentes.
const EXCLUDE_LIMIT = 200
// Garde-fou par question sur le temps envoyé par le client (30 s = durée d'une question de partie).
const MAX_QUESTION_MS = 30_000

type LeaderboardRow = { userId: number; pseudo: string; avatar: string; correctCount: number; totalMs: number }

// Verrou en mémoire : une seule génération par date, même si plusieurs joueurs ouvrent le défi
// simultanément (serveur mono-process, better-sqlite3 synchrone).
const generating = new Map<string, Promise<void>>()

// Clé du défi courant : le créneau court de midi à midi le lendemain. En reculant l'horloge de
// 12 h, tout instant du créneau retombe sur la date (locale) où il a démarré à midi ; dès que midi
// passe, la clé change et un nouveau défi est généré au premier appel.
function todayString(db: DB): string {
  return (db.prepare("SELECT date('now', 'localtime', '-12 hours') AS d").get() as { d: string }).d
}

function recentExclude(db: DB, date: string): ExcludeHistory {
  const dailyRows = db
    .prepare(
      `SELECT fact_key AS factKey, answer, accepted FROM daily_questions
       WHERE date != ? ORDER BY date DESC LIMIT ?`
    )
    .all(date, EXCLUDE_LIMIT) as { factKey: string; answer: string; accepted: string }[]
  // Décloisonnement : les questions des parties classiques comptent aussi comme déjà posées,
  // sinon le défi du jour peut resservir un fait sorti la veille en multijoueur.
  const gameRows = db
    .prepare(`SELECT fact_key AS factKey, answer, accepted FROM questions ORDER BY id DESC LIMIT ?`)
    .all(EXCLUDE_LIMIT) as { factKey: string; answer: string; accepted: string }[]
  const rows = [...dailyRows, ...gameRows]
  return {
    factKeys: [...new Set(rows.map((r) => r.factKey).filter(Boolean))],
    // Réponse canonique + variantes acceptées : « Corse » compte comme doublon de « La Corse ».
    answers: [...new Set(rows.flatMap((r) => [r.answer, ...(JSON.parse(r.accepted) as string[])]))],
  }
}

function dailyLeaderboard(db: DB, date: string): LeaderboardRow[] {
  return db
    .prepare(
      `SELECT r.user_id AS userId, u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar,
              r.correct_count AS correctCount, r.total_ms AS totalMs
       FROM daily_results r JOIN users u ON u.id = r.user_id
       WHERE r.date = ?
       ORDER BY r.correct_count DESC, r.total_ms ASC, r.played_at ASC`
    )
    .all(date) as LeaderboardRow[]
}

function rankOf(leaderboard: LeaderboardRow[], userId: number): number | null {
  const i = leaderboard.findIndex((p) => p.userId === userId)
  return i === -1 ? null : i + 1
}

// Génère et stocke le défi du jour au premier appel ; les appels suivants (ce jour-là) sortent
// immédiatement. Un échec de génération nettoie la ligne pour autoriser une nouvelle tentative.
async function ensureChallenge(db: DB, date: string): Promise<void> {
  const existing = db.prepare('SELECT status FROM daily_challenges WHERE date = ?').get(date) as
    | { status: string }
    | undefined
  if (existing?.status === 'ready') return
  const inFlight = generating.get(date)
  if (inFlight) return inFlight
  const task = (async () => {
    db.prepare(
      "INSERT OR IGNORE INTO daily_challenges (date, theme, status) VALUES (?, ?, 'generating')"
    ).run(date, DEFAULT_THEME)
    const status = (db.prepare('SELECT status FROM daily_challenges WHERE date = ?').get(date) as { status: string })
      .status
    if (status === 'ready') return
    const questions = await generateQuestions(null, NUM_QUESTIONS, recentExclude(db, date))
    const insert = db.prepare(
      'INSERT INTO daily_questions (date, idx, text, answer, accepted, fact_key) VALUES (?, ?, ?, ?, ?, ?)'
    )
    db.transaction(() => {
      questions.forEach((q, i) => insert.run(date, i, q.text, q.answer, JSON.stringify(q.accepted), q.factKey ?? ''))
      db.prepare("UPDATE daily_challenges SET status = 'ready' WHERE date = ?").run(date)
    })()
  })()
    .catch((err) => {
      db.prepare('DELETE FROM daily_questions WHERE date = ?').run(date)
      db.prepare("DELETE FROM daily_challenges WHERE date = ? AND status != 'ready'").run(date)
      throw err
    })
    .finally(() => generating.delete(date))
  generating.set(date, task)
  return task
}

export function registerDailyRoutes(app: FastifyInstance, db: DB) {
  // Défi du jour : le génère si besoin, puis renvoie soit les questions à jouer (sans réponses),
  // soit le récapitulatif complet si le joueur a déjà joué aujourd'hui.
  app.get('/api/daily/today', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const date = todayString(db)
    try {
      await ensureChallenge(db, date)
    } catch (err) {
      return reply.code(503).send({ error: err instanceof Error ? err.message : 'Génération du défi impossible.' })
    }
    const theme = (db.prepare('SELECT theme FROM daily_challenges WHERE date = ?').get(date) as { theme: string }).theme
    const leaderboard = dailyLeaderboard(db, date)
    const result = db
      .prepare('SELECT correct_count AS correctCount, total_ms AS totalMs FROM daily_results WHERE date = ? AND user_id = ?')
      .get(date, user.id) as { correctCount: number; totalMs: number } | undefined
    if (result) {
      const review = db
        .prepare('SELECT idx, text, answer FROM daily_questions WHERE date = ? ORDER BY idx')
        .all(date) as { idx: number; text: string; answer: string }[]
      return reply.send({
        date,
        theme,
        alreadyPlayed: true,
        total: review.length,
        result: { ...result, rank: rankOf(leaderboard, user.id) },
        review,
        leaderboard,
      })
    }
    const questions = db
      .prepare('SELECT id, idx, text FROM daily_questions WHERE date = ? ORDER BY idx')
      .all(date) as { id: number; idx: number; text: string }[]
    return reply.send({ date, theme, alreadyPlayed: false, total: questions.length, questions, leaderboard })
  })

  // Soumission (une seule par jour) : le serveur valide chaque réponse et calcule le score, pour
  // qu'un client ne puisse pas gonfler son résultat.
  app.post('/api/daily/submit', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const date = todayString(db)
    const ready = db.prepare("SELECT 1 FROM daily_challenges WHERE date = ? AND status = 'ready'").get(date)
    if (!ready) return reply.code(404).send({ error: "Le défi du jour n'est pas prêt." })
    if (db.prepare('SELECT 1 FROM daily_results WHERE date = ? AND user_id = ?').get(date, user.id)) {
      return reply.code(409).send({ error: 'Tu as déjà joué le défi du jour.' })
    }
    const body = (req.body ?? {}) as { answers?: { questionId?: unknown; text?: unknown; responseMs?: unknown }[] }
    const submitted = Array.isArray(body.answers) ? body.answers : []
    const questions = db
      .prepare('SELECT id, idx, text, answer, accepted FROM daily_questions WHERE date = ? ORDER BY idx')
      .all(date) as { id: number; idx: number; text: string; answer: string; accepted: string }[]

    let correctCount = 0
    let totalMs = 0
    const review = questions.map((q) => {
      const a = submitted.find((s) => Number(s.questionId) === q.id)
      const given = typeof a?.text === 'string' ? a.text : ''
      const ms = Number(a?.responseMs)
      if (Number.isFinite(ms) && ms > 0) totalMs += Math.min(ms, MAX_QUESTION_MS)
      const correct = isMatch(given, q.answer, JSON.parse(q.accepted) as string[])
      if (correct) correctCount++
      return { idx: q.idx, text: q.text, answer: q.answer, given, correct }
    })
    db.prepare('INSERT INTO daily_results (date, user_id, correct_count, total_ms) VALUES (?, ?, ?, ?)').run(
      date, user.id, correctCount, totalMs
    )
    const leaderboard = dailyLeaderboard(db, date)
    return reply.send({
      total: questions.length,
      result: { correctCount, totalMs, rank: rankOf(leaderboard, user.id) },
      review,
      leaderboard,
    })
  })

  // Récapitulatif des défis passés, avec le résultat et le rang du joueur pour chaque jour.
  app.get('/api/daily/history', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const rows = db
      .prepare(
        `SELECT c.date, c.theme,
                (SELECT COUNT(*) FROM daily_questions q WHERE q.date = c.date) AS total,
                (SELECT COUNT(*) FROM daily_results r WHERE r.date = c.date) AS players,
                mr.correct_count AS correctCount, mr.total_ms AS totalMs
         FROM daily_challenges c
         LEFT JOIN daily_results mr ON mr.date = c.date AND mr.user_id = ?
         WHERE c.status = 'ready'
         ORDER BY c.date DESC`
      )
      .all(user.id) as {
      date: string
      theme: string
      total: number
      players: number
      correctCount: number | null
      totalMs: number | null
    }[]
    const days = rows.map((row) => ({
      ...row,
      played: row.correctCount != null,
      rank: row.correctCount != null ? rankOf(dailyLeaderboard(db, row.date), user.id) : null,
    }))
    return reply.send({ days })
  })
}
