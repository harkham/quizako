import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'

export function registerHistoryRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/history', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const games = db
      .prepare(
        `SELECT g.code, g.theme, g.created_at AS date, gp.score, gp.rank,
                (SELECT COUNT(*) FROM game_players x WHERE x.game_id = g.id) AS playerCount
         FROM game_players gp
         JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.status = 'finished'
         ORDER BY g.created_at DESC, g.id DESC`
      )
      .all(user.id)
    return reply.send({ games })
  })

  app.get('/api/leaderboard', async (_req, reply) => {
    const players = db
      .prepare(
        `SELECT u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar,
                SUM(gp.score) AS totalScore,
                COUNT(*) AS gamesPlayed,
                SUM(CASE WHEN gp.rank = 1 THEN 1 ELSE 0 END) AS wins
         FROM game_players gp
         JOIN games g ON g.id = gp.game_id AND g.status = 'finished'
         JOIN users u ON u.id = gp.user_id
         GROUP BY gp.user_id
         ORDER BY totalScore DESC`
      )
      .all()
    return reply.send({ players })
  })
}
