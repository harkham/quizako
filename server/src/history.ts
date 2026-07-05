import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'

export function registerHistoryRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/history', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const games = db
      .prepare(
        `SELECT g.id AS gameId, g.code, g.theme, g.created_at AS date, gp.score, gp.rank,
                (SELECT COUNT(*) FROM game_players x WHERE x.game_id = g.id) AS playerCount
         FROM game_players gp
         JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.status = 'finished'
         ORDER BY g.created_at DESC, g.id DESC`
      )
      .all(user.id) as {
      gameId: number
      code: string
      theme: string
      date: string
      score: number
      rank: number
      playerCount: number
    }[]
    const opponentsStmt = db.prepare(
      `SELECT u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar, u.win_streak AS winStreak
       FROM game_players gp JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ? AND gp.user_id != ?
       ORDER BY gp.rank`
    )
    return reply.send({
      games: games.map(({ gameId, ...g }) => ({ ...g, opponents: opponentsStmt.all(gameId, user.id) })),
    })
  })

  // Détail d'une partie terminée (questions + réponse de chaque joueur), réservé à ses participants.
  app.get('/api/history/:code', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const { code } = req.params as { code: string }
    const game = db
      .prepare(`SELECT id, code, theme, created_at AS date FROM games WHERE code = ? AND status = 'finished'`)
      .get(code) as { id: number; code: string; theme: string; date: string } | undefined
    if (!game) return reply.code(404).send({ error: 'Partie introuvable.' })
    const isParticipant = db
      .prepare('SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ?')
      .get(game.id, user.id)
    if (!isParticipant) return reply.code(403).send({ error: "Vous n'avez pas participé à cette partie." })

    const ranking = db
      .prepare(
        `SELECT gp.user_id AS userId, u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar, gp.score, gp.rank, u.win_streak AS winStreak
         FROM game_players gp JOIN users u ON u.id = gp.user_id
         WHERE gp.game_id = ? ORDER BY gp.rank`
      )
      .all(game.id) as { userId: number; pseudo: string; avatar: string; score: number; rank: number; winStreak: number }[]

    const rows = db
      .prepare(
        `SELECT q.idx, q.text, q.answer, a.user_id AS userId, a.text AS given, a.status, a.points, a.response_ms AS responseMs
         FROM questions q LEFT JOIN answers a ON a.question_id = q.id
         WHERE q.game_id = ? ORDER BY q.idx`
      )
      .all(game.id) as {
      idx: number
      text: string
      answer: string
      userId: number | null
      given: string | null
      status: string | null
      points: number | null
      responseMs: number | null
    }[]
    const questions = [...new Map(rows.map((r) => [r.idx, { text: r.text, answer: r.answer }]))].sort(
      (a, b) => a[0] - b[0]
    )
    const review = questions.map(([idx, q]) => ({
      index: idx,
      text: q.text,
      answer: q.answer,
      answers: ranking.map((p) => {
        const row = rows.find((r) => r.idx === idx && r.userId === p.userId)
        return {
          userId: p.userId,
          pseudo: p.pseudo,
          avatar: p.avatar,
          text: row?.given ?? '',
          correct: row?.status === 'auto_validated' || row?.status === 'vote_validated',
          points: row?.points ?? 0,
          responseMs: row?.responseMs ?? null,
        }
      }),
    }))

    return reply.send({ game: { code: game.code, theme: game.theme, date: game.date }, ranking, review })
  })

  app.get('/api/leaderboard', async (_req, reply) => {
    const players = db
      .prepare(
        `SELECT u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar, u.win_streak AS winStreak,
                SUM(gp.score) AS totalScore,
                COUNT(*) AS gamesPlayed,
                SUM(
                  CASE
                    WHEN gp.rank = 1 AND (SELECT COUNT(*) FROM game_players x WHERE x.game_id = g.id) > 1
                    THEN 1 ELSE 0
                  END
                ) AS wins
         FROM game_players gp
         JOIN games g ON g.id = gp.game_id AND g.status = 'finished'
         JOIN users u ON u.id = gp.user_id
         GROUP BY gp.user_id
         ORDER BY wins DESC, totalScore DESC`
      )
      .all() as { pseudo: string; avatar: string; winStreak: number; totalScore: number; gamesPlayed: number; wins: number }[]
    return reply.send({
      players: players.map((p) => ({ ...p, winRate: Math.round((p.wins / p.gamesPlayed) * 100) })),
    })
  })
}
