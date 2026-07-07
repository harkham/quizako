import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { openDb } from '../src/db.js'
import { buildApp } from '../src/app.js'

let app: FastifyInstance

beforeEach(async () => {
  app = buildApp(openDb(':memory:'))
  await app.ready()
})

const register = (pseudo = 'alice', password = 'secret123') =>
  app.inject({ method: 'POST', url: '/api/register', payload: { pseudo, password } })

describe('POST /api/register', () => {
  it('crée un compte et pose un cookie de session', async () => {
    const res = await register()
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ pseudo: 'alice' })
    expect(res.cookies.find((c) => c.name === 'session')).toBeDefined()
  })
  it('refuse un pseudo déjà pris (insensible à la casse)', async () => {
    await register()
    const res = await register('ALICE')
    expect(res.statusCode).toBe(409)
  })
  it('refuse un pseudo ou mot de passe invalide', async () => {
    expect((await register('a')).statusCode).toBe(400)
    expect((await register('bob', '123')).statusCode).toBe(400)
  })
  it('refuse un corps avec des valeurs non-string', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/register',
      payload: { pseudo: 123, password: 123456 },
    })
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/login', () => {
  it('connecte avec les bons identifiants', async () => {
    await register()
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { pseudo: 'alice', password: 'secret123' } })
    expect(res.statusCode).toBe(200)
    expect(res.cookies.find((c) => c.name === 'session')).toBeDefined()
  })
  it('refuse un mauvais mot de passe', async () => {
    await register()
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { pseudo: 'alice', password: 'mauvais' } })
    expect(res.statusCode).toBe(401)
  })
  it('refuse un corps avec des valeurs non-string', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { pseudo: 123, password: 123456 },
    })
    expect(res.statusCode).toBe(401)
  })
})

// Le cookie de session est signé : on le rejoue tel quel via le header brut
// (un ré-encodage via l'option `cookies` d'inject pourrait casser la signature).
const rawCookie = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie']).split(';')[0]

describe('GET /api/me', () => {
  it('retourne 401 sans session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/me' })
    expect(res.statusCode).toBe(401)
  })
  it("retourne l'utilisateur avec une session valide", async () => {
    const reg = await register()
    const res = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: rawCookie(reg) } })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ pseudo: 'alice' })
  })
})

describe('POST /api/logout', () => {
  it('invalide la session', async () => {
    const reg = await register()
    const cookie = rawCookie(reg)
    await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie } })
    const res = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })
    expect(res.statusCode).toBe(401)
  })
})

describe('SESSION_SECRET en production', () => {
  it('refuse de démarrer si le secret est vide ou absent', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('SESSION_SECRET', '')
    try {
      expect(() => buildApp(openDb(':memory:'))).toThrow(/SESSION_SECRET/)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('rate limiting login/register', () => {
  it('bloque la 11e tentative depuis la même IP, budget partagé entre login et register', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/login', payload: { pseudo: 'x', password: 'y' } })
      expect(res.statusCode).toBe(401)
    }
    const blockedLogin = await app.inject({ method: 'POST', url: '/api/login', payload: { pseudo: 'x', password: 'y' } })
    expect(blockedLogin.statusCode).toBe(429)
    // Le compteur est partagé : register est bloqué aussi, pas de budget doublé en alternant.
    const blockedRegister = await register()
    expect(blockedRegister.statusCode).toBe(429)
  })
})
