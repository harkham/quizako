import { Server } from 'socket.io'
import { parse } from 'cookie'
import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { getSessionUser, type SessionUser } from './auth.js'
import type { GameManager, ManagerEvent } from './gameManager.js'
import type { JokerId } from './jokers.js'

// Valeurs déplacées dans config.ts ; REACTION_EMOJIS reste ré-exporté pour les importeurs
// historiques.
import { REACTION_EMOJIS, REACTION_THROTTLE_MS } from './config.js'
export { REACTION_EMOJIS }

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : 'Erreur inconnue.'
}

export function attachSockets(app: FastifyInstance, db: DB, manager: GameManager): Server {
  const io = new Server(app.server)

  io.use((socket, next) => {
    const cookies = parse(socket.handshake.headers.cookie ?? '')
    const raw = cookies.session
    const unsigned = raw ? app.unsignCookie(raw) : { valid: false as const, value: null }
    const user = unsigned.valid ? getSessionUser(db, unsigned.value ?? undefined) : null
    if (!user) return next(new Error('Non authentifié.'))
    socket.data.user = user
    next()
  })

  manager.on('event', ({ code, event, payload, toUserId }: ManagerEvent) => {
    if (toUserId !== undefined) io.to(`user:${toUserId}`).emit(event, payload)
    else io.to(`game:${code}`).emit(event, payload)
  })

  io.on('connection', (socket) => {
    const user = socket.data.user as SessionUser
    socket.join(`user:${user.id}`)
    let currentCode: string | null = null
    let lastReactionAt = 0

    type Ack = (res: Record<string, unknown>) => void
    const safe = (fn: () => Record<string, unknown> | void) => (ack?: Ack) => {
      try {
        const extra = fn() ?? {}
        ack?.({ ok: true, ...extra })
      } catch (e) {
        ack?.({ ok: false, error: errMsg(e) })
      }
    }

    socket.on(
      'game:create',
      (
        {
          theme,
          mode,
          numQuestions,
          lives,
          jokers,
          boardThemes,
          boardSize,
          clockPreset,
        }: {
          theme: string
          mode?: 'normal' | 'survival' | 'board' | 'clock'
          numQuestions?: number
          lives?: number
          jokers?: Partial<Record<JokerId, number>>
          boardThemes?: string[]
          boardSize?: string
          clockPreset?: string
        },
        ack?: Ack
      ) =>
        safe(() => {
          const m = mode === 'survival' || mode === 'board' || mode === 'clock' ? mode : 'normal'
          const { code } = manager.createGame(
            user,
            theme,
            Number(numQuestions ?? 0),
            m,
            lives !== undefined ? Number(lives) : undefined,
            jokers,
            Array.isArray(boardThemes) ? boardThemes.map(String) : undefined,
            boardSize !== undefined ? String(boardSize) : undefined,
            clockPreset !== undefined ? String(clockPreset) : undefined
          )
          socket.join(`game:${code}`)
          currentCode = code
          return { code }
        })(ack)
    )

    socket.on('game:join', ({ code }: { code: string }, ack?: Ack) =>
      safe(() => {
        const c = String(code).trim().toUpperCase()
        manager.joinGame(user, c)
        socket.join(`game:${c}`)
        currentCode = c
        return { state: manager.getState(c, user.id) }
      })(ack)
    )

    socket.on('game:start', ({ code }: { code: string }, ack?: Ack) => safe(() => manager.startGame(user.id, code))(ack))
    socket.on('answer:submit', ({ code, text }: { code: string; text: string }, ack?: Ack) =>
      safe(() => manager.submitAnswer(user.id, code, String(text ?? '')))(ack)
    )
    socket.on(
      'vote:cast',
      ({ code, authorUserId, accept }: { code: string; authorUserId: number; accept: boolean }, ack?: Ack) =>
        safe(() => manager.castVote(user.id, code, Number(authorUserId), Boolean(accept)))(ack)
    )
    socket.on('answer:forfeit', ({ code }: { code: string }, ack?: Ack) =>
      safe(() => manager.reportWindowLeft(user.id, code))(ack)
    )
    socket.on('joker:use', ({ code, jokerId }: { code: string; jokerId: JokerId }, ack?: Ack) =>
      safe(() => manager.useJoker(user.id, code, jokerId))(ack)
    )
    socket.on('host:next', ({ code }: { code: string }, ack?: Ack) => safe(() => manager.next(user.id, code))(ack))
    socket.on('game:retry', ({ code }: { code: string }, ack?: Ack) => safe(() => manager.retryGeneration(user.id, code))(ack))
    socket.on('board:roll', ({ code }: { code: string }, ack?: Ack) => safe(() => manager.rollBoard(user.id, code))(ack))
    socket.on('board:answer', ({ code, text }: { code: string; text?: string }, ack?: Ack) =>
      safe(() => manager.boardAnswer(user.id, code, String(text ?? '')))(ack)
    )
    socket.on('board:steal_answer', ({ code, text }: { code: string; text?: string }, ack?: Ack) =>
      safe(() => manager.boardStealAnswer(user.id, code, String(text ?? '')))(ack)
    )
    socket.on('run:answer', ({ code, text, skip }: { code: string; text?: string; skip?: boolean }, ack?: Ack) =>
      safe(() => manager.submitRunAnswer(user.id, code, String(text ?? ''), Boolean(skip)))(ack)
    )
    socket.on('clock:answer', ({ code, text, skip }: { code: string; text?: string; skip?: boolean }, ack?: Ack) =>
      safe(() => manager.clockAnswer(user.id, code, String(text ?? ''), Boolean(skip)))(ack)
    )

    socket.on('reaction:send', (payload: { code?: unknown; emoji?: unknown } | null, ack?: Ack) =>
      safe(() => {
        const { code, emoji } = payload ?? {}
        const c = String(code ?? '').trim().toUpperCase()
        if (!socket.rooms.has(`game:${c}`)) throw new Error('Vous n’êtes pas dans cette partie.')
        if (typeof emoji !== 'string' || !REACTION_EMOJIS.includes(emoji)) throw new Error('Réaction inconnue.')
        const now = Date.now()
        if (now - lastReactionAt < REACTION_THROTTLE_MS) return // spam : ignoré silencieusement
        lastReactionAt = now
        io.to(`game:${c}`).emit('reaction:new', { userId: user.id, pseudo: user.pseudo, avatar: user.avatar, emoji })
      })(ack)
    )

    socket.on('game:leave', ({ code }: { code: string }, ack?: Ack) =>
      safe(() => manager.leaveGame(user.id, String(code).trim().toUpperCase()))(ack)
    )

    socket.on('disconnect', () => {
      if (currentCode) manager.setConnected(user.id, currentCode, false)
    })
  })

  return io
}
