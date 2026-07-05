# Mode Survie — Front-end Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the "Survie" game mode playable end-to-end from the React front-end (`web/`): create a survival game (mode + initial timer), play it (per-player timers, live eliminations, spectator view), and see a tie-aware finish screen.

**Architecture:** Extend the existing screens/components in place (`Home.tsx`, `Game.tsx`, `QuestionScreen.tsx`, `PlayerChip.tsx`, `CircularTimer.tsx`, `Podium.tsx`) by branching on `state.mode`, matching the backend's own approach of branching inside one shared `GameManager` rather than duplicating screens. One small backend addition (`question:start` payload) is required as a prerequisite — see Task 1. See `docs/superpowers/specs/2026-07-05-mode-survie-frontend-design.md` for the full rationale.

**Tech Stack:** React 18, Vite 6, Tailwind 4, `motion/react`, socket.io-client (existing stack — no new dependencies). Server side: Fastify 5, vitest (existing stack).

## Global Constraints

- Backend contract (already delivered): `game:create` accepts `{ theme, mode?: 'normal' | 'survival', numQuestions?, initialMs? }`; `GameState` carries `mode`, `initialMs` (survival), `survivors?: number[]`, `playerRemainingMs?: Record<number, number>` (survival). Do not change these existing shapes.
- Chrono initial (`initialMs`) bounds enforced server-side: 30 000–600 000 ms (30s–10min). The front-end presets (30s/60s/120s/180s) must all fall within this range.
- Minimum 2 players required to start a survival game — already enforced server-side (`startGame` throws `"Il faut au moins 2 joueurs pour le mode survie."`); the front-end does not need its own check, the existing generic error display (`act()` → `setError`) already surfaces this.
- No automated front-end test suite exists in this repo (`web/`) — verification is `npx tsc --noEmit` per task plus a manual E2E playtest at the end. Do not introduce a test framework as part of this plan.
- Existing normal-mode behavior must keep working unmodified throughout (every prop/branch added must default to normal-mode-equivalent behavior when `mode !== 'survival'`).
- An uncommitted, unrelated cosmetic diff exists in `web/src/pages/Home.tsx` (and `README.md`, `web/index.html`, `web/src/components/Logo.tsx`) from a concurrent session — rebranding `QUIZ`/`Quiz entre amis` → `ComanIA`. Do not revert it; build on top of the current file content.

---

### Task 1: Prérequis backend — `question:start` expose `playerRemainingMs` en mode survie

**Files:**
- Modify: `server/src/gameManager.ts:297-302`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `this.livingIds(game): number[]` (existing private method, `server/src/gameManager.ts:98`), `game.remainingMs: Map<number, number>` (existing per-player frozen budget), `game.initialMs: number`.
- Produces: the socket event `question:start`, in survival mode only, gains a field `playerRemainingMs: Record<number, number>` — a snapshot of each living player's real remaining time (in ms) at the instant the question starts. Absent in normal mode (no change to that contract). Later tasks (Task 4) consume this field from the client.

- [ ] **Step 1: Write the failing test**

In `server/test/gameManager.test.ts`, add this test inside `describe('mode survie — chrono par joueur', ...)`, after the existing `'gèle le chrono du joueur qui répond, que la réponse soit juste ou fausse'` test (which ends around line 220):

```ts
  it('inclut playerRemainingMs dans le payload question:start dès la 2e question', async () => {
    const { code, m } = await readySurvivalGame(60_000)
    m.startGame(alice.id, code)
    clock.t += 10_000
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, 'R0') // les deux répondent -> fin de question auto
    m.next(alice.id, code) // l'hôte avance -> démarre la question 1
    const starts = events.filter((e) => e.event === 'question:start')
    expect(starts).toHaveLength(2)
    const second = starts[1].payload as { playerRemainingMs?: Record<number, number> }
    // chacun a répondu en 10s sur un chrono de 60s -> 50000ms restants figés pour les deux
    expect(second.playerRemainingMs).toEqual({ [alice.id]: 50_000, [bob.id]: 50_000 })
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/gameManager.test.ts` (from `server/`)
Expected: FAIL — `starts[1].payload` has no `playerRemainingMs` field (currently only `index`, `total`, `text`, `durationMs`), so `second.playerRemainingMs` is `undefined`.

- [ ] **Step 3: Implement**

In `server/src/gameManager.ts`, replace the `question:start` emission inside `startQuestion` (lines 297-302):

```ts
    this.send(game.code, 'question:start', {
      index: idx,
      total: game.questions.length,
      text: q.text,
      durationMs: game.mode === 'survival' ? game.initialMs : this.questionMs,
      ...(game.mode === 'survival' && {
        playerRemainingMs: Object.fromEntries(
          this.livingIds(game).map((id) => [id, game.remainingMs.get(id) ?? game.initialMs])
        ),
      }),
    })
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/gameManager.test.ts` (from `server/`)
Expected: PASS, no failing tests.

- [ ] **Step 5: Run the full server test suite**

Run: `npx vitest run` (from `server/`)
Expected: PASS, all files, no regressions.

- [ ] **Step 6: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: question:start expose le temps restant réel par joueur en mode survie"
```

---

### Task 2: Types partagés (`web/src/screens/types.ts`)

**Files:**
- Modify: `web/src/screens/types.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `GameState` gains `mode: 'normal' | 'survival'`, `initialMs?: number`, `survivors?: number[]`, `playerRemainingMs?: Record<number, number>`. Later tasks (3, 4, 5) import and rely on these exact field names and types.

- [ ] **Step 1: Modify the type**

In `web/src/screens/types.ts`, replace the `GameState` type:

```ts
export type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'validating' | 'reveal' | 'finished' | 'failed'
  hostUserId: number
  mode: 'normal' | 'survival'
  numQuestions: number
  currentIndex: number
  players: Player[]
  initialMs?: number
  survivors?: number[]
  playerRemainingMs?: Record<number, number>
  question?: { index: number; total: number; text: string; remainingMs: number }
  answeredUserIds?: number[]
  pendingValidation?: PendingAnswer[]
  canonicalAnswer?: string
  error?: string
}
```

- [ ] **Step 2: Verify the project still type-checks**

Run: `npx tsc --noEmit` (from `web/`)
Expected: PASS — `mode` is a new required field, but nothing currently constructs a `GameState` object literal by hand in `web/src/` (it's always assigned from a socket payload typed `GameState` via `setState(s)`/`setState(res.state)`), so no call site breaks.

- [ ] **Step 3: Commit**

```bash
git add web/src/screens/types.ts
git commit -m "feat: GameState expose mode/initialMs/survivors/playerRemainingMs"
```

---

### Task 3: Écran de création (`web/src/pages/Home.tsx`)

**Files:**
- Modify: `web/src/pages/Home.tsx`

**Interfaces:**
- Consumes: `emitAck('game:create', ...)` (existing, unchanged signature — now called with two different payload shapes depending on mode).
- Produces: nothing consumed by later tasks (this screen only sends the creation payload; the created game's `GameState.mode` is read back by `Game.tsx` independently in Task 4).

- [ ] **Step 1: Add mode state and the timer presets**

In `web/src/pages/Home.tsx`, replace the state declarations inside `Home()` (currently lines 49-54):

```ts
  const navigate = useNavigate()
  const [mode, setMode] = useState<'normal' | 'survival'>('normal')
  const [theme, setTheme] = useState('')
  const [numQuestions, setNumQuestions] = useState(10)
  const [initialSec, setInitialSec] = useState(60)
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
```

- [ ] **Step 2: Branch the create payload by mode**

Replace the `create` function (currently lines 56-68):

```ts
  const create = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await emitAck<{ ok: boolean; code: string }>(
        'game:create',
        mode === 'survival' ? { theme, mode: 'survival', initialMs: initialSec * 1000 } : { theme, numQuestions }
      )
      navigate(`/game/${res.code}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setCreating(false)
    }
  }
```

- [ ] **Step 3: Add the mode toggle and the mode-specific fields to the creation form**

In the same file, replace the "Créer une partie" `<form>` block (currently lines 109-136):

```tsx
          <form onSubmit={create} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Créer une partie
            </h2>
            <div className="flex gap-2 rounded-lg border border-white/10 bg-white/5 p-1 text-sm font-medium">
              <button
                type="button"
                onClick={() => setMode('normal')}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  mode === 'normal' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Normal
              </button>
              <button
                type="button"
                onClick={() => setMode('survival')}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  mode === 'survival' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Survie
              </button>
            </div>
            <p className="text-sm text-slate-400">
              Choisis un thème — ou laisse vide pour un quiz surprise.
            </p>
            <NeonInput
              placeholder="Thème (vide = questions aléatoires)"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            />
            {mode === 'normal' ? (
              <label className="flex items-center gap-3 text-sm text-slate-300">
                Questions :
                <NeonInput
                  type="number"
                  min={1}
                  max={30}
                  className="w-24"
                  value={numQuestions}
                  onChange={(e) => setNumQuestions(Number(e.target.value))}
                />
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-slate-300">Chrono initial :</p>
                <div className="flex gap-2">
                  {[30, 60, 120, 180].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setInitialSec(sec)}
                      className={`flex-1 rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                        initialSec === sec
                          ? 'border-neon-cyan/50 bg-neon-cyan/10 text-neon-cyan'
                          : 'border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex-1" />
            <NeonButton type="submit" size="lg" disabled={creating}>
              {creating ? 'Création…' : '🚀 Créer la partie'}
            </NeonButton>
          </form>
```

- [ ] **Step 4: Verify the project type-checks**

Run: `npx tsc --noEmit` (from `web/`)
Expected: PASS.

- [ ] **Step 5: Manual check**

Run the dev server (`npm run dev` from `web/`, requires the server running too), open the home page, toggle between "Normal" and "Survie", confirm the fields swap correctly and a preset is selected by default (60s). Create a survival game and confirm it lands in the lobby.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/Home.tsx
git commit -m "feat: l'écran de création propose le mode survie (chrono initial)"
```

---

### Task 4: Chronos par joueur (`Game.tsx`, `QuestionScreen.tsx`, `CircularTimer.tsx`, `PlayerChip.tsx`)

**Files:**
- Modify: `web/src/components/CircularTimer.tsx`
- Modify: `web/src/components/PlayerChip.tsx`
- Modify: `web/src/screens/QuestionScreen.tsx`
- Modify: `web/src/pages/Game.tsx`

**Interfaces:**
- Consumes: `GameState.mode`/`survivors`/`playerRemainingMs` (Task 2), `question:start`'s `playerRemainingMs` field (Task 1).
- Produces: `CircularTimer` gains an optional `size?: 'lg' | 'sm'` prop (default `'lg'`, backward compatible). `PlayerChip` gains an optional `eliminated?: boolean` prop (default `false`). `QuestionScreen` gains `mode`, `survivors?`, `playerRemaining?: Record<number, number>`, `isEliminated?: boolean` props. Task 5 mounts `EliminationToast` alongside the JSX changed here but does not depend on any new export from this task.

- [ ] **Step 1: Add a `size` prop to `CircularTimer`**

Replace `web/src/components/CircularTimer.tsx` in full:

```tsx
type Props = { remainingMs: number; totalMs: number; size?: 'lg' | 'sm' }

export default function CircularTimer({ remainingMs, totalMs, size = 'lg' }: Props) {
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs))
  const R = 54
  const C = 2 * Math.PI * R
  const seconds = Math.ceil(remainingMs / 1000)
  const color = ratio > 0.4 ? 'var(--color-neon-cyan)' : ratio > 0.16 ? '#fb923c' : '#fb7185'
  const critical = remainingMs > 0 && remainingMs <= 5000
  const dim = size === 'lg' ? 'h-32 w-32' : 'h-12 w-12'
  const textSize = size === 'lg' ? 'text-4xl' : 'text-xs'
  const strokeWidth = size === 'lg' ? '8' : '10'

  return (
    <div className={`relative ${dim} ${critical ? 'animate-timer-pulse' : ''}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={R} fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth={strokeWidth} />
        <circle
          cx="60"
          cy="60"
          r={R}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - ratio)}
          style={{
            transition: 'stroke-dashoffset 0.2s linear, stroke 0.4s ease',
            filter: `drop-shadow(0 0 8px ${color})`,
          }}
        />
      </svg>
      <div className={`absolute inset-0 flex items-center justify-center font-display font-bold ${textSize}`} style={{ color }}>
        {seconds}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Add an `eliminated` state to `PlayerChip`**

Replace `web/src/components/PlayerChip.tsx` in full:

```tsx
import { motion } from 'motion/react'

type Props = { pseudo: string; isHost: boolean; connected: boolean; answered?: boolean; eliminated?: boolean }

export default function PlayerChip({ pseudo, isHost, connected, answered = false, eliminated = false }: Props) {
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.4, y: 12 }}
      animate={{ opacity: eliminated ? 0.4 : connected ? 1 : 0.35, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium ${
        isHost
          ? 'border-neon-violet/40 bg-neon-violet/10 text-violet-200'
          : 'border-white/10 bg-white/5 text-slate-200'
      } ${eliminated ? 'grayscale' : ''} ${answered && !eliminated ? 'ring-2 ring-neon-cyan/60 shadow-[0_0_12px_rgba(34,211,238,0.35)]' : ''}`}
    >
      {isHost && <span aria-label="hôte">👑</span>}
      {pseudo}
      {eliminated ? (
        <span aria-label="éliminé" className="text-slate-500">💀</span>
      ) : (
        answered && <span aria-label="a répondu" className="text-neon-cyan">✓</span>
      )}
    </motion.span>
  )
}
```

- [ ] **Step 3: Extend `QuestionScreen` with per-player timers and the spectator view**

Replace `web/src/screens/QuestionScreen.tsx` in full:

```tsx
import type { FormEvent, Ref } from 'react'
import { motion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CircularTimer from '../components/CircularTimer'
import PlayerChip from '../components/PlayerChip'
import type { Player } from './types'

type Props = {
  question: { index: number; total: number; text: string }
  remainingMs: number
  totalMs: number
  answered: boolean
  answeredCount: number
  playerCount: number
  players: Player[]
  hostUserId: number
  answeredIds: number[]
  answerText: string
  onAnswerText: (v: string) => void
  onSubmit: (e: FormEvent) => void
  inputRef: Ref<HTMLInputElement>
  mode: 'normal' | 'survival'
  survivors?: number[]
  playerRemaining?: Record<number, number>
  isEliminated?: boolean
}

export default function QuestionScreen({
  question,
  remainingMs,
  totalMs,
  answered,
  answeredCount,
  playerCount,
  players,
  hostUserId,
  answeredIds,
  answerText,
  onAnswerText,
  onSubmit,
  inputRef,
  mode,
  survivors,
  playerRemaining,
  isEliminated = false,
}: Props) {
  return (
    <GlassCard className="flex flex-col items-center gap-6 py-8">
      <p className="font-display text-sm tracking-widest text-slate-400 uppercase">
        {mode === 'survival'
          ? `Question ${question.index + 1} • ${survivors?.length ?? playerCount} survivants / ${playerCount}`
          : `Question ${question.index + 1} / ${question.total}`}
      </p>
      <CircularTimer remainingMs={remainingMs} totalMs={totalMs} />
      <motion.h2
        key={question.index}
        initial={{ opacity: 0, x: 40 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-xl text-center text-2xl font-semibold text-balance"
      >
        {question.text}
      </motion.h2>
      {isEliminated ? (
        <p className="text-sm text-slate-400">💀 Tu es éliminé — spectateur</p>
      ) : answered ? (
        <div className="flex flex-col items-center gap-2 py-2">
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 16 }}
            className="text-3xl"
          >
            📨
          </motion.div>
          <p className="text-sm text-slate-400">
            Réponse envoyée — {answeredCount}/{playerCount} ont répondu
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <NeonInput
            ref={inputRef}
            placeholder="Ta réponse…"
            value={answerText}
            onChange={(e) => onAnswerText(e.target.value)}
            className="text-center text-lg sm:text-left"
            autoComplete="off"
          />
          <NeonButton type="submit" className="shrink-0">
            Valider
          </NeonButton>
        </form>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {players.map((p) => {
          const alive = mode !== 'survival' || survivors === undefined || survivors.includes(p.userId)
          return (
            <div key={p.userId} className="flex flex-col items-center gap-1">
              {mode === 'survival' && alive && playerRemaining && (
                <CircularTimer remainingMs={playerRemaining[p.userId] ?? 0} totalMs={totalMs} size="sm" />
              )}
              <PlayerChip
                pseudo={p.pseudo}
                isHost={p.userId === hostUserId}
                connected={p.connected}
                answered={answeredIds.includes(p.userId)}
                eliminated={mode === 'survival' && !alive}
              />
            </div>
          )
        })}
      </div>
    </GlassCard>
  )
}
```

- [ ] **Step 4: Wire per-player timers and survivors into `Game.tsx`**

In `web/src/pages/Game.tsx`, add two new state variables after the existing `lastTickSecond` ref (currently line 47):

```ts
  const [playerEndsAt, setPlayerEndsAt] = useState<Record<number, number> | null>(null)
  const [playerRemaining, setPlayerRemaining] = useState<Record<number, number>>({})
```

Replace the `onQuestionStart` handler (currently lines 62-73):

```ts
    const onQuestionStart = (q: {
      index: number
      total: number
      text: string
      durationMs: number
      playerRemainingMs?: Record<number, number>
    }) => {
      const ownMs = q.playerRemainingMs?.[user?.id ?? -1] ?? q.durationMs
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + ownMs, totalMs: q.durationMs })
      if (q.playerRemainingMs) {
        const now = Date.now()
        setPlayerEndsAt(Object.fromEntries(Object.entries(q.playerRemainingMs).map(([id, ms]) => [Number(id), now + Number(ms)])))
      } else {
        setPlayerEndsAt(null)
      }
      setAnswered(false)
      setAnswerText('')
      setAnsweredCount(0)
      setAnsweredIds([])
      lastTickSecond.current = -1
      setPending([])
      setResult(null)
      setState((s) => (s ? { ...s, status: 'question' } : s))
      setTimeout(() => inputRef.current?.focus(), 400)
    }
```

Add a `player:eliminated` listener next to the other event handlers (after the `onAwardsFailed` declaration, currently line 94):

```ts
    const onEliminated = (p: { userIds: number[]; remaining: number }) =>
      setState((s) => (s && s.survivors ? { ...s, survivors: s.survivors.filter((id) => !p.userIds.includes(id)) } : s))
```

Register and unregister it alongside the other listeners:

```ts
    socket.on('player:eliminated', onEliminated)
```

(added next to `socket.on('awards:failed', onAwardsFailed)`, currently line 105) and

```ts
    socket.off('player:eliminated', onEliminated)
```

(added next to `socket.off('awards:failed', onAwardsFailed)`, currently line 134).

In the `game:join` ack handler (currently lines 108-121), replace the `if (res.state.status === 'question' && res.state.question) { ... }` block:

```ts
        if (res.state.status === 'question' && res.state.question) {
          const isSurvival = res.state.mode === 'survival'
          const ownMs = isSurvival
            ? (res.state.playerRemainingMs?.[user?.id ?? -1] ?? res.state.initialMs ?? QUESTION_MS)
            : res.state.question.remainingMs
          setQuestion({
            ...res.state.question,
            endsAt: Date.now() + ownMs,
            totalMs: isSurvival ? (res.state.initialMs ?? QUESTION_MS) : QUESTION_MS,
          })
          if (isSurvival && res.state.playerRemainingMs) {
            const now = Date.now()
            setPlayerEndsAt(
              Object.fromEntries(Object.entries(res.state.playerRemainingMs).map(([id, ms]) => [Number(id), now + Number(ms)]))
            )
          }
        }
```

Replace the 200ms ticking effect (currently lines 138-150) to also derive `playerRemaining`:

```ts
  useEffect(() => {
    if (!question || state?.status !== 'question') return
    const id = setInterval(() => {
      const now = Date.now()
      const ms = Math.max(0, question.endsAt - now)
      setRemaining(ms)
      if (playerEndsAt) {
        setPlayerRemaining(
          Object.fromEntries(Object.entries(playerEndsAt).map(([uid, endsAt]) => [Number(uid), Math.max(0, endsAt - now)]))
        )
      }
      const sec = Math.ceil(ms / 1000)
      if (sec <= 3 && sec >= 1 && sec !== lastTickSecond.current) {
        lastTickSecond.current = sec
        tick()
      }
    }, 200)
    return () => clearInterval(id)
  }, [question, state?.status, playerEndsAt])
```

Finally, pass the new props to `QuestionScreen` in the render (currently lines 233-249):

```tsx
          {state.status === 'question' && question && (
            <QuestionScreen
              question={question}
              remainingMs={remaining}
              totalMs={question.totalMs}
              answered={answered}
              answeredCount={answeredCount}
              playerCount={state.players.length}
              players={state.players}
              hostUserId={state.hostUserId}
              answeredIds={answeredIds}
              answerText={answerText}
              onAnswerText={setAnswerText}
              onSubmit={submitAnswer}
              inputRef={inputRef}
              mode={state.mode}
              survivors={state.survivors}
              playerRemaining={playerRemaining}
              isEliminated={
                state.mode === 'survival' &&
                state.survivors !== undefined &&
                user !== null &&
                !state.survivors.includes(user.id)
              }
            />
          )}
```

- [ ] **Step 5: Verify the project type-checks**

Run: `npx tsc --noEmit` (from `web/`)
Expected: PASS.

- [ ] **Step 6: Manual check**

Start a 2-tab survival game (`npm run dev` in `web/`, server running). Confirm: each player has a mini timer next to their chip that starts at the same value and depletes at the same rate as the central timer; answering freezes your own mini timer and the central one, while the other player's keeps running; after refreshing the page mid-question, both timers resume from the correct (not reset) values.

- [ ] **Step 7: Commit**

```bash
git add web/src/components/CircularTimer.tsx web/src/components/PlayerChip.tsx web/src/screens/QuestionScreen.tsx web/src/pages/Game.tsx
git commit -m "feat: chronos par joueur, vue spectateur et indicateur de survivants (mode survie)"
```

---

### Task 5: Notifications d'élimination (`EliminationToast.tsx`)

**Files:**
- Create: `web/src/components/EliminationToast.tsx`
- Modify: `web/src/pages/Game.tsx`

**Interfaces:**
- Consumes: socket event `player:eliminated: { userIds: number[]; remaining: number }` (subscribes independently, mirroring `ReactionOverlay.tsx`'s self-contained pattern — this is a second, separate listener from the one Task 4 added in `Game.tsx` for `survivors`, matching how sockets support multiple listeners on the same event without conflict), `Player` type (`web/src/screens/types.ts`).
- Produces: `<EliminationToast players={Player[]} />` component, mounted in `Game.tsx`. Nothing later depends on further exports from this task.

- [ ] **Step 1: Create the component**

Create `web/src/components/EliminationToast.tsx`:

```tsx
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'
import type { Player } from '../screens/types'

const LIFETIME_MS = 3000

type Entry = { id: number; pseudo: string }

export default function EliminationToast({ players }: { players: Player[] }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const nextId = useRef(0)
  const playersRef = useRef(players)
  playersRef.current = players

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const onEliminated = (p: { userIds: number[] }) => {
      const added = p.userIds.map((userId) => ({
        id: nextId.current++,
        pseudo: playersRef.current.find((pl) => pl.userId === userId)?.pseudo ?? '???',
      }))
      setEntries((es) => [...es, ...added])
      for (const e of added) {
        timers.push(setTimeout(() => setEntries((es) => es.filter((x) => x.id !== e.id)), LIFETIME_MS))
      }
    }
    socket.on('player:eliminated', onEliminated)
    return () => {
      socket.off('player:eliminated', onEliminated)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-10 flex flex-col items-center gap-2" aria-hidden>
      <AnimatePresence>
        {entries.map((e) => (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, y: -16, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3 }}
            className="rounded-full border border-rose-400/30 bg-rose-500/10 px-4 py-1.5 text-sm text-rose-200"
          >
            ⏱️ {e.pseudo} est éliminé
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
```

- [ ] **Step 2: Mount it in `Game.tsx`**

In `web/src/pages/Game.tsx`, add the import next to the other component imports:

```ts
import EliminationToast from '../components/EliminationToast'
```

Then mount it next to `<ReactionOverlay />` (currently line 273):

```tsx
      <ReactionOverlay />
      <EliminationToast players={state.players} />
      <ReactionBar onReact={(emoji) => socket.emit('reaction:send', { code, emoji })} />
```

- [ ] **Step 3: Verify the project type-checks**

Run: `npx tsc --noEmit` (from `web/`)
Expected: PASS.

- [ ] **Step 4: Manual check**

In a 3-tab survival game, let one player's chrono run out. Confirm a toast "⏱️ *Pseudo* est éliminé" appears near the top of the screen and disappears after ~3s, independently of the chip's permanent greyed-out state (Task 4).

- [ ] **Step 5: Commit**

```bash
git add web/src/components/EliminationToast.tsx web/src/pages/Game.tsx
git commit -m "feat: toast d'élimination en mode survie"
```

---

### Task 6: Podium à égalités (`Podium.tsx`)

**Files:**
- Modify: `web/src/components/Podium.tsx`

**Interfaces:**
- Consumes: `ranking: RankingEntry[]` (existing prop, unchanged type) — no longer assumes each `rank` value is unique among the top 3.
- Produces: no change to the component's external prop signature (`{ ranking: RankingEntry[] }`), so `FinishedScreen.tsx` requires no changes.

- [ ] **Step 1: Group by rank instead of assuming 3 distinct entries**

Replace `web/src/components/Podium.tsx` in full:

```tsx
import { useEffect } from 'react'
import { motion } from 'motion/react'
import confetti from 'canvas-confetti'
import AnimatedNumber from './AnimatedNumber'

export type RankingEntry = { userId: number; pseudo: string; score: number; rank: number }

const STEP = {
  1: { height: 'h-44', delay: 1.1, color: 'text-gold', glow: 'shadow-glow-gold border-gold/40', medal: '🥇' },
  2: { height: 'h-32', delay: 0.55, color: 'text-silver', glow: 'border-silver/30', medal: '🥈' },
  3: { height: 'h-24', delay: 0.15, color: 'text-bronze', glow: 'border-bronze/30', medal: '🥉' },
} as const

function fireConfetti() {
  const opts = { spread: 70, ticks: 220, gravity: 0.9, disableForReducedMotion: true }
  confetti({ ...opts, particleCount: 90, origin: { x: 0.2, y: 0.8 }, angle: 60 })
  confetti({ ...opts, particleCount: 90, origin: { x: 0.8, y: 0.8 }, angle: 120 })
  setTimeout(
    () => confetti({ ...opts, particleCount: 140, origin: { x: 0.5, y: 0.6 }, spread: 120 }),
    500
  )
}

export default function Podium({ ranking }: { ranking: RankingEntry[] }) {
  const groups = new Map<number, RankingEntry[]>()
  for (const r of ranking) groups.set(r.rank, [...(groups.get(r.rank) ?? []), r])
  const ranks = [...groups.keys()].sort((a, b) => a - b)
  const stepRanks = ranks.slice(0, 3)
  const otherRanks = ranks.slice(3)
  const bySlot = [stepRanks[1], stepRanks[0], stepRanks[2]] // 2e, 1er, 3e

  useEffect(() => {
    const t = setTimeout(fireConfetti, 1500)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className="flex flex-col items-center gap-8">
      <div className="flex items-end justify-center gap-4">
        {bySlot.map((rank) => {
          if (rank === undefined) return null
          const group = groups.get(rank)!
          const cfg = STEP[Math.min(rank, 3) as 1 | 2 | 3]
          return (
            <div key={rank} className="flex w-28 flex-col items-center gap-2 sm:w-36">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: cfg.delay + 0.35 }}
                className="text-center"
              >
                <div className="text-3xl">{cfg.medal}</div>
                <div className="flex flex-wrap justify-center gap-x-2">
                  {group.map((entry) => (
                    <span key={entry.userId} className={`max-w-full truncate font-semibold ${cfg.color}`}>
                      {entry.pseudo}
                    </span>
                  ))}
                </div>
                <div className="font-display text-sm text-slate-300">
                  {group.map((entry) => (
                    <div key={entry.userId}>
                      <AnimatedNumber value={entry.score} /> pts
                    </div>
                  ))}
                </div>
              </motion.div>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: cfg.delay, type: 'spring', stiffness: 160, damping: 20 }}
                className={`w-full origin-bottom rounded-t-xl border border-b-0 bg-gradient-to-t from-white/5 to-white/15 ${cfg.height} ${cfg.glow} flex items-start justify-center pt-3`}
              >
                <span className={`font-display text-2xl font-black ${cfg.color}`}>{rank}</span>
              </motion.div>
            </div>
          )
        })}
      </div>
      {otherRanks.length > 0 && (
        <div className="flex w-full max-w-sm flex-col gap-1.5">
          {otherRanks.flatMap((rank) => groups.get(rank)!).map((p, i) => (
            <motion.div
              key={p.userId}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 1.6 + i * 0.1 }}
              className="flex items-center gap-3 rounded-lg border border-white/5 bg-white/5 px-4 py-2 text-sm"
            >
              <span className="font-display w-6 text-slate-400">{p.rank}</span>
              <span className="flex-1">{p.pseudo}</span>
              <span className="font-display text-slate-300">{p.score.toLocaleString('fr-FR')} pts</span>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Verify the project type-checks**

Run: `npx tsc --noEmit` (from `web/`)
Expected: PASS.

- [ ] **Step 3: Manual check**

Play a survival game to a simultaneous 2-way elimination for 2nd/3rd place (or check visually with the normal mode, which never produces ties, to confirm no regression: podium still shows 3 distinct steps as before). For the tie case, confirm both tied pseudos/scores render stacked on the same step, under the same rank number.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/Podium.tsx
git commit -m "feat: le podium regroupe les ex æquo sur une même marche"
```

---

### Task 7: Vérification finale E2E

**Files:** none (verification only).

**Interfaces:** none.

- [ ] **Step 1: Full server test suite**

Run: `npx vitest run` (from `server/`)
Expected: PASS, all files, no regressions (includes Task 1's new test).

- [ ] **Step 2: Full web type-check and build**

Run: `npx tsc --noEmit && npx vite build` (from `web/`)
Expected: both succeed with 0 errors.

- [ ] **Step 3: Manual E2E playtest**

With both `server/` and `web/` dev servers running, in 2-3 browser tabs:
1. Create a survival game with a short preset (30s) and a theme.
2. Join with the other tabs, start the game.
3. Answer at different speeds across a few questions; confirm each player's mini timer and the central timer behave correctly (freeze on answer, keep running otherwise, correct value carried into the next question — not reset to 30s).
4. Let one player's timer expire without answering; confirm the elimination toast appears, their chip greys out permanently, and their screen switches to the read-only spectator view for subsequent questions.
5. Continue until only one player remains; confirm the finish screen shows the correct podium, including the tie-grouping behavior if two players were eliminated on the same tick.
6. Refresh a tab mid-question during the game and confirm the timers resume from the correct values (not reset).

- [ ] **Step 4: Report**

No commit for this task (verification only) — report the outcome (pass/fail per step, any deviation observed) to close out the plan.
