import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import { openDb } from './db.js'
import { buildApp } from './app.js'
import { GameManager } from './gameManager.js'
import { attachSockets } from './sockets.js'
import { generateQuestions, generateAwards } from './generation.js'

const db = openDb(process.env.DB_PATH ?? './quiz.db')
const app = buildApp(db)
const manager = new GameManager(db, { generate: generateQuestions, generateAwards })
attachSockets(app, db, manager)

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
if (existsSync(publicDir)) {
  app.register(fastifyStatic, { root: publicDir })
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io/')) {
      return reply.code(404).send({ error: 'Introuvable.' })
    }
    return reply.sendFile('index.html')
  })
}

const port = Number(process.env.PORT ?? 3000)
app
  .listen({ port, host: '0.0.0.0' })
  .then(() => console.log(`Quiz démarré sur le port ${port}`))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
