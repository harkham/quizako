import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { ACHIEVEMENTS } from './achievements.js'

export function registerAchievementsRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/achievements', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const rows = db
      .prepare('SELECT achievement_key, unlocked_at FROM player_achievements WHERE user_id = ?')
      .all(user.id) as { achievement_key: string; unlocked_at: string }[]
    const unlockedAt = new Map(rows.map((r) => [r.achievement_key, r.unlocked_at]))
    const achievements = ACHIEVEMENTS.map((a) => ({
      key: a.key,
      label: a.label,
      emoji: a.emoji,
      tier: a.tier,
      description: a.description,
      unlockedAt: unlockedAt.get(a.key) ?? null,
    }))
    return reply.send({ achievements })
  })
}
