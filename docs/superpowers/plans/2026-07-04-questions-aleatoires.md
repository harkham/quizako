# Mode questions aléatoires — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permettre de créer une partie sans thème : champ vide = quiz « culture générale variée », questions générées par Claude en mélangeant les domaines.

**Architecture:** Le front envoie le thème tel quel (éventuellement vide). Le serveur détecte le thème vide dans `createGame`, stocke le libellé constant « Culture générale » (aucun changement de schéma DB) et pose un flag interne `randomTheme` sur la partie en mémoire. La génération reçoit `null` comme thème et `buildPrompt` bascule sur une consigne « culture générale variée » ; le reste du prompt (calibrage few-shot, format JSON) est inchangé.

**Tech Stack:** Node/TypeScript (Fastify + socket.io + better-sqlite3), tests Vitest côté serveur, React/Vite côté web (pas de tests front — vérification par `npm run build`).

**Spec:** `docs/superpowers/specs/2026-07-04-questions-aleatoires-design.md`

## Global Constraints

- Libellé affiché/stocké pour le mode aléatoire : exactement `Culture générale`.
- Placeholder du champ thème : exactement `Thème (vide = questions aléatoires)`.
- Texte descriptif de la carte création : exactement `Choisis un thème — ou laisse vide pour un quiz surprise.`
- Aucun changement de schéma DB, aucun changement du payload `game:create`.
- Tous les tests serveur se lancent depuis `server/` avec `npm test` (Vitest).

---

### Task 1: `generation.ts` — prompt culture générale quand le thème est `null`

**Files:**
- Modify: `server/src/generation.ts:18-34` (buildPrompt) et `server/src/generation.ts:91` (generateQuestions)
- Test: `server/test/generation.test.ts`

**Interfaces:**
- Consumes: rien (tâche de base).
- Produces: `buildPrompt(theme: string | null, n: number): string` et `generateQuestions(theme: string | null, n: number): Promise<GeneratedQuestion[]>`. Un `theme === null` signifie « culture générale variée ». La Task 2 appelle `generateQuestions` via `ManagerOptions.generate` avec `null` en mode aléatoire.

- [ ] **Step 1: Écrire les tests qui échouent**

Ajouter dans le `describe('buildPrompt', ...)` de `server/test/generation.test.ts`, après le test « contient le calibrage… » :

```ts
  it('mode aléatoire (theme null) : consigne culture générale variée sans thème imposé', () => {
    const p = buildPrompt(null, 8)
    expect(p).toContain('culture générale variée')
    expect(p).toContain('mélange les domaines')
    expect(p).not.toContain('thème suivant')
    expect(p).not.toContain('thème demandé')
    expect(p).toContain('8')
    expect(p).toContain('quartier d’affaires de Shinjuku') // calibrage few-shot conservé
  })
```

- [ ] **Step 2: Vérifier que le test échoue**

Run : `cd /home/harkham/projets/quiz/server && npm test -- test/generation.test.ts`
Expected: FAIL — erreur TypeScript sur `buildPrompt(null, 8)` (le paramètre n'accepte pas `null`) ou assertion `culture générale variée` non trouvée.

- [ ] **Step 3: Implémenter**

Dans `server/src/generation.ts`, remplacer la fonction `buildPrompt` (lignes 18-34) par :

```ts
export function buildPrompt(theme: string | null, n: number): string {
  const intro =
    theme === null
      ? `Tu génères des questions de quiz de culture générale variée en français, sans thème imposé : mélange les domaines (histoire, géographie, sciences, sport, cinéma, musique, littérature, gastronomie…) et évite d'enchaîner deux questions du même domaine.`
      : `Tu génères des questions de quiz en français sur le thème suivant : « ${theme} ».`
  const examplesLabel =
    theme === null
      ? `EXEMPLES DU NIVEAU ET DU STYLE ATTENDUS (à imiter) :`
      : `EXEMPLES DU NIVEAU ET DU STYLE ATTENDUS (à imiter, mais tes questions doivent porter uniquement sur le thème demandé) :`
  return `${intro}
Génère exactement ${n} questions. Pas de QCM : les joueurs répondent en champ libre.

NIVEAU DE DIFFICULTÉ ET STYLE (règles impératives) :
- Culture générale grand public à la française : ni trivial, ni pointu. Une fois la réponse révélée, tout le monde doit se dire « ah oui, je le savais ! ».
- Chaque question est autoportante et enrichie d'un indice intégré (date, chiffre, précision, exemple, périphrase) qui permet de retrouver la réponse en réfléchissant.
- La réponse est courte (1 à 4 mots), factuelle, non ambiguë, connue du grand public.
- Interdit : questions à tiroirs, calculs, réponses obscures ou discutables, références à l'actualité récente ou datée (« hier soir », « cette année »...).

${examplesLabel}
${CALIBRATION_EXAMPLES}

Le champ "accepted" liste les variantes courantes de la réponse (nom de famille seul, abréviation, orthographe alternative, avec/sans article) ; tableau vide si aucune.
Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte autour, au format exact :
{"questions":[{"text":"énoncé","answer":"réponse canonique","accepted":["variante"]}]}`
}
```

Puis élargir la signature de `generateQuestions` (ligne 91) :

```ts
export function generateQuestions(theme: string | null, n: number): Promise<GeneratedQuestion[]> {
```

(Le corps de la fonction est inchangé.)

- [ ] **Step 4: Vérifier que les tests passent**

Run : `cd /home/harkham/projets/quiz/server && npm test -- test/generation.test.ts`
Expected: PASS — tous les tests de `generation.test.ts`, y compris les tests existants du mode thème.

- [ ] **Step 5: Commit**

```bash
cd /home/harkham/projets/quiz
git add server/src/generation.ts server/test/generation.test.ts
git commit -m "feat: prompt culture générale variée quand aucun thème n'est fourni"
```

---

### Task 2: `gameManager.ts` — thème vide accepté, libellé « Culture générale », génération en mode aléatoire

**Files:**
- Modify: `server/src/gameManager.ts:32-46` (type LiveGame), `server/src/gameManager.ts:50-54` (ManagerOptions), `server/src/gameManager.ts:104-130` (createGame), `server/src/gameManager.ts:132-138` (runGeneration)
- Test: `server/test/gameManager.test.ts`

**Interfaces:**
- Consumes: `generateQuestions(theme: string | null, n)` de Task 1 (via l'injection `ManagerOptions.generate` — le branchement réel est fait dans `server/src/index.ts` ou équivalent, qui passe déjà `generateQuestions` et reste compatible sans modification).
- Produces: `createGame(user, theme: string, numQuestions)` accepte un thème vide/blanc ; dans ce cas la partie a `theme === 'Culture générale'` et la génération est appelée avec `null`. `ManagerOptions.generate` devient `(theme: string | null, n: number) => Promise<GeneratedQuestion[]>`.

- [ ] **Step 1: Écrire le test qui échoue**

Ajouter dans le `describe('création et génération', ...)` de `server/test/gameManager.test.ts`, après le test « passe en failed… » :

```ts
  it('un thème vide crée une partie « Culture générale » et génère sans thème', async () => {
    const themes: (string | null)[] = []
    const m = new GameManager(db, {
      generate: async (theme) => {
        themes.push(theme)
        return QUESTIONS
      },
      now: () => clock.t,
    })
    const { code } = m.createGame(alice, '   ', 2)
    await tick()
    const state = m.getState(code, alice.id)
    expect(state.theme).toBe('Culture générale')
    expect(state.status).toBe('lobby')
    expect(themes).toEqual([null])
  })
```

- [ ] **Step 2: Vérifier que le test échoue**

Run : `cd /home/harkham/projets/quiz/server && npm test -- test/gameManager.test.ts`
Expected: FAIL — `createGame(alice, '   ', 2)` lève `Le thème est obligatoire.`

- [ ] **Step 3: Implémenter**

Dans `server/src/gameManager.ts` :

1. Type `LiveGame` (lignes 32-46) — ajouter le flag après `theme` :

```ts
type LiveGame = {
  id: number
  code: string
  theme: string
  randomTheme: boolean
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
```

2. `ManagerOptions` (ligne 51) :

```ts
export type ManagerOptions = {
  generate: (theme: string | null, n: number) => Promise<GeneratedQuestion[]>
  questionMs?: number
  now?: () => number
}
```

3. `createGame` (lignes 104-130) — remplacer la validation et la construction :

```ts
  createGame(user: { id: number; pseudo: string }, theme: string, numQuestions: number): { code: string } {
    const t = theme.trim()
    const randomTheme = !t
    const displayTheme = randomTheme ? 'Culture générale' : t
    const n = Math.floor(numQuestions)
    if (!Number.isFinite(n) || n < 1 || n > 30) throw new Error('Nombre de questions entre 1 et 30.')
    const code = this.newCode()
    const res = this.db
      .prepare("INSERT INTO games (code, theme, host_user_id, status, num_questions) VALUES (?, ?, ?, 'generating', ?)")
      .run(code, displayTheme, user.id, n)
    const game: LiveGame = {
      id: Number(res.lastInsertRowid),
      code,
      theme: displayTheme,
      randomTheme,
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
```

4. `runGeneration` (ligne 138) — remplacer l'appel :

```ts
      .generate(game.randomTheme ? null : game.theme, game.numQuestions)
```

- [ ] **Step 4: Vérifier que les tests passent**

Run : `cd /home/harkham/projets/quiz/server && npm test`
Expected: PASS — toute la suite serveur (les mocks `generate: async () => QUESTIONS` existants restent compatibles avec la nouvelle signature).

- [ ] **Step 5: Typecheck serveur**

Run : `cd /home/harkham/projets/quiz/server && npm run typecheck`
Expected: aucune erreur (vérifie notamment que le call-site réel de `generateQuestions` dans le serveur compile avec la signature élargie).

- [ ] **Step 6: Commit**

```bash
cd /home/harkham/projets/quiz
git add server/src/gameManager.ts server/test/gameManager.test.ts
git commit -m "feat: thème vide = partie culture générale à questions aléatoires"
```

---

### Task 3: `Home.tsx` — champ thème optionnel côté UI

**Files:**
- Modify: `web/src/pages/Home.tsx:52-74`

**Interfaces:**
- Consumes: le serveur (Task 2) accepte désormais `game:create` avec un `theme` vide.
- Produces: rien (feuille de l'arbre).

- [ ] **Step 1: Modifier l'UI**

Dans `web/src/pages/Home.tsx` :

1. Le texte descriptif (lignes 52-54) devient :

```tsx
            <p className="text-sm text-slate-400">
              Choisis un thème — ou laisse vide pour un quiz surprise.
            </p>
```

2. Le placeholder du champ thème (ligne 56) devient :

```tsx
              placeholder="Thème (vide = questions aléatoires)"
```

3. Le bouton de création (ligne 72) n'est plus désactivé quand le thème est vide :

```tsx
            <NeonButton type="submit" size="lg" disabled={creating}>
```

- [ ] **Step 2: Vérifier le build web**

Run : `cd /home/harkham/projets/quiz/web && npm run build`
Expected: `tsc --noEmit` sans erreur puis build Vite OK.

- [ ] **Step 3: Vérification manuelle de bout en bout**

Lancer le serveur de dev (`cd /home/harkham/projets/quiz/server && npm run dev` et `cd /home/harkham/projets/quiz/web && npm run dev`), créer une partie en laissant le thème vide, et vérifier :
- l'écran de génération affiche « Culture générale » ;
- le lobby affiche « Culture générale » ;
- les questions générées couvrent des domaines variés.

(Si la CLI `claude` n'est pas disponible dans l'environnement de dev, se limiter à vérifier que la partie se crée et passe en écran de génération avec le bon libellé.)

- [ ] **Step 4: Commit**

```bash
cd /home/harkham/projets/quiz
git add web/src/pages/Home.tsx
git commit -m "feat: création de partie sans thème depuis l'accueil (quiz surprise)"
```
