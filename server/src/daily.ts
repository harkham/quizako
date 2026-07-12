import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { isMatch } from './matching.js'
import { getAnswerTolerance } from './settings.js'
import { generateQuestions, type ExcludeHistory } from './generation.js'
import { checkNewlyUnlocked, type AchievementDef } from './achievements.js'

// Constantes du défi quotidien déplacées dans config.ts (préfixe DAILY_).
import {
  DAILY_NUM_QUESTIONS as NUM_QUESTIONS,
  DAILY_DEFAULT_THEME as DEFAULT_THEME,
  DAILY_EXCLUDE_LIMIT as EXCLUDE_LIMIT,
  DAILY_QUESTION_LIMIT_MS as QUESTION_LIMIT_MS,
  DAILY_SERVER_GRACE_MS as SERVER_GRACE_MS,
} from './config.js'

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

// Lundi de la semaine du défi courant : (jour de la semaine, dim=0…sam=6) → recule jusqu'au lundi.
function weekStart(db: DB, date: string): string {
  return (
    db
      .prepare("SELECT date(?, '-' || ((strftime('%w', ?) + 6) % 7) || ' days') AS d")
      .get(date, date) as { d: string }
  ).d
}

// Classement provisoire de la semaine : cumul des résultats quotidiens (points puis temps en
// départage) depuis le lundi jusqu'au défi courant inclus.
function weeklyLeaderboard(db: DB, date: string): LeaderboardRow[] {
  return db
    .prepare(
      `SELECT r.user_id AS userId, u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar,
              SUM(r.correct_count) AS correctCount, SUM(r.total_ms) AS totalMs
       FROM daily_results r JOIN users u ON u.id = r.user_id
       WHERE r.date >= ? AND r.date <= ?
       GROUP BY r.user_id
       ORDER BY correctCount DESC, totalMs ASC, MIN(r.played_at) ASC`
    )
    .all(weekStart(db, date), date) as LeaderboardRow[]
}

function rankOf(leaderboard: LeaderboardRow[], userId: number): number | null {
  const i = leaderboard.findIndex((p) => p.userId === userId)
  return i === -1 ? null : i + 1
}

// Veille d'une date YYYY-MM-DD (arithmétique UTC : pas de DST sur des dates sans heure).
function prevDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

// Jours consécutifs joués, en remontant depuis le défi courant inclus (son résultat vient
// d'être inséré). Les « jours » sont les clés de créneau midi-midi : des dates calendaires.
function dailyStreakOf(db: DB, userId: number, date: string): number {
  const played = new Set(
    (db.prepare('SELECT date FROM daily_results WHERE user_id = ?').all(userId) as { date: string }[]).map((r) => r.date)
  )
  let streak = 0
  for (let d = date; played.has(d); d = prevDay(d)) streak += 1
  return streak
}

// Hauts faits du défi quotidien, débloqués quand le résultat du jour vient d'être figé. Flux REST
// sans partie live : pas d'event socket, les déblocages sont renvoyés dans la réponse HTTP (le
// client les toaste lui-même). game_id reste NULL dans player_achievements.
function unlockDailyAchievements(
  db: DB,
  userId: number,
  date: string,
  correctCount: number,
  total: number
): Pick<AchievementDef, 'key' | 'label' | 'emoji' | 'tier'>[] {
  const alreadyUnlocked = new Set(
    (db.prepare('SELECT achievement_key FROM player_achievements WHERE user_id = ?').all(userId) as {
      achievement_key: string
    }[]).map((r) => r.achievement_key)
  )
  const dailyPlayed = (db.prepare('SELECT COUNT(*) AS n FROM daily_results WHERE user_id = ?').get(userId) as { n: number }).n
  const unlocked = checkNewlyUnlocked(
    {
      totalCorrect: 0,
      currentStreak: 0,
      dailyPlayed,
      dailyPerfect: total > 0 && correctCount >= total,
      dailyStreak: dailyStreakOf(db, userId, date),
    },
    alreadyUnlocked
  )
  const insert = db.prepare('INSERT INTO player_achievements (user_id, achievement_key) VALUES (?, ?)')
  for (const a of unlocked) insert.run(userId, a.key)
  return unlocked.map((a) => ({ key: a.key, label: a.label, emoji: a.emoji, tier: a.tier }))
}

// Correction complète du jour pour un joueur : chaque question avec sa réponse donnée (si le
// joueur a joué ce jour-là, sinon champs absents).
function reviewOf(db: DB, date: string, userId: number) {
  return db
    .prepare(
      `SELECT q.idx, q.text, q.answer, a.text AS given, a.correct
       FROM daily_questions q
       LEFT JOIN daily_answers a ON a.question_id = q.id AND a.user_id = ?
       WHERE q.date = ? ORDER BY q.idx`
    )
    .all(userId, date)
    .map((r) => {
      const row = r as { idx: number; text: string; answer: string; given: string | null; correct: number | null }
      return {
        idx: row.idx,
        text: row.text,
        answer: row.answer,
        ...(row.given !== null && { given: row.given, correct: row.correct === 1 }),
      }
    })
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
    const weekly = weeklyLeaderboard(db, date)
    const result = db
      .prepare('SELECT correct_count AS correctCount, total_ms AS totalMs FROM daily_results WHERE date = ? AND user_id = ?')
      .get(date, user.id) as { correctCount: number; totalMs: number } | undefined
    if (result) {
      const review = reviewOf(db, date, user.id)
      return reply.send({
        date,
        theme,
        alreadyPlayed: true,
        total: review.length,
        result: { ...result, rank: rankOf(leaderboard, user.id) },
        review,
        leaderboard,
        weekly,
      })
    }
    const questions = db
      .prepare('SELECT id, idx, text FROM daily_questions WHERE date = ? ORDER BY idx')
      .all(date) as { id: number; idx: number; text: string }[]
    // Réponses déjà enregistrées (partie interrompue) : le client reprend à la première question
    // sans réponse, avec le chrono cumulé déjà écoulé.
    const progress = db
      .prepare(
        'SELECT question_id AS questionId, response_ms AS responseMs FROM daily_answers WHERE date = ? AND user_id = ?'
      )
      .all(date, user.id) as { questionId: number; responseMs: number }[]
    return reply.send({
      date,
      theme,
      alreadyPlayed: false,
      total: questions.length,
      questions,
      leaderboard,
      weekly,
      answeredQuestionIds: progress.map((p) => p.questionId),
      elapsedMs: progress.reduce((sum, p) => sum + p.responseMs, 0),
    })
  })

  // Démarre le chrono d'une question : le client l'appelle juste avant d'afficher la question.
  // Le serveur horodate le début avec sa propre horloge (seule référence anti-triche) de façon
  // idempotente — un rechargement de page ne réinitialise pas le compte à rebours. Renvoie le temps
  // restant pour que le client affiche un compte à rebours cohérent (0 = question déjà expirée).
  app.post('/api/daily/start', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const date = todayString(db)
    const ready = db.prepare("SELECT 1 FROM daily_challenges WHERE date = ? AND status = 'ready'").get(date)
    if (!ready) return reply.code(404).send({ error: "Le défi du jour n'est pas prêt." })
    const questionId = Number((req.body as { questionId?: unknown })?.questionId)
    const question = db.prepare('SELECT id FROM daily_questions WHERE date = ? AND id = ?').get(date, questionId)
    if (!question) return reply.code(404).send({ error: 'Question introuvable.' })
    db.prepare(
      'INSERT OR IGNORE INTO daily_question_starts (date, user_id, question_id, started_at_ms) VALUES (?, ?, ?, ?)'
    ).run(date, user.id, questionId, Date.now())
    const start = db
      .prepare('SELECT started_at_ms AS ms FROM daily_question_starts WHERE date = ? AND user_id = ? AND question_id = ?')
      .get(date, user.id, questionId) as { ms: number }
    return reply.send({ remainingMs: Math.max(0, QUESTION_LIMIT_MS - (Date.now() - start.ms)) })
  })

  // Réponse à une question (une seule par question, verrouillée dès réception) : le serveur
  // valide et renvoie la correction immédiatement — sans risque de triche puisque la réponse du
  // joueur est déjà enregistrée. À la dernière question, il calcule et fige le résultat du jour.
  app.post('/api/daily/answer', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const date = todayString(db)
    const ready = db.prepare("SELECT 1 FROM daily_challenges WHERE date = ? AND status = 'ready'").get(date)
    if (!ready) return reply.code(404).send({ error: "Le défi du jour n'est pas prêt." })
    if (db.prepare('SELECT 1 FROM daily_results WHERE date = ? AND user_id = ?').get(date, user.id)) {
      return reply.code(409).send({ error: 'Tu as déjà joué le défi du jour.' })
    }
    const body = (req.body ?? {}) as { questionId?: unknown; text?: unknown; responseMs?: unknown; forfeit?: unknown }
    const question = db
      .prepare('SELECT id, answer, accepted FROM daily_questions WHERE date = ? AND id = ?')
      .get(date, Number(body.questionId)) as { id: number; answer: string; accepted: string } | undefined
    if (!question) return reply.code(404).send({ error: 'Question introuvable.' })
    if (
      db.prepare('SELECT 1 FROM daily_answers WHERE date = ? AND user_id = ? AND question_id = ?').get(date, user.id, question.id)
    ) {
      return reply.code(409).send({ error: 'Tu as déjà répondu à cette question.' })
    }
    const given = typeof body.text === 'string' ? body.text : ''
    const ms = Number(body.responseMs)
    const clampedMs = Number.isFinite(ms) && ms > 0 ? Math.min(ms, QUESTION_LIMIT_MS) : 0
    // Anti-triche : forfait signalé par le client (onglet masqué / perte de focus) OU expiration
    // tranchée par l'horloge serveur (jamais celle du client) à partir du début enregistré via
    // /start. Sans début enregistré (le client honnête l'appelle toujours) on ne pénalise pas.
    const forfeit = body.forfeit === true
    const start = db
      .prepare('SELECT started_at_ms AS ms FROM daily_question_starts WHERE date = ? AND user_id = ? AND question_id = ?')
      .get(date, user.id, question.id) as { ms: number } | undefined
    const expired = start ? Date.now() - start.ms > QUESTION_LIMIT_MS + SERVER_GRACE_MS : false
    const correct =
      !forfeit && !expired && isMatch(given, question.answer, JSON.parse(question.accepted) as string[], getAnswerTolerance(db))
    db.prepare(
      'INSERT INTO daily_answers (date, user_id, question_id, text, response_ms, correct) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(date, user.id, question.id, given, clampedMs, correct ? 1 : 0)

    const total = (db.prepare('SELECT COUNT(*) AS n FROM daily_questions WHERE date = ?').get(date) as { n: number }).n
    const answered = db
      .prepare('SELECT COUNT(*) AS n, SUM(correct) AS ok, SUM(response_ms) AS ms FROM daily_answers WHERE date = ? AND user_id = ?')
      .get(date, user.id) as { n: number; ok: number; ms: number }
    if (answered.n < total) {
      return reply.send({ correct, answer: question.answer, done: false })
    }
    // Dernière réponse : le résultat du jour est figé.
    db.prepare('INSERT INTO daily_results (date, user_id, correct_count, total_ms) VALUES (?, ?, ?, ?)').run(
      date, user.id, answered.ok, answered.ms
    )
    const leaderboard = dailyLeaderboard(db, date)
    return reply.send({
      correct,
      answer: question.answer,
      done: true,
      total,
      result: { correctCount: answered.ok, totalMs: answered.ms, rank: rankOf(leaderboard, user.id) },
      review: reviewOf(db, date, user.id),
      leaderboard,
      weekly: weeklyLeaderboard(db, date),
      achievements: unlockDailyAchievements(db, user.id, date, answered.ok, total),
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
