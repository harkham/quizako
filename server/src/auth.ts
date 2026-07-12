import { randomBytes } from 'node:crypto'
import argon2 from 'argon2'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DB } from './db.js'
import { rateLimit } from './rateLimit.js'

import { SESSION_DAYS, AUTH_RATE_LIMIT_MAX, AUTH_RATE_LIMIT_WINDOW_MS } from './config.js'

export type SessionUser = { id: number; pseudo: string; avatar: string; winStreak: number; totalScore: number }

function totalScoreOf(db: DB, userId: number): number {
  return (
    db
      .prepare(
        `SELECT COALESCE(SUM(gp.score), 0) AS total FROM game_players gp
         JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.status = 'finished'`
      )
      .get(userId) as { total: number }
  ).total
}

export function createSession(db: DB, userId: number): string {
  const token = randomBytes(32).toString('hex')
  db.prepare(
    `INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`
  ).run(token, userId)
  return token
}

export function getSessionUser(db: DB, token: string | undefined): SessionUser | null {
  if (!token) return null
  const row = db
    .prepare(
      `SELECT u.id, u.pseudo, COALESCE(u.avatar, u.pseudo) AS avatar, u.win_streak AS winStreak
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > datetime('now')`
    )
    .get(token) as Omit<SessionUser, 'totalScore'> | undefined
  return row ? { ...row, totalScore: totalScoreOf(db, row.id) } : null
}

export function userFromRequest(db: DB, req: FastifyRequest): SessionUser | null {
  const raw = req.cookies.session
  if (!raw) return null
  const unsigned = req.unsignCookie(raw)
  return unsigned.valid ? getSessionUser(db, unsigned.value) : null
}

function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie('session', token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    signed: true,
    maxAge: SESSION_DAYS * 24 * 3600,
  })
}

export function registerAuthRoutes(app: FastifyInstance, db: DB) {
  // Compteur partagé entre login et register : ce sont les deux seules routes qui acceptent
  // des identifiants, un attaquant ne doit pas pouvoir doubler son budget en alternant.
  const authLimiter = rateLimit(AUTH_RATE_LIMIT_MAX, AUTH_RATE_LIMIT_WINDOW_MS)

  app.post('/api/register', { preHandler: authLimiter }, async (req, reply) => {
    const { pseudo, password } = (req.body ?? {}) as { pseudo?: string; password?: string }
    if (typeof pseudo !== 'string' || pseudo.trim().length < 2 || pseudo.trim().length > 20) {
      return reply.code(400).send({ error: 'Le pseudo doit faire entre 2 et 20 caractères.' })
    }
    if (typeof password !== 'string' || password.length < 6) {
      return reply.code(400).send({ error: 'Le mot de passe doit faire au moins 6 caractères.' })
    }
    const hash = await argon2.hash(password)
    try {
      const res = db.prepare('INSERT INTO users (pseudo, password_hash) VALUES (?, ?)').run(pseudo.trim(), hash)
      const id = Number(res.lastInsertRowid)
      setSessionCookie(reply, createSession(db, id))
      return reply.code(201).send({ id, pseudo: pseudo.trim(), avatar: pseudo.trim(), winStreak: 0, totalScore: 0 })
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes('UNIQUE')) {
        return reply.code(409).send({ error: 'Ce pseudo est déjà pris.' })
      }
      throw e
    }
  })

  app.post('/api/login', { preHandler: authLimiter }, async (req, reply) => {
    const { pseudo, password } = (req.body ?? {}) as { pseudo?: string; password?: string }
    const row = typeof pseudo === 'string'
      ? (db
          .prepare(
            'SELECT id, pseudo, password_hash, COALESCE(avatar, pseudo) AS avatar, win_streak AS winStreak FROM users WHERE pseudo = ?'
          )
          .get(pseudo.trim()) as
          | { id: number; pseudo: string; password_hash: string; avatar: string; winStreak: number }
          | undefined)
      : undefined
    if (!row || typeof password !== 'string' || !(await argon2.verify(row.password_hash, password))) {
      return reply.code(401).send({ error: 'Pseudo ou mot de passe incorrect.' })
    }
    setSessionCookie(reply, createSession(db, row.id))
    return reply.send({
      id: row.id,
      pseudo: row.pseudo,
      avatar: row.avatar,
      winStreak: row.winStreak,
      totalScore: totalScoreOf(db, row.id),
    })
  })

  app.post('/api/logout', async (req, reply) => {
    const raw = req.cookies.session
    if (raw) {
      const unsigned = req.unsignCookie(raw)
      if (unsigned.valid) db.prepare('DELETE FROM sessions WHERE token = ?').run(unsigned.value)
    }
    reply.clearCookie('session', { path: '/' })
    return reply.code(204).send()
  })

  app.get('/api/me', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    return reply.send(user)
  })

  app.patch('/api/me/avatar', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const { avatar } = (req.body ?? {}) as { avatar?: string }
    if (typeof avatar !== 'string' || avatar.trim().length < 1 || avatar.trim().length > 40) {
      return reply.code(400).send({ error: 'Avatar invalide.' })
    }
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar.trim(), user.id)
    return reply.send({
      id: user.id,
      pseudo: user.pseudo,
      avatar: avatar.trim(),
      winStreak: user.winStreak,
      totalScore: user.totalScore,
    })
  })
}
