import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { io as clientIo, type Socket } from 'socket.io-client'
import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'
import { GameManager } from '../src/gameManager.js'
import { attachSockets } from '../src/sockets.js'

const QUESTIONS = [{ text: 'Capitale de la France ?', answer: 'Paris', accepted: [] }]

let app: FastifyInstance
let db: DB
let port: number
let sockets: Socket[] = []

beforeEach(async () => {
  db = openDb(':memory:')
  app = buildApp(db)
  const manager = new GameManager(db, { generate: async () => QUESTIONS })
  attachSockets(app, db, manager)
  await app.listen({ port: 0 })
  port = (app.server.address() as { port: number }).port
})

afterEach(async () => {
  sockets.forEach((s) => s.disconnect())
  sockets = []
  await app.close()
})

async function connectAs(pseudo: string): Promise<Socket> {
  const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo, password: 'secret123' } })
  const cookie = reg.headers['set-cookie'] as string
  const socket = clientIo(`http://localhost:${port}`, {
    extraHeaders: { cookie: cookie.split(';')[0] },
    transports: ['websocket'],
  })
  sockets.push(socket)
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve)
    socket.on('connect_error', reject)
  })
  return socket
}

const emitAck = (socket: Socket, event: string, payload: unknown) =>
  new Promise<Record<string, unknown>>((resolve) => socket.emit(event, payload, resolve))

describe('sockets', () => {
  it('refuse une connexion sans session', async () => {
    const socket = clientIo(`http://localhost:${port}`, { transports: ['websocket'] })
    sockets.push(socket)
    const err = await new Promise<Error>((resolve) => socket.on('connect_error', resolve))
    expect(err.message).toMatch(/authentifié/)
  })

  it('flux complet : create → join → start → réponse → podium', async () => {
    const host = await connectAs('alice')
    const player = await connectAs('bob')

    const created = await emitAck(host, 'game:create', { theme: 'la France', numQuestions: 1 })
    expect(created.ok).toBe(true)
    const code = created.code as string

    await new Promise((r) => setTimeout(r, 20)) // génération (stub) → lobby
    const joined = await emitAck(player, 'game:join', { code })
    expect(joined.ok).toBe(true)

    const questionStart = new Promise<unknown>((resolve) => player.on('question:start', resolve))
    expect((await emitAck(host, 'game:start', { code })).ok).toBe(true)
    await questionStart

    const finished = new Promise<{ ranking: { pseudo: string; rank: number }[] }>((resolve) =>
      player.on('game:finished', resolve)
    )
    await emitAck(host, 'answer:submit', { code, text: 'Paris' })
    await emitAck(player, 'answer:submit', { code, text: '' })
    await emitAck(host, 'host:next', { code })
    const podium = await finished
    expect(podium.ranking[0].pseudo).toBe('alice')
  })

  it('game:create accepte mode et initialMs pour une partie survie', async () => {
    const host = await connectAs('alice')
    const player = await connectAs('bob')

    const created = await emitAck(host, 'game:create', { theme: 'x', mode: 'survival', initialMs: 60_000 })
    expect(created.ok).toBe(true)
    const code = created.code as string

    await new Promise((r) => setTimeout(r, 20)) // génération (stub) → lobby
    const joined = await emitAck(player, 'game:join', { code })
    expect(joined.ok).toBe(true)
    expect((joined.state as { mode: string }).mode).toBe('survival')
  })

  it('reaction:send : diffuse aux joueurs, valide la palette et throttle', async () => {
    const host = await connectAs('alice')
    const player = await connectAs('bob')
    const created = await emitAck(host, 'game:create', { theme: 'x', numQuestions: 1 })
    const code = created.code as string
    await new Promise((r) => setTimeout(r, 20)) // génération (stub) → lobby
    await emitAck(player, 'game:join', { code })

    const received: { pseudo: string; avatar: string; emoji: string }[] = []
    player.on('reaction:new', (p: { pseudo: string; avatar: string; emoji: string }) => received.push(p))

    expect((await emitAck(host, 'reaction:send', { code, emoji: '🔥' })).ok).toBe(true)
    // hors palette → erreur
    expect((await emitAck(host, 'reaction:send', { code, emoji: '💣' })).ok).toBe(false)
    // throttle : une deuxième réaction immédiate est ignorée silencieusement (ack ok, pas de broadcast)
    expect((await emitAck(host, 'reaction:send', { code, emoji: '👏' })).ok).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(received).toEqual([{ userId: expect.any(Number), pseudo: 'alice', avatar: 'alice', emoji: '🔥' }])
  })

  it('reaction:send : un payload malformé reçoit un ack d’erreur propre', async () => {
    const host = await connectAs('alice')
    const created = await emitAck(host, 'game:create', { theme: 'x', numQuestions: 1 })
    expect(created.ok).toBe(true)
    expect((await emitAck(host, 'reaction:send', null)).ok).toBe(false)
    expect((await emitAck(host, 'reaction:send', { emoji: 42 })).ok).toBe(false)
  })

  it('reaction:send : refuse un joueur qui n’a pas rejoint la partie', async () => {
    const host = await connectAs('alice')
    const stranger = await connectAs('mallory')
    const created = await emitAck(host, 'game:create', { theme: 'x', numQuestions: 1 })
    const code = created.code as string
    const res = await emitAck(stranger, 'reaction:send', { code, emoji: '🔥' })
    expect(res.ok).toBe(false)
  })
})
