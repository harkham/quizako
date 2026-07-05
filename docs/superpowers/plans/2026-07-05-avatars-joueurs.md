# Avatars joueurs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter un avatar composable (forme + couleur + accessoire) à chaque joueur, personnalisable sur la page Profil, avec des accessoires débloqués selon le nombre de victoires cumulées, affiché en lobby, en question et sur le podium.

**Architecture:** Backend Fastify/SQLite (`server/`) : 3 colonnes sur `users`, un catalogue fixe en code (`avatarCatalog.ts`), des routes `GET/PUT /api/avatar`, et diffusion de l'avatar dans `PlayerView` via `GameManager`. Frontend React (`web/`) : un composant `Avatar` réutilisable, propagé dans `PlayerChip`/`Podium`/`RevealScreen`, et un nouveau bloc `AvatarEditor` sur la page Profil.

**Tech Stack:** Fastify, better-sqlite3, Socket.IO, React, Tailwind CSS v4, Vitest (backend uniquement — pas de framework de test côté frontend dans ce repo).

## Global Constraints

- Rendu entièrement en emoji : pas d'upload d'image, pas de SVG dessiné à la main.
- Un seul slot d'accessoire (pas de cumul).
- Catalogue d'accessoires et paliers codés en dur côté serveur, pas de table en base : `😎` à 5 victoires, `🎩` à 10, `👑` à 25, `🏆` à 50.
- Le compteur de victoires compte toutes les parties terminées avec `rank = 1`, tous modes confondus (Normal + Survie).
- Personnalisation uniquement sur la page Profil (`web/src/pages/Profile.tsx`), pas de sélecteur rapide ailleurs.
- L'avatar est lu depuis `users` au moment où `GameManager` ajoute le joueur à la partie (`addPlayer`) et diffusé via Socket.IO ; un changement d'avatar pendant une partie en cours n'affecte pas cette partie.
- Le serveur revalide toujours côté back qu'un accessoire demandé est débloqué avant de l'enregistrer — jamais de confiance dans le front.
- Pas de framework de test côté `web/` : les tâches frontend se vérifient avec `cd web && npm run build` (`tsc --noEmit` + `vite build`), pas de tests automatisés à écrire pour ces tâches.

---

### Task 1: Colonnes avatar sur `users`

**Files:**
- Modify: `server/src/db.ts`
- Test: `server/test/db.test.ts`

**Interfaces:**
- Produces: colonnes `avatar_base TEXT NOT NULL DEFAULT '😀'`, `avatar_color TEXT NOT NULL DEFAULT '#8b5cf6'`, `avatar_accessory TEXT` sur `users`, utilisées par toutes les tâches suivantes.

- [ ] **Step 1: Écrire les tests qui échouent**

Ajouter à la fin de `server/test/db.test.ts` (avant la fermeture du `describe('openDb', ...)`, donc juste avant la ligne `})` finale) :

```ts
  it('un nouvel utilisateur a un avatar par défaut', () => {
    const db = openDb(':memory:')
    db.exec("INSERT INTO users (pseudo, password_hash) VALUES ('a', 'h')")
    const row = db
      .prepare('SELECT avatar_base, avatar_color, avatar_accessory FROM users WHERE pseudo = ?')
      .get('a')
    expect(row).toEqual({ avatar_base: '😀', avatar_color: '#8b5cf6', avatar_accessory: null })
  })

  it('ajoute les colonnes avatar aux anciennes bases sans les perdre', () => {
    const dir = mkdtempSync(join(tmpdir(), 'quiz-db-'))
    const path = join(dir, 'test.db')
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pseudo TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    legacy.exec("INSERT INTO users (pseudo, password_hash) VALUES ('bob', 'h')")
    legacy.close()

    const db = openDb(path)
    const row = db
      .prepare('SELECT pseudo, avatar_base, avatar_color, avatar_accessory FROM users WHERE pseudo = ?')
      .get('bob')
    expect(row).toEqual({ pseudo: 'bob', avatar_base: '😀', avatar_color: '#8b5cf6', avatar_accessory: null })
    db.close()

    rmSync(dir, { recursive: true, force: true })
  })
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd server && npx vitest run test/db.test.ts`
Expected: FAIL — `no such column: avatar_base`

- [ ] **Step 3: Ajouter les colonnes dans le schéma et la migration**

Dans `server/src/db.ts`, modifier la table `users` du `SCHEMA` :

```ts
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pseudo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  avatar_base TEXT NOT NULL DEFAULT '😀',
  avatar_color TEXT NOT NULL DEFAULT '#8b5cf6',
  avatar_accessory TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```//keep the rest of SCHEMA unchanged

Puis, dans `openDb`, ajouter la migration après celle de `games` :

```ts
export function openDb(path: string): DB {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  const gameColumns = (db.prepare('PRAGMA table_info(games)').all() as { name: string }[]).map((c) => c.name)
  if (!gameColumns.includes('mode')) db.exec("ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'normal'")
  if (!gameColumns.includes('initial_ms')) db.exec('ALTER TABLE games ADD COLUMN initial_ms INTEGER')
  const userColumns = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name)
  if (!userColumns.includes('avatar_base')) db.exec("ALTER TABLE users ADD COLUMN avatar_base TEXT NOT NULL DEFAULT '😀'")
  if (!userColumns.includes('avatar_color')) db.exec("ALTER TABLE users ADD COLUMN avatar_color TEXT NOT NULL DEFAULT '#8b5cf6'")
  if (!userColumns.includes('avatar_accessory')) db.exec('ALTER TABLE users ADD COLUMN avatar_accessory TEXT')
  return db
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd server && npx vitest run test/db.test.ts`
Expected: PASS (tous les tests du fichier, y compris les 2 nouveaux)

- [ ] **Step 5: Commit**

```bash
git add server/src/db.ts server/test/db.test.ts
git commit -m "$(cat <<'EOF'
feat: colonnes avatar sur users (forme, couleur, accessoire)

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Catalogue d'accessoires

**Files:**
- Create: `server/src/avatarCatalog.ts`
- Test: `server/test/avatarCatalog.test.ts`

**Interfaces:**
- Produces: `AVATAR_BASES: string[]`, `AVATAR_COLORS: { name: string; hex: string }[]`, `ACCESSORIES: { emoji: string; winsRequired: number }[]`, `isUnlocked(accessoryEmoji: string, wins: number): boolean` — utilisés par Task 3 (routes) et par le frontend (Task 9, valeurs dupliquées côté API, pas importées directement puisque `web/` et `server/` sont deux packages séparés).

- [ ] **Step 1: Écrire le test qui échoue**

Create `server/test/avatarCatalog.test.ts` :

```ts
import { describe, it, expect } from 'vitest'
import { ACCESSORIES, isUnlocked } from '../src/avatarCatalog.js'

describe('isUnlocked', () => {
  it('verrouillé sous le seuil de victoires', () => {
    expect(isUnlocked('😎', 4)).toBe(false)
  })
  it('débloqué au seuil de victoires exact', () => {
    expect(isUnlocked('😎', 5)).toBe(true)
  })
  it('débloqué au-delà du seuil', () => {
    expect(isUnlocked('👑', 30)).toBe(true)
  })
  it('emoji inconnu jamais débloqué', () => {
    expect(isUnlocked('🍕', 9999)).toBe(false)
  })
})

describe('ACCESSORIES', () => {
  it('ne contient pas de palier à 1 victoire', () => {
    expect(ACCESSORIES.some((a) => a.winsRequired === 1)).toBe(false)
  })
  it('a 4 accessoires aux seuils attendus', () => {
    expect(ACCESSORIES.map((a) => a.winsRequired).sort((x, y) => x - y)).toEqual([5, 10, 25, 50])
  })
})
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `cd server && npx vitest run test/avatarCatalog.test.ts`
Expected: FAIL — `Cannot find module '../src/avatarCatalog.js'`

- [ ] **Step 3: Créer le catalogue**

Create `server/src/avatarCatalog.ts` :

```ts
export type AvatarColor = { name: string; hex: string }
export type Accessory = { emoji: string; winsRequired: number }

export const AVATAR_BASES = ['😀', '🤖', '🐱', '🦊', '🐸', '👽', '🐵', '🦁']

export const AVATAR_COLORS: AvatarColor[] = [
  { name: 'violet', hex: '#8b5cf6' },
  { name: 'cyan', hex: '#22d3ee' },
  { name: 'rose', hex: '#f472b6' },
  { name: 'or', hex: '#ffd700' },
  { name: 'argent', hex: '#c0c0c0' },
  { name: 'bronze', hex: '#cd7f32' },
]

export const ACCESSORIES: Accessory[] = [
  { emoji: '😎', winsRequired: 5 },
  { emoji: '🎩', winsRequired: 10 },
  { emoji: '👑', winsRequired: 25 },
  { emoji: '🏆', winsRequired: 50 },
]

export function isUnlocked(accessoryEmoji: string, wins: number): boolean {
  const accessory = ACCESSORIES.find((a) => a.emoji === accessoryEmoji)
  return accessory !== undefined && wins >= accessory.winsRequired
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `cd server && npx vitest run test/avatarCatalog.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/avatarCatalog.ts server/test/avatarCatalog.test.ts
git commit -m "$(cat <<'EOF'
feat: catalogue des formes, couleurs et accessoires d'avatar

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Routes `GET/PUT /api/avatar`

**Files:**
- Create: `server/src/avatar.ts`
- Modify: `server/src/app.ts`
- Test: `server/test/avatar.test.ts`

**Interfaces:**
- Consumes: `userFromRequest(db, req)` de `server/src/auth.ts` ; `AVATAR_BASES`, `AVATAR_COLORS`, `ACCESSORIES`, `isUnlocked` de `server/src/avatarCatalog.ts` (Task 2) ; colonnes `avatar_base`/`avatar_color`/`avatar_accessory` sur `users` (Task 1).
- Produces: `registerAvatarRoutes(app: FastifyInstance, db: DB): void`, monté dans `buildApp`. Réponse JSON `{ base, color, accessory, wins, bases, colors, accessories }` où `accessories` est `{ emoji, winsRequired, unlocked }[]` — forme consommée par le frontend en Task 9.

- [ ] **Step 1: Écrire les tests qui échouent**

Create `server/test/avatar.test.ts` :

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { openDb, type DB } from '../src/db.js'
import { buildApp } from '../src/app.js'

let app: FastifyInstance
let db: DB
let cookie: string
let userId: number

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
  cookie = String(reg.headers['set-cookie']).split(';')[0]
  userId = (reg.json() as { id: number }).id
})

describe('GET /api/avatar', () => {
  it('exige une session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/avatar' })).statusCode).toBe(401)
  })

  it('avatar par défaut, tous les accessoires verrouillés à 0 victoire', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/avatar', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { base: string; color: string; accessory: string | null; wins: number; accessories: { unlocked: boolean }[] }
    expect(body).toMatchObject({ base: '😀', color: '#8b5cf6', accessory: null, wins: 0 })
    expect(body.accessories.every((a) => !a.unlocked)).toBe(true)
  })

  it('débloque les accessoires en fonction des victoires', async () => {
    for (let i = 0; i < 5; i++) seedFinishedGame(db, `AAA${i}`, [{ userId, score: 100, rank: 1 }])
    const res = await app.inject({ method: 'GET', url: '/api/avatar', headers: { cookie } })
    const body = res.json() as { wins: number; accessories: { emoji: string; unlocked: boolean }[] }
    expect(body.wins).toBe(5)
    expect(body.accessories.find((a) => a.emoji === '😎')?.unlocked).toBe(true)
    expect(body.accessories.find((a) => a.emoji === '🎩')?.unlocked).toBe(false)
  })
})

describe('PUT /api/avatar', () => {
  it('exige une session', async () => {
    const res = await app.inject({
      method: 'PUT', url: '/api/avatar',
      payload: { base: '🤖', color: '#22d3ee', accessory: null },
    })
    expect(res.statusCode).toBe(401)
  })

  it('rejette une forme de base inconnue', async () => {
    const res = await app.inject({
      method: 'PUT', url: '/api/avatar', headers: { cookie },
      payload: { base: '💩', color: '#8b5cf6', accessory: null },
    })
    expect(res.statusCode).toBe(400)
  })

  it('rejette une couleur inconnue', async () => {
    const res = await app.inject({
      method: 'PUT', url: '/api/avatar', headers: { cookie },
      payload: { base: '😀', color: '#000000', accessory: null },
    })
    expect(res.statusCode).toBe(400)
  })

  it('rejette un accessoire non débloqué', async () => {
    const res = await app.inject({
      method: 'PUT', url: '/api/avatar', headers: { cookie },
      payload: { base: '😀', color: '#8b5cf6', accessory: '😎' },
    })
    expect(res.statusCode).toBe(400)
  })

  it('accepte et persiste un avatar valide', async () => {
    for (let i = 0; i < 5; i++) seedFinishedGame(db, `AAA${i}`, [{ userId, score: 100, rank: 1 }])
    const res = await app.inject({
      method: 'PUT', url: '/api/avatar', headers: { cookie },
      payload: { base: '🤖', color: '#22d3ee', accessory: '😎' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ base: '🤖', color: '#22d3ee', accessory: '😎' })

    const again = await app.inject({ method: 'GET', url: '/api/avatar', headers: { cookie } })
    expect(again.json()).toMatchObject({ base: '🤖', color: '#22d3ee', accessory: '😎' })
  })
})
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd server && npx vitest run test/avatar.test.ts`
Expected: FAIL — `Cannot find module '../src/avatar.js'` (le module n'existe pas encore)

- [ ] **Step 3: Créer les routes**

Create `server/src/avatar.ts` :

```ts
import type { FastifyInstance } from 'fastify'
import type { DB } from './db.js'
import { userFromRequest } from './auth.js'
import { AVATAR_BASES, AVATAR_COLORS, ACCESSORIES, isUnlocked } from './avatarCatalog.js'

type AvatarRow = { avatar_base: string; avatar_color: string; avatar_accessory: string | null }

function winsFor(db: DB, userId: number): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS wins FROM game_players gp
       JOIN games g ON g.id = gp.game_id AND g.status = 'finished'
       WHERE gp.user_id = ? AND gp.rank = 1`
    )
    .get(userId) as { wins: number }
  return row.wins
}

function avatarPayload(db: DB, userId: number) {
  const row = db
    .prepare('SELECT avatar_base, avatar_color, avatar_accessory FROM users WHERE id = ?')
    .get(userId) as AvatarRow
  const wins = winsFor(db, userId)
  return {
    base: row.avatar_base,
    color: row.avatar_color,
    accessory: row.avatar_accessory,
    wins,
    bases: AVATAR_BASES,
    colors: AVATAR_COLORS,
    accessories: ACCESSORIES.map((a) => ({ ...a, unlocked: wins >= a.winsRequired })),
  }
}

export function registerAvatarRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/avatar', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    return reply.send(avatarPayload(db, user.id))
  })

  app.put('/api/avatar', async (req, reply) => {
    const user = userFromRequest(db, req)
    if (!user) return reply.code(401).send({ error: 'Non connecté.' })
    const { base, color, accessory } = (req.body ?? {}) as {
      base?: string
      color?: string
      accessory?: string | null
    }
    if (typeof base !== 'string' || !AVATAR_BASES.includes(base)) {
      return reply.code(400).send({ error: 'Forme de base invalide.' })
    }
    if (typeof color !== 'string' || !AVATAR_COLORS.some((c) => c.hex === color)) {
      return reply.code(400).send({ error: 'Couleur invalide.' })
    }
    if (accessory !== null && accessory !== undefined) {
      if (typeof accessory !== 'string' || !isUnlocked(accessory, winsFor(db, user.id))) {
        return reply.code(400).send({ error: 'Accessoire non débloqué.' })
      }
    }
    db.prepare('UPDATE users SET avatar_base = ?, avatar_color = ?, avatar_accessory = ? WHERE id = ?').run(
      base, color, accessory ?? null, user.id
    )
    return reply.send(avatarPayload(db, user.id))
  })
}
```

Modify `server/src/app.ts` :

```ts
import fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import type { DB } from './db.js'
import { registerAuthRoutes } from './auth.js'
import { registerHistoryRoutes } from './history.js'
import { registerAvatarRoutes } from './avatar.js'

export function buildApp(db: DB): FastifyInstance {
  const app = fastify()
  app.register(cookie, { secret: process.env.SESSION_SECRET ?? 'dev-secret-change-me' })
  registerAuthRoutes(app, db)
  registerHistoryRoutes(app, db)
  registerAvatarRoutes(app, db)
  return app
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd server && npx vitest run test/avatar.test.ts`
Expected: PASS

- [ ] **Step 5: Lancer toute la suite serveur pour vérifier l'absence de régression**

Run: `cd server && npm test`
Expected: PASS (tous les fichiers, y compris `history.test.ts`, `auth.test.ts`, etc.)

- [ ] **Step 6: Commit**

```bash
git add server/src/avatar.ts server/src/app.ts server/test/avatar.test.ts
git commit -m "$(cat <<'EOF'
feat: routes GET/PUT /api/avatar avec revalidation serveur du déblocage

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Diffusion de l'avatar dans `GameManager`

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: colonnes `avatar_base`/`avatar_color`/`avatar_accessory` sur `users` (Task 1).
- Produces: `PlayerView` gagne `avatarBase: string`, `avatarColor: string`, `avatarAccessory: string | null` ; `ranking()` (privée) inclut ces 3 champs dans chaque entrée retournée, donc `question:result.ranking` et `game:finished.ranking` les portent aussi.

- [ ] **Step 1: Écrire les tests qui échouent**

Dans `server/test/gameManager.test.ts`, changer l'import en tête de fichier pour exposer `PlayerView` :

```ts
import { GameManager, type ManagerEvent, type PlayerView } from '../src/gameManager.js'
```

Ajouter un nouveau `describe` juste après celui de `déroulement d'une question` (donc avant `describe('validation par l'hôte', ...)`) :

```ts
describe('avatar du joueur', () => {
  it('reprend l’avatar du profil dans PlayerView (lobby)', async () => {
    db.prepare(
      "UPDATE users SET avatar_base = '🤖', avatar_color = '#22d3ee', avatar_accessory = '👑' WHERE id = ?"
    ).run(alice.id)
    manager.createGame(alice, 'la France', 2)
    await tick()
    const lobby = last('lobby:update')!.payload as { players: PlayerView[] }
    expect(lobby.players[0]).toMatchObject({
      avatarBase: '🤖',
      avatarColor: '#22d3ee',
      avatarAccessory: '👑',
    })
  })

  it('inclut l’avatar dans le classement (ranking)', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code)
    manager.submitAnswer(alice.id, code, 'Hugo')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code)
    const finished = last('game:finished')!.payload as {
      ranking: { pseudo: string; avatarBase: string; avatarColor: string; avatarAccessory: string | null }[]
    }
    expect(finished.ranking[0]).toMatchObject({ pseudo: 'alice', avatarBase: '😀', avatarColor: '#8b5cf6', avatarAccessory: null })
  })
})
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd server && npx vitest run test/gameManager.test.ts -t "avatar du joueur"`
Expected: FAIL — `avatarBase`/`avatarColor`/`avatarAccessory` absents de l'objet reçu

- [ ] **Step 3: Propager l'avatar dans `PlayerView` et `ranking()`**

Dans `server/src/gameManager.ts`, modifier le type `PlayerView` (ligne 11) :

```ts
export type PlayerView = {
  userId: number
  pseudo: string
  score: number
  connected: boolean
  avatarBase: string
  avatarColor: string
  avatarAccessory: string | null
}
```

Modifier `addPlayer` (autour de la ligne 121) :

```ts
  private addPlayer(game: LiveGame, user: { id: number; pseudo: string }) {
    this.db
      .prepare('INSERT OR IGNORE INTO game_players (game_id, user_id) VALUES (?, ?)')
      .run(game.id, user.id)
    if (!game.players.has(user.id)) {
      const avatar = this.db
        .prepare('SELECT avatar_base, avatar_color, avatar_accessory FROM users WHERE id = ?')
        .get(user.id) as { avatar_base: string; avatar_color: string; avatar_accessory: string | null }
      game.players.set(user.id, {
        userId: user.id,
        pseudo: user.pseudo,
        score: 0,
        connected: true,
        avatarBase: avatar.avatar_base,
        avatarColor: avatar.avatar_color,
        avatarAccessory: avatar.avatar_accessory,
      })
    }
    this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
  }
```

Modifier `ranking()` (autour de la ligne 512) :

```ts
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
        avatarBase: p.avatarBase,
        avatarColor: p.avatarColor,
        avatarAccessory: p.avatarAccessory,
      }))
  }
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: PASS (tout le fichier, y compris les tests existants)

- [ ] **Step 5: Lancer toute la suite serveur**

Run: `cd server && npm test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "$(cat <<'EOF'
feat: diffusion de l'avatar joueur dans PlayerView et le classement

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Composant `Avatar`

**Files:**
- Create: `web/src/components/Avatar.tsx`

**Interfaces:**
- Produces: `<Avatar base={string} color={string} accessory={string | null | undefined} size={'sm' | 'md' | 'lg'} />`, un `span` autonome sans dépendance à un contexte — consommé par Task 7, 8 et 9.

Pas de framework de test frontend dans ce repo (voir Global Constraints) : ce composant se vérifie par typecheck/build.

- [ ] **Step 1: Créer le composant**

Create `web/src/components/Avatar.tsx` :

```tsx
type Size = 'sm' | 'md' | 'lg'

type Props = {
  base: string
  color: string
  accessory?: string | null
  size?: Size
}

const SIZES: Record<Size, { box: string; badge: string }> = {
  sm: { box: 'h-8 w-8 text-base', badge: 'h-3.5 w-3.5 text-[0.6rem] -bottom-0.5 -right-0.5' },
  md: { box: 'h-12 w-12 text-2xl', badge: 'h-5 w-5 text-xs -bottom-1 -right-1' },
  lg: { box: 'h-20 w-20 text-4xl', badge: 'h-8 w-8 text-base -bottom-1.5 -right-1.5' },
}

export default function Avatar({ base, color, accessory, size = 'md' }: Props) {
  const s = SIZES[size]
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className={`flex items-center justify-center rounded-full ${s.box}`}
        style={{ backgroundColor: `${color}33`, border: `1px solid ${color}99` }}
      >
        {base}
      </span>
      {accessory && (
        <span
          className={`absolute flex items-center justify-center rounded-full border border-white/10 bg-night ${s.badge}`}
        >
          {accessory}
        </span>
      )}
    </span>
  )
}
```

- [ ] **Step 2: Vérifier le typecheck et le build**

Run: `cd web && npm run build`
Expected: build réussi, aucune erreur TypeScript (le composant n'est pas encore utilisé mais doit compiler seul)

- [ ] **Step 3: Commit**

```bash
git add web/src/components/Avatar.tsx
git commit -m "$(cat <<'EOF'
feat: composant Avatar (forme + couleur + accessoire en emoji)

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Types frontend

**Files:**
- Modify: `web/src/screens/types.ts`

**Interfaces:**
- Produces: `Player` gagne `avatarBase: string`, `avatarColor: string`, `avatarAccessory: string | null` ; l'entrée de `Ranking` et de `QuestionResult.ranking` gagne les 3 mêmes champs — consommé par Task 7 et 8.

- [ ] **Step 1: Modifier les types**

Remplacer le contenu de `web/src/screens/types.ts` par :

```ts
export type Player = {
  userId: number
  pseudo: string
  score: number
  connected: boolean
  avatarBase: string
  avatarColor: string
  avatarAccessory: string | null
}

export type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'validating' | 'reveal' | 'finished' | 'failed'
  hostUserId: number
  numQuestions: number
  currentIndex: number
  players: Player[]
  question?: { index: number; total: number; text: string; remainingMs: number }
  answeredUserIds?: number[]
  pendingValidation?: PendingAnswer[]
  canonicalAnswer?: string
  error?: string
}

export type PendingAnswer = { userId: number; pseudo: string; text: string }

export type RankingEntry = {
  userId: number
  pseudo: string
  score: number
  rank: number
  avatarBase: string
  avatarColor: string
  avatarAccessory: string | null
}

export type QuestionResult = {
  index: number
  answer: string
  results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[]
  ranking: RankingEntry[]
  fastest?: { userId: number; pseudo: string; responseMs: number }
  isLast: boolean
}

export type Ranking = RankingEntry[]

export type Award = { userId: number; pseudo: string; title: string; reason: string }
```

- [ ] **Step 2: Vérifier le typecheck**

Run: `cd web && npm run build`
Expected: FAIL attendu — les usages de `Player`/`Ranking` dans `PlayerChip`/`Podium`/écrans ne fournissent pas encore les nouveaux champs. Noter les fichiers en erreur, ils sont couverts par les tâches 7 et 8.

- [ ] **Step 3: Commit**

```bash
git add web/src/screens/types.ts
git commit -m "$(cat <<'EOF'
feat: types Player/Ranking incluent les champs avatar

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Avatar dans `PlayerChip` (lobby, question, génération)

**Files:**
- Modify: `web/src/components/PlayerChip.tsx`
- Modify: `web/src/screens/LobbyScreen.tsx`
- Modify: `web/src/screens/QuestionScreen.tsx`
- Modify: `web/src/screens/GeneratingScreen.tsx`

**Interfaces:**
- Consumes: `Avatar` (Task 5), `Player` (Task 6).
- Produces: `PlayerChip` accepte `avatarBase`, `avatarColor`, `avatarAccessory` en plus des props existantes.

- [ ] **Step 1: Modifier `PlayerChip`**

Replace `web/src/components/PlayerChip.tsx` en entier par :

```tsx
import { motion } from 'motion/react'
import Avatar from './Avatar'

type Props = {
  pseudo: string
  isHost: boolean
  connected: boolean
  answered?: boolean
  avatarBase: string
  avatarColor: string
  avatarAccessory: string | null
}

export default function PlayerChip({
  pseudo,
  isHost,
  connected,
  answered = false,
  avatarBase,
  avatarColor,
  avatarAccessory,
}: Props) {
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.4, y: 12 }}
      animate={{ opacity: connected ? 1 : 0.35, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
      className={`inline-flex items-center gap-1.5 rounded-full border py-1 pr-4 pl-1.5 text-sm font-medium ${
        isHost
          ? 'border-neon-violet/40 bg-neon-violet/10 text-violet-200'
          : 'border-white/10 bg-white/5 text-slate-200'
      } ${answered ? 'ring-2 ring-neon-cyan/60 shadow-[0_0_12px_rgba(34,211,238,0.35)]' : ''}`}
    >
      <Avatar base={avatarBase} color={avatarColor} accessory={avatarAccessory} size="sm" />
      {isHost && <span aria-label="hôte">👑</span>}
      {pseudo}
      {answered && <span aria-label="a répondu" className="text-neon-cyan">✓</span>}
    </motion.span>
  )
}
```

(Le padding passe de `px-4` à `pr-4 pl-1.5` pour laisser l'avatar respirer côté gauche du chip.)

- [ ] **Step 2: Passer les nouvelles props depuis `LobbyScreen`**

Dans `web/src/screens/LobbyScreen.tsx`, remplacer :

```tsx
        {state.players.map((p) => (
          <PlayerChip key={p.userId} pseudo={p.pseudo} isHost={p.userId === state.hostUserId} connected={p.connected} />
        ))}
```

par :

```tsx
        {state.players.map((p) => (
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            isHost={p.userId === state.hostUserId}
            connected={p.connected}
            avatarBase={p.avatarBase}
            avatarColor={p.avatarColor}
            avatarAccessory={p.avatarAccessory}
          />
        ))}
```

- [ ] **Step 3: Passer les nouvelles props depuis `QuestionScreen`**

Dans `web/src/screens/QuestionScreen.tsx`, remplacer :

```tsx
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            isHost={p.userId === hostUserId}
            connected={p.connected}
            answered={answeredIds.includes(p.userId)}
          />
```

par :

```tsx
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            isHost={p.userId === hostUserId}
            connected={p.connected}
            answered={answeredIds.includes(p.userId)}
            avatarBase={p.avatarBase}
            avatarColor={p.avatarColor}
            avatarAccessory={p.avatarAccessory}
          />
```

- [ ] **Step 4: Passer les nouvelles props depuis `GeneratingScreen`**

Dans `web/src/screens/GeneratingScreen.tsx`, remplacer :

```tsx
        {players.map((p) => (
          <PlayerChip key={p.userId} pseudo={p.pseudo} isHost={p.userId === hostUserId} connected={p.connected} />
        ))}
```

par :

```tsx
        {players.map((p) => (
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            isHost={p.userId === hostUserId}
            connected={p.connected}
            avatarBase={p.avatarBase}
            avatarColor={p.avatarColor}
            avatarAccessory={p.avatarAccessory}
          />
        ))}
```

- [ ] **Step 5: Vérifier le typecheck et le build**

Run: `cd web && npm run build`
Expected: build réussi, plus d'erreur sur `PlayerChip`/`LobbyScreen`/`QuestionScreen`/`GeneratingScreen` (des erreurs peuvent subsister sur `Podium`/`RevealScreen`, couvertes par la Task 8)

- [ ] **Step 6: Commit**

```bash
git add web/src/components/PlayerChip.tsx web/src/screens/LobbyScreen.tsx web/src/screens/QuestionScreen.tsx web/src/screens/GeneratingScreen.tsx
git commit -m "$(cat <<'EOF'
feat: affichage de l'avatar dans PlayerChip (lobby, question, génération)

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: Avatar dans `Podium` et le classement de `RevealScreen`

**Files:**
- Modify: `web/src/components/Podium.tsx`
- Modify: `web/src/screens/RevealScreen.tsx`

**Interfaces:**
- Consumes: `Avatar` (Task 5), `RankingEntry` (Task 6, structurellement compatible avec le type local de `Podium.tsx`).

- [ ] **Step 1: Modifier `Podium.tsx`**

Dans `web/src/components/Podium.tsx`, remplacer la ligne :

```tsx
export type RankingEntry = { userId: number; pseudo: string; score: number; rank: number }
```

par :

```tsx
export type RankingEntry = {
  userId: number
  pseudo: string
  score: number
  rank: number
  avatarBase: string
  avatarColor: string
  avatarAccessory: string | null
}
```

Ajouter l'import en tête de fichier :

```tsx
import Avatar from './Avatar'
```

Dans le rendu des 3 premiers (bloc `bySlot.map`), insérer l'avatar avant le medal, en remplaçant :

```tsx
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: cfg.delay + 0.35 }}
                className="text-center"
              >
                <div className="text-3xl">{cfg.medal}</div>
                <div className={`max-w-full truncate font-semibold ${cfg.color}`}>{entry.pseudo}</div>
```

par :

```tsx
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: cfg.delay + 0.35 }}
                className="flex flex-col items-center text-center"
              >
                <Avatar base={entry.avatarBase} color={entry.avatarColor} accessory={entry.avatarAccessory} size="md" />
                <div className="mt-1 text-3xl">{cfg.medal}</div>
                <div className={`max-w-full truncate font-semibold ${cfg.color}`}>{entry.pseudo}</div>
```

Dans la liste `others` (au-delà du top 3), remplacer :

```tsx
              <span className="font-display w-6 text-slate-400">{p.rank}</span>
              <span className="flex-1">{p.pseudo}</span>
```

par :

```tsx
              <span className="font-display w-6 text-slate-400">{p.rank}</span>
              <Avatar base={p.avatarBase} color={p.avatarColor} accessory={p.avatarAccessory} size="sm" />
              <span className="flex-1">{p.pseudo}</span>
```

- [ ] **Step 2: Modifier le bloc « Classement » de `RevealScreen.tsx`**

Ajouter l'import en tête de fichier :

```tsx
import Avatar from '../components/Avatar'
```

Remplacer :

```tsx
              <span className="flex-1 font-medium">{r.pseudo}</span>
              <span className="font-display font-bold text-slate-200">
                <AnimatedNumber from={prevScore} value={finalEntry.score} /> pts
              </span>
```

par :

```tsx
              <Avatar base={finalEntry.avatarBase} color={finalEntry.avatarColor} accessory={finalEntry.avatarAccessory} size="sm" />
              <span className="flex-1 font-medium">{r.pseudo}</span>
              <span className="font-display font-bold text-slate-200">
                <AnimatedNumber from={prevScore} value={finalEntry.score} /> pts
              </span>
```

- [ ] **Step 3: Vérifier le typecheck et le build**

Run: `cd web && npm run build`
Expected: build réussi, plus aucune erreur TypeScript sur l'ensemble du projet (toutes les erreurs de la Task 6 sont résorbées)

- [ ] **Step 4: Commit**

```bash
git add web/src/components/Podium.tsx web/src/screens/RevealScreen.tsx
git commit -m "$(cat <<'EOF'
feat: affichage de l'avatar sur le podium et le classement intermédiaire

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: Personnalisation de l'avatar sur la page Profil

**Files:**
- Create: `web/src/components/AvatarEditor.tsx`
- Modify: `web/src/pages/Profile.tsx`

**Interfaces:**
- Consumes: `Avatar` (Task 5), `api<T>(path, opts)` de `web/src/api.ts`, `GET/PUT /api/avatar` (Task 3).
- Produces: `<AvatarEditor />`, composant autonome sans props, monté dans `Profile.tsx`.

- [ ] **Step 1: Créer `AvatarEditor.tsx`**

Create `web/src/components/AvatarEditor.tsx` :

```tsx
import { useEffect, useState } from 'react'
import { api } from '../api'
import Avatar from './Avatar'
import GlassCard from './GlassCard'

type AvatarData = {
  base: string
  color: string
  accessory: string | null
  wins: number
  bases: string[]
  colors: { name: string; hex: string }[]
  accessories: { emoji: string; winsRequired: number; unlocked: boolean }[]
}

export default function AvatarEditor() {
  const [data, setData] = useState<AvatarData | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<AvatarData>('/api/avatar')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  const update = (patch: Partial<Pick<AvatarData, 'base' | 'color' | 'accessory'>>) => {
    if (!data) return
    const next = { base: data.base, color: data.color, accessory: data.accessory, ...patch }
    api<AvatarData>('/api/avatar', { method: 'PUT', body: JSON.stringify(next) })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }

  if (error) return <p className="text-center text-rose-400">{error}</p>
  if (!data) return <p className="text-center text-slate-400">Chargement…</p>

  return (
    <GlassCard glow="cyan" className="mb-6 flex flex-col items-center gap-5 py-6">
      <Avatar base={data.base} color={data.color} accessory={data.accessory} size="lg" />

      <div>
        <p className="mb-2 text-center text-xs tracking-widest text-slate-400 uppercase">Forme</p>
        <div className="flex flex-wrap justify-center gap-2">
          {data.bases.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => update({ base: b })}
              className={`flex h-10 w-10 items-center justify-center rounded-full text-xl transition-colors ${
                b === data.base ? 'bg-neon-violet/20 ring-2 ring-neon-violet/60' : 'bg-white/5 hover:bg-white/10'
              }`}
            >
              {b}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-center text-xs tracking-widest text-slate-400 uppercase">Couleur</p>
        <div className="flex flex-wrap justify-center gap-2">
          {data.colors.map((c) => (
            <button
              key={c.hex}
              type="button"
              aria-label={c.name}
              onClick={() => update({ color: c.hex })}
              className={`h-8 w-8 rounded-full transition-transform ${
                c.hex === data.color ? 'scale-110 ring-2 ring-white/60' : ''
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-center text-xs tracking-widest text-slate-400 uppercase">Accessoire</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => update({ accessory: null })}
            className={`flex h-10 w-10 items-center justify-center rounded-full text-sm text-slate-400 transition-colors ${
              data.accessory === null ? 'bg-neon-violet/20 ring-2 ring-neon-violet/60' : 'bg-white/5 hover:bg-white/10'
            }`}
          >
            Aucun
          </button>
          {data.accessories.map((a) => (
            <button
              key={a.emoji}
              type="button"
              disabled={!a.unlocked}
              title={a.unlocked ? undefined : `Débloqué à ${a.winsRequired} victoires`}
              onClick={() => update({ accessory: a.emoji })}
              className={`flex h-10 w-10 items-center justify-center rounded-full text-xl transition-colors ${
                !a.unlocked
                  ? 'cursor-not-allowed bg-white/5 opacity-30'
                  : a.emoji === data.accessory
                    ? 'bg-neon-violet/20 ring-2 ring-neon-violet/60'
                    : 'bg-white/5 hover:bg-white/10'
              }`}
            >
              {a.emoji}
            </button>
          ))}
        </div>
      </div>
    </GlassCard>
  )
}
```

- [ ] **Step 2: Monter le composant dans `Profile.tsx`**

Dans `web/src/pages/Profile.tsx`, ajouter l'import :

```tsx
import AvatarEditor from '../components/AvatarEditor'
```

Puis insérer `<AvatarEditor />` juste après le titre, en remplaçant :

```tsx
      <h1 className="mb-6 text-center font-display text-2xl font-bold tracking-widest uppercase">
        {user?.pseudo}
      </h1>

      <div className="mb-6 grid grid-cols-3 gap-4">
```

par :

```tsx
      <h1 className="mb-6 text-center font-display text-2xl font-bold tracking-widest uppercase">
        {user?.pseudo}
      </h1>

      <AvatarEditor />

      <div className="mb-6 grid grid-cols-3 gap-4">
```

- [ ] **Step 3: Vérifier le typecheck et le build**

Run: `cd web && npm run build`
Expected: build réussi, aucune erreur TypeScript

- [ ] **Step 4: Commit**

```bash
git add web/src/components/AvatarEditor.tsx web/src/pages/Profile.tsx
git commit -m "$(cat <<'EOF'
feat: personnalisation de l'avatar sur la page Profil

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 10: Vérification manuelle bout-en-bout

**Files:** aucun (vérification uniquement)

- [ ] **Step 1: Démarrer les serveurs**

Run (terminal 1): `cd server && npm run dev`
Run (terminal 2): `cd web && npm run dev`

- [ ] **Step 2: Vérifier la personnalisation sur le profil**

Dans le navigateur, se connecter avec un compte existant, aller sur `/profile`, vérifier que :
- l'avatar par défaut s'affiche (😀 sur fond violet)
- changer de forme et de couleur se reflète immédiatement
- les 4 accessoires apparaissent grisés avec une infobulle « Débloqué à N victoires » et sont désactivés au clic

- [ ] **Step 3: Débloquer un accessoire et vérifier le déblocage**

Insérer manuellement 5 victoires pour le compte de test (ou jouer 5 parties en solo si le mode le permet), recharger `/profile`, vérifier que l'accessoire à 5 victoires (😎) devient cliquable et s'applique à l'avatar affiché en haut du bloc.

- [ ] **Step 4: Vérifier l'affichage en partie multijoueur**

Ouvrir deux sessions navigateur (ou une navigation privée) avec deux comptes ayant des avatars différents, créer une partie avec l'un, rejoindre avec l'autre, et vérifier que :
- le lobby affiche les deux avatars distincts à côté des pseudos
- l'écran de question affiche aussi les avatars
- après une question, le classement de `RevealScreen` affiche les avatars
- à la fin de la partie, le podium affiche les avatars

- [ ] **Step 5: Confirmer l'absence de régression**

Run: `cd server && npm test`
Expected: PASS

Run: `cd web && npm run build`
Expected: build réussi
