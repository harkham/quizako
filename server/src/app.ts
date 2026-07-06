import fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import type { DB } from './db.js'
import { registerAuthRoutes } from './auth.js'
import { registerHistoryRoutes } from './history.js'
import { registerAchievementsRoutes } from './achievementsRoutes.js'
import { registerPracticeRoutes } from './practice.js'
import { registerDailyRoutes } from './daily.js'
import { registerAdminRoutes } from './admin.js'

export function buildApp(db: DB): FastifyInstance {
  const app = fastify()
  app.register(cookie, { secret: process.env.SESSION_SECRET ?? 'dev-secret-change-me' })
  registerAuthRoutes(app, db)
  registerHistoryRoutes(app, db)
  registerAchievementsRoutes(app, db)
  registerPracticeRoutes(app, db)
  registerDailyRoutes(app, db)
  registerAdminRoutes(app, db)
  return app
}
