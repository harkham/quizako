# Quiz multijoueur temps réel — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Application web de quiz multijoueur temps réel (type Kahoot, réponses en champ libre) pour amis, avec comptes, historique des scores, thèmes libres et questions générées par la CLI `claude` en headless, déployée via Docker.

**Architecture:** Monorepo à deux packages (`server/`, `web/`). Un seul processus Node en production : Fastify sert le front React buildé, l'API HTTP (auth, historique) et Socket.IO (parties live). État des parties en mémoire (classe `GameManager`), persistance SQLite (better-sqlite3, WAL). Génération des questions par sous-processus `claude -p` (file de concurrence 1, timeout 90 s).

**Tech Stack:** React 18 + Vite + TypeScript, react-router-dom 6, socket.io-client · Node 22, Fastify 5, Socket.IO 4, better-sqlite3, argon2, @fastify/cookie, @fastify/static · vitest · Docker multi-stage.

**Spec de référence :** `docs/superpowers/specs/2026-07-04-quiz-multijoueur-design.md`

## Global Constraints

- Node ≥ 22, ESM partout (`"type": "module"`), TypeScript `strict: true`.
- Imports relatifs côté serveur avec suffixe `.js` (module NodeNext).
- Toute l'UI et les messages d'erreur utilisateur en français.
- Timer de question : 25 000 ms. Points : `500 + round(500 × temps_restant / 25000)` si réponse validée, 0 sinon.
- Codes de partie : 4 caractères parmi `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (sans O/0/I/1).
- Timeout génération claude : 90 000 ms. Concurrence de génération : 1.
- Variables d'env serveur : `PORT` (défaut 3000), `DB_PATH` (défaut `./quiz.db`), `SESSION_SECRET` (signature cookie), `CLAUDE_CODE_OAUTH_TOKEN` (héritée par le sous-processus claude).
- Tests serveur : vitest, base SQLite `:memory:`, jamais de vrai appel à la CLI claude dans les tests (stub/fixtures).
- Commits fréquents : un commit par étape « Commit » du plan, messages en français, préfixes `feat:`/`test:`/`chore:`/`docs:`.
- Ne jamais interpoler le thème dans une chaîne shell : `spawn` avec tableau d'arguments, `shell: false`.

## Structure des fichiers cible

```
quiz/
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── README.md
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts          # bootstrap : app + static + sockets + listen
│   │   ├── app.ts            # buildApp(db) : fastify + cookies + routes API (testable)
│   │   ├── db.ts             # openDb(path) : schéma + pragmas
│   │   ├── auth.ts           # sessions + routes register/login/logout/me
│   │   ├── history.ts        # routes /api/history + /api/leaderboard
│   │   ├── matching.ts       # normalisation + correspondance réponses
│   │   ├── scoring.ts        # calcul des points
│   │   ├── generation.ts     # prompt, parsing, spawn claude, file
│   │   ├── gameManager.ts    # machine à états des parties (mémoire) + persistance
│   │   └── sockets.ts        # Socket.IO : auth cookie + events ↔ GameManager
│   └── test/
│       ├── db.test.ts
│       ├── auth.test.ts
│       ├── matching.test.ts
│       ├── scoring.test.ts
│       ├── generation.test.ts
│       ├── gameManager.test.ts
│       ├── history.test.ts
│       └── sockets.test.ts
└── web/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    └── src/
        ├── main.tsx
        ├── App.tsx           # routes + AuthProvider
        ├── auth.tsx          # AuthContext (me/login/register/logout)
        ├── api.ts            # wrapper fetch
        ├── socket.ts         # client socket.io singleton
        ├── styles.css
        └── pages/
            ├── Login.tsx
            ├── Register.tsx
            ├── Home.tsx      # créer / rejoindre une partie
            ├── Game.tsx      # lobby, question, validation, reveal, podium
            ├── Profile.tsx   # historique personnel
            └── Leaderboard.tsx
```

---

### Task 1 : Scaffolding serveur + base de données

**Files:**
- Create: `.gitignore`, `server/package.json`, `server/tsconfig.json`, `server/src/db.ts`
- Test: `server/test/db.test.ts`

**Interfaces:**
- Produces: `openDb(path: string): DB` (type `DB = Database.Database` de better-sqlite3), tables `users`, `sessions`, `games`, `game_players`, `questions`, `answers`.

- [ ] **Step 1 : Créer `.gitignore` à la racine**

```gitignore
node_modules/
dist/
*.db
*.db-*
.env
.idea/
```

- [ ] **Step 2 : Créer `server/package.json`**

```json
{
  "name": "quiz-server",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@fastify/cookie": "^11.0.2",
    "@fastify/static": "^8.0.4",
    "argon2": "^0.41.1",
    "better-sqlite3": "^11.8.1",
    "cookie": "^1.0.2",
    "fastify": "^5.2.1",
    "socket.io": "^4.8.1"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.12",
    "@types/node": "^22.10.5",
    "socket.io-client": "^4.8.1",
    "tsx": "^4.19.2",
    "typescript": "^5.7.3",
    "vitest": "^3.0.4"
  }
}
```

- [ ] **Step 3 : Créer `server/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src"]
}
```

- [ ] **Step 4 : Installer les dépendances**

Run: `cd server && npm install`
Expected: installation sans erreur (better-sqlite3 et argon2 utilisent des prebuilds pour Node 22 Linux x64).

- [ ] **Step 5 : Écrire le test qui échoue**

`server/test/db.test.ts` :

```ts
import { describe, it, expect } from 'vitest'
import { openDb } from '../src/db.js'

describe('openDb', () => {
  it('crée toutes les tables du schéma', () => {
    const db = openDb(':memory:')
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => (r as { name: string }).name)
      .sort()
    expect(tables).toEqual(['answers', 'game_players', 'games', 'questions', 'sessions', 'users'])
  })

  it('est idempotent (réouverture du même fichier)', () => {
    const db = openDb(':memory:')
    db.exec("INSERT INTO users (pseudo, password_hash) VALUES ('a', 'h')")
    expect(() => openDb(':memory:')).not.toThrow()
  })
})
```

- [ ] **Step 6 : Vérifier que le test échoue**

Run: `cd server && npx vitest run test/db.test.ts`
Expected: FAIL — `Cannot find module '../src/db.js'`

- [ ] **Step 7 : Implémenter `server/src/db.ts`**

```ts
import Database from 'better-sqlite3'

export type DB = Database.Database

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pseudo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  theme TEXT NOT NULL,
  host_user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'generating',
  num_questions INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS game_players (
  game_id INTEGER NOT NULL REFERENCES games(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  score INTEGER NOT NULL DEFAULT 0,
  rank INTEGER,
  PRIMARY KEY (game_id, user_id)
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id),
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  answer TEXT NOT NULL,
  accepted TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  status TEXT NOT NULL,
  response_ms INTEGER NOT NULL,
  points INTEGER NOT NULL DEFAULT 0
);
`

export function openDb(path: string): DB {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  return db
}
```

- [ ] **Step 8 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/db.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 9 : Commit**

```bash
git add .gitignore server/
git commit -m "feat: scaffolding serveur + schéma SQLite"
```

---

### Task 2 : Correspondance des réponses (matching)

**Files:**
- Create: `server/src/matching.ts`
- Test: `server/test/matching.test.ts`

**Interfaces:**
- Produces: `normalize(s: string): string` et `isMatch(input: string, canonical: string, accepted: string[]): boolean`.

- [ ] **Step 1 : Écrire les tests qui échouent**

`server/test/matching.test.ts` :

```ts
import { describe, it, expect } from 'vitest'
import { normalize, isMatch } from '../src/matching.js'

describe('normalize', () => {
  it('met en minuscules et retire les accents', () => {
    expect(normalize('Éléphant')).toBe('elephant')
  })
  it('retire la ponctuation et normalise les espaces', () => {
    expect(normalize('  Jean -  Paul  Sartre! ')).toBe('jean paul sartre')
  })
  it("retire l'article initial", () => {
    expect(normalize('Le Louvre')).toBe('louvre')
    expect(normalize("L'Italie")).toBe('italie')
    expect(normalize('The Beatles')).toBe('beatles')
  })
  it("ne retire pas un article au milieu", () => {
    expect(normalize('guerre des étoiles')).toBe('guerre des etoiles')
  })
})

describe('isMatch', () => {
  it('valide la réponse canonique exacte modulo normalisation', () => {
    expect(isMatch('  la TOUR eiffel ', 'La Tour Eiffel', [])).toBe(true)
  })
  it('valide une variante acceptée', () => {
    expect(isMatch('JFK', 'John Fitzgerald Kennedy', ['JFK', 'Kennedy'])).toBe(true)
  })
  it('refuse une réponse différente', () => {
    expect(isMatch('Tour Montparnasse', 'La Tour Eiffel', [])).toBe(false)
  })
  it('refuse une réponse vide ou uniquement ponctuation', () => {
    expect(isMatch('', 'Paris', [])).toBe(false)
    expect(isMatch('???', 'Paris', [])).toBe(false)
  })
})
```

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/matching.test.ts`
Expected: FAIL — module `matching.js` introuvable.

- [ ] **Step 3 : Implémenter `server/src/matching.ts`**

```ts
const ARTICLES = /^(le|la|les|un|une|des|l|the|a|an) /

export function normalize(s: string): string {
  let t = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  t = t.replace(/[^\p{L}\p{N}\s]/gu, ' ')
  t = t.replace(/\s+/g, ' ').trim()
  t = t.replace(ARTICLES, '')
  return t
}

export function isMatch(input: string, canonical: string, accepted: string[]): boolean {
  const n = normalize(input)
  if (!n) return false
  return [canonical, ...accepted].some((a) => normalize(a) === n)
}
```

Note : la ponctuation est remplacée par un espace avant la suppression d'article, donc `L'Italie` → `l italie` → article `l ` retiré → `italie`.

- [ ] **Step 4 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/matching.test.ts`
Expected: PASS (8 tests)

- [ ] **Step 5 : Commit**

```bash
git add server/src/matching.ts server/test/matching.test.ts
git commit -m "feat: normalisation et correspondance des réponses en champ libre"
```

---

### Task 3 : Calcul des points (scoring)

**Files:**
- Create: `server/src/scoring.ts`
- Test: `server/test/scoring.test.ts`

**Interfaces:**
- Produces: `computePoints(responseMs: number, totalMs: number): number`.

- [ ] **Step 1 : Écrire les tests qui échouent**

`server/test/scoring.test.ts` :

```ts
import { describe, it, expect } from 'vitest'
import { computePoints } from '../src/scoring.js'

describe('computePoints', () => {
  it('donne 1000 points pour une réponse instantanée', () => {
    expect(computePoints(0, 25000)).toBe(1000)
  })
  it('donne 500 points pour une réponse à la dernière milliseconde', () => {
    expect(computePoints(25000, 25000)).toBe(500)
  })
  it('donne 750 points à mi-temps', () => {
    expect(computePoints(12500, 25000)).toBe(750)
  })
  it('borne à 500 si le temps de réponse dépasse le total', () => {
    expect(computePoints(30000, 25000)).toBe(500)
  })
})
```

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/scoring.test.ts`
Expected: FAIL — module `scoring.js` introuvable.

- [ ] **Step 3 : Implémenter `server/src/scoring.ts`**

```ts
export function computePoints(responseMs: number, totalMs: number): number {
  const remaining = Math.max(0, totalMs - responseMs)
  return 500 + Math.round((500 * remaining) / totalMs)
}
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/scoring.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5 : Commit**

```bash
git add server/src/scoring.ts server/test/scoring.test.ts
git commit -m "feat: calcul des points avec bonus de rapidité"
```

---

### Task 4 : Authentification (register/login/logout/me)

**Files:**
- Create: `server/src/auth.ts`, `server/src/app.ts`
- Test: `server/test/auth.test.ts`

**Interfaces:**
- Consumes: `openDb` (Task 1).
- Produces:
  - `buildApp(db: DB): FastifyInstance` — instance Fastify avec cookies + routes API enregistrées (sans static ni sockets).
  - `createSession(db: DB, userId: number): string` — retourne le token.
  - `getSessionUser(db: DB, token: string | undefined): { id: number; pseudo: string } | null`.
  - `userFromRequest(db: DB, req: FastifyRequest): { id: number; pseudo: string } | null` — lit et dé-signe le cookie `session`.
  - Routes : `POST /api/register` `{pseudo, password}` → 201 `{id, pseudo}` + cookie ; 409 si pseudo pris ; 400 si invalide (pseudo 2-20 caractères, password ≥ 6). `POST /api/login` → 200 `{id, pseudo}` + cookie ; 401 sinon. `POST /api/logout` → 204 + cookie effacé. `GET /api/me` → 200 `{id, pseudo}` ou 401. Corps d'erreur : `{error: string}` (message en français).

- [ ] **Step 1 : Écrire les tests qui échouent**

`server/test/auth.test.ts` :

```ts
import { describe, it, expect, beforeEach } from 'vitest'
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
```

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/auth.test.ts`
Expected: FAIL — module `app.js` introuvable.

- [ ] **Step 3 : Implémenter `server/src/auth.ts`**

```ts
import { randomBytes } from 'node:crypto'
import argon2 from 'argon2'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DB } from './db.js'

const SESSION_DAYS = 30

export type SessionUser = { id: number; pseudo: string }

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
      `SELECT u.id, u.pseudo FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > datetime('now')`
    )
    .get(token) as SessionUser | undefined
  return row ?? null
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
  app.post('/api/register', async (req, reply) => {
    const { pseudo, password } = (req.body ?? {}) as { pseudo?: string; password?: string }
    if (!pseudo || pseudo.trim().length < 2 || pseudo.trim().length > 20) {
      return reply.code(400).send({ error: 'Le pseudo doit faire entre 2 et 20 caractères.' })
    }
    if (!password || password.length < 6) {
      return reply.code(400).send({ error: 'Le mot de passe doit faire au moins 6 caractères.' })
    }
    const hash = await argon2.hash(password)
    try {
      const res = db.prepare('INSERT INTO users (pseudo, password_hash) VALUES (?, ?)').run(pseudo.trim(), hash)
      const id = Number(res.lastInsertRowid)
      setSessionCookie(reply, createSession(db, id))
      return reply.code(201).send({ id, pseudo: pseudo.trim() })
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes('UNIQUE')) {
        return reply.code(409).send({ error: 'Ce pseudo est déjà pris.' })
      }
      throw e
    }
  })

  app.post('/api/login', async (req, reply) => {
    const { pseudo, password } = (req.body ?? {}) as { pseudo?: string; password?: string }
    const row = pseudo
      ? (db.prepare('SELECT id, pseudo, password_hash FROM users WHERE pseudo = ?').get(pseudo.trim()) as
          | { id: number; pseudo: string; password_hash: string }
          | undefined)
      : undefined
    if (!row || !password || !(await argon2.verify(row.password_hash, password))) {
      return reply.code(401).send({ error: 'Pseudo ou mot de passe incorrect.' })
    }
    setSessionCookie(reply, createSession(db, row.id))
    return reply.send({ id: row.id, pseudo: row.pseudo })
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
}
```

- [ ] **Step 4 : Implémenter `server/src/app.ts`**

```ts
import fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import type { DB } from './db.js'
import { registerAuthRoutes } from './auth.js'

export function buildApp(db: DB): FastifyInstance {
  const app = fastify()
  app.register(cookie, { secret: process.env.SESSION_SECRET ?? 'dev-secret-change-me' })
  registerAuthRoutes(app, db)
  return app
}
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/auth.test.ts`
Expected: PASS (8 tests)

- [ ] **Step 6 : Typecheck + tous les tests**

Run: `cd server && npm run typecheck && npm test`
Expected: 0 erreur TS, tous les tests verts.

- [ ] **Step 7 : Commit**

```bash
git add server/src/auth.ts server/src/app.ts server/test/auth.test.ts
git commit -m "feat: authentification pseudo/mot de passe avec sessions cookie"
```

---

### Task 5 : Génération des questions via claude headless

**Files:**
- Create: `server/src/generation.ts`
- Test: `server/test/generation.test.ts`

**Interfaces:**
- Produces:
  - `type GeneratedQuestion = { text: string; answer: string; accepted: string[] }`
  - `buildPrompt(theme: string, n: number): string`
  - `parseGenerationOutput(stdout: string, n: number): GeneratedQuestion[]` — lève une `Error` (message en français) si invalide.
  - `generateQuestions(theme: string, n: number): Promise<GeneratedQuestion[]>` — spawn `claude`, file de concurrence 1, timeout 90 s. C'est la fonction injectée dans le `GameManager` (Task 6).

- [ ] **Step 1 : Écrire les tests qui échouent (parsing uniquement — jamais de vrai spawn en test)**

`server/test/generation.test.ts` :

```ts
import { describe, it, expect } from 'vitest'
import { buildPrompt, parseGenerationOutput } from '../src/generation.js'

const questions = [
  { text: 'Capitale de la France ?', answer: 'Paris', accepted: [] },
  { text: 'Auteur des Misérables ?', answer: 'Victor Hugo', accepted: ['Hugo'] },
]
const cliEnvelope = (result: string) => JSON.stringify({ type: 'result', subtype: 'success', result })

describe('buildPrompt', () => {
  it('contient le thème et le nombre de questions', () => {
    const p = buildPrompt('cinéma des années 90', 10)
    expect(p).toContain('cinéma des années 90')
    expect(p).toContain('10')
  })
})

describe('parseGenerationOutput', () => {
  it('parse une sortie CLI valide', () => {
    const stdout = cliEnvelope(JSON.stringify({ questions }))
    expect(parseGenerationOutput(stdout, 2)).toEqual(questions)
  })
  it('extrait le JSON même entouré de texte', () => {
    const stdout = cliEnvelope('Voici les questions :\n' + JSON.stringify({ questions }) + '\nBon quiz !')
    expect(parseGenerationOutput(stdout, 2)).toEqual(questions)
  })
  it('rejette un nombre de questions incorrect', () => {
    const stdout = cliEnvelope(JSON.stringify({ questions }))
    expect(() => parseGenerationOutput(stdout, 5)).toThrow(/questions/)
  })
  it('rejette une question sans réponse', () => {
    const bad = { questions: [{ text: 'Q ?', answer: '', accepted: [] }] }
    expect(() => parseGenerationOutput(cliEnvelope(JSON.stringify(bad)), 1)).toThrow()
  })
  it('rejette une sortie non-JSON', () => {
    expect(() => parseGenerationOutput('boom', 2)).toThrow()
  })
  it('normalise accepted manquant en tableau vide', () => {
    const noAccepted = { questions: [{ text: 'Q ?', answer: 'R' }] }
    expect(parseGenerationOutput(cliEnvelope(JSON.stringify(noAccepted)), 1)).toEqual([
      { text: 'Q ?', answer: 'R', accepted: [] },
    ])
  })
})
```

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/generation.test.ts`
Expected: FAIL — module `generation.js` introuvable.

- [ ] **Step 3 : Implémenter `server/src/generation.ts`**

```ts
import { spawn } from 'node:child_process'

export type GeneratedQuestion = { text: string; answer: string; accepted: string[] }

const TIMEOUT_MS = 90_000

export function buildPrompt(theme: string, n: number): string {
  return `Tu génères des questions de quiz en français sur le thème suivant : « ${theme} ».
Génère exactement ${n} questions de difficulté variée (facile à difficile).
Chaque réponse doit être courte (1 à 4 mots), factuelle et non ambiguë. Pas de QCM.
Le champ "accepted" liste les variantes courantes de la réponse (nom de famille seul, abréviation, orthographe alternative) ; tableau vide si aucune.
Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte autour, au format exact :
{"questions":[{"text":"énoncé","answer":"réponse canonique","accepted":["variante"]}]}`
}

export function parseGenerationOutput(stdout: string, n: number): GeneratedQuestion[] {
  let envelope: { result?: unknown }
  try {
    envelope = JSON.parse(stdout)
  } catch {
    throw new Error('Sortie de la CLI claude illisible (JSON attendu).')
  }
  const result = typeof envelope.result === 'string' ? envelope.result : ''
  const start = result.indexOf('{')
  const end = result.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('Aucun JSON trouvé dans la réponse du modèle.')
  let data: { questions?: unknown }
  try {
    data = JSON.parse(result.slice(start, end + 1))
  } catch {
    throw new Error('JSON des questions invalide.')
  }
  if (!Array.isArray(data.questions) || data.questions.length !== n) {
    throw new Error(`Le modèle devait produire ${n} questions.`)
  }
  return data.questions.map((q, i) => {
    const item = q as { text?: unknown; answer?: unknown; accepted?: unknown }
    if (typeof item.text !== 'string' || !item.text.trim()) throw new Error(`Question ${i + 1} : énoncé manquant.`)
    if (typeof item.answer !== 'string' || !item.answer.trim()) throw new Error(`Question ${i + 1} : réponse manquante.`)
    const accepted = Array.isArray(item.accepted) ? item.accepted.filter((a): a is string => typeof a === 'string') : []
    return { text: item.text.trim(), answer: item.answer.trim(), accepted }
  })
}

function runClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', ['-p', prompt, '--output-format', 'json'], {
      shell: false,
      timeout: TIMEOUT_MS,
      env: process.env,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (err) => reject(new Error(`Impossible de lancer la CLI claude : ${err.message}`)))
    child.on('close', (code, signal) => {
      if (signal) return reject(new Error('Génération interrompue (timeout de 90 s dépassé).'))
      if (code !== 0) return reject(new Error(`La CLI claude a échoué (code ${code}) : ${stderr.slice(0, 300)}`))
      resolve(stdout)
    })
  })
}

let queue: Promise<unknown> = Promise.resolve()

export function generateQuestions(theme: string, n: number): Promise<GeneratedQuestion[]> {
  const task = queue.then(
    () => runClaude(buildPrompt(theme, n)).then((out) => parseGenerationOutput(out, n)),
    () => runClaude(buildPrompt(theme, n)).then((out) => parseGenerationOutput(out, n))
  )
  queue = task.catch(() => {})
  return task
}
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/generation.test.ts`
Expected: PASS (7 tests)

- [ ] **Step 5 : Vérification manuelle du vrai appel CLI (hors tests, machine de dev avec claude authentifié)**

Créer un script jetable `server/gen-check.ts` :

```ts
import { generateQuestions } from './src/generation.js'
const qs = await generateQuestions('la France', 2)
console.log(JSON.stringify(qs, null, 2))
```

Run: `cd server && npx tsx gen-check.ts && rm gen-check.ts`
Expected: un tableau de 2 questions avec `text`, `answer`, `accepted` en ~10-30 s, puis suppression du script. (Si la CLI n'est pas authentifiée sur la machine, noter l'échec et continuer — la vérification finale se fera au déploiement.)

- [ ] **Step 6 : Commit**

```bash
git add server/src/generation.ts server/test/generation.test.ts
git commit -m "feat: génération des questions via la CLI claude en headless"
```

---

### Task 6 : GameManager — machine à états des parties

**Files:**
- Create: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `DB` (Task 1), `isMatch` (Task 2), `computePoints` (Task 3), type `GeneratedQuestion` (Task 5).
- Produces: classe `GameManager extends EventEmitter` :
  - `constructor(db: DB, opts: { generate: (theme: string, n: number) => Promise<GeneratedQuestion[]>; questionMs?: number; now?: () => number })` — `questionMs` défaut 25 000.
  - `createGame(user: {id: number; pseudo: string}, theme: string, numQuestions: number): { code: string }`
  - `joinGame(user: {id: number; pseudo: string}, code: string): void`
  - `startGame(userId: number, code: string): void`
  - `submitAnswer(userId: number, code: string, text: string): void`
  - `endQuestion(code: string): void` (aussi appelée par le timer interne)
  - `hostValidate(userId: number, code: string, targetUserId: number, accepted: boolean): void`
  - `next(userId: number, code: string): void`
  - `retryGeneration(userId: number, code: string): void`
  - `setConnected(userId: number, code: string, connected: boolean): void`
  - `getState(code: string, userId: number): GameState`
  - Émet `manager.emit('event', { code, event, payload, toUserId? })` — `toUserId` présent = message privé (ex. file de validation pour l'hôte).
  - Événements émis : `lobby:update`, `generation:status`, `game:state`, `question:start`, `answer:received`, `validation:pending` (privé hôte), `question:result`, `game:finished`.
  - Toutes les erreurs levées sont des `Error` avec message en français (affichées telles quelles au client).

**Machine à états** (statut en mémoire) :
`generating → lobby → question ⇄ (validating) → reveal → question … → finished`, plus `failed` (génération échouée, retry possible → `generating`).

- [ ] **Step 1 : Écrire les tests qui échouent**

`server/test/gameManager.test.ts` :

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import { openDb, type DB } from '../src/db.js'
import { GameManager, type ManagerEvent } from '../src/gameManager.js'

const QUESTIONS = [
  { text: 'Capitale de la France ?', answer: 'Paris', accepted: [] },
  { text: 'Auteur des Misérables ?', answer: 'Victor Hugo', accepted: ['Hugo'] },
]

let db: DB
let manager: GameManager
let events: ManagerEvent[]
let clock: { t: number }
const alice = { id: 0, pseudo: 'alice' }
const bob = { id: 0, pseudo: 'bob' }
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  db = openDb(':memory:')
  for (const u of [alice, bob]) {
    const r = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES (?, 'h')").run(u.pseudo)
    u.id = Number(r.lastInsertRowid)
  }
  clock = { t: 1_000_000 }
  events = []
  manager = new GameManager(db, {
    generate: async () => QUESTIONS,
    questionMs: 25_000,
    now: () => clock.t,
  })
  manager.on('event', (e: ManagerEvent) => events.push(e))
})

const last = (event: string) => [...events].reverse().find((e) => e.event === event)

async function readyGame(): Promise<string> {
  const { code } = manager.createGame(alice, 'la France', 2)
  await tick()
  manager.joinGame(bob, code)
  return code
}

describe('création et génération', () => {
  it('passe en lobby quand la génération réussit', async () => {
    const { code } = manager.createGame(alice, 'la France', 2)
    expect(manager.getState(code, alice.id).status).toBe('generating')
    await tick()
    expect(manager.getState(code, alice.id).status).toBe('lobby')
    expect((db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c).toBe(2)
  })
  it('passe en failed si la génération échoue, retry possible', async () => {
    const failing = new GameManager(db, { generate: async () => { throw new Error('boom') }, now: () => clock.t })
    const evts: ManagerEvent[] = []
    failing.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = failing.createGame(alice, 'x', 2)
    await tick()
    expect(failing.getState(code, alice.id).status).toBe('failed')
    expect(() => failing.retryGeneration(bob.id, code)).toThrow() // pas l'hôte
    failing.retryGeneration(alice.id, code)
    expect(failing.getState(code, alice.id).status).toBe('generating')
  })
})

describe('lobby', () => {
  it('les joueurs rejoignent par code, refus après démarrage pour un inconnu', async () => {
    const code = await readyGame()
    expect(manager.getState(code, alice.id).players.map((p) => p.pseudo).sort()).toEqual(['alice', 'bob'])
    manager.startGame(alice.id, code)
    const carol = { id: 999, pseudo: 'carol' }
    expect(() => manager.joinGame(carol, code)).toThrow(/commencé/)
  })
  it('seul l’hôte peut démarrer', async () => {
    const code = await readyGame()
    expect(() => manager.startGame(bob.id, code)).toThrow()
  })
})

describe('déroulement d’une question', () => {
  it('valide automatiquement les réponses exactes et score selon la rapidité', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    expect(last('question:start')!.payload).toMatchObject({ index: 0, text: 'Capitale de la France ?' })
    clock.t += 5_000
    manager.submitAnswer(alice.id, code, 'paris')
    clock.t += 5_000
    manager.submitAnswer(bob.id, code, 'Lyon') // faux mais soumis → endQuestion (tous ont répondu)
    // pas de pending à valider : "Lyon" ne matche pas mais n'est pas vide → si, pending !
    expect(manager.getState(code, alice.id).status).toBe('validating')
    manager.hostValidate(alice.id, code, bob.id, false)
    const result = last('question:result')!.payload as {
      results: { userId: number; correct: boolean; points: number }[]
    }
    const aliceRes = result.results.find((r) => r.userId === alice.id)!
    const bobRes = result.results.find((r) => r.userId === bob.id)!
    expect(aliceRes).toMatchObject({ correct: true, points: 900 }) // 500 + 500*20000/25000
    expect(bobRes).toMatchObject({ correct: false, points: 0 })
  })
  it('fin du timer : les non-répondants ont 0, réponse hors délai refusée', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.endQuestion(code) // simule le timer
    expect(manager.getState(code, alice.id).status).toBe('reveal')
    expect(() => manager.submitAnswer(bob.id, code, 'Paris')).toThrow()
  })
  it('une seule réponse par joueur', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    manager.submitAnswer(alice.id, code, 'Paris')
    expect(() => manager.submitAnswer(alice.id, code, 'Paris')).toThrow(/répondu/)
  })
})

describe('validation par l’hôte', () => {
  it('accepte une réponse approximative → points avec bonus basé sur l’heure de soumission', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    clock.t += 10_000
    manager.submitAnswer(bob.id, code, 'pariss') // typo → pending
    manager.endQuestion(code)
    expect(manager.getState(code, alice.id).status).toBe('validating')
    const pending = last('validation:pending')!
    expect(pending.toUserId).toBe(alice.id)
    manager.hostValidate(alice.id, code, bob.id, true)
    const result = last('question:result')!.payload as { results: { userId: number; points: number }[] }
    expect(result.results.find((r) => r.userId === bob.id)!.points).toBe(800) // 500 + 500*15000/25000
  })
  it('seul l’hôte valide', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    manager.submitAnswer(bob.id, code, 'pariss')
    manager.endQuestion(code)
    expect(() => manager.hostValidate(bob.id, code, bob.id, true)).toThrow()
  })
})

describe('fin de partie', () => {
  it('persiste scores et rangs, émet le podium', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code) // question 2
    manager.submitAnswer(alice.id, code, 'Hugo')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code)
    const finished = last('game:finished')!.payload as { ranking: { pseudo: string; rank: number }[] }
    expect(finished.ranking[0]).toMatchObject({ pseudo: 'alice', rank: 1 })
    expect(finished.ranking[1]).toMatchObject({ pseudo: 'bob', rank: 2 })
    const rows = db
      .prepare("SELECT gp.rank FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE g.status = 'finished' ORDER BY gp.rank")
      .all() as { rank: number }[]
    expect(rows.map((r) => r.rank)).toEqual([1, 2])
  })
})
```

Note pour l'implémenteur : dans le test « valide automatiquement… », une réponse vide (`''`) soumise est rejetée d'office sans validation hôte ; une réponse non vide qui ne matche pas part en validation hôte. Le commentaire du test le reflète : `Lyon` part en `validating`. Quand toutes les réponses attendues sont soumises (`answers.size >= players.size`), `endQuestion` est déclenchée immédiatement sans attendre le timer.

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: FAIL — module `gameManager.js` introuvable.

- [ ] **Step 3 : Implémenter `server/src/gameManager.ts`**

```ts
import { EventEmitter } from 'node:events'
import { randomInt } from 'node:crypto'
import type { DB } from './db.js'
import { isMatch } from './matching.js'
import { computePoints } from './scoring.js'
import type { GeneratedQuestion } from './generation.js'

export type ManagerEvent = { code: string; event: string; payload: unknown; toUserId?: number }
export type GameStatus = 'generating' | 'lobby' | 'question' | 'validating' | 'reveal' | 'finished' | 'failed'
export type PlayerView = { userId: number; pseudo: string; score: number; connected: boolean }
export type GameState = {
  code: string
  theme: string
  status: GameStatus
  hostUserId: number
  numQuestions: number
  currentIndex: number
  players: PlayerView[]
  question?: { index: number; total: number; text: string; remainingMs: number }
  pendingValidation?: { userId: number; pseudo: string; text: string }[]
  canonicalAnswer?: string
  error?: string
}

type LiveAnswer = {
  text: string
  responseMs: number
  status: 'pending' | 'auto_validated' | 'host_validated' | 'rejected'
  points: number
}

type LiveGame = {
  id: number
  code: string
  theme: string
  hostUserId: number
  status: GameStatus
  numQuestions: number
  questions: { id: number; text: string; answer: string; accepted: string[] }[]
  players: Map<number, PlayerView>
  currentIndex: number
  questionStartedAt: number
  answers: Map<number, LiveAnswer>
  error?: string
  timer?: ReturnType<typeof setTimeout>
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export type ManagerOptions = {
  generate: (theme: string, n: number) => Promise<GeneratedQuestion[]>
  questionMs?: number
  now?: () => number
}

export class GameManager extends EventEmitter {
  private games = new Map<string, LiveGame>()
  private questionMs: number
  private now: () => number

  constructor(private db: DB, private opts: ManagerOptions) {
    super()
    this.questionMs = opts.questionMs ?? 25_000
    this.now = opts.now ?? Date.now
  }

  private send(code: string, event: string, payload: unknown, toUserId?: number) {
    const e: ManagerEvent = toUserId === undefined ? { code, event, payload } : { code, event, payload, toUserId }
    this.emit('event', e)
  }

  private mustGet(code: string): LiveGame {
    const game = this.games.get(code)
    if (!game) throw new Error('Partie introuvable.')
    return game
  }

  private mustBeHost(game: LiveGame, userId: number) {
    if (game.hostUserId !== userId) throw new Error("Seul l'hôte peut faire ça.")
  }

  private updateDbStatus(game: LiveGame, status: string) {
    this.db.prepare('UPDATE games SET status = ? WHERE id = ?').run(status, game.id)
  }

  private newCode(): string {
    for (;;) {
      let code = ''
      for (let i = 0; i < 4; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)]
      if (!this.games.has(code) && !this.db.prepare('SELECT 1 FROM games WHERE code = ?').get(code)) return code
    }
  }

  private addPlayer(game: LiveGame, user: { id: number; pseudo: string }) {
    this.db
      .prepare('INSERT OR IGNORE INTO game_players (game_id, user_id) VALUES (?, ?)')
      .run(game.id, user.id)
    if (!game.players.has(user.id)) {
      game.players.set(user.id, { userId: user.id, pseudo: user.pseudo, score: 0, connected: true })
    }
    this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
  }

  createGame(user: { id: number; pseudo: string }, theme: string, numQuestions: number): { code: string } {
    const t = theme.trim()
    if (!t) throw new Error('Le thème est obligatoire.')
    const n = Math.floor(numQuestions)
    if (!Number.isFinite(n) || n < 1 || n > 30) throw new Error('Nombre de questions entre 1 et 30.')
    const code = this.newCode()
    const res = this.db
      .prepare("INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES (?, ?, ?, 'generating', ?)")
      .run(code, t, user.id, n)
    const game: LiveGame = {
      id: Number(res.lastInsertRowid),
      code,
      theme: t,
      hostUserId: user.id,
      status: 'generating',
      numQuestions: n,
      questions: [],
      players: new Map(),
      currentIndex: -1,
      questionStartedAt: 0,
      answers: new Map(),
    }
    this.games.set(code, game)
    this.addPlayer(game, user)
    this.runGeneration(game)
    return { code }
  }

  private runGeneration(game: LiveGame) {
    game.status = 'generating'
    game.error = undefined
    this.updateDbStatus(game, 'generating')
    this.send(game.code, 'generation:status', { status: 'generating' })
    this.opts
      .generate(game.theme, game.numQuestions)
      .then((qs) => {
        this.db.prepare('DELETE FROM questions WHERE game_id = ?').run(game.id)
        const insert = this.db.prepare('INSERT INTO questions (game_id, idx, text, answer, accepted) VALUES (?, ?, ?, ?, ?)')
        game.questions = qs.map((q, i) => {
          const r = insert.run(game.id, i, q.text, q.answer, JSON.stringify(q.accepted))
          return { id: Number(r.lastInsertRowid), ...q }
        })
        game.status = 'lobby'
        this.updateDbStatus(game, 'lobby')
        this.send(game.code, 'game:state', this.stateOf(game))
      })
      .catch((err: unknown) => {
        game.status = 'failed'
        game.error = err instanceof Error ? err.message : String(err)
        this.updateDbStatus(game, 'failed')
        this.send(game.code, 'generation:status', { status: 'failed', error: game.error })
      })
  }

  retryGeneration(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'failed') throw new Error('La génération n’a pas échoué.')
    this.runGeneration(game)
  }

  joinGame(user: { id: number; pseudo: string }, code: string) {
    const game = this.mustGet(code)
    if (game.players.has(user.id)) {
      const p = game.players.get(user.id)!
      p.connected = true
      this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
      return
    }
    if (game.status !== 'lobby' && game.status !== 'generating') {
      throw new Error('La partie a déjà commencé.')
    }
    this.addPlayer(game, user)
  }

  startGame(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'lobby') throw new Error('La partie ne peut pas démarrer.')
    this.updateDbStatus(game, 'playing')
    this.startQuestion(game, 0)
  }

  private startQuestion(game: LiveGame, idx: number) {
    game.currentIndex = idx
    game.status = 'question'
    game.answers = new Map()
    game.questionStartedAt = this.now()
    const q = game.questions[idx]
    this.send(game.code, 'question:start', {
      index: idx,
      total: game.questions.length,
      text: q.text,
      durationMs: this.questionMs,
    })
    clearTimeout(game.timer)
    game.timer = setTimeout(() => this.endQuestion(game.code), this.questionMs)
    game.timer.unref?.()
  }

  submitAnswer(userId: number, code: string, text: string) {
    const game = this.mustGet(code)
    if (game.status !== 'question') throw new Error('Pas de question en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    if (game.answers.has(userId)) throw new Error('Vous avez déjà répondu.')
    game.answers.set(userId, {
      text: text.trim(),
      responseMs: Math.min(Math.max(0, this.now() - game.questionStartedAt), this.questionMs),
      status: 'pending',
      points: 0,
    })
    this.send(code, 'answer:received', { userId, answeredCount: game.answers.size, playerCount: game.players.size })
    if (game.answers.size >= game.players.size) this.endQuestion(code)
  }

  endQuestion(code: string) {
    const game = this.mustGet(code)
    if (game.status !== 'question') return
    clearTimeout(game.timer)
    const q = game.questions[game.currentIndex]
    for (const a of game.answers.values()) {
      if (!a.text) a.status = 'rejected'
      else if (isMatch(a.text, q.answer, q.accepted)) a.status = 'auto_validated'
    }
    const pending = [...game.answers.entries()].filter(([, a]) => a.status === 'pending')
    if (pending.length > 0) {
      game.status = 'validating'
      this.send(code, 'game:state', this.stateOf(game))
      this.send(
        code,
        'validation:pending',
        {
          canonical: q.answer,
          answers: pending.map(([userId, a]) => ({
            userId,
            pseudo: game.players.get(userId)!.pseudo,
            text: a.text,
          })),
        },
        game.hostUserId
      )
    } else {
      this.finalizeQuestion(game)
    }
  }

  hostValidate(userId: number, code: string, targetUserId: number, accepted: boolean) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'validating') throw new Error('Aucune validation en cours.')
    const answer = game.answers.get(targetUserId)
    if (!answer || answer.status !== 'pending') throw new Error('Réponse déjà traitée.')
    answer.status = accepted ? 'host_validated' : 'rejected'
    const stillPending = [...game.answers.values()].some((a) => a.status === 'pending')
    if (!stillPending) this.finalizeQuestion(game)
  }

  private finalizeQuestion(game: LiveGame) {
    const q = game.questions[game.currentIndex]
    const insert = this.db.prepare(
      'INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[] = []
    for (const [userId, p] of game.players) {
      const a = game.answers.get(userId)
      if (a) {
        const correct = a.status === 'auto_validated' || a.status === 'host_validated'
        a.points = correct ? computePoints(a.responseMs, this.questionMs) : 0
        p.score += a.points
        insert.run(q.id, userId, a.text, a.status, a.responseMs, a.points)
        results.push({ userId, pseudo: p.pseudo, text: a.text, correct, points: a.points })
      } else {
        results.push({ userId, pseudo: p.pseudo, text: '', correct: false, points: 0 })
      }
    }
    game.status = 'reveal'
    this.send(game.code, 'question:result', {
      index: game.currentIndex,
      answer: q.answer,
      results,
      ranking: this.ranking(game),
      isLast: game.currentIndex === game.questions.length - 1,
    })
  }

  next(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'reveal') throw new Error('La question n’est pas terminée.')
    if (game.currentIndex >= game.questions.length - 1) this.finishGame(game)
    else this.startQuestion(game, game.currentIndex + 1)
  }

  private finishGame(game: LiveGame) {
    game.status = 'finished'
    const ranking = this.ranking(game)
    const upd = this.db.prepare('UPDATE game_players SET score = ?, rank = ? WHERE game_id = ? AND user_id = ?')
    for (const r of ranking) upd.run(r.score, r.rank, game.id, r.userId)
    this.updateDbStatus(game, 'finished')
    this.send(game.code, 'game:finished', { ranking })
    this.games.delete(game.code)
  }

  private ranking(game: LiveGame) {
    const players = [...game.players.values()]
    return players
      .slice()
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        userId: p.userId,
        pseudo: p.pseudo,
        score: p.score,
        rank: players.filter((x) => x.score > p.score).length + 1,
      }))
  }

  setConnected(userId: number, code: string, connected: boolean) {
    const game = this.games.get(code)
    const p = game?.players.get(userId)
    if (!game || !p) return
    p.connected = connected
    this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
  }

  getState(code: string, userId: number): GameState {
    const game = this.mustGet(code)
    return this.stateOf(game, userId)
  }

  private stateOf(game: LiveGame, userId?: number): GameState {
    const state: GameState = {
      code: game.code,
      theme: game.theme,
      status: game.status,
      hostUserId: game.hostUserId,
      numQuestions: game.numQuestions,
      currentIndex: game.currentIndex,
      players: [...game.players.values()],
      error: game.error,
    }
    if (game.status === 'question') {
      const q = game.questions[game.currentIndex]
      state.question = {
        index: game.currentIndex,
        total: game.questions.length,
        text: q.text,
        remainingMs: Math.max(0, this.questionMs - (this.now() - game.questionStartedAt)),
      }
    }
    if (game.status === 'validating' && userId === game.hostUserId) {
      const q = game.questions[game.currentIndex]
      state.canonicalAnswer = q.answer
      state.pendingValidation = [...game.answers.entries()]
        .filter(([, a]) => a.status === 'pending')
        .map(([uid, a]) => ({ userId: uid, pseudo: game.players.get(uid)!.pseudo, text: a.text }))
    }
    return state
  }
}
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: PASS (10 tests)

- [ ] **Step 5 : Typecheck + suite complète**

Run: `cd server && npm run typecheck && npm test`
Expected: 0 erreur, tous verts.

- [ ] **Step 6 : Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: GameManager, machine à états des parties en mémoire"
```

---

### Task 7 : Socket.IO + bootstrap serveur

**Files:**
- Create: `server/src/sockets.ts`, `server/src/index.ts`
- Test: `server/test/sockets.test.ts`

**Interfaces:**
- Consumes: `buildApp` (Task 4), `GameManager` (Task 6), `getSessionUser` (Task 4), `generateQuestions` (Task 5).
- Produces: `attachSockets(app: FastifyInstance, db: DB, manager: GameManager): Server` — Socket.IO attaché au serveur HTTP de Fastify, authentifié par le cookie de session.
  - Événements client→serveur (tous avec ack `{ok: true, ...}` ou `{ok: false, error}`) : `game:create` `{theme, numQuestions}` → `{ok, code}` ; `game:join` `{code}` → `{ok, state}` ; `game:start` `{code}` ; `answer:submit` `{code, text}` ; `host:validate` `{code, targetUserId, accepted}` ; `host:next` `{code}` ; `game:retry` `{code}`.
  - Rooms : chaque socket rejoint `user:<id>` à la connexion et `game:<code>` au create/join. Les `ManagerEvent` sans `toUserId` sont diffusés à `game:<code>`, avec `toUserId` à `user:<id>`.

- [ ] **Step 1 : Écrire le test d'intégration qui échoue**

`server/test/sockets.test.ts` :

```ts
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
})
```

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/sockets.test.ts`
Expected: FAIL — module `sockets.js` introuvable.

- [ ] **Step 3 : Implémenter `server/src/sockets.ts`**

```ts
import { Server } from 'socket.io'
import { parse } from 'cookie'
import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { getSessionUser, type SessionUser } from './auth.js'
import type { GameManager, ManagerEvent } from './gameManager.js'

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

    type Ack = (res: Record<string, unknown>) => void
    const safe = (fn: () => Record<string, unknown> | void) => (ack?: Ack) => {
      try {
        const extra = fn() ?? {}
        ack?.({ ok: true, ...extra })
      } catch (e) {
        ack?.({ ok: false, error: errMsg(e) })
      }
    }

    socket.on('game:create', ({ theme, numQuestions }: { theme: string; numQuestions: number }, ack?: Ack) =>
      safe(() => {
        const { code } = manager.createGame(user, theme, Number(numQuestions))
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
    socket.on('host:validate', ({ code, targetUserId, accepted }: { code: string; targetUserId: number; accepted: boolean }, ack?: Ack) =>
      safe(() => manager.hostValidate(user.id, code, Number(targetUserId), Boolean(accepted)))(ack)
    )
    socket.on('host:next', ({ code }: { code: string }, ack?: Ack) => safe(() => manager.next(user.id, code))(ack))
    socket.on('game:retry', ({ code }: { code: string }, ack?: Ack) => safe(() => manager.retryGeneration(user.id, code))(ack))

    socket.on('disconnect', () => {
      if (currentCode) manager.setConnected(user.id, currentCode, false)
    })
  })

  return io
}
```

- [ ] **Step 4 : Implémenter `server/src/index.ts`**

```ts
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import { openDb } from './db.js'
import { buildApp } from './app.js'
import { GameManager } from './gameManager.js'
import { attachSockets } from './sockets.js'
import { generateQuestions } from './generation.js'

const db = openDb(process.env.DB_PATH ?? './quiz.db')
const app = buildApp(db)
const manager = new GameManager(db, { generate: generateQuestions })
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
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run: `cd server && npx vitest run test/sockets.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 6 : Typecheck + suite complète + build**

Run: `cd server && npm run typecheck && npm test && npm run build`
Expected: 0 erreur, tous verts, `dist/` généré.

- [ ] **Step 7 : Commit**

```bash
git add server/src/sockets.ts server/src/index.ts server/test/sockets.test.ts
git commit -m "feat: Socket.IO authentifié par session + bootstrap serveur"
```

---

### Task 8 : Historique et classement (API)

**Files:**
- Create: `server/src/history.ts`
- Modify: `server/src/app.ts` (enregistrer les routes)
- Test: `server/test/history.test.ts`

**Interfaces:**
- Consumes: `buildApp`, `userFromRequest` (Task 4).
- Produces:
  - `GET /api/history` (authentifié) → `{ games: { code, theme, date, score, rank, playerCount }[] }` — parties `finished` de l'utilisateur, plus récentes d'abord.
  - `GET /api/leaderboard` (public) → `{ players: { pseudo, totalScore, gamesPlayed, wins }[] }` — trié par `totalScore` décroissant, uniquement sur les parties `finished`.

- [ ] **Step 1 : Écrire les tests qui échouent**

`server/test/history.test.ts` :

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'

let app: FastifyInstance
let db: DB
let cookie: string

function seedFinishedGame(db: DB, code: string, players: { userId: number; score: number; rank: number }[]) {
  const g = db
    .prepare("INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES (?, 'test', ?, 'finished', 2)")
    .run(code, players[0].userId)
  for (const p of players) {
    db.prepare('INSERT INTO game_players (game_id, user_id, score, rank) VALUES (?, ?, ?, ?)').run(
      Number(g.lastInsertRowid), p.userId, p.score, p.rank
    )
  }
}

beforeEach(async () => {
  db = openDb(':memory:')
  app = buildApp(db)
  await app.ready()
  const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { pseudo: 'alice', password: 'secret123' } })
  cookie = String(reg.headers['set-cookie']).split(';')[0] // header brut : préserve la signature
  db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('bob', 'h')").run()
  seedFinishedGame(db, 'AAAA', [
    { userId: 1, score: 1800, rank: 1 },
    { userId: 2, score: 900, rank: 2 },
  ])
  seedFinishedGame(db, 'BBBB', [
    { userId: 2, score: 2000, rank: 1 },
    { userId: 1, score: 1500, rank: 2 },
  ])
  // partie non terminée : ne doit compter nulle part
  db.prepare("INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES ('CCCC', 'x', 1, 'lobby', 2)").run()
  db.prepare('INSERT INTO game_players (game_id, user_id, score) VALUES (3, 1, 0)').run()
})

describe('GET /api/history', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/history' })).statusCode).toBe(401)
  })
  it('liste les parties terminées du joueur', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/history', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const { games } = res.json() as { games: { code: string; score: number; rank: number }[] }
    expect(games).toHaveLength(2)
    expect(games.map((g) => g.code).sort()).toEqual(['AAAA', 'BBBB'])
  })
})

describe('GET /api/leaderboard', () => {
  it('classe par score cumulé avec victoires', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/leaderboard' })
    expect(res.statusCode).toBe(200)
    const { players } = res.json() as { players: { pseudo: string; totalScore: number; wins: number; gamesPlayed: number }[] }
    expect(players[0]).toMatchObject({ pseudo: 'alice', totalScore: 3300, wins: 1, gamesPlayed: 2 })
    expect(players[1]).toMatchObject({ pseudo: 'bob', totalScore: 2900, wins: 1, gamesPlayed: 2 })
  })
})
```

- [ ] **Step 2 : Vérifier l'échec**

Run: `cd server && npx vitest run test/history.test.ts`
Expected: FAIL — 404 sur `/api/history` (routes absentes).

- [ ] **Step 3 : Implémenter `server/src/history.ts`**

```ts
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
        `SELECT u.pseudo,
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
```

- [ ] **Step 4 : Modifier `server/src/app.ts`** — ajouter l'import et l'appel :

```ts
import fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import type { DB } from './db.js'
import { registerAuthRoutes } from './auth.js'
import { registerHistoryRoutes } from './history.js'

export function buildApp(db: DB): FastifyInstance {
  const app = fastify()
  app.register(cookie, { secret: process.env.SESSION_SECRET ?? 'dev-secret-change-me' })
  registerAuthRoutes(app, db)
  registerHistoryRoutes(app, db)
  return app
}
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run: `cd server && npm run typecheck && npm test`
Expected: PASS, toute la suite verte.

- [ ] **Step 6 : Commit**

```bash
git add server/src/history.ts server/src/app.ts server/test/history.test.ts
git commit -m "feat: API historique des parties et classement général"
```

---

### Task 9 : Front — scaffolding Vite + authentification

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/api.ts`, `web/src/auth.tsx`, `web/src/socket.ts`, `web/src/styles.css`, `web/src/pages/Login.tsx`, `web/src/pages/Register.tsx`, `web/src/pages/Home.tsx`

**Interfaces:**
- Consumes: API auth (Task 4).
- Produces:
  - `api<T>(path, opts?): Promise<T>` — wrapper fetch, lève `Error` avec le message français du serveur.
  - `useAuth(): { user: {id, pseudo} | null; loading: boolean; login(p, mdp): Promise<void>; register(p, mdp): Promise<void>; logout(): Promise<void> }`
  - `socket` — singleton socket.io-client, `autoConnect: false` ; `connectSocket()` / `disconnectSocket()`.
  - Routes React : `/login`, `/register`, `/` (Home), `/game/:code` (Task 10), `/profile` et `/leaderboard` (Task 11). Les routes non-auth redirigent vers `/login`.

- [ ] **Step 1 : Créer `web/package.json`**

```json
{
  "name": "quiz-web",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.28.2",
    "socket.io-client": "^4.8.1"
  },
  "devDependencies": {
    "@types/react": "^18.3.18",
    "@types/react-dom": "^18.3.5",
    "@vitejs/plugin-react": "^4.3.4",
    "typescript": "^5.7.3",
    "vite": "^6.0.11"
  }
}
```

- [ ] **Step 2 : Créer `web/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"]
  },
  "include": ["src"]
}
```

- [ ] **Step 3 : Créer `web/vite.config.ts`**

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
})
```

- [ ] **Step 4 : Créer `web/index.html`**

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Quiz entre amis</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 5 : Créer `web/src/styles.css`**

```css
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: #12141d;
  color: #e8eaf2;
  min-height: 100vh;
}
#root { max-width: 720px; margin: 0 auto; padding: 1rem; }
h1, h2 { text-align: center; }
a { color: #7aa2ff; }
button {
  background: #4f6ef7; color: white; border: none; border-radius: 8px;
  padding: 0.6rem 1.2rem; font-size: 1rem; cursor: pointer;
}
button:hover { background: #3d5ae0; }
button:disabled { background: #3a3f55; cursor: not-allowed; }
button.danger { background: #d64550; }
button.success { background: #2ea36b; }
input {
  background: #1e2130; color: #e8eaf2; border: 1px solid #3a3f55;
  border-radius: 8px; padding: 0.6rem; font-size: 1rem; width: 100%;
}
form, .card {
  background: #1a1d2a; border-radius: 12px; padding: 1.2rem;
  display: flex; flex-direction: column; gap: 0.8rem; margin: 1rem 0;
}
table { width: 100%; border-collapse: collapse; }
th, td { padding: 0.5rem; text-align: left; border-bottom: 1px solid #2a2e42; }
.error { color: #ff8a8a; margin: 0; }
.muted { color: #8b90a5; }
.center { text-align: center; }
.row { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
.spacer { flex: 1; }
.big-timer { font-size: 2.2rem; font-weight: bold; text-align: center; }
.code-badge {
  font-family: monospace; font-size: 1.6rem; letter-spacing: 0.3rem;
  background: #262a3d; padding: 0.4rem 0.9rem; border-radius: 8px;
}
.podium-1 { color: #ffd700; font-size: 1.3rem; }
.podium-2 { color: #c0c0c0; }
.podium-3 { color: #cd7f32; }
nav { display: flex; gap: 1rem; padding: 0.8rem 0; align-items: center; }
```

- [ ] **Step 6 : Créer `web/src/api.ts`**

```ts
export async function api<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opts,
  })
  if (res.status === 204) return undefined as T
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Erreur ${res.status}`)
  return body as T
}
```

- [ ] **Step 7 : Créer `web/src/socket.ts`**

```ts
import { io, type Socket } from 'socket.io-client'

export const socket: Socket = io({ autoConnect: false })

export function connectSocket() {
  if (!socket.connected) socket.connect()
}

export function disconnectSocket() {
  if (socket.connected) socket.disconnect()
}

export function emitAck<T extends { ok: boolean; error?: string }>(event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(10_000).emit(event, payload, (err: Error | null, res: T) => {
      if (err) return reject(new Error('Le serveur ne répond pas.'))
      if (!res.ok) return reject(new Error(res.error ?? 'Erreur inconnue.'))
      resolve(res)
    })
  })
}
```

- [ ] **Step 8 : Créer `web/src/auth.tsx`**

```tsx
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { connectSocket, disconnectSocket } from './socket'

type User = { id: number; pseudo: string }
type AuthCtx = {
  user: User | null
  loading: boolean
  login: (pseudo: string, password: string) => Promise<void>
  register: (pseudo: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<User>('/api/me')
      .then((u) => { setUser(u); connectSocket() })
      .catch(() => setUser(null))
      .finally(() => setLoading(false))
  }, [])

  const login = async (pseudo: string, password: string) => {
    const u = await api<User>('/api/login', { method: 'POST', body: JSON.stringify({ pseudo, password }) })
    setUser(u)
    connectSocket()
  }
  const register = async (pseudo: string, password: string) => {
    const u = await api<User>('/api/register', { method: 'POST', body: JSON.stringify({ pseudo, password }) })
    setUser(u)
    connectSocket()
  }
  const logout = async () => {
    await api('/api/logout', { method: 'POST' })
    disconnectSocket()
    setUser(null)
  }

  return <Ctx.Provider value={{ user, loading, login, register, logout }}>{children}</Ctx.Provider>
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth hors AuthProvider')
  return ctx
}
```

- [ ] **Step 9 : Créer `web/src/pages/Login.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await login(pseudo, password)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <div>
      <h1>Quiz entre amis</h1>
      <form onSubmit={submit}>
        <h2>Connexion</h2>
        {error && <p className="error">{error}</p>}
        <input placeholder="Pseudo" value={pseudo} onChange={(e) => setPseudo(e.target.value)} />
        <input type="password" placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">Se connecter</button>
        <p className="center muted">
          Pas de compte ? <Link to="/register">S’inscrire</Link>
        </p>
      </form>
    </div>
  )
}
```

- [ ] **Step 10 : Créer `web/src/pages/Register.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await register(pseudo, password)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <div>
      <h1>Quiz entre amis</h1>
      <form onSubmit={submit}>
        <h2>Inscription</h2>
        {error && <p className="error">{error}</p>}
        <input placeholder="Pseudo (2-20 caractères)" value={pseudo} onChange={(e) => setPseudo(e.target.value)} />
        <input type="password" placeholder="Mot de passe (6 caractères min.)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">Créer mon compte</button>
        <p className="center muted">
          Déjà un compte ? <Link to="/login">Se connecter</Link>
        </p>
      </form>
    </div>
  )
}
```

- [ ] **Step 11 : Créer `web/src/pages/Home.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { emitAck } from '../socket'

export default function Home() {
  const navigate = useNavigate()
  const [theme, setTheme] = useState('')
  const [numQuestions, setNumQuestions] = useState(10)
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await emitAck<{ ok: boolean; code: string }>('game:create', { theme, numQuestions })
      navigate(`/game/${res.code}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setCreating(false)
    }
  }

  const join = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      await emitAck('game:join', { code: joinCode })
      navigate(`/game/${joinCode.trim().toUpperCase()}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <div>
      {error && <p className="error center">{error}</p>}
      <form onSubmit={create}>
        <h2>Créer une partie</h2>
        <input placeholder="Thème (ex. cinéma des années 90)" value={theme} onChange={(e) => setTheme(e.target.value)} />
        <label className="row">
          <span>Questions :</span>
          <input
            type="number" min={1} max={30} style={{ width: '5rem' }}
            value={numQuestions} onChange={(e) => setNumQuestions(Number(e.target.value))}
          />
        </label>
        <button type="submit" disabled={creating || !theme.trim()}>
          {creating ? 'Création…' : 'Créer la partie'}
        </button>
      </form>
      <form onSubmit={join}>
        <h2>Rejoindre une partie</h2>
        <input placeholder="Code (ex. QZ4F)" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} maxLength={4} />
        <button type="submit" disabled={joinCode.trim().length !== 4}>Rejoindre</button>
      </form>
    </div>
  )
}
```

- [ ] **Step 12 : Créer `web/src/App.tsx`** (avec des pages temporaires vides pour Game/Profile/Leaderboard, remplacées aux Tasks 10-11)

```tsx
import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Login from './pages/Login'
import Register from './pages/Register'
import Home from './pages/Home'
import Game from './pages/Game'
import Profile from './pages/Profile'
import Leaderboard from './pages/Leaderboard'

function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  return (
    <div>
      <nav>
        <Link to="/">Accueil</Link>
        <Link to="/leaderboard">Classement</Link>
        <Link to="/profile">Mon profil</Link>
        <span className="spacer" />
        <span className="muted">{user?.pseudo}</span>
        <button onClick={() => void logout()}>Déconnexion</button>
      </nav>
      {children}
    </div>
  )
}

function Private({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="center muted">Chargement…</p>
  if (!user) return <Navigate to="/login" replace />
  return <Layout>{children}</Layout>
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/" element={<Private><Home /></Private>} />
          <Route path="/game/:code" element={<Private><Game /></Private>} />
          <Route path="/profile" element={<Private><Profile /></Private>} />
          <Route path="/leaderboard" element={<Private><Leaderboard /></Private>} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
```

Créer aussi les trois pages placeholder minimales (remplacées ensuite) :

`web/src/pages/Game.tsx` :
```tsx
export default function Game() {
  return <p className="center muted">Partie — à venir (Task 10).</p>
}
```

`web/src/pages/Profile.tsx` :
```tsx
export default function Profile() {
  return <p className="center muted">Profil — à venir (Task 11).</p>
}
```

`web/src/pages/Leaderboard.tsx` :
```tsx
export default function Leaderboard() {
  return <p className="center muted">Classement — à venir (Task 11).</p>
}
```

- [ ] **Step 13 : Créer `web/src/main.tsx`**

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
```

- [ ] **Step 14 : Installer et builder**

Run: `cd web && npm install && npm run build`
Expected: build Vite sans erreur, `web/dist/` généré.

- [ ] **Step 15 : Vérification manuelle du flux auth**

Run (terminal 1): `cd server && npm run dev`
Run (terminal 2): `cd web && npm run dev`
Ouvrir `http://localhost:5173` : s'inscrire, se déconnecter, se reconnecter. La page d'accueil doit afficher les formulaires « Créer une partie » et « Rejoindre une partie ».

- [ ] **Step 16 : Commit**

```bash
git add web/
git commit -m "feat: front React — auth, accueil, navigation"
```

---

### Task 10 : Front — écran de partie (lobby, question, validation, podium)

**Files:**
- Modify: `web/src/pages/Game.tsx` (remplace le placeholder)

**Interfaces:**
- Consumes: `socket`, `emitAck` (Task 9), `useAuth` (Task 9), événements Socket.IO du serveur (Task 7) : `game:state`, `generation:status`, `lobby:update`, `question:start`, `answer:received`, `validation:pending`, `question:result`, `game:finished`. Le type `GameState` reçu correspond à celui produit par `GameManager.getState` (Task 6).

- [ ] **Step 1 : Remplacer `web/src/pages/Game.tsx` par l'implémentation complète**

```tsx
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { socket, emitAck } from '../socket'
import { useAuth } from '../auth'

type Player = { userId: number; pseudo: string; score: number; connected: boolean }
type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'validating' | 'reveal' | 'finished' | 'failed'
  hostUserId: number
  numQuestions: number
  currentIndex: number
  players: Player[]
  question?: { index: number; total: number; text: string; remainingMs: number }
  pendingValidation?: PendingAnswer[]
  canonicalAnswer?: string
  error?: string
}
type PendingAnswer = { userId: number; pseudo: string; text: string }
type QuestionResult = {
  index: number
  answer: string
  results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[]
  ranking: { userId: number; pseudo: string; score: number; rank: number }[]
  isLast: boolean
}
type Ranking = { userId: number; pseudo: string; score: number; rank: number }[]

export default function Game() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [state, setState] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [question, setQuestion] = useState<{ index: number; total: number; text: string; endsAt: number } | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [answerText, setAnswerText] = useState('')
  const [answered, setAnswered] = useState(false)
  const [answeredCount, setAnsweredCount] = useState(0)
  const [pending, setPending] = useState<PendingAnswer[]>([])
  const [canonical, setCanonical] = useState('')
  const [result, setResult] = useState<QuestionResult | null>(null)
  const [podium, setPodium] = useState<Ranking | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const isHost = state !== null && user !== null && state.hostUserId === user.id

  useEffect(() => {
    const onState = (s: GameState) => {
      setState(s)
      if (s.pendingValidation) setPending(s.pendingValidation)
      if (s.canonicalAnswer) setCanonical(s.canonicalAnswer)
    }
    const onGeneration = (p: { status: string; error?: string }) =>
      setState((s) => (s ? { ...s, status: p.status === 'failed' ? 'failed' : 'generating', error: p.error } : s))
    const onLobby = (p: { players: Player[] }) => setState((s) => (s ? { ...s, players: p.players } : s))
    const onQuestionStart = (q: { index: number; total: number; text: string; durationMs: number }) => {
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + q.durationMs })
      setAnswered(false)
      setAnswerText('')
      setAnsweredCount(0)
      setPending([])
      setResult(null)
      setState((s) => (s ? { ...s, status: 'question' } : s))
      setTimeout(() => inputRef.current?.focus(), 50)
    }
    const onAnswerReceived = (p: { answeredCount: number }) => setAnsweredCount(p.answeredCount)
    const onValidation = (p: { canonical: string; answers: PendingAnswer[] }) => {
      setCanonical(p.canonical)
      setPending(p.answers)
    }
    const onResult = (r: QuestionResult) => {
      setResult(r)
      setPending([])
      setState((s) => (s ? { ...s, status: 'reveal' } : s))
    }
    const onFinished = (p: { ranking: Ranking }) => {
      setPodium(p.ranking)
      setState((s) => (s ? { ...s, status: 'finished' } : s))
    }

    socket.on('game:state', onState)
    socket.on('generation:status', onGeneration)
    socket.on('lobby:update', onLobby)
    socket.on('question:start', onQuestionStart)
    socket.on('answer:received', onAnswerReceived)
    socket.on('validation:pending', onValidation)
    socket.on('question:result', onResult)
    socket.on('game:finished', onFinished)

    // (Re)join : récupère l'état courant (gère aussi le refresh de la page)
    emitAck<{ ok: boolean; state: GameState }>('game:join', { code })
      .then((res) => {
        setState(res.state)
        if (res.state.status === 'question' && res.state.question) {
          setQuestion({ ...res.state.question, endsAt: Date.now() + res.state.question.remainingMs })
        }
        if (res.state.pendingValidation) setPending(res.state.pendingValidation)
        if (res.state.canonicalAnswer) setCanonical(res.state.canonicalAnswer)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))

    return () => {
      socket.off('game:state', onState)
      socket.off('generation:status', onGeneration)
      socket.off('lobby:update', onLobby)
      socket.off('question:start', onQuestionStart)
      socket.off('answer:received', onAnswerReceived)
      socket.off('validation:pending', onValidation)
      socket.off('question:result', onResult)
      socket.off('game:finished', onFinished)
    }
  }, [code])

  useEffect(() => {
    if (!question || state?.status !== 'question') return
    const id = setInterval(() => setRemaining(Math.max(0, question.endsAt - Date.now())), 200)
    return () => clearInterval(id)
  }, [question, state?.status])

  const act = (fn: () => Promise<unknown>) => {
    setError('')
    fn().catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }

  const submitAnswer = (e: FormEvent) => {
    e.preventDefault()
    setAnswered(true)
    act(() => emitAck('answer:submit', { code, text: answerText }))
  }

  if (error && !state) {
    return (
      <div className="center">
        <p className="error">{error}</p>
        <button onClick={() => navigate('/')}>Retour à l’accueil</button>
      </div>
    )
  }
  if (!state) return <p className="center muted">Chargement…</p>

  return (
    <div>
      {error && <p className="error center">{error}</p>}

      {state.status === 'generating' && (
        <div className="card center">
          <h2>Préparation du quiz…</h2>
          <p className="muted">Claude génère {state.numQuestions} questions sur « {state.theme} » (10-30 s).</p>
          <PlayerList players={state.players} hostUserId={state.hostUserId} />
        </div>
      )}

      {state.status === 'failed' && (
        <div className="card center">
          <h2>La génération a échoué</h2>
          {state.error && <p className="error">{state.error}</p>}
          {isHost && <button onClick={() => act(() => emitAck('game:retry', { code }))}>Réessayer</button>}
        </div>
      )}

      {state.status === 'lobby' && (
        <div className="card center">
          <h2>Salle d’attente — {state.theme}</h2>
          <p>Code de la partie : <span className="code-badge">{state.code}</span></p>
          <PlayerList players={state.players} hostUserId={state.hostUserId} />
          {isHost ? (
            <button onClick={() => act(() => emitAck('game:start', { code }))}>Lancer la partie</button>
          ) : (
            <p className="muted">En attente du lancement par l’hôte…</p>
          )}
        </div>
      )}

      {state.status === 'question' && question && (
        <div className="card">
          <p className="muted center">Question {question.index + 1} / {question.total}</p>
          <div className="big-timer">{Math.ceil(remaining / 1000)}s</div>
          <h2>{question.text}</h2>
          {answered ? (
            <p className="center muted">Réponse envoyée ({answeredCount}/{state.players.length} ont répondu)</p>
          ) : (
            <form onSubmit={submitAnswer}>
              <input ref={inputRef} placeholder="Ta réponse…" value={answerText} onChange={(e) => setAnswerText(e.target.value)} />
              <button type="submit">Valider</button>
            </form>
          )}
        </div>
      )}

      {state.status === 'validating' && (
        <div className="card">
          {isHost && pending.length > 0 ? (
            <>
              <h2>Validation des réponses</h2>
              <p className="muted">Réponse attendue : <strong>{canonical}</strong></p>
              {pending.map((p) => (
                <div className="row" key={p.userId}>
                  <span><strong>{p.pseudo}</strong> : « {p.text} »</span>
                  <span className="spacer" />
                  <button className="success" onClick={() => act(() => emitAck('host:validate', { code, targetUserId: p.userId, accepted: true }))}>Accepter</button>
                  <button className="danger" onClick={() => act(() => emitAck('host:validate', { code, targetUserId: p.userId, accepted: false }))}>Refuser</button>
                </div>
              ))}
            </>
          ) : (
            <p className="center muted">L’hôte vérifie les réponses…</p>
          )}
        </div>
      )}

      {state.status === 'reveal' && result && (
        <div className="card">
          <h2 className="center">Réponse : {result.answer}</h2>
          <table>
            <tbody>
              {result.results.map((r) => (
                <tr key={r.userId}>
                  <td>{r.pseudo}</td>
                  <td>{r.text ? `« ${r.text} »` : <span className="muted">—</span>}</td>
                  <td>{r.correct ? '✅' : '❌'}</td>
                  <td>+{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="center">Classement</h3>
          <RankingTable ranking={result.ranking} />
          {isHost && (
            <button onClick={() => act(() => emitAck('host:next', { code }))}>
              {result.isLast ? 'Voir le podium' : 'Question suivante'}
            </button>
          )}
        </div>
      )}

      {state.status === 'finished' && podium && (
        <div className="card center">
          <h2>🏆 Podium</h2>
          {podium.map((p) => (
            <p key={p.userId} className={p.rank <= 3 ? `podium-${p.rank}` : ''}>
              {p.rank}. {p.pseudo} — {p.score} pts
            </p>
          ))}
          <button onClick={() => navigate('/')}>Retour à l’accueil</button>
        </div>
      )}
    </div>
  )
}

function PlayerList({ players, hostUserId }: { players: Player[]; hostUserId: number }) {
  return (
    <p>
      {players.map((p) => (
        <span key={p.userId} style={{ marginRight: '0.8rem', opacity: p.connected ? 1 : 0.4 }}>
          {p.userId === hostUserId ? '👑 ' : ''}{p.pseudo}
        </span>
      ))}
    </p>
  )
}

function RankingTable({ ranking }: { ranking: Ranking }) {
  return (
    <table>
      <tbody>
        {ranking.map((r) => (
          <tr key={r.userId}>
            <td>{r.rank}</td>
            <td>{r.pseudo}</td>
            <td>{r.score} pts</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
```

- [ ] **Step 2 : Builder**

Run: `cd web && npm run build`
Expected: 0 erreur TS, build OK.

- [ ] **Step 3 : Vérification manuelle de bout en bout (2 navigateurs)**

Prérequis : CLI claude authentifiée sur la machine de dev (sinon, vérifier au moins jusqu'à l'écran « génération échouée » + retry).
1. Terminal 1 : `cd server && npm run dev` ; Terminal 2 : `cd web && npm run dev`.
2. Navigateur A : compte `alice`, créer une partie thème « la France », 3 questions.
3. Navigateur B (fenêtre privée) : compte `bob`, rejoindre avec le code affiché.
4. Lancer la partie depuis A. Vérifier : timer, saisie des réponses, écran de validation hôte pour une réponse approximative (ex. taper « pariss »), classement intermédiaire, podium final.
5. Pendant une question, rafraîchir la page du navigateur B : l'état doit se resynchroniser (question courante + temps restant).

- [ ] **Step 4 : Commit**

```bash
git add web/src/pages/Game.tsx
git commit -m "feat: écran de partie complet (lobby, question, validation hôte, podium)"
```

---

### Task 11 : Front — profil (historique) et classement

**Files:**
- Modify: `web/src/pages/Profile.tsx`, `web/src/pages/Leaderboard.tsx` (remplacent les placeholders)

**Interfaces:**
- Consumes: `api` (Task 9), `GET /api/history` et `GET /api/leaderboard` (Task 8).

- [ ] **Step 1 : Remplacer `web/src/pages/Profile.tsx`**

```tsx
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'

type HistoryGame = { code: string; theme: string; date: string; score: number; rank: number; playerCount: number }

export default function Profile() {
  const { user } = useAuth()
  const [games, setGames] = useState<HistoryGame[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ games: HistoryGame[] }>('/api/history')
      .then((r) => setGames(r.games))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="error center">{error}</p>
  if (!games) return <p className="center muted">Chargement…</p>

  return (
    <div>
      <h1>Historique de {user?.pseudo}</h1>
      {games.length === 0 ? (
        <p className="center muted">Aucune partie terminée pour l’instant.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Date</th><th>Thème</th><th>Score</th><th>Rang</th><th>Joueurs</th></tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.code + g.date}>
                {/* SQLite renvoie "YYYY-MM-DD HH:MM:SS" (UTC) : conversion en ISO avant parsing */}
                <td>{new Date(g.date.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR')}</td>
                <td>{g.theme}</td>
                <td>{g.score} pts</td>
                <td>{g.rank === 1 ? '🥇' : g.rank === 2 ? '🥈' : g.rank === 3 ? '🥉' : g.rank}</td>
                <td>{g.playerCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
```

- [ ] **Step 2 : Remplacer `web/src/pages/Leaderboard.tsx`**

```tsx
import { useEffect, useState } from 'react'
import { api } from '../api'

type Row = { pseudo: string; totalScore: number; gamesPlayed: number; wins: number }

export default function Leaderboard() {
  const [players, setPlayers] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ players: Row[] }>('/api/leaderboard')
      .then((r) => setPlayers(r.players))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="error center">{error}</p>
  if (!players) return <p className="center muted">Chargement…</p>

  return (
    <div>
      <h1>Classement général</h1>
      {players.length === 0 ? (
        <p className="center muted">Aucune partie terminée pour l’instant.</p>
      ) : (
        <table>
          <thead>
            <tr><th>#</th><th>Joueur</th><th>Score cumulé</th><th>Parties</th><th>Victoires</th></tr>
          </thead>
          <tbody>
            {players.map((p, i) => (
              <tr key={p.pseudo}>
                <td>{i + 1}</td>
                <td>{p.pseudo}</td>
                <td>{p.totalScore} pts</td>
                <td>{p.gamesPlayed}</td>
                <td>{p.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
```

- [ ] **Step 3 : Builder + vérification manuelle**

Run: `cd web && npm run build`
Expected: 0 erreur. Puis, serveurs de dev lancés : jouer une mini-partie (1 question) à deux comptes et vérifier que `/profile` montre la partie (score, rang) et `/leaderboard` les cumuls.

- [ ] **Step 4 : Commit**

```bash
git add web/src/pages/Profile.tsx web/src/pages/Leaderboard.tsx
git commit -m "feat: pages historique personnel et classement général"
```

---

### Task 12 : Docker, compose et README

**Files:**
- Create: `Dockerfile`, `docker-compose.yml`, `.env.example`, `.dockerignore`, `README.md`

**Interfaces:**
- Consumes: builds `server/` (Task 7) et `web/` (Task 9).
- Produces: image unique servant tout sur le port 3000, volume `/data` pour SQLite.

- [ ] **Step 1 : Créer `.dockerignore`**

```
node_modules
**/node_modules
**/dist
*.db
*.db-*
.env
.git
.idea
docs
```

- [ ] **Step 2 : Créer `Dockerfile`**

```dockerfile
# --- Build du front ---
FROM node:22-slim AS web-build
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- Build du serveur ---
FROM node:22-slim AS server-build
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

# --- Image finale ---
FROM node:22-slim
RUN npm install -g @anthropic-ai/claude-code
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY --from=server-build /app/server/dist ./dist
COPY --from=web-build /app/web/dist ./public
RUN mkdir -p /data && chown -R node:node /data /app
USER node
ENV NODE_ENV=production
ENV DB_PATH=/data/quiz.db
ENV PORT=3000
EXPOSE 3000
CMD ["node", "dist/index.js"]
```

- [ ] **Step 3 : Créer `docker-compose.yml`**

```yaml
services:
  quiz:
    build: .
    ports:
      - "3000:3000"
    environment:
      - CLAUDE_CODE_OAUTH_TOKEN=${CLAUDE_CODE_OAUTH_TOKEN}
      - SESSION_SECRET=${SESSION_SECRET}
    volumes:
      - quiz-data:/data
    restart: unless-stopped

volumes:
  quiz-data:
```

- [ ] **Step 4 : Créer `.env.example`**

```bash
# Token d'authentification de la CLI claude (mode headless).
# À générer UNE FOIS sur ta machine locale (où claude est connecté) :
#   claude setup-token
# puis coller la valeur ici.
CLAUDE_CODE_OAUTH_TOKEN=

# Secret de signature des cookies de session : une longue chaîne aléatoire.
# Par exemple : openssl rand -hex 32
SESSION_SECRET=
```

- [ ] **Step 5 : Créer `README.md`**

```markdown
# Quiz entre amis 🎲

Quiz multijoueur en temps réel (type Kahoot) : l'hôte choisit un thème libre,
Claude génère les questions, tout le monde répond en champ libre, l'hôte
valide les réponses approximatives. Comptes, historique des scores et
classement général inclus.

## Fonctionnement

- **Créer une partie** : choisir un thème (« cinéma des années 90 », « foot »,
  « Kaamelott »…) et un nombre de questions. Un code à 4 lettres est généré.
- **Rejoindre** : les amis entrent le code depuis leur compte.
- **Jouer** : 25 secondes par question, réponse en champ libre. Les réponses
  exactes (accents/majuscules/articles ignorés) sont validées automatiquement ;
  les autres sont soumises à l'hôte qui accepte ou refuse.
- **Points** : 500 pts par bonne réponse + jusqu'à 500 pts de bonus de rapidité.

## Prérequis

- Docker + Docker Compose sur le serveur (VPS ou machine locale).
- Un abonnement Claude (Pro/Max) : la génération des questions passe par la
  CLI `claude` en mode headless, **pas** par l'API payante.

## Installation

1. Sur **ta machine locale** (où la CLI `claude` est connectée) :

   ```bash
   claude setup-token
   ```

   Copier le token affiché.

2. Sur le **serveur** :

   ```bash
   git clone <ce-repo> quiz && cd quiz
   cp .env.example .env
   # éditer .env : coller le token + générer SESSION_SECRET (openssl rand -hex 32)
   docker compose up -d --build
   ```

3. Ouvrir `http://<ip-du-serveur>:3000`, créer les comptes et jouer.

Les données (comptes, historique) sont conservées dans le volume Docker
`quiz-data` ; `docker compose down` ne les supprime pas.

## Développement

```bash
cd server && npm install && npm run dev   # API + sockets sur :3000
cd web && npm install && npm run dev      # front Vite sur :5173 (proxy vers :3000)
cd server && npm test                     # tests vitest
```

## Limites connues

- Un redémarrage du serveur interrompt les parties en cours (l'historique est
  conservé). Relancer une partie suffit.
- La génération des questions prend 10 à 30 secondes selon le thème.
```

- [ ] **Step 6 : Builder l'image et vérifier le démarrage**

Run: `docker build -t quiz-test . && docker run --rm -e SESSION_SECRET=test -p 3001:3000 -d --name quiz-check quiz-test && sleep 3 && curl -sf http://localhost:3001/api/leaderboard && docker rm -f quiz-check`
Expected: le build passe, `curl` retourne `{"players":[]}`, le conteneur est supprimé.

- [ ] **Step 7 : Commit**

```bash
git add Dockerfile docker-compose.yml .env.example .dockerignore README.md
git commit -m "chore: Dockerfile multi-stage, compose et README de déploiement"
```

---

## Vérification finale (après Task 12)

1. `cd server && npm run typecheck && npm test` — toute la suite verte.
2. `cd web && npm run build` — 0 erreur.
3. Partie complète de bout en bout en local (2 comptes, cf. Task 10 Step 3).
4. `docker compose up -d --build` sur la machine cible + partie de test avec le vrai token.


