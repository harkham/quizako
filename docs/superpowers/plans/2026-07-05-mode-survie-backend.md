# Mode Survie — Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a second game mode, "Survie" (per-player countdown, cascading elimination, on-the-fly question generation), fully implemented server-side, coexisting with the existing "normal" mode without changing its behavior.

**Architecture:** Branch the new mode directly inside the existing `GameManager` (`server/src/gameManager.ts`) via a `mode: 'normal' | 'survival'` field, diverging the question-lifecycle methods (`startQuestion`, `submitAnswer`, `endQuestion`'s downstream `finalizeQuestion`, `next`, ranking) while keeping shared plumbing (lobby, join, reconnect, socket wiring) untouched. No new files, no subclassing — see `docs/superpowers/specs/2026-07-05-mode-survie-design.md` for the full rationale.

**Tech Stack:** Fastify 5, socket.io, better-sqlite3, vitest (existing stack — no new dependencies).

## Global Constraints

- Front-end (`web/`) is explicitly out of scope for this plan — do not touch any file under `web/`.
- Chrono initial (`initialMs`) bounds: 30 000–600 000 ms (30s–10min).
- On-the-fly generation batch size: 5 questions per batch (constant `SURVIVAL_BATCH_SIZE`).
- Minimum 2 players required to start a survival game (no minimum change for normal mode).
- Reuse `computePoints(responseMs, totalMs)` from `server/src/scoring.ts` unchanged — no edits to that file.
- Existing normal-mode behavior and its test suite must keep passing unmodified throughout.
- No dependency additions, no DB migration framework — schema changes via idempotent `ALTER TABLE ADD COLUMN` guards (SQLite has no other portable way to add columns to pre-existing files here).

---

### Task 1: Schéma DB — colonnes `mode` et `initial_ms` sur `games`

**Files:**
- Modify: `server/src/db.ts`
- Test: `server/test/db.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `games` table gains `mode TEXT NOT NULL DEFAULT 'normal'` and `initial_ms INTEGER` (nullable). `openDb(path)` (unchanged signature) now guarantees both columns exist on return, for both brand-new and pre-existing DB files.

- [ ] **Step 1: Write the failing test**

In `server/test/db.test.ts`, add the import `import Database from 'better-sqlite3'` at the top (alongside the existing imports), then add this test inside `describe('openDb', ...)`, after the existing `'est idempotent'` test:

```ts
  it('ajoute mode et initial_ms aux anciennes bases sans les perdre', () => {
    const dir = mkdtempSync(join(tmpdir(), 'quiz-db-'))
    const path = join(dir, 'test.db')
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        theme TEXT NOT NULL,
        host_user_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'generating',
        num_questions INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    legacy.exec("INSERT INTO games (code, theme, host_user_id, num_questions) VALUES ('AAAA', 't', 1, 5)")
    legacy.close()

    const db = openDb(path)
    const row = db.prepare('SELECT mode, initial_ms FROM games WHERE code = ?').get('AAAA') as {
      mode: string
      initial_ms: number | null
    }
    expect(row).toEqual({ mode: 'normal', initial_ms: null })
    db.close()

    rmSync(dir, { recursive: true, force: true })
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server && npx vitest run test/db.test.ts`
Expected: FAIL — `SQLITE_ERROR: no such column: mode` (or similar).

- [ ] **Step 3: Implement**

In `server/src/db.ts`, modify the `games` table definition inside `SCHEMA` (add the two new columns before `created_at`):

```ts
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  theme TEXT NOT NULL,
  host_user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'generating',
  num_questions INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'normal',
  initial_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

Then modify `openDb` to backfill the columns on pre-existing files (`CREATE TABLE IF NOT EXISTS` does not alter an already-existing table):

```ts
export function openDb(path: string): DB {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  const gameColumns = (db.prepare('PRAGMA table_info(games)').all() as { name: string }[]).map((c) => c.name)
  if (!gameColumns.includes('mode')) db.exec("ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'normal'")
  if (!gameColumns.includes('initial_ms')) db.exec('ALTER TABLE games ADD COLUMN initial_ms INTEGER')
  return db
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd server && npx vitest run test/db.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add server/src/db.ts server/test/db.test.ts
git commit -m "feat: colonnes mode et initial_ms sur games pour le mode survie"
```

---

### Task 2: `GameManager` — type `GameMode`, validation à la création, persistance

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `games` table columns `mode`/`initial_ms` (Task 1).
- Produces: `export type GameMode = 'normal' | 'survival'`. `GameState.mode: GameMode`. `LiveGame` gains `mode: GameMode`, `initialMs: number` (0 when mode is `'normal'`), `remainingMs: Map<number, number>` (empty until Task 4), `eliminated: Map<number, { order: number; scoreAtElimination: number }>` (empty until Task 5), `pendingBatch?: Promise<void>` (unused until Task 3). `createGame` signature becomes `createGame(user, theme: string, numQuestions: number, mode: GameMode = 'normal', initialMs?: number): { code: string }` — the three original positional params are unchanged, `mode` and `initialMs` are new trailing optional params, so every existing call site (`createGame(alice, 'la France', 2)`) keeps working unmodified.

- [ ] **Step 1: Write the failing tests**

In `server/test/gameManager.test.ts`, add this new `describe` block after `describe('création et génération', ...)`:

```ts
describe('mode survie — création', () => {
  it('rejette un chrono hors bornes (30s-600s)', () => {
    expect(() => manager.createGame(alice, 'x', 0, 'survival', 10_000)).toThrow(/30/)
    expect(() => manager.createGame(alice, 'x', 0, 'survival', 700_000)).toThrow(/600/)
  })
  it('accepte un chrono valide, persiste mode et initial_ms', async () => {
    const { code } = manager.createGame(alice, 'x', 0, 'survival', 60_000)
    expect(manager.getState(code, alice.id).mode).toBe('survival')
    await tick()
    const row = db.prepare('SELECT mode, initial_ms FROM games WHERE code = ?').get(code) as {
      mode: string
      initial_ms: number
    }
    expect(row).toEqual({ mode: 'survival', initial_ms: 60_000 })
  })
  it('le mode normal reste inchangé (mode par défaut, initial_ms nul)', async () => {
    const { code } = manager.createGame(alice, 'la France', 2)
    expect(manager.getState(code, alice.id).mode).toBe('normal')
    await tick()
    const row = db.prepare('SELECT mode, initial_ms FROM games WHERE code = ?').get(code) as {
      mode: string
      initial_ms: number | null
    }
    expect(row).toEqual({ mode: 'normal', initial_ms: null })
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: FAIL — `manager.createGame` only accepts 3 args currently (TS would actually catch the 5-arg call at compile time first); run `cd server && npx tsc --noEmit` to confirm the type error, then `npx vitest run test/gameManager.test.ts` after Step 3 to check runtime behavior. (Since TypeScript won't compile until Step 3, this step's "fail" is the tsc error itself.)

- [ ] **Step 3: Implement**

In `server/src/gameManager.ts`, add the exported type after the `ManagerEvent` type (line 8):

```ts
export type GameMode = 'normal' | 'survival'
```

Add `mode: GameMode` to `GameState` (after `hostUserId: number`):

```ts
export type GameState = {
  code: string
  theme: string
  status: GameStatus
  hostUserId: number
  mode: GameMode
  numQuestions: number
  currentIndex: number
  players: PlayerView[]
  question?: { index: number; total: number; text: string; remainingMs: number }
  answeredUserIds?: number[]
  pendingValidation?: { userId: number; pseudo: string; text: string }[]
  canonicalAnswer?: string
  error?: string
}
```

Extend `LiveGame` (add the new fields after `numQuestions: number`, and after `timer?: ...`):

```ts
type LiveGame = {
  id: number
  code: string
  theme: string
  randomTheme: boolean
  hostUserId: number
  status: GameStatus
  mode: GameMode
  numQuestions: number
  initialMs: number
  questions: { id: number; text: string; answer: string; accepted: string[] }[]
  players: Map<number, PlayerView>
  currentIndex: number
  questionStartedAt: number
  answers: Map<number, LiveAnswer>
  error?: string
  timer?: ReturnType<typeof setTimeout>
  remainingMs: Map<number, number>
  eliminated: Map<number, { order: number; scoreAtElimination: number }>
  pendingBatch?: Promise<void>
}
```

Add the survival bounds constant near `CODE_CHARS` (top of file):

```ts
const SURVIVAL_MIN_MS = 30_000
const SURVIVAL_MAX_MS = 600_000
```

Replace `createGame` with:

```ts
createGame(
  user: { id: number; pseudo: string },
  theme: string,
  numQuestions: number,
  mode: GameMode = 'normal',
  initialMs?: number
): { code: string } {
  const t = theme.trim()
  const randomTheme = !t
  const displayTheme = randomTheme ? 'Culture générale' : t
  let n = 0
  let survivalMs = 0
  if (mode === 'survival') {
    if (!Number.isFinite(initialMs) || initialMs! < SURVIVAL_MIN_MS || initialMs! > SURVIVAL_MAX_MS) {
      throw new Error('Chrono initial entre 30 et 600 secondes.')
    }
    survivalMs = Math.floor(initialMs!)
  } else {
    n = Math.floor(numQuestions)
    if (!Number.isFinite(n) || n < 1 || n > 30) throw new Error('Nombre de questions entre 1 et 30.')
  }
  const code = this.newCode()
  const res = this.db
    .prepare(
      "INSERT INTO games (code, theme, host_user_id, status, num_questions, mode, initial_ms) VALUES (?, ?, ?, 'generating', ?, ?, ?)"
    )
    .run(code, displayTheme, user.id, n, mode, survivalMs || null)
  const game: LiveGame = {
    id: Number(res.lastInsertRowid),
    code,
    theme: displayTheme,
    randomTheme,
    hostUserId: user.id,
    status: 'generating',
    mode,
    numQuestions: n,
    initialMs: survivalMs,
    questions: [],
    players: new Map(),
    currentIndex: -1,
    questionStartedAt: 0,
    answers: new Map(),
    remainingMs: new Map(),
    eliminated: new Map(),
  }
  this.games.set(code, game)
  this.addPlayer(game, user)
  this.runGeneration(game)
  return { code }
}
```

Add `mode: game.mode` to `stateOf`'s returned object (right after `hostUserId: game.hostUserId,`):

```ts
  private stateOf(game: LiveGame, userId?: number): GameState {
    const state: GameState = {
      code: game.code,
      theme: game.theme,
      status: game.status,
      hostUserId: game.hostUserId,
      mode: game.mode,
      numQuestions: game.numQuestions,
      currentIndex: game.currentIndex,
      players: [...game.players.values()],
      error: game.error,
    }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx tsc --noEmit && npx vitest run test/gameManager.test.ts`
Expected: no type errors; all tests PASS (14 existing tests + 3 new, no failures).

- [ ] **Step 5: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: type GameMode et validation du chrono initial pour la création d'une partie survie"
```

---

### Task 3: Génération par lots à la volée (mode survie)

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `GameMode`, `LiveGame.pendingBatch` (Task 2).
- Produces: `private appendQuestions(game, qs)`, `private ensureNextBatch(game): Promise<void>`, `private awaitNextBatch(game, idx)` — used by Task 4's `startQuestion`. `retryGeneration` gains survival-mid-game-failure handling. First survival batch size is `SURVIVAL_BATCH_SIZE = 5`.

- [ ] **Step 1: Write the failing tests**

In `server/test/gameManager.test.ts`, add to `describe('mode survie — création', ...)` (after the existing tests, still inside that block):

```ts
  it('génère un premier lot de 5 questions (et non numQuestions)', async () => {
    const gen = vi.fn(async (_theme: string | null, n: number) => Array.from({ length: n }, (_, i) => ({
      text: `Q${i} ?`,
      answer: `R${i}`,
      accepted: [],
    })))
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', 60_000)
    await tick()
    expect(m.getState(code, alice.id).status).toBe('lobby')
    expect(gen).toHaveBeenCalledWith('x', 5)
    expect((db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c).toBe(5)
  })
```

Add `vi` and `afterEach` to the vitest import at the top of the file (`afterEach` is unused until Task 5, but importing it now avoids a second edit to this line):

```ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
```

Then add a new top-level `describe` block after `describe('validation par l’hôte', ...)`:

```ts
describe('mode survie — génération à la volée', () => {
  let batchesRequested: number[]
  let genImpl: (theme: string | null, n: number) => Promise<{ text: string; answer: string; accepted: string[] }[]>
  let m: GameManager

  beforeEach(() => {
    batchesRequested = []
    let counter = 0
    genImpl = async (_theme, n) => {
      batchesRequested.push(n)
      return Array.from({ length: n }, () => {
        counter += 1
        return { text: `Q${counter} ?`, answer: `R${counter}`, accepted: [] }
      })
    }
    m = new GameManager(db, { generate: (theme, n) => genImpl(theme, n), now: () => clock.t })
  })

  async function readySurvivalGame(initialMs = 60_000): Promise<string> {
    const { code } = m.createGame(alice, 'x', 0, 'survival', initialMs)
    await tick()
    m.joinGame(bob, code)
    return code
  }

  it('déclenche la génération du lot suivant en arrière-plan avant la fin du lot courant', async () => {
    const code = await readySurvivalGame()
    m.startGame(alice.id, code) // lot de 5, questions idx 0..4
    // avancer jusqu'à l'avant-dernière question du lot (idx 3) : le lot suivant doit être demandé
    for (let i = 0; i < 3; i++) {
      m.submitAnswer(alice.id, code, `R${i + 1}`)
      m.submitAnswer(bob.id, code, `R${i + 1}`)
      m.next(alice.id, code)
    }
    await tick()
    expect(batchesRequested).toEqual([5, 5]) // premier lot + lot suivant déjà demandé
  })

  it('affiche un écran d’attente (generating) si le lot suivant n’est pas prêt à temps', async () => {
    let resolveSlowBatch!: () => void
    let slowBatchCalls = 0
    genImpl = async (_theme, n) => {
      slowBatchCalls += 1
      if (slowBatchCalls === 1) return Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))
      await new Promise<void>((resolve) => { resolveSlowBatch = resolve })
      return Array.from({ length: n }, (_, i) => ({ text: `Q2-${i} ?`, answer: `R2-${i}`, accepted: [] }))
    }
    const code = await readySurvivalGame()
    m.startGame(alice.id, code)
    for (let i = 0; i < 5; i++) {
      m.submitAnswer(alice.id, code, `R${i}`)
      m.submitAnswer(bob.id, code, `R${i}`)
      m.next(alice.id, code) // la 5e itération tente de passer à idx 5 : hors du lot 1, lot 2 pas prêt
    }
    expect(m.getState(code, alice.id).status).toBe('generating')
    resolveSlowBatch()
    await tick()
    expect(m.getState(code, alice.id).status).toBe('question')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: FAIL — `gen` is called with `numQuestions` (0) instead of 5; the background-batch and waiting-screen tests fail because `startQuestion` doesn't yet know how to prefetch or block on an unready batch.

- [ ] **Step 3: Implement**

In `server/src/gameManager.ts`, add the batch size constant next to `SURVIVAL_MIN_MS`:

```ts
const SURVIVAL_BATCH_SIZE = 5
```

Replace the body of `runGeneration`'s success handling to use `appendQuestions` and the survival batch size:

```ts
  private runGeneration(game: LiveGame) {
    game.status = 'generating'
    game.error = undefined
    this.updateDbStatus(game, 'generating')
    this.send(game.code, 'generation:status', { status: 'generating' })
    const n = game.mode === 'survival' ? SURVIVAL_BATCH_SIZE : game.numQuestions
    this.opts
      .generate(game.randomTheme ? null : game.theme, n)
      .then((qs) => {
        this.appendQuestions(game, qs)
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

  private appendQuestions(game: LiveGame, qs: GeneratedQuestion[]) {
    if (game.mode !== 'survival') this.db.prepare('DELETE FROM questions WHERE game_id = ?').run(game.id)
    const insert = this.db.prepare('INSERT INTO questions (game_id, idx, text, answer, accepted) VALUES (?, ?, ?, ?, ?)')
    const startIdx = game.questions.length
    const added = qs.map((q, i) => {
      const r = insert.run(game.id, startIdx + i, q.text, q.answer, JSON.stringify(q.accepted))
      return { id: Number(r.lastInsertRowid), ...q }
    })
    game.questions.push(...added)
  }

  private ensureNextBatch(game: LiveGame): Promise<void> {
    if (game.pendingBatch) return game.pendingBatch
    const promise = this.opts
      .generate(game.randomTheme ? null : game.theme, SURVIVAL_BATCH_SIZE)
      .then((qs) => {
        this.appendQuestions(game, qs)
      })
      .catch((err: unknown) => {
        game.error = err instanceof Error ? err.message : String(err)
        throw err
      })
      .finally(() => {
        game.pendingBatch = undefined
      })
    game.pendingBatch = promise
    return promise
  }

  private awaitNextBatch(game: LiveGame, idx: number) {
    game.status = 'generating'
    this.updateDbStatus(game, 'generating')
    this.send(game.code, 'generation:status', { status: 'generating' })
    this.ensureNextBatch(game)
      .then(() => this.startQuestion(game, idx))
      .catch((err: unknown) => {
        game.status = 'failed'
        game.error = err instanceof Error ? err.message : String(err)
        this.updateDbStatus(game, 'failed')
        this.send(game.code, 'generation:status', { status: 'failed', error: game.error })
      })
  }
```

Note: `appendQuestions` needs `GeneratedQuestion` in scope — it's already imported at the top of the file (`import type { GeneratedQuestion } from './generation.js'`).

Modify `startQuestion` to trigger prefetch and to block on an unready batch (this is a partial edit — the elimination-timer branch inside it is added in Task 5; for now keep the existing single `setTimeout` unconditionally so normal mode is untouched, and only add the survival branching shown below):

```ts
  private startQuestion(game: LiveGame, idx: number) {
    if (game.mode === 'survival' && idx >= game.questions.length) {
      this.awaitNextBatch(game, idx)
      return
    }
    game.currentIndex = idx
    game.status = 'question'
    game.answers = new Map()
    game.questionStartedAt = this.now()
    const q = game.questions[idx]
    this.send(game.code, 'question:start', {
      index: idx,
      total: game.questions.length,
      text: q.text,
      durationMs: game.mode === 'survival' ? game.initialMs : this.questionMs,
    })
    clearTimeout(game.timer)
    game.timer = setTimeout(() => this.endQuestion(game.code), this.questionMs)
    game.timer.unref?.()
    if (game.mode === 'survival' && idx >= game.questions.length - 2) {
      this.ensureNextBatch(game).catch(() => {})
    }
  }
```

(The unconditional `setTimeout(() => this.endQuestion(game.code), this.questionMs)` is replaced by the elimination-timer branch in Task 5 — leave it as-is here so this task's tests pass independently.)

Finally, update `retryGeneration` to retry just the next batch when a survival game fails mid-game (as opposed to failing during initial creation, where `currentIndex` is still `-1`):

```ts
  retryGeneration(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'failed') throw new Error('La génération n’a pas échoué.')
    if (game.mode === 'survival' && game.currentIndex >= 0) {
      this.awaitNextBatch(game, game.currentIndex + 1)
      return
    }
    this.runGeneration(game)
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: PASS, no failing tests (existing tests plus every `mode survie` test added so far).

- [ ] **Step 5: Run the full server test suite**

Run: `cd server && npx vitest run`
Expected: PASS, all files (no regression on normal-mode tests).

- [ ] **Step 6: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: génération par lots à la volée pour le mode survie, écran d'attente si besoin"
```

---

### Task 4: Chrono par joueur — gel à la réponse, exposition dans l'état, rejet des éliminés

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `LiveGame.remainingMs`, `LiveGame.eliminated` (Task 2).
- Produces: `private livingIds(game): number[]`, `private livingCount(game): number`, `private allLivingAnswered(game): boolean` — used by Task 5. `GameState` gains `survivors?: number[]` and `playerRemainingMs?: Record<number, number>`. `startGame` populates `remainingMs` for every player and enforces the 2-player minimum for survival.

- [ ] **Step 1: Write the failing tests**

In `server/test/gameManager.test.ts`, add this `describe` block after `describe('mode survie — génération à la volée', ...)`:

```ts
describe('mode survie — chrono par joueur', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  async function readySurvivalGame(initialMs = 60_000): Promise<{ code: string; m: GameManager }> {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', initialMs)
    await tick()
    m.joinGame(bob, code)
    return { code, m }
  }

  it('refuse de démarrer à moins de 2 joueurs', async () => {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', 60_000)
    await tick()
    expect(() => m.startGame(alice.id, code)).toThrow(/2 joueurs/)
  })

  it('initialise le chrono de chaque joueur à initialMs au démarrage', async () => {
    const { code, m } = await readySurvivalGame(60_000)
    m.startGame(alice.id, code)
    const state = m.getState(code, alice.id)
    expect(state.survivors).toEqual(expect.arrayContaining([alice.id, bob.id]))
    expect(state.playerRemainingMs).toEqual({ [alice.id]: 60_000, [bob.id]: 60_000 })
  })

  it('gèle le chrono du joueur qui répond, que la réponse soit juste ou fausse', async () => {
    const { code, m } = await readySurvivalGame(60_000)
    m.startGame(alice.id, code)
    clock.t += 10_000
    m.submitAnswer(alice.id, code, 'faux') // faux, mais fige quand même
    let state = m.getState(code, alice.id)
    expect(state.playerRemainingMs![alice.id]).toBe(50_000)
    clock.t += 5_000 // le temps passe encore, mais alice a déjà répondu : son chrono ne bouge plus
    state = m.getState(code, alice.id)
    expect(state.playerRemainingMs![alice.id]).toBe(50_000)
    expect(state.playerRemainingMs![bob.id]).toBe(45_000) // bob n'a pas répondu : son chrono continue de courir
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: FAIL — `startGame` doesn't yet enforce the 2-player minimum, and `state.survivors`/`state.playerRemainingMs` are `undefined`.

- [ ] **Step 3: Implement**

In `server/src/gameManager.ts`, add these three private helpers right after `mustBeHost`:

```ts
  private livingIds(game: LiveGame): number[] {
    return [...game.players.keys()].filter((id) => !game.eliminated.has(id))
  }

  private livingCount(game: LiveGame): number {
    return game.mode === 'survival' ? this.livingIds(game).length : game.players.size
  }

  private allLivingAnswered(game: LiveGame): boolean {
    return this.livingIds(game).every((id) => game.answers.has(id))
  }
```

Replace `startGame`:

```ts
  startGame(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'lobby') throw new Error('La partie ne peut pas démarrer.')
    if (game.mode === 'survival' && game.players.size < 2) {
      throw new Error('Il faut au moins 2 joueurs pour le mode survie.')
    }
    this.updateDbStatus(game, 'playing')
    if (game.mode === 'survival') {
      for (const p of game.players.values()) game.remainingMs.set(p.userId, game.initialMs)
    }
    this.startQuestion(game, 0)
  }
```

Replace `submitAnswer`:

```ts
  submitAnswer(userId: number, code: string, text: string) {
    const game = this.mustGet(code)
    if (game.status !== 'question') throw new Error('Pas de question en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    if (game.answers.has(userId)) throw new Error('Vous avez déjà répondu.')
    if (game.mode === 'survival' && game.eliminated.has(userId)) throw new Error('Vous avez été éliminé.')
    const cap = game.mode === 'survival' ? (game.remainingMs.get(userId) ?? 0) : this.questionMs
    const responseMs = Math.min(Math.max(0, this.now() - game.questionStartedAt), cap)
    game.answers.set(userId, { text: text.trim(), responseMs, status: 'pending', points: 0 })
    if (game.mode === 'survival') game.remainingMs.set(userId, cap - responseMs)
    this.send(code, 'answer:received', { userId, answeredCount: game.answers.size, playerCount: this.livingCount(game) })
    if (game.mode === 'survival') {
      if (this.allLivingAnswered(game)) this.endQuestion(code)
    } else if (game.answers.size >= game.players.size) {
      this.endQuestion(code)
    }
  }
```

Extend `GameState` (add after `error?: string`):

```ts
  error?: string
  survivors?: number[]
  playerRemainingMs?: Record<number, number>
```

Extend `stateOf` — add this block right before the final `return state`:

```ts
    if (game.mode === 'survival') {
      state.survivors = this.livingIds(game)
      state.playerRemainingMs = Object.fromEntries(
        [...game.players.keys()].map((id) => {
          if (game.eliminated.has(id)) return [id, 0]
          if (game.status === 'question' && !game.answers.has(id)) {
            return [id, Math.max(0, (game.remainingMs.get(id) ?? 0) - (this.now() - game.questionStartedAt))]
          }
          return [id, game.remainingMs.get(id) ?? game.initialMs]
        })
      )
    }
    return state
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: PASS, no failing tests.

- [ ] **Step 5: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: chrono par joueur en mode survie (gel à la réponse, minimum 2 joueurs)"
```

---

### Task 5: Détection d'élimination en cascade (timer unique)

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `livingIds`, `allLivingAnswered` (Task 4).
- Produces: `private armEliminationTimer(game)`, `private processEliminations(game)`. Emits `player:eliminated { userIds: number[]; remaining: number }`. `startQuestion`'s survival branch now arms this timer instead of the shared `setTimeout(() => endQuestion(...))`.

- [ ] **Step 1: Write the failing tests**

In `server/test/gameManager.test.ts`, add this `describe` block after `describe('mode survie — chrono par joueur', ...)`.

**Important:** the elimination cascade is driven by a real `setTimeout`, so it cannot be exercised with this file's usual `clock = { t }` fixture (that fixture only fakes what `this.now()` returns — it does not fake `node:timers`, so advancing `clock.t` alone never fires a real-scheduled timeout). This describe block uses `vi.useFakeTimers()` instead, paired with `now: () => Date.now()` so the arithmetic inside `armEliminationTimer`/`processEliminations` and the real timer stay in lockstep:

```ts
describe('mode survie — élimination en cascade', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function readySurvivalGame(initialMs: number): Promise<{ code: string; m: GameManager }> {
    const m = new GameManager(db, { generate: genFixed, now: () => Date.now() })
    const { code } = m.createGame(alice, 'x', 0, 'survival', initialMs)
    await vi.advanceTimersByTimeAsync(0) // laisse la promesse de génération se résoudre
    m.joinGame(bob, code)
    return { code, m }
  }

  it('élimine automatiquement le joueur dont le chrono est épuisé, sans setInterval', async () => {
    const { code, m } = await readySurvivalGame(30_000)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code) // bob et alice : 30000ms chacun
    m.submitAnswer(alice.id, code, 'R0') // alice répond tout de suite, gèle son chrono
    await vi.advanceTimersByTimeAsync(30_000) // le chrono de bob (seul non-répondant) atteint zéro
    const elim = evts.find((e) => e.event === 'player:eliminated')
    expect(elim?.payload).toMatchObject({ userIds: [bob.id] })
    expect(m.getState(code, alice.id).status).toBe('reveal') // plus qu'un vivant -> fin de question
  })

  it('rejette la soumission d’un joueur déjà éliminé alors que la question reste ouverte', async () => {
    const { code, m } = await readySurvivalGame(30_000)
    m.joinGame({ id: 777, pseudo: 'carol' }, code)
    m.startGame(alice.id, code) // alice, bob, carol : 30000ms chacun
    // tous répondent à Q0 avec des temps différents, ce qui gèle des chronos différents pour Q1
    m.submitAnswer(alice.id, code, 'R0') // gèle alice à ~30000ms restants
    await vi.advanceTimersByTimeAsync(1_000)
    m.submitAnswer(bob.id, code, 'R0') // gèle bob à ~29000ms restants
    await vi.advanceTimersByTimeAsync(24_000)
    m.submitAnswer(777, code, 'R0') // gèle carol à ~5000ms restants
    m.next(alice.id, code) // Q1 : les trois repartent avec ces chronos figés (30000/29000/5000)
    // en Q1, personne ne répond : carol (5000ms) doit s'épuiser bien avant bob et alice
    await vi.advanceTimersByTimeAsync(5_000)
    const state = m.getState(code, alice.id)
    expect(state.survivors).not.toContain(777)
    expect(state.status).toBe('question') // alice et bob encore vivants et non-répondants -> question ouverte
    expect(() => m.submitAnswer(777, code, 'R1')).toThrow(/éliminé/)
  })

  it('classement final : dernier survivant 1er, ordre inverse d’élimination sinon', async () => {
    const { code, m } = await readySurvivalGame(30_000)
    m.joinGame({ id: 777, pseudo: 'carol' }, code)
    m.startGame(alice.id, code)
    m.submitAnswer(alice.id, code, 'R0') // alice répond, gèle son chrono ; bob et carol non
    await vi.advanceTimersByTimeAsync(30_000) // bob et carol épuisent leur chrono ensemble -> alice seule vivante
    const state = m.getState(code, alice.id)
    expect(state.survivors).toEqual([alice.id])
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: FAIL — no elimination is triggered yet; `state.survivors` still contains alice after her clock reaches zero because nothing currently checks per-player elapsed time against `remainingMs` outside of `submitAnswer`'s own clamp.

- [ ] **Step 3: Implement**

In `server/src/gameManager.ts`, add these two methods after `submitAnswer`:

```ts
  private armEliminationTimer(game: LiveGame) {
    clearTimeout(game.timer)
    const candidates = this.livingIds(game).filter((id) => !game.answers.has(id))
    if (candidates.length === 0) return
    const minRemaining = Math.min(...candidates.map((id) => game.remainingMs.get(id)!))
    const deadline = game.questionStartedAt + minRemaining
    const delay = Math.max(0, deadline - this.now())
    game.timer = setTimeout(() => this.processEliminations(game), delay)
    game.timer.unref?.()
  }

  private processEliminations(game: LiveGame) {
    if (game.status !== 'question') return
    const elapsed = this.now() - game.questionStartedAt
    const due = this.livingIds(game).filter(
      (id) => !game.answers.has(id) && (game.remainingMs.get(id) ?? 0) - elapsed <= 0
    )
    if (due.length > 0) {
      const order = game.eliminated.size + 1
      for (const userId of due) {
        const player = game.players.get(userId)!
        game.remainingMs.set(userId, 0)
        game.eliminated.set(userId, { order, scoreAtElimination: player.score })
      }
      this.send(game.code, 'player:eliminated', { userIds: due, remaining: this.livingIds(game).length })
    }
    if (this.livingIds(game).length <= 1 || this.allLivingAnswered(game)) {
      this.endQuestion(game.code)
    } else {
      this.armEliminationTimer(game)
    }
  }
```

Update `submitAnswer`'s survival branch to re-arm the timer when the question doesn't end yet (replace the `if (game.mode === 'survival') { if (this.allLivingAnswered(game)) this.endQuestion(code) }` block):

```ts
    if (game.mode === 'survival') {
      if (this.allLivingAnswered(game)) this.endQuestion(code)
      else this.armEliminationTimer(game)
    } else if (game.answers.size >= game.players.size) {
      this.endQuestion(code)
    }
```

Update `startQuestion` (from Task 3) to arm the elimination timer instead of the shared single-deadline timer when in survival mode — replace the timer-setup lines:

```ts
    clearTimeout(game.timer)
    game.timer = setTimeout(() => this.endQuestion(game.code), this.questionMs)
    game.timer.unref?.()
```

with:

```ts
    if (game.mode === 'survival') {
      this.armEliminationTimer(game)
    } else {
      clearTimeout(game.timer)
      game.timer = setTimeout(() => this.endQuestion(game.code), this.questionMs)
      game.timer.unref?.()
    }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: PASS, no failing tests.

- [ ] **Step 5: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: élimination en cascade via un timer unique reprogrammé (mode survie)"
```

---

### Task 6: Score normalisé, classement final et fin de partie (mode survie)

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `game.eliminated`, `livingIds` (Tasks 4-5).
- Produces: `private survivalRanking(game)`. `finalizeQuestion` uses `game.initialMs` as `totalMs` for `computePoints` in survival mode. `next` and `finishGame` end the game when ≤1 living player remains (instead of "last question index").

- [ ] **Step 1: Write the failing tests**

In `server/test/gameManager.test.ts`, add this `describe` block after `describe('mode survie — élimination en cascade', ...)`:

```ts
describe('mode survie — score et classement final', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  it('normalise les points sur le chrono initial de la partie, pas sur le budget restant', async () => {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 0, 'survival', 20_000)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    clock.t += 5_000
    m.submitAnswer(alice.id, code, 'R0') // répond en 5s sur un chrono de 20s
    m.submitAnswer(bob.id, code, 'R0')
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      results: { userId: number; points: number }[]
    }
    // 500 + 500*(20000-5000)/20000 = 875 (normalisé sur initialMs=20000, pas sur questionMs=25000 par défaut,
    // qui donnerait 900 — cf. le test équivalent en mode normal)
    expect(result.results.find((r) => r.userId === alice.id)!.points).toBe(875)
    expect(result.results.find((r) => r.userId === bob.id)!.points).toBe(875)
  })

  it('classement : dernier survivant 1er ; départage par score au moment de l’élimination', async () => {
    // L'élimination par timer repose sur un vrai setTimeout : cette horloge simulée (clock.t) ne le déclenche
    // pas, donc ce test utilise vi.useFakeTimers() + now: () => Date.now(), comme dans la suite « élimination
    // en cascade » ci-dessus.
    vi.useFakeTimers()
    try {
      const m = new GameManager(db, { generate: genFixed, now: () => Date.now() })
      const evts: ManagerEvent[] = []
      m.on('event', (e: ManagerEvent) => evts.push(e))
      const { code } = m.createGame(alice, 'x', 0, 'survival', 10_000)
      await vi.advanceTimersByTimeAsync(0)
      m.joinGame(bob, code)
      m.joinGame({ id: 777, pseudo: 'carol' }, code)
      m.startGame(alice.id, code) // tous à 10000ms
      m.submitAnswer(alice.id, code, 'R0') // alice répond tout de suite (le score le plus haut)
      await vi.advanceTimersByTimeAsync(10_000) // bob et carol n'ont pas répondu -> éliminés ensemble
      expect(m.getState(code, alice.id).status).toBe('reveal') // alice seule vivante -> fin de question
      m.next(alice.id, code) // un seul survivant restant -> fin de partie
      const finished = [...evts].reverse().find((e) => e.event === 'game:finished')!.payload as {
        ranking: { userId: number; rank: number }[]
      }
      expect(finished.ranking[0]).toMatchObject({ userId: alice.id, rank: 1 })
      // bob et carol éliminés au même tick -> vrai ex æquo, départagé seulement par le score cumulé
      expect(finished.ranking.slice(1).map((r) => r.rank)).toEqual([2, 2])
    } finally {
      vi.useRealTimers()
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: FAIL — `finalizeQuestion` still normalizes on `this.questionMs`; `next`/`finishGame` still check `currentIndex` against `questions.length - 1`, which never naturally ends a survival game.

- [ ] **Step 3: Implement**

In `server/src/gameManager.ts`, modify `finalizeQuestion` — replace the `computePoints` call and the `isLast` field:

```ts
  private finalizeQuestion(game: LiveGame) {
    const q = game.questions[game.currentIndex]
    const insert = this.db.prepare(
      'INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[] = []
    let fastest: { userId: number; pseudo: string; responseMs: number } | undefined
    const totalMs = game.mode === 'survival' ? game.initialMs : this.questionMs
    for (const [userId, p] of game.players) {
      const a = game.answers.get(userId)
      if (a) {
        const correct = a.status === 'auto_validated' || a.status === 'host_validated'
        a.points = correct ? computePoints(a.responseMs, totalMs) : 0
        p.score += a.points
        insert.run(q.id, userId, a.text, a.status, a.responseMs, a.points)
        results.push({ userId, pseudo: p.pseudo, text: a.text, correct, points: a.points })
        if (correct && (fastest === undefined || a.responseMs < fastest.responseMs)) {
          fastest = { userId, pseudo: p.pseudo, responseMs: a.responseMs }
        }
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
      isLast:
        game.mode === 'survival'
          ? this.livingIds(game).length <= 1
          : game.currentIndex === game.questions.length - 1,
      fastest,
    })
  }
```

Replace `next`:

```ts
  next(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'reveal') throw new Error('La question n’est pas terminée.')
    const isOver = game.mode === 'survival' ? this.livingIds(game).length <= 1 : game.currentIndex >= game.questions.length - 1
    if (isOver) this.finishGame(game)
    else this.startQuestion(game, game.currentIndex + 1)
  }
```

Replace `ranking` — split it into a dispatcher and a survival-specific helper:

```ts
  private ranking(game: LiveGame) {
    if (game.mode === 'survival') return this.survivalRanking(game)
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

  private survivalRanking(game: LiveGame) {
    const players = [...game.players.values()]
    const survivors = players.filter((p) => !game.eliminated.has(p.userId))
    const eliminatedPlayers = players
      .filter((p) => game.eliminated.has(p.userId))
      .sort((a, b) => {
        const ea = game.eliminated.get(a.userId)!
        const eb = game.eliminated.get(b.userId)!
        if (eb.order !== ea.order) return eb.order - ea.order
        return eb.scoreAtElimination - ea.scoreAtElimination
      })
    return [...survivors, ...eliminatedPlayers].map((p, i) => ({
      userId: p.userId,
      pseudo: p.pseudo,
      score: p.score,
      rank: i + 1,
    }))
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx vitest run test/gameManager.test.ts`
Expected: PASS, no failing tests.

- [ ] **Step 5: Run the full server test suite**

Run: `cd server && npx vitest run`
Expected: PASS, all files.

- [ ] **Step 6: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: score normalisé sur le chrono initial et classement final du mode survie"
```

---

### Task 7: Contrat socket `game:create` — `mode` et `initialMs`

**Files:**
- Modify: `server/src/sockets.ts`
- Test: `server/test/sockets.test.ts`

**Interfaces:**
- Consumes: `GameManager.createGame(user, theme, numQuestions, mode?, initialMs?)` (Task 2).
- Produces: `game:create` socket event accepts an optional `mode: 'normal' | 'survival'` and `initialMs?: number`, defaulting to `'normal'` when absent (existing front-end payloads `{ theme, numQuestions }` keep working unchanged).

- [ ] **Step 1: Write the failing test**

In `server/test/sockets.test.ts`, add this test inside `describe('sockets', ...)`, after the `'flux complet'` test:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server && npx vitest run test/sockets.test.ts`
Expected: FAIL — `game:create`'s handler ignores `mode`/`initialMs` and always creates a `'normal'` game, so `joined.state.mode` is `'normal'` instead of `'survival'`.

- [ ] **Step 3: Implement**

In `server/src/sockets.ts`, replace the `game:create` handler:

```ts
    socket.on(
      'game:create',
      (
        {
          theme,
          mode,
          numQuestions,
          initialMs,
        }: { theme: string; mode?: 'normal' | 'survival'; numQuestions?: number; initialMs?: number },
        ack?: Ack
      ) =>
        safe(() => {
          const m = mode === 'survival' ? 'survival' : 'normal'
          const { code } = manager.createGame(
            user,
            theme,
            Number(numQuestions ?? 0),
            m,
            initialMs !== undefined ? Number(initialMs) : undefined
          )
          socket.join(`game:${code}`)
          currentCode = code
          return { code }
        })(ack)
    )
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx vitest run test/sockets.test.ts`
Expected: PASS (6 tests: 5 existing + 1 new).

- [ ] **Step 5: Run the full server test suite**

Run: `cd server && npx vitest run`
Expected: PASS, all files, no regressions.

- [ ] **Step 6: Commit**

```bash
git add server/src/sockets.ts server/test/sockets.test.ts
git commit -m "feat: le socket game:create accepte le mode survie (mode, initialMs)"
```

---
