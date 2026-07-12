import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import { openDb } from './db.js'
import { buildApp } from './app.js'
import { GameManager } from './gameManager.js'
import { attachSockets } from './sockets.js'
import { generateQuestions, generateAwards } from './generation.js'
import { DEFAULT_DB_PATH, DEFAULT_PORT } from './config.js'

// Filet de sécurité : une promesse rejetée non gérée (génération, timers de partie…) ne doit pas
// tuer le serveur en silence — on logge la stack et on continue. Une exception synchrone non
// rattrapée laisse l'état potentiellement corrompu : on logge puis on sort (tsx watch/le
// superviseur relance).
process.on('unhandledRejection', (reason) => {
  console.error(`[${new Date().toISOString()}] Promesse rejetée non gérée :`, reason)
})
process.on('uncaughtException', (err) => {
  console.error(`[${new Date().toISOString()}] Exception non rattrapée :`, err)
  process.exit(1)
})

const db = openDb(process.env.DB_PATH ?? DEFAULT_DB_PATH)
const app = buildApp(db)
const manager = new GameManager(db, { generate: generateQuestions, generateAwards })
attachSockets(app, db, manager)

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
if (existsSync(publicDir)) {
  app.register(fastifyStatic, {
    root: publicDir,
    preCompressed: true,
    cacheControl: false,
    setHeaders(res, path) {
      // Les assets Vite sont hashés dans leur nom : cache immuable. Le reste (index.html…)
      // doit être revalidé pour que les déploiements soient pris en compte.
      if (path.includes('/assets/')) res.setHeader('cache-control', 'public, max-age=31536000, immutable')
      else res.setHeader('cache-control', 'no-cache')
    },
  })
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io/')) {
      return reply.code(404).send({ error: 'Introuvable.' })
    }
    return reply.sendFile('index.html')
  })
}

const port = Number(process.env.PORT ?? DEFAULT_PORT)
app
  .listen({ port, host: '0.0.0.0' })
  .then(() => console.log(`Quiz démarré sur le port ${port}`))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
