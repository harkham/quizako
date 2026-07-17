# Questions-image (mode normal) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Afficher, sur une fraction des questions du mode normal, une image issue de Wikimedia Commons comme indice (« Quel est ce monument ? »).

**Architecture:** Le prompt de génération (1re passe, mode normal uniquement) demande au modèle un champ `imageQuery` pour les réponses illustrables ; le serveur résout l'URL de la vignette via l'API REST Wikipédia (hotlink) et **écarte** toute question dont l'image ne résout pas. L'URL est persistée sur `questions.image_url` et diffusée dans le payload `question:start`, puis rendue par `QuestionScreen`.

**Tech Stack:** Fastify + better-sqlite3 + TypeScript côté serveur (Node 22, `fetch` natif), React + Vite côté web, vitest côté serveur.

## Global Constraints

- **Aucune dépendance npm nouvelle** : résolution image via `fetch` natif (Node 22).
- **Mode normal uniquement** : ni défi quotidien, ni plateau (`board`), ni chrono (`clock`), ni survie. Portée par un paramètre explicite `visual`, jamais par déduction sur `fast`.
- **Toute constante réglable va dans `server/src/config.ts`** (cf. `CLAUDE.md`), pas dans le module qui l'utilise.
- **Migration additive idempotente** : `ALTER TABLE ... ADD COLUMN ... DEFAULT`, comme `fact_key`/`domain` (`server/src/db.ts`).
- **Anti-répétition inchangé** : les questions-image passent par le même `factKey`/réponse.
- **Image introuvable → question écartée**, jamais diffusée sans image.
- Attribution : crédit générique discret (« Image : Wikimedia Commons »).
- Commandes de vérification serveur : `npm run typecheck` puis `npm test` (dans `server/`). Web : `npm run build` (dans `web/`) = `tsc --noEmit + vite build`.

---

### Task 1: Module de résolution d'image Wikimedia

**Files:**
- Create: `server/src/images.ts`
- Modify: `server/src/config.ts` (ajouter les constantes image)
- Test: `server/test/images.test.ts`

**Interfaces:**
- Produces: `resolveWikimediaImage(query: string): Promise<string | null>` — retourne l'URL `upload.wikimedia.org` de la vignette, ou `null` si aucune image exploitable.
- Consumes (config) : `IMAGE_THUMB_SIZE: number`, `IMAGE_RESOLVE_TIMEOUT_MS: number`.

- [ ] **Step 1: Ajouter les constantes de config**

Dans `server/src/config.ts`, à la suite du bloc génération (après `OVERUSED_DOMAIN_THRESHOLD`, ~ligne 84), ajouter :

```ts
// Questions-image (mode normal) : résolution d'une vignette Wikimedia comme indice.
export const IMAGE_THUMB_SIZE = 640 // largeur px de la vignette demandée à l'API REST Wikipédia
export const IMAGE_RESOLVE_TIMEOUT_MS = 4_000 // timeout d'un appel de résolution
export const VISUAL_QUESTION_FRACTION = 0.25 // fraction cible de questions visuelles (1re passe)
```

- [ ] **Step 2: Écrire le test de résolution (échecs et succès)**

Créer `server/test/images.test.ts` :

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { resolveWikimediaImage } from '../src/images.js'

const summary = (body: unknown, ok = true) =>
  ({ ok, json: async () => body }) as unknown as Response

beforeEach(() => {
  vi.restoreAllMocks()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('resolveWikimediaImage', () => {
  it('retourne la source de la vignette FR', async () => {
    const fetchMock = vi.fn(async () =>
      summary({ thumbnail: { source: 'https://upload.wikimedia.org/thumb/tour_eiffel.jpg' } })
    )
    vi.stubGlobal('fetch', fetchMock)
    const url = await resolveWikimediaImage('Tour Eiffel')
    expect(url).toBe('https://upload.wikimedia.org/thumb/tour_eiffel.jpg')
    expect(fetchMock.mock.calls[0][0]).toContain('fr.wikipedia.org')
    expect(fetchMock.mock.calls[0][0]).toContain('Tour%20Eiffel')
  })

  it('bascule sur en.wikipedia si FR échoue (404)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(summary({}, false))
      .mockResolvedValueOnce(summary({ thumbnail: { source: 'https://upload.wikimedia.org/en.jpg' } }))
    vi.stubGlobal('fetch', fetchMock)
    const url = await resolveWikimediaImage('Some Title')
    expect(url).toBe('https://upload.wikimedia.org/en.jpg')
    expect(fetchMock.mock.calls[1][0]).toContain('en.wikipedia.org')
  })

  it('retourne null si aucune vignette (thumbnail absent) sur FR et EN', async () => {
    const fetchMock = vi.fn(async () => summary({ title: 'Sans image' }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await resolveWikimediaImage('Für Elise')).toBeNull()
  })

  it('retourne null et n’explose pas si fetch rejette', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network') }))
    expect(await resolveWikimediaImage('X')).toBeNull()
  })

  it('met en cache : deux appels identiques = un seul fetch', async () => {
    const fetchMock = vi.fn(async () =>
      summary({ thumbnail: { source: 'https://upload.wikimedia.org/cache.jpg' } })
    )
    vi.stubGlobal('fetch', fetchMock)
    await resolveWikimediaImage('Cache Me')
    await resolveWikimediaImage('Cache Me')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 3: Lancer le test pour le voir échouer**

Run (dans `server/`): `npm test -- images`
Expected: FAIL — `Cannot find module '../src/images.js'`.

- [ ] **Step 4: Implémenter `server/src/images.ts`**

```ts
import { IMAGE_THUMB_SIZE, IMAGE_RESOLVE_TIMEOUT_MS } from './config.js'

type Summary = { thumbnail?: { source?: string }; originalimage?: { source?: string } }

// Cache mémoire par requête : une même entité peut apparaître dans plusieurs lots.
// On mémorise aussi les null (entité sans image) pour ne pas refetcher inutilement.
const cache = new Map<string, string | null>()

async function fetchSummary(lang: string, title: string): Promise<string | null> {
  const url =
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/` +
    encodeURIComponent(title) +
    `?thumbnailSize=${IMAGE_THUMB_SIZE}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), IMAGE_RESOLVE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } })
    if (!res.ok) return null
    const data = (await res.json()) as Summary
    return data.thumbnail?.source ?? data.originalimage?.source ?? null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Résout l'URL d'une vignette Wikimedia pour l'entité `query` (titre d'article Wikipédia),
// FR d'abord puis EN en secours. Retourne null si aucune image exploitable — l'appelant écarte
// alors la question.
export async function resolveWikimediaImage(query: string): Promise<string | null> {
  const key = query.trim()
  if (!key) return null
  if (cache.has(key)) return cache.get(key)!
  const url = (await fetchSummary('fr', key)) ?? (await fetchSummary('en', key))
  cache.set(key, url)
  return url
}
```

- [ ] **Step 5: Lancer le test pour le voir passer**

Run (dans `server/`): `npm test -- images`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

```bash
git add server/src/images.ts server/src/config.ts server/test/images.test.ts
git commit -m "feat(server): résolution de vignette Wikimedia pour les questions-image"
```

---

### Task 2: Génération — champ imageQuery, prompt visuel, résolution + discard

**Files:**
- Modify: `server/src/generation.ts`
- Test: `server/test/generation.test.ts`

**Interfaces:**
- Consumes: `resolveWikimediaImage` (Task 1), `VISUAL_QUESTION_FRACTION` (Task 1).
- Produces:
  - Type `GeneratedQuestion` étendu : `{ text; answer; accepted; factKey?; domain?; imageQuery?: string; imageUrl?: string }`.
  - `buildPrompt(theme, n, exclude?, fast?, visual?)` — 5e paramètre `visual = false`.
  - `generateQuestions(theme, n, exclude?, fast?, visual?)` — 5e paramètre `visual = false`.

- [ ] **Step 1: Écrire les tests de génération**

Ces tests portent sur `buildPrompt` et `parseGenerationOutput` uniquement (pas d'appel réseau) — pas de nouvel import à ajouter. Ajouter dans `server/test/generation.test.ts` :

```ts
describe('buildPrompt — mode visuel', () => {
  it('ajoute la consigne de questions-image quand visual=true', () => {
    const p = buildPrompt('les monuments', 8, { factKeys: [], answers: [] }, false, true)
    expect(p).toContain('imageQuery')
    expect(p.toLowerCase()).toContain('wikip') // renvoie à Wikipédia
  })
  it('n’ajoute pas la consigne visuelle par défaut (visual=false)', () => {
    const p = buildPrompt('les monuments', 8)
    expect(p).not.toContain('imageQuery')
  })
})

describe('parseGenerationOutput — imageQuery', () => {
  it('conserve imageQuery quand présent, absent sinon', () => {
    const out = cliEnvelope(
      JSON.stringify({
        questions: [
          { text: 'Quel est ce monument ?', answer: 'Tour Eiffel', accepted: [], factKey: 'paris|monument|tour_eiffel', domain: 'geographie', imageQuery: 'Tour Eiffel' },
          { text: 'Capitale de la France ?', answer: 'Paris', accepted: [], factKey: 'france|capitale|paris', domain: 'geographie' },
        ],
      })
    )
    const parsed = parseGenerationOutput(out, 2)
    expect(parsed[0].imageQuery).toBe('Tour Eiffel')
    expect(parsed[1].imageQuery).toBeUndefined()
  })
})
```

- [ ] **Step 2: Lancer les tests pour les voir échouer**

Run (dans `server/`): `npm test -- generation`
Expected: FAIL — `buildPrompt` ignore le 5e argument (pas de `imageQuery` dans la sortie) et `parsed[0].imageQuery` est `undefined`.

- [ ] **Step 3: Étendre le type et le parsing**

Dans `server/src/generation.ts`, remplacer la déclaration du type (ligne 3) :

```ts
export type GeneratedQuestion = {
  text: string
  answer: string
  accepted: string[]
  factKey?: string
  domain?: string
  imageQuery?: string
  imageUrl?: string
}
```

Dans `parseGenerationOutput`, à l'intérieur du `.map(...)` (après le calcul de `domain`), lire `imageQuery` et l'inclure au retour :

```ts
    const imageQuery =
      typeof item.imageQuery === 'string' && item.imageQuery.trim() ? item.imageQuery.trim() : undefined
    return { text: item.text.trim(), answer: item.answer.trim(), accepted, factKey: item.factKey.trim(), domain, ...(imageQuery && { imageQuery }) }
```

Élargir aussi le cast local juste au-dessus :

```ts
    const item = q as { text?: unknown; answer?: unknown; accepted?: unknown; factKey?: unknown; domain?: unknown; imageQuery?: unknown }
```

- [ ] **Step 4: Ajouter le bloc de prompt visuel**

Dans `server/src/generation.ts`, ajouter au niveau module (près de `FAST_MODE_RULES`) :

```ts
// Mode normal, 1re passe uniquement : demande au modèle des questions « visuelles » dont la
// réponse est une entité illustrable. Le serveur résout ensuite une image Wikimedia (images.ts)
// et ÉCARTE la question si aucune image n'est trouvée.
const VISUAL_RULES = `
CONTRAINTE SUPPLÉMENTAIRE — QUESTIONS VISUELLES (en plus des précédentes) :
- Environ un quart des questions doivent être VISUELLES, à condition que la réponse soit une entité concrète et facilement illustrable : monument, lieu célèbre, personnalité, animal, drapeau, œuvre (tableau, film, logo), objet emblématique.
- Pour une question visuelle : énoncé COURT du type « Quel est ce monument ? », « Qui est cette personnalité ? », « Quel est cet animal ? » — SANS le moindre indice qui donnerait la réponse (pas de date, de nom, de périphrase révélatrice) : c'est l'image qui sert d'indice.
- Ajoute alors le champ "imageQuery" = le TITRE EXACT de l'article Wikipédia francophone de la réponse (ex. "Tour Eiffel", "Léonard de Vinci", "Tigre").
- Pour toutes les AUTRES questions (réponse abstraite, chiffre, concept, ou non illustrable), N'AJOUTE PAS de champ "imageQuery" et garde le style textuel habituel avec indice intégré.`
```

Modifier la signature et le corps de `buildPrompt` — ajouter le paramètre `visual` et l'injecter, et documenter `imageQuery` dans le format JSON :

```ts
export function buildPrompt(
  theme: string | null,
  n: number,
  exclude: ExcludeHistory = { factKeys: [], answers: [] },
  fast = false,
  visual = false
): string {
```

Dans le corps, remplacer la ligne `${fast ? FAST_MODE_RULES : ''}` par :

```ts
${fast ? FAST_MODE_RULES : ''}${visual ? VISUAL_RULES : ''}
```

Et dans le paragraphe de format JSON (juste avant la ligne `Réponds UNIQUEMENT...`), ajouter une phrase :

```ts
Le champ "imageQuery" est OPTIONNEL : présent uniquement pour les questions visuelles (voir contrainte), il vaut le titre exact de l'article Wikipédia FR de la réponse.
```

- [ ] **Step 5: Résoudre les images et écarter les non résolues dans `generateRound`**

Ajouter l'import en tête de `generation.ts` :

```ts
import { resolveWikimediaImage } from './images.js'
```

Ajouter un helper au niveau module :

```ts
// Résout l'URL d'image des candidats porteurs d'un imageQuery ; écarte ceux dont l'image
// n'est pas trouvée (un énoncé « Quel est ce X ? » sans image serait insoluble). Les candidats
// sans imageQuery (questions texte) traversent inchangés.
async function resolveImages(candidates: GeneratedQuestion[]): Promise<GeneratedQuestion[]> {
  const out = await Promise.all(
    candidates.map(async (q) => {
      if (!q.imageQuery) return q
      const url = await resolveWikimediaImage(q.imageQuery)
      return url ? { ...q, imageUrl: url } : null
    })
  )
  return out.filter((q): q is GeneratedQuestion => q !== null)
}
```

Modifier `generateRound` : ajouter le paramètre `visual`, activer le visuel uniquement à la 1re passe, résoudre les images après chaque `generateChunked`, et forcer le texte au retry.

Signature :

```ts
async function generateRound(
  theme: string | null,
  n: number,
  exclude: ExcludeHistory,
  fast = false,
  visual = false
): Promise<GeneratedQuestion[]> {
```

Première génération (remplacer la ligne `const candidates = await generateChunked(theme, m, cappedExclude, fast)`) :

```ts
  const candidates = await resolveImages(await generateChunked(theme, m, cappedExclude, fast, visual))
```

Retry (remplacer `const retryCandidates = await generateChunked(theme, missing, cappedRetryExclude, fast)`) — visual forcé à `false`, résolution inoffensive (aucun imageQuery) :

```ts
    const retryCandidates = await resolveImages(await generateChunked(theme, missing, cappedRetryExclude, fast, false))
```

- [ ] **Step 6: Propager `visual` dans `generateChunked` et `generateQuestions`**

`generateChunked` — ajouter le paramètre et le passer à `buildPrompt` :

```ts
async function generateChunked(
  theme: string | null,
  total: number,
  exclude: ExcludeHistory,
  fast = false,
  visual = false
): Promise<GeneratedQuestion[]> {
  const sizes = splitIntoChunks(total, CHUNK_SIZE)
  const results = await Promise.allSettled(
    sizes.map((size) => runClaude(buildPrompt(theme, size, exclude, fast, visual)).then((out) => parseGenerationOutput(out, size)))
  )
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}
```

`generateQuestions` — ajouter le paramètre et le transmettre :

```ts
export function generateQuestions(
  theme: string | null,
  n: number,
  exclude: ExcludeHistory = { factKeys: [], answers: [] },
  fast = false,
  visual = false
): Promise<GeneratedQuestion[]> {
  return generateRound(theme, n, exclude, fast, visual)
}
```

- [ ] **Step 7: Lancer les tests de génération**

Run (dans `server/`): `npm test -- generation`
Expected: PASS (nouveaux tests + tests existants inchangés).

- [ ] **Step 8: Commit**

```bash
git add server/src/generation.ts server/test/generation.test.ts
git commit -m "feat(server): génération de questions-image (imageQuery + résolution + discard)"
```

---

### Task 3: Persistance — colonne image_url

**Files:**
- Modify: `server/src/db.ts` (migration), `server/src/gameManager.ts` (`persistQuestions`, type `LiveGame.questions`)
- Test: `server/test/db.test.ts`

**Interfaces:**
- Consumes: `GeneratedQuestion.imageUrl` (Task 2).
- Produces: colonne `questions.image_url TEXT NOT NULL DEFAULT ''` ; `LiveGame.questions[i].imageUrl?: string` disponible en mémoire.

- [ ] **Step 1: Écrire le test de migration**

Ajouter dans `server/test/db.test.ts` (dans le `describe('openDb', ...)`) :

```ts
  it('ajoute la colonne image_url à questions', () => {
    const db = openDb(':memory:')
    const cols = (db.prepare('PRAGMA table_info(questions)').all() as { name: string }[]).map((c) => c.name)
    expect(cols).toContain('image_url')
  })
```

- [ ] **Step 2: Lancer le test pour le voir échouer**

Run (dans `server/`): `npm test -- db`
Expected: FAIL — `image_url` absente.

- [ ] **Step 3: Ajouter la migration**

Dans `server/src/db.ts`, dans le bloc des colonnes `questions` (après la ligne `domain`, ~ligne 136) :

```ts
  if (!questionColumns.includes('image_url')) db.exec("ALTER TABLE questions ADD COLUMN image_url TEXT NOT NULL DEFAULT ''")
```

- [ ] **Step 4: Persister image_url et élargir le type en mémoire**

Dans `server/src/gameManager.ts`, élargir le type des questions en mémoire (ligne ~205) :

```ts
  questions: { id: number; text: string; answer: string; accepted: string[]; imageUrl?: string }[]
```

Dans `persistQuestions`, mettre à jour l'`INSERT` pour inclure `image_url` :

```ts
    const insert = this.db.prepare(
      'INSERT INTO questions (game_id, idx, text, answer, accepted, fact_key, answer_normalized, domain, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
```

Et ajouter le 9e argument dans l'appel `insert.run(...)` (après `q.domain ?? ''`) :

```ts
        q.domain ?? '',
        q.imageUrl ?? ''
```

(Le `added.push({ id: ..., ...q })` propage déjà `imageUrl` en mémoire puisque `q` est un `GeneratedQuestion`.)

- [ ] **Step 5: Lancer les tests db + gameManager**

Run (dans `server/`): `npm test -- db gameManager`
Expected: PASS (la migration existe ; aucune régression de persistance).

- [ ] **Step 6: Commit**

```bash
git add server/src/db.ts server/src/gameManager.ts server/test/db.test.ts
git commit -m "feat(server): persiste image_url sur les questions"
```

---

### Task 4: Diffusion — payload question:start + activation en mode normal

**Files:**
- Modify: `server/src/gameManager.ts` (type dépendance `generate`, appel de génération normale ligne ~830, émission `question:start` ligne ~1051)
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `LiveGame.questions[i].imageUrl` (Task 3).
- Produces: événement `question:start` avec un champ optionnel `imageUrl: string` ; la génération du mode normal appelée avec `visual = true`.

- [ ] **Step 1: Écrire le test de diffusion**

Ajouter dans `server/test/gameManager.test.ts` un test qui injecte un générateur renvoyant une question-image et vérifie l'émission :

```ts
it('diffuse imageUrl dans question:start en mode normal', async () => {
  const withImage = new GameManager(db, {
    generate: async () => [
      { text: 'Quel est ce monument ?', answer: 'Tour Eiffel', accepted: [], imageUrl: 'https://upload.wikimedia.org/te.jpg' },
    ],
    questionMs: 25_000,
    now: () => clock.t,
  })
  const emitted: ManagerEvent[] = []
  withImage.on('event', (e: ManagerEvent) => emitted.push(e))
  const { code } = withImage.createGame(alice, 'les monuments', 1)
  withImage.joinGame(bob, code)
  withImage.startGame(alice.id, code)
  await tick()
  const start = [...emitted].reverse().find((e) => e.event === 'question:start')
  expect(start?.payload).toMatchObject({ imageUrl: 'https://upload.wikimedia.org/te.jpg' })
})
```

Note : adapter l'accès au payload (`e.payload`) à la forme réelle de `ManagerEvent` dans ce fichier de tests.

- [ ] **Step 2: Lancer le test pour le voir échouer**

Run (dans `server/`): `npm test -- gameManager`
Expected: FAIL — `question:start` n'émet pas `imageUrl`.

- [ ] **Step 3: Émettre imageUrl dans `question:start`**

Dans `server/src/gameManager.ts`, dans `startQuestion`, au `this.send(game.code, 'question:start', {...})` (~ligne 1051), ajouter le champ conditionnel :

```ts
    this.send(game.code, 'question:start', {
      index: idx,
      total: game.questions.length,
      text: q.text,
      durationMs: this.questionMs,
      ...(q.imageUrl && { imageUrl: q.imageUrl }),
      ...(game.mode === 'survival' && { playerLives: this.playerLivesView(game) }),
    })
```

- [ ] **Step 4: Activer la génération visuelle en mode normal**

Dans la signature du type de dépendance `generate` (~ligne 327), ajouter `visual` :

```ts
  generate: (theme: string | null, n: number, exclude: ExcludeHistory, fast?: boolean, visual?: boolean) => Promise<GeneratedQuestion[]>
```

Au seul point d'appel de génération du **mode normal** (~ligne 830), passer `fast=false, visual=true` :

```ts
      .generate(game.randomTheme ? null : game.theme, n, exclude, false, true)
```

(Ne modifier NI l'appel runs ligne ~931, NI l'appel survie/board/clock ligne ~949 : ils restent sans `visual`.)

- [ ] **Step 5: Lancer les tests gameManager**

Run (dans `server/`): `npm test -- gameManager`
Expected: PASS (nouveau test + aucun test existant cassé).

- [ ] **Step 6: Vérifier l'ensemble serveur**

Run (dans `server/`): `npm run typecheck && npm test`
Expected: typecheck OK, toute la suite verte.

- [ ] **Step 7: Commit**

```bash
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat(server): diffuse imageUrl et active les questions-image en mode normal"
```

---

### Task 5: Client — rendu de l'image dans QuestionScreen

**Files:**
- Modify: `web/src/pages/Game.tsx` (état `question` + handler `question:start`), `web/src/screens/QuestionScreen.tsx` (prop + rendu)
- Verification: `npm run build` (dans `web/`, = `tsc --noEmit + vite build`) + contrôle visuel manuel (pas de harnais de test web dans le projet)

**Interfaces:**
- Consumes: événement `question:start` avec `imageUrl?: string` (Task 4).

- [ ] **Step 1: Ajouter imageUrl à l'état question et au handler**

Dans `web/src/pages/Game.tsx`, ajouter `imageUrl?: string` au type de l'état `question` (déclaration `useState<{ ... }>` ~ligne 33) :

```ts
  const [question, setQuestion] = useState<{
    index: number
    total: number
    text: string
    endsAt: number
    totalMs: number
    imageUrl?: string
  } | null>(null)
```

Dans le handler `onQuestionStart` (~ligne 139), reporter `imageUrl` et **précharger** l'image :

```ts
      if (q.imageUrl) { const img = new Image(); img.src = q.imageUrl }
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + q.durationMs, totalMs: q.durationMs, imageUrl: q.imageUrl })
```

(Adapter le type du paramètre `q` du handler pour inclure `imageUrl?: string`.)

- [ ] **Step 2: Passer imageUrl au composant QuestionScreen**

Toujours dans `Game.tsx`, à l'endroit où `<QuestionScreen ... />` est rendu avec le prop `question`, transmettre `imageUrl`. Si le prop `question` est construit inline, y inclure `imageUrl: question.imageUrl`. Repérer l'usage :

Run: `grep -n "QuestionScreen" web/src/pages/Game.tsx`

Puis inclure `imageUrl` dans l'objet `question` passé (le prop attend désormais le champ — voir Step 3).

- [ ] **Step 3: Ajouter le prop et le rendu dans QuestionScreen**

Dans `web/src/screens/QuestionScreen.tsx`, étendre le type du prop `question` :

```ts
  question: { index: number; total: number; text: string; imageUrl?: string }
```

Dans le JSX, juste au-dessus de l'énoncé (le texte de la question), afficher l'image quand elle est présente :

```tsx
      {question.imageUrl && (
        <figure className="mb-4 flex flex-col items-center">
          <img
            src={question.imageUrl}
            alt="Indice visuel de la question"
            className="max-h-56 w-auto max-w-full rounded-xl object-contain shadow-lg"
            loading="eager"
          />
          <figcaption className="mt-1 text-xs text-white/40">Image : Wikimedia Commons</figcaption>
        </figure>
      )}
```

(Adapter `max-h-56` / classes au style local de l'écran si besoin ; conserver `object-contain` et `max-w-full`.)

- [ ] **Step 4: Vérifier le build web**

Run (dans `web/`): `npm run build`
Expected: `tsc --noEmit` sans erreur puis build Vite réussi.

- [ ] **Step 5: Contrôle visuel manuel**

Lancer l'app (`npm run dev` à la racine), créer une partie **mode normal** sur un thème visuel (ex. « monuments célèbres », « animaux »), lancer, et vérifier qu'au moins une question affiche une image au-dessus de l'énoncé, sans texte-spoiler, avec le crédit « Image : Wikimedia Commons ». Vérifier qu'une partie plateau/chrono n'affiche jamais d'image.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/Game.tsx web/src/screens/QuestionScreen.tsx
git commit -m "feat(web): affiche l'image-indice des questions en mode normal"
```

---

## Notes de vérification finale

- Serveur : `cd server && npm run typecheck && npm test`.
- Web : `cd web && npm run build`.
- Le mode normal est le seul à passer `visual=true` (Task 4, Step 4) ; défi quotidien (`daily.ts`), runs/plateau/chrono/survie restent inchangés → aucune image hors mode normal.
- L'image manquante ⇒ question écartée à la génération (Task 2) ; aucune question-image insoluble ne peut être diffusée.
