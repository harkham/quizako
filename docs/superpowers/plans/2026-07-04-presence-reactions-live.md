# Présence & réactions live — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Rendre les parties à distance vivantes : réactions émojis flottantes, chips « a répondu » en direct, célébration du plus rapide au reveal, sons d'ambiance avec mute.

**Architecture :** Le serveur reste autoritaire : `reaction:send` est géré dans `sockets.ts` (la membership de la room socket.io prouve l'appartenance à la partie, ce qui fait fonctionner les réactions même au podium où le `GameManager` a déjà supprimé la partie). `answeredUserIds` et `fastest` sont exposés par le `GameManager` (les données existent déjà en mémoire). Le front ajoute deux composants (`ReactionBar`, `ReactionOverlay`), un module `sound.ts` en Web Audio pur, et enrichit `PlayerChip`/`QuestionScreen`/`RevealScreen`.

**Tech Stack :** Fastify 5 + socket.io (serveur, tests vitest), React 18 + motion + Tailwind 4 (front, pas d'infra de test → typecheck + vérification manuelle).

## Global Constraints

- Spec : `docs/superpowers/specs/2026-07-04-presence-reactions-live-design.md`.
- Palette fixe : `['😂', '🔥', '😱', '👏', '🙈', '🤔']` — identique côté serveur (`REACTION_EMOJIS` dans `sockets.ts`) et client (`ReactionBar.tsx`).
- Throttle réactions : 1 / 500 ms par joueur, excédent ignoré silencieusement (pas d'erreur).
- Aucun changement de schéma DB, aucune persistance des réactions ni des records.
- Aucune nouvelle dépendance npm. Sons synthétisés en Web Audio API, aucun asset.
- Textes UI en français.
- Tests serveur : `cd server && npx vitest run`. Typecheck front : `cd web && npx tsc --noEmit`.

---

### Task 1 : Serveur — événement `reaction:send`

**Files:**
- Modify: `server/src/sockets.ts`
- Test: `server/test/sockets.test.ts`

**Interfaces:**
- Consumes: `safe()`/`Ack` et `socket.data.user` existants dans `sockets.ts`.
- Produces: événement entrant `reaction:send { code: string, emoji: string }` (ack `{ ok }`), événement sortant `reaction:new { userId: number, pseudo: string, emoji: string }` diffusé à la room `game:<code>`. Constante exportée `REACTION_EMOJIS: string[]`.

- [ ] **Step 1 : Écrire les tests qui échouent**

Ajouter à la fin du `describe('sockets', ...)` dans `server/test/sockets.test.ts` :

```ts
  it('reaction:send : diffuse aux joueurs, valide la palette et throttle', async () => {
    const host = await connectAs('alice')
    const player = await connectAs('bob')
    const created = await emitAck(host, 'game:create', { theme: 'x', numQuestions: 1 })
    const code = created.code as string
    await new Promise((r) => setTimeout(r, 20)) // génération (stub) → lobby
    await emitAck(player, 'game:join', { code })

    const received: { pseudo: string; emoji: string }[] = []
    player.on('reaction:new', (p: { pseudo: string; emoji: string }) => received.push(p))

    expect((await emitAck(host, 'reaction:send', { code, emoji: '🔥' })).ok).toBe(true)
    // hors palette → erreur
    expect((await emitAck(host, 'reaction:send', { code, emoji: '💣' })).ok).toBe(false)
    // throttle : une deuxième réaction immédiate est ignorée silencieusement (ack ok, pas de broadcast)
    expect((await emitAck(host, 'reaction:send', { code, emoji: '👏' })).ok).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(received).toEqual([{ userId: expect.any(Number), pseudo: 'alice', emoji: '🔥' }])
  })

  it('reaction:send : refuse un joueur qui n’a pas rejoint la partie', async () => {
    const host = await connectAs('alice')
    const stranger = await connectAs('mallory')
    const created = await emitAck(host, 'game:create', { theme: 'x', numQuestions: 1 })
    const code = created.code as string
    const res = await emitAck(stranger, 'reaction:send', { code, emoji: '🔥' })
    expect(res.ok).toBe(false)
  })
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `cd server && npx vitest run test/sockets.test.ts`
Attendu : FAIL — les deux nouveaux tests timeout ou échouent (l'ack n'arrive jamais car aucun handler `reaction:send`).

- [ ] **Step 3 : Implémenter le handler**

Dans `server/src/sockets.ts`, ajouter après les imports (avant `errMsg`) :

```ts
export const REACTION_EMOJIS = ['😂', '🔥', '😱', '👏', '🙈', '🤔']
const REACTION_THROTTLE_MS = 500
```

Dans le bloc `io.on('connection', (socket) => { ... })`, après la déclaration de `currentCode` ajouter :

```ts
    let lastReactionAt = 0
```

Puis, après le handler `socket.on('game:retry', ...)` :

```ts
    socket.on('reaction:send', ({ code, emoji }: { code: string; emoji: string }, ack?: Ack) =>
      safe(() => {
        const c = String(code).trim().toUpperCase()
        if (!socket.rooms.has(`game:${c}`)) throw new Error('Vous n’êtes pas dans cette partie.')
        if (!REACTION_EMOJIS.includes(emoji)) throw new Error('Réaction inconnue.')
        const now = Date.now()
        if (now - lastReactionAt < REACTION_THROTTLE_MS) return // spam : ignoré silencieusement
        lastReactionAt = now
        io.to(`game:${c}`).emit('reaction:new', { userId: user.id, pseudo: user.pseudo, emoji })
      })(ack)
    )
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run : `cd server && npx vitest run test/sockets.test.ts`
Attendu : PASS (4 tests).

- [ ] **Step 5 : Commit**

```bash
git add server/src/sockets.ts server/test/sockets.test.ts
git commit -m "feat: réactions émojis en direct via reaction:send (palette fixe, throttle 500ms)"
```

---

### Task 2 : Serveur — `answeredUserIds` dans le `GameState`

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Produces: `GameState.answeredUserIds?: number[]` — présent quand `status === 'question'`, liste des joueurs ayant soumis une réponse à la question courante. Consommé par le front (Task 4) au re-join.

- [ ] **Step 1 : Écrire le test qui échoue**

Dans `server/test/gameManager.test.ts`, ajouter à la fin du `describe('déroulement d’une question', ...)` :

```ts
  it('expose answeredUserIds pendant la question (survie au refresh)', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    expect(manager.getState(code, bob.id).answeredUserIds).toEqual([])
    manager.submitAnswer(alice.id, code, 'Paris')
    expect(manager.getState(code, bob.id).answeredUserIds).toEqual([alice.id])
  })
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `cd server && npx vitest run test/gameManager.test.ts`
Attendu : FAIL — `expected undefined to deeply equal []` (le champ n'existe pas).

- [ ] **Step 3 : Implémenter**

Dans `server/src/gameManager.ts` :

Ajouter le champ au type `GameState` (après la ligne `question?: ...`) :

```ts
  answeredUserIds?: number[]
```

Dans `stateOf`, compléter le bloc `if (game.status === 'question') { ... }` :

```ts
    if (game.status === 'question') {
      const q = game.questions[game.currentIndex]
      state.question = {
        index: game.currentIndex,
        total: game.questions.length,
        text: q.text,
        remainingMs: Math.max(0, this.questionMs - (this.now() - game.questionStartedAt)),
      }
      state.answeredUserIds = [...game.answers.keys()]
    }
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run : `cd server && npx vitest run test/gameManager.test.ts`
Attendu : PASS.

- [ ] **Step 5 : Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: answeredUserIds dans le GameState pour restituer les répondants après refresh"
```

---

### Task 3 : Serveur — `fastest` dans `question:result`

**Files:**
- Modify: `server/src/gameManager.ts`
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `LiveAnswer.responseMs` et la boucle de `finalizeQuestion` existantes.
- Produces: champ `fastest?: { userId: number; pseudo: string; responseMs: number }` dans le payload `question:result` — la réponse correcte au plus petit `responseMs`, absent si aucune réponse correcte. Consommé par le front (Task 5).

- [ ] **Step 1 : Écrire les tests qui échouent**

Dans `server/test/gameManager.test.ts`, ajouter à la fin du `describe('déroulement d’une question', ...)` :

```ts
  it('désigne le plus rapide parmi les bonnes réponses', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    clock.t += 10_000
    manager.submitAnswer(alice.id, code, 'Paris')
    clock.t += 2_000
    manager.submitAnswer(bob.id, code, 'paris') // correct aussi, mais plus lent
    const result = last('question:result')!.payload as {
      fastest?: { userId: number; pseudo: string; responseMs: number }
    }
    expect(result.fastest).toEqual({ userId: alice.id, pseudo: 'alice', responseMs: 10_000 })
  })

  it('fastest absent quand personne n’a bon', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    manager.submitAnswer(alice.id, code, '')
    manager.submitAnswer(bob.id, code, '')
    const result = last('question:result')!.payload as { fastest?: unknown }
    expect(result.fastest).toBeUndefined()
  })
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `cd server && npx vitest run test/gameManager.test.ts`
Attendu : FAIL sur le premier test (`fastest` est `undefined`) ; le second passe déjà (trivialement) — c'est attendu, il protège contre une régression future.

- [ ] **Step 3 : Implémenter**

Dans `server/src/gameManager.ts`, modifier `finalizeQuestion` : déclarer `fastest` avant la boucle, l'alimenter dans la branche `if (a)`, et l'ajouter au payload émis :

```ts
  private finalizeQuestion(game: LiveGame) {
    const q = game.questions[game.currentIndex]
    const insert = this.db.prepare(
      'INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[] = []
    let fastest: { userId: number; pseudo: string; responseMs: number } | undefined
    for (const [userId, p] of game.players) {
      const a = game.answers.get(userId)
      if (a) {
        const correct = a.status === 'auto_validated' || a.status === 'host_validated'
        a.points = correct ? computePoints(a.responseMs, this.questionMs) : 0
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
      isLast: game.currentIndex === game.questions.length - 1,
      fastest,
    })
  }
```

- [ ] **Step 4 : Vérifier que tous les tests serveur passent**

Run : `cd server && npx vitest run`
Attendu : PASS (tous fichiers).

- [ ] **Step 5 : Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: le reveal désigne la bonne réponse la plus rapide (fastest)"
```

---

### Task 4 : Front — chips « a répondu » en direct

**Files:**
- Modify: `web/src/screens/types.ts`
- Modify: `web/src/components/PlayerChip.tsx`
- Modify: `web/src/screens/QuestionScreen.tsx`
- Modify: `web/src/pages/Game.tsx`

**Interfaces:**
- Consumes: `answer:received { userId, answeredCount, playerCount }` (socket, existant) ; `GameState.answeredUserIds` (Task 2).
- Produces: prop `answered?: boolean` sur `PlayerChip` ; props `players: Player[]`, `hostUserId: number`, `answeredIds: number[]` sur `QuestionScreen`.

- [ ] **Step 1 : Ajouter le champ au type front**

Dans `web/src/screens/types.ts`, ajouter à `GameState` (après la ligne `question?: ...`) :

```ts
  answeredUserIds?: number[]
```

- [ ] **Step 2 : Prop `answered` sur PlayerChip**

Remplacer le contenu de `web/src/components/PlayerChip.tsx` par :

```tsx
import { motion } from 'motion/react'

type Props = { pseudo: string; isHost: boolean; connected: boolean; answered?: boolean }

export default function PlayerChip({ pseudo, isHost, connected, answered = false }: Props) {
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.4, y: 12 }}
      animate={{ opacity: connected ? 1 : 0.35, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium ${
        isHost
          ? 'border-neon-violet/40 bg-neon-violet/10 text-violet-200'
          : 'border-white/10 bg-white/5 text-slate-200'
      } ${answered ? 'ring-2 ring-neon-cyan/60 shadow-[0_0_12px_rgba(34,211,238,0.35)]' : ''}`}
    >
      {isHost && <span aria-label="hôte">👑</span>}
      {pseudo}
      {answered && <span aria-label="a répondu" className="text-neon-cyan">✓</span>}
    </motion.span>
  )
}
```

- [ ] **Step 3 : Afficher les chips sur l'écran de question**

Dans `web/src/screens/QuestionScreen.tsx` :

Ajouter les imports :

```tsx
import PlayerChip from '../components/PlayerChip'
import type { Player } from './types'
```

Étendre `Props` :

```tsx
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
}
```

Ajouter `players`, `hostUserId`, `answeredIds` à la destructuration des props, puis insérer la rangée de chips juste avant la balise fermante `</GlassCard>` (après le bloc `answered ? ... : <form ...>`) :

```tsx
      <div className="flex flex-wrap justify-center gap-2">
        {players.map((p) => (
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            isHost={p.userId === hostUserId}
            connected={p.connected}
            answered={answeredIds.includes(p.userId)}
          />
        ))}
      </div>
```

- [ ] **Step 4 : Alimenter l'état dans Game.tsx**

Dans `web/src/pages/Game.tsx` :

Ajouter l'état après `const [answeredCount, setAnsweredCount] = useState(0)` :

```tsx
  const [answeredIds, setAnsweredIds] = useState<number[]>([])
```

Remplacer `onAnswerReceived` :

```tsx
    const onAnswerReceived = (p: { userId: number; answeredCount: number }) => {
      setAnsweredCount(p.answeredCount)
      setAnsweredIds((ids) => (ids.includes(p.userId) ? ids : [...ids, p.userId]))
    }
```

Dans `onQuestionStart`, ajouter le reset après `setAnsweredCount(0)` :

```tsx
      setAnsweredIds([])
```

Dans le `.then((res) => { ... })` du `game:join`, ajouter après le bloc `if (res.state.status === 'question' && res.state.question) { ... }` :

```tsx
        if (res.state.answeredUserIds) setAnsweredIds(res.state.answeredUserIds)
```

Passer les nouvelles props à `<QuestionScreen ...>` :

```tsx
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
            />
```

- [ ] **Step 5 : Typecheck**

Run : `cd web && npx tsc --noEmit`
Attendu : aucun diagnostic.

- [ ] **Step 6 : Commit**

```bash
git add web/src/screens/types.ts web/src/components/PlayerChip.tsx web/src/screens/QuestionScreen.tsx web/src/pages/Game.tsx
git commit -m "feat: chips des joueurs illuminées en direct quand ils ont répondu"
```

---

### Task 5 : Front — badge ⚡ du plus rapide au reveal

**Files:**
- Modify: `web/src/screens/types.ts`
- Modify: `web/src/screens/RevealScreen.tsx`

**Interfaces:**
- Consumes: `question:result.fastest` (Task 3).
- Produces: affichage seulement.

- [ ] **Step 1 : Ajouter le champ au type**

Dans `web/src/screens/types.ts`, ajouter à `QuestionResult` (après `ranking: ...`) :

```ts
  fastest?: { userId: number; pseudo: string; responseMs: number }
```

- [ ] **Step 2 : Afficher le badge**

Dans `web/src/screens/RevealScreen.tsx`, dans la première `GlassCard` (celle de la réponse), insérer juste après le `</motion.h2>` :

```tsx
        {result.fastest && (
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
            className="mt-3 text-sm text-amber-300"
          >
            ⚡ Le plus rapide : <span className="font-semibold">{result.fastest.pseudo}</span>{' '}
            ({(result.fastest.responseMs / 1000).toFixed(1).replace('.', ',')} s)
          </motion.p>
        )}
```

- [ ] **Step 3 : Typecheck**

Run : `cd web && npx tsc --noEmit`
Attendu : aucun diagnostic.

- [ ] **Step 4 : Commit**

```bash
git add web/src/screens/types.ts web/src/screens/RevealScreen.tsx
git commit -m "feat: badge éclair du joueur le plus rapide sur l'écran de reveal"
```

---

### Task 6 : Front — barre et overlay de réactions émojis

**Files:**
- Create: `web/src/components/ReactionBar.tsx`
- Create: `web/src/components/ReactionOverlay.tsx`
- Modify: `web/src/pages/Game.tsx`

**Interfaces:**
- Consumes: `socket` (module `web/src/socket.ts`) ; événements `reaction:send` (émission, Task 1) et `reaction:new { userId, pseudo, emoji }` (réception).
- Produces: `<ReactionBar onReact={(emoji: string) => void} />`, `<ReactionOverlay />` (autonome, s'abonne lui-même au socket).

- [ ] **Step 1 : Créer ReactionBar**

Créer `web/src/components/ReactionBar.tsx` :

```tsx
import { useRef } from 'react'

// Doit rester synchronisée avec REACTION_EMOJIS côté serveur (server/src/sockets.ts)
const EMOJIS = ['😂', '🔥', '😱', '👏', '🙈', '🤔']
const THROTTLE_MS = 500

type Props = { onReact: (emoji: string) => void }

export default function ReactionBar({ onReact }: Props) {
  const lastAt = useRef(0)

  const react = (emoji: string) => {
    const now = Date.now()
    if (now - lastAt.current < THROTTLE_MS) return
    lastAt.current = now
    onReact(emoji)
  }

  return (
    <div className="fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-full border border-white/10 bg-night/80 px-3 py-1.5 backdrop-blur-xl">
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => react(emoji)}
          className="cursor-pointer rounded-full px-1.5 py-0.5 text-xl transition-transform hover:scale-125 active:scale-95"
          aria-label={`Réagir ${emoji}`}
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 2 : Créer ReactionOverlay**

Créer `web/src/components/ReactionOverlay.tsx` :

```tsx
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'

const MAX_VISIBLE = 15
const LIFETIME_MS = 2000

type Floating = { id: number; emoji: string; pseudo: string; x: number }

export default function ReactionOverlay() {
  const [reactions, setReactions] = useState<Floating[]>([])
  const nextId = useRef(0)

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const onReaction = (p: { pseudo: string; emoji: string }) => {
      const id = nextId.current++
      const x = 10 + Math.random() * 80 // % de la largeur, marges pour ne pas déborder
      setReactions((rs) => [...rs, { id, emoji: p.emoji, pseudo: p.pseudo, x }].slice(-MAX_VISIBLE))
      timers.push(setTimeout(() => setReactions((rs) => rs.filter((r) => r.id !== id)), LIFETIME_MS))
    }
    socket.on('reaction:new', onReaction)
    return () => {
      socket.off('reaction:new', onReaction)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-10 h-64" aria-hidden>
      <AnimatePresence>
        {reactions.map((r) => (
          <motion.div
            key={r.id}
            initial={{ opacity: 0, y: 0, scale: 0.5 }}
            animate={{ opacity: 1, y: -180, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: LIFETIME_MS / 1000, ease: 'easeOut' }}
            className="absolute bottom-0 flex flex-col items-center"
            style={{ left: `${r.x}%` }}
          >
            <span className="text-3xl">{r.emoji}</span>
            <span className="text-xs text-slate-400">{r.pseudo}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
```

- [ ] **Step 3 : Intégrer dans Game.tsx**

Dans `web/src/pages/Game.tsx` :

Ajouter les imports :

```tsx
import ReactionBar from '../components/ReactionBar'
import ReactionOverlay from '../components/ReactionOverlay'
```

Dans le JSX final, juste avant la fermeture `</div>` du conteneur racine (après `</AnimatePresence>`), ajouter :

```tsx
      <ReactionOverlay />
      <ReactionBar onReact={(emoji) => socket.emit('reaction:send', { code, emoji })} />
```

(Émission fire-and-forget : les envois throttlés ou invalides sont ignorés, aucun retour d'erreur à afficher.)

- [ ] **Step 4 : Typecheck**

Run : `cd web && npx tsc --noEmit`
Attendu : aucun diagnostic.

- [ ] **Step 5 : Commit**

```bash
git add web/src/components/ReactionBar.tsx web/src/components/ReactionOverlay.tsx web/src/pages/Game.tsx
git commit -m "feat: barre de réactions émojis et overlay flottant sur l'écran de partie"
```

---

### Task 7 : Front — sons d'ambiance et bouton mute

**Files:**
- Create: `web/src/sound.ts`
- Modify: `web/src/pages/Game.tsx`

**Interfaces:**
- Produces: module `web/src/sound.ts` exportant `tick(): void`, `ding(): void`, `fanfare(): void`, `isMuted(): boolean`, `setMuted(m: boolean): void`.
- Consumes: états existants de `Game.tsx` (`remaining`, `onResult`, `onFinished`) et `user` de `useAuth`.

- [ ] **Step 1 : Créer le module son**

Créer `web/src/sound.ts` :

```ts
// Sons courts synthétisés en Web Audio API — aucun asset, aucune dépendance.
// L'AudioContext est créé paresseusement : si le navigateur bloque (autoplay
// sans geste utilisateur), on échoue en silence.

let ctx: AudioContext | null = null
let muted = localStorage.getItem('quiz-muted') === '1'

export function isMuted(): boolean {
  return muted
}

export function setMuted(m: boolean): void {
  muted = m
  localStorage.setItem('quiz-muted', m ? '1' : '0')
}

function beep(freq: number, durationMs: number, startInMs = 0, type: OscillatorType = 'sine', gain = 0.08): void {
  if (muted) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime + startInMs / 1000
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    g.gain.setValueAtTime(gain, t0)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationMs / 1000)
    osc.connect(g).connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + durationMs / 1000)
  } catch {
    // AudioContext indisponible : cas marginal accepté (voir spec, Risques)
  }
}

export const tick = (): void => beep(880, 90, 0, 'square', 0.04)

export const ding = (): void => {
  beep(660, 150)
  beep(990, 300, 120)
}

export const fanfare = (): void => {
  beep(523, 180)
  beep(659, 180, 160)
  beep(784, 180, 320)
  beep(1047, 450, 480)
}
```

- [ ] **Step 2 : Déclencher les sons et ajouter le bouton mute dans Game.tsx**

Dans `web/src/pages/Game.tsx` :

Ajouter l'import :

```tsx
import { tick, ding, fanfare, isMuted, setMuted } from '../sound'
```

Ajouter les états/refs après `const inputRef = useRef<HTMLInputElement>(null)` :

```tsx
  const [muted, setMutedState] = useState(isMuted())
  const lastTickSecond = useRef(-1)
```

Le `ding` ne sonne que pour sa propre bonne réponse : dans `onResult`, ajouter avant `setResult(r)` (le composant n'est monté que si `user` existe, cf. `Private`) :

```tsx
      if (r.results.find((x) => x.userId === user?.id)?.correct) ding()
```

Dans `onFinished`, ajouter avant `setPodium(p.ranking)` :

```tsx
      fanfare()
```

Le tic-tac des 3 dernières secondes : remplacer l'effet du timer par :

```tsx
  useEffect(() => {
    if (!question || state?.status !== 'question') return
    const id = setInterval(() => {
      const ms = Math.max(0, question.endsAt - Date.now())
      setRemaining(ms)
      const sec = Math.ceil(ms / 1000)
      if (sec <= 3 && sec >= 1 && sec !== lastTickSecond.current) {
        lastTickSecond.current = sec
        tick()
      }
    }, 200)
    return () => clearInterval(id)
  }, [question, state?.status])
```

Et dans `onQuestionStart`, réinitialiser le garde-fou (après `setAnsweredIds([])` posé en Task 4) :

```tsx
      lastTickSecond.current = -1
```

Le bouton mute : dans le JSX, juste après la ligne `{error && <p ...>{error}</p>}`, ajouter :

```tsx
      <div className="mb-2 flex justify-end">
        <button
          type="button"
          onClick={() => {
            setMuted(!muted)
            setMutedState(!muted)
          }}
          className="cursor-pointer rounded-lg border border-white/10 px-2.5 py-1 text-sm text-slate-400 transition-colors hover:text-white"
          aria-label={muted ? 'Activer le son' : 'Couper le son'}
        >
          {muted ? '🔇' : '🔊'}
        </button>
      </div>
```

- [ ] **Step 3 : Typecheck**

Run : `cd web && npx tsc --noEmit`
Attendu : aucun diagnostic.

- [ ] **Step 4 : Commit**

```bash
git add web/src/sound.ts web/src/pages/Game.tsx
git commit -m "feat: sons d'ambiance Web Audio (tic-tac, ding, fanfare) avec mute persistant"
```

---

### Task 8 : Vérification finale

**Files:**
- Aucune modification attendue (corrections éventuelles seulement).

- [ ] **Step 1 : Suite serveur complète**

Run : `cd server && npx vitest run`
Attendu : PASS, 0 échec.

- [ ] **Step 2 : Build front**

Run : `cd web && npm run build`
Attendu : `tsc --noEmit` sans erreur puis build Vite OK.

- [ ] **Step 3 : Vérification manuelle multi-onglets**

Avec le serveur dev lancé (port 3000), ouvrir deux fenêtres de navigateur avec deux comptes :

1. Créer une partie (fenêtre A), la rejoindre (fenêtre B).
2. **Réactions** : cliquer un émoji dans B au lobby → il flotte dans A et B avec le pseudo ; marteler un émoji → au plus ~2/s visibles.
3. **Chips** : démarrer, répondre dans B → la chip de B s'illumine (halo + ✓) dans A ; recharger la page A pendant la question → la chip de B reste illuminée.
4. **Plus rapide** : les deux répondent juste → au reveal, badge « ⚡ Le plus rapide : <pseudo> (X,X s) » ; personne ne répond juste → pas de badge.
5. **Sons** : tic-tac sur les 3 dernières secondes, ding sur sa bonne réponse au reveal, fanfare au podium ; couper le son (🔇) → silence, recharger → préférence conservée.
6. **Podium** : envoyer des réactions depuis l'écran du podium → elles s'affichent chez tous.

- [ ] **Step 4 : Commit final si corrections**

Si des corrections ont été nécessaires, les committer avec un message `fix:` décrivant précisément la correction.
