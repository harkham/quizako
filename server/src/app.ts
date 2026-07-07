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
  // En production, un SESSION_SECRET vide (ex. .env.example copié sans être rempli) signerait
  // les cookies avec un secret prévisible : on refuse de démarrer plutôt que de continuer.
  const secret = process.env.SESSION_SECRET
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET manquant : générer un secret (openssl rand -hex 32) et le mettre dans .env.')
  }
  const app = fastify()
  app.register(cookie, { secret: secret || 'dev-secret-change-me' })
  registerAuthRoutes(app, db)
  registerHistoryRoutes(app, db)
  registerAchievementsRoutes(app, db)
  registerPracticeRoutes(app, db)
  registerDailyRoutes(app, db)
  registerAdminRoutes(app, db)
  return app
}
