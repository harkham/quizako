# Refonte de la home page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformer la home page en écran d'accueil spectaculaire : hero « QUIZ » géant animé + tagline + particules, deux cards d'action avec cascade d'entrée et tilt 3D, layout élargi.

**Architecture:** SPA React (Vite) dans `web/`. Les animations d'orchestration (cascade, tilt) utilisent `motion` (déjà installé) ; les animations d'ambiance (dégradé, halo, particules, shimmer) sont des keyframes CSS Tailwind 4 déclarées dans `styles.css` via `@theme`. Aucun changement serveur/socket.

**Tech Stack:** React 18, TypeScript, Tailwind CSS 4 (`@theme`), motion v12 (`motion/react`).

## Global Constraints

- Aucune nouvelle dépendance.
- Travail directement sur la branche `main` (demande explicite de l'utilisateur).
- Pas de suite de tests dans `web/` : la porte de validation de chaque tâche est `npm run build` (tsc `--noEmit` + vite build) exécuté dans `web/`, puis vérification visuelle finale.
- Les textes UI sont en français.
- Toute animation doit être neutralisée par `prefers-reduced-motion` (bloc global déjà présent dans `styles.css` pour le CSS ; `useReducedMotion` de `motion/react` pour le tilt).
- Comportement fonctionnel inchangé : mêmes formulaires, mêmes événements socket `game:create` / `game:join`, même navigation.

---

### Task 1: Élargir le layout global

**Files:**
- Modify: `web/src/App.tsx:31` (fonction `Layout`)

**Interfaces:**
- Consumes: rien.
- Produces: conteneur `max-w-5xl` dont la Task 3 dépend pour la place du hero.

- [ ] **Step 1: Remplacer la largeur max du conteneur**

Dans `web/src/App.tsx`, fonction `Layout`, remplacer :

```tsx
    <div className="mx-auto max-w-3xl px-4 pb-16">
```

par :

```tsx
    <div className="mx-auto max-w-5xl px-4 pb-16">
```

- [ ] **Step 2: Vérifier le build**

Run: `cd /home/harkham/projets/quiz/web && npm run build`
Expected: succès (tsc sans erreur, vite build OK).

- [ ] **Step 3: Commit**

```bash
git add web/src/App.tsx
git commit -m "feat: élargir le layout global à max-w-5xl"
```

---

### Task 2: Keyframes CSS + composant HeroParticles

**Files:**
- Modify: `web/src/styles.css` (bloc `@theme` + keyframes)
- Create: `web/src/components/HeroParticles.tsx`

**Interfaces:**
- Consumes: couleurs `--color-neon-*` existantes de `styles.css`.
- Produces: classes `animate-gradient-shift`, `animate-halo-pulse`, `animate-float-particle` et composant `HeroParticles` (aucune prop), consommés par la Task 3.

- [ ] **Step 1: Ajouter les variables d'animation dans le bloc `@theme` de `web/src/styles.css`**

Après la ligne `--animate-timer-pulse: timer-pulse 0.8s ease-in-out infinite;`, ajouter :

```css
  --animate-gradient-shift: gradient-shift 6s ease-in-out infinite alternate;
  --animate-halo-pulse: halo-pulse 4s ease-in-out infinite;
  --animate-float-particle: float-particle 12s ease-in-out infinite;
```

- [ ] **Step 2: Ajouter les keyframes après le bloc `@keyframes timer-pulse`**

```css
@keyframes gradient-shift {
  from {
    background-position: 0% 50%;
  }
  to {
    background-position: 100% 50%;
  }
}

@keyframes halo-pulse {
  0%,
  100% {
    opacity: 0.35;
    transform: translate(-50%, -50%) scale(1);
  }
  50% {
    opacity: 0.7;
    transform: translate(-50%, -50%) scale(1.15);
  }
}

@keyframes float-particle {
  0%,
  100% {
    transform: translate3d(0, 0, 0);
    opacity: 0.15;
  }
  25% {
    opacity: 0.85;
  }
  50% {
    transform: translate3d(14px, -30px, 0);
    opacity: 0.45;
  }
  75% {
    opacity: 0.85;
  }
}
```

Note : `halo-pulse` embarque `translate(-50%, -50%)` car le halo est centré par transform ; l'animation ne doit pas écraser ce centrage.

- [ ] **Step 3: Créer `web/src/components/HeroParticles.tsx`**

Positions/durées pseudo-aléatoires mais **déterministes** (générées une fois au chargement du module, pas de `Math.random` par render) :

```tsx
const COLORS = ['bg-neon-violet', 'bg-neon-cyan', 'bg-neon-pink']

const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  top: `${(i * 53 + 17) % 100}%`,
  size: 2 + ((i * 7) % 4),
  duration: 9 + ((i * 11) % 9),
  delay: -((i * 5) % 12),
  color: COLORS[i % COLORS.length],
}))

export default function HeroParticles() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          className={`absolute rounded-full ${p.color} animate-float-particle opacity-0`}
          style={{
            left: p.left,
            top: p.top,
            width: p.size,
            height: p.size,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            boxShadow: '0 0 8px 1px rgb(255 255 255 / 0.35)',
          }}
        />
      ))}
    </div>
  )
}
```

Notes :
- `opacity-0` de base : en reduced-motion l'animation est neutralisée globalement → les particules restent invisibles, comportement voulu.
- Les `delay` négatifs désynchronisent les particules dès le premier affichage.

- [ ] **Step 4: Vérifier le build**

Run: `cd /home/harkham/projets/quiz/web && npm run build`
Expected: succès.

- [ ] **Step 5: Commit**

```bash
git add web/src/styles.css web/src/components/HeroParticles.tsx
git commit -m "feat: keyframes néon (gradient, halo, particules) et composant HeroParticles"
```

---

### Task 3: Refonte de Home.tsx — hero, cascade d'entrée, tilt 3D

**Files:**
- Modify: `web/src/pages/Home.tsx` (réécriture complète du rendu ; logique formulaire inchangée)

**Interfaces:**
- Consumes: `HeroParticles` (Task 2), classes `animate-gradient-shift` / `animate-halo-pulse` (Task 2), `GlassCard`, `NeonButton`, `NeonInput`, `CodeInput`, `emitAck` existants.
- Produces: rien (page feuille).

- [ ] **Step 1: Réécrire `web/src/pages/Home.tsx`**

Contenu complet du fichier (les fonctions `create`/`join` et les états sont strictement identiques à l'existant ; `PageTransition` est remplacé par la cascade `motion` locale) :

```tsx
import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type Variants,
} from 'motion/react'
import { emitAck } from '../socket'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CodeInput from '../components/CodeInput'
import HeroParticles from '../components/HeroParticles'

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.13 } },
}

const item: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.97 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] },
  },
}

function TiltCard({ glow, children }: { glow: 'violet' | 'cyan'; children: ReactNode }) {
  const reduced = useReducedMotion()
  const px = useMotionValue(0.5)
  const py = useMotionValue(0.5)
  const rotateX = useSpring(useTransform(py, [0, 1], [6, -6]), { stiffness: 200, damping: 20 })
  const rotateY = useSpring(useTransform(px, [0, 1], [-6, 6]), { stiffness: 200, damping: 20 })

  const hoverGlow =
    glow === 'violet'
      ? 'hover:shadow-[0_0_40px_4px_rgb(139_92_246/0.6)]'
      : 'hover:shadow-[0_0_40px_4px_rgb(34_211_238/0.55)]'

  return (
    <motion.div
      variants={item}
      style={reduced ? undefined : { rotateX, rotateY, transformPerspective: 900 }}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        px.set((e.clientX - r.left) / r.width)
        py.set((e.clientY - r.top) / r.height)
      }}
      onMouseLeave={() => {
        px.set(0.5)
        py.set(0.5)
      }}
    >
      <GlassCard glow={glow} className={`flex h-full flex-col transition-shadow duration-300 ${hoverGlow}`}>
        {children}
      </GlassCard>
    </motion.div>
  )
}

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
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="flex min-h-[calc(100dvh-10rem)] flex-col justify-center"
    >
      <section className="relative mb-12 text-center">
        <HeroParticles />
        <div
          aria-hidden
          className="absolute top-1/2 left-1/2 -z-10 h-48 w-[36rem] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-violet/25 blur-[90px] animate-halo-pulse"
        />
        <motion.h1
          variants={item}
          className="animate-gradient-shift bg-gradient-to-r from-neon-violet via-neon-cyan to-neon-pink bg-[length:200%_auto] bg-clip-text font-display text-6xl font-black tracking-[0.2em] text-transparent select-none sm:text-8xl"
        >
          QUIZ
        </motion.h1>
        <motion.p variants={item} className="mt-5 text-lg text-slate-300 sm:text-xl">
          Défie tes amis en direct — crée une partie ou rejoins-en une.
        </motion.p>
      </section>

      {error && <p className="mb-4 text-center text-sm text-rose-400">{error}</p>}

      <div className="grid gap-6 md:grid-cols-2" style={{ perspective: 1200 }}>
        <TiltCard glow="violet">
          <form onSubmit={create} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Créer une partie
            </h2>
            <p className="text-sm text-slate-400">
              Choisis un thème — ou laisse vide pour un quiz surprise.
            </p>
            <NeonInput
              placeholder="Thème (vide = questions aléatoires)"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            />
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
            <div className="flex-1" />
            <NeonButton type="submit" size="lg" disabled={creating}>
              {creating ? 'Création…' : '🚀 Créer la partie'}
            </NeonButton>
          </form>
        </TiltCard>

        <TiltCard glow="cyan">
          <form onSubmit={join} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Rejoindre
            </h2>
            <p className="text-sm text-slate-400">Entre le code affiché chez l’hôte.</p>
            <div className="flex flex-1 items-center justify-center py-2">
              <CodeInput value={joinCode} onChange={setJoinCode} />
            </div>
            <NeonButton type="submit" size="lg" disabled={joinCode.trim().length !== 4}>
              Rejoindre la partie
            </NeonButton>
          </form>
        </TiltCard>
      </div>
    </motion.div>
  )
}
```

Notes :
- Le halo porte les classes `-translate-x-1/2 -translate-y-1/2` (centrage quand l'animation est neutralisée en reduced-motion) ET la keyframe `halo-pulse` réapplique `translate(-50%, -50%)` (pour que l'animation n'écrase pas le centrage quand elle tourne).
- `min-h-[calc(100dvh-10rem)]` ≈ hauteur visible moins nav sticky + marges ; à ajuster si la vérification visuelle montre un déséquilibre.
- La cascade traverse `<section>` (élément non-motion) : la propagation des variants de `motion` fonctionne à travers les éléments intermédiaires sans prop `animate`.

- [ ] **Step 2: Vérifier le build**

Run: `cd /home/harkham/projets/quiz/web && npm run build`
Expected: succès. Point d'attention : le typage `Variants` avec `ease` en tableau — si tsc râle, typer `ease: [0.22, 1, 0.36, 1] as const`.

- [ ] **Step 3: Commit**

```bash
git add web/src/pages/Home.tsx
git commit -m "feat: hero animé, cascade d'entrée et tilt 3D sur la home"
```

---

### Task 4: Shimmer sur NeonButton

**Files:**
- Modify: `web/src/components/NeonButton.tsx:28`

**Interfaces:**
- Consumes: rien.
- Produces: effet visuel global sur tous les `NeonButton` (home + écrans de jeu), aucune API modifiée.

- [ ] **Step 1: Ajouter le balayage lumineux au hover dans les classes de base**

Dans `web/src/components/NeonButton.tsx`, remplacer la ligne des classes de base :

```tsx
      className={`cursor-pointer rounded-xl font-semibold tracking-wide transition-all duration-200 focus-visible:ring-2 focus-visible:outline-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:shadow-none ${
```

par :

```tsx
      className={`relative cursor-pointer overflow-hidden rounded-xl font-semibold tracking-wide transition-all duration-200 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/20 before:to-transparent before:transition-transform before:duration-700 hover:before:translate-x-full focus-visible:ring-2 focus-visible:outline-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:shadow-none ${
```

Note : le pseudo-élément est un voile translucide qui balaie le bouton au hover (reflet type verre). En reduced-motion, la transition est neutralisée par le bloc global.

- [ ] **Step 2: Vérifier le build**

Run: `cd /home/harkham/projets/quiz/web && npm run build`
Expected: succès.

- [ ] **Step 3: Commit**

```bash
git add web/src/components/NeonButton.tsx
git commit -m "feat: effet shimmer au hover sur NeonButton"
```

---

### Task 5: Vérification visuelle finale

**Files:** aucun (vérification), ajustements mineurs éventuels dans les fichiers des Tasks 1-4.

**Interfaces:** aucune.

- [ ] **Step 1: Lancer le serveur de dev**

Run: `cd /home/harkham/projets/quiz/web && npm run dev`
Expected: Vite sert l'app (port affiché dans la sortie).

- [ ] **Step 2: Vérifier dans le navigateur (desktop large)**

- Hero « QUIZ » géant centré, dégradé qui se déplace, halo qui pulse, ~20 particules qui flottent.
- Cascade d'entrée : titre → tagline → card Créer → card Rejoindre.
- Tilt 3D des cards au survol + glow renforcé ; shimmer sur les boutons au hover.
- Contenu centré verticalement, nav élargie.

- [ ] **Step 3: Vérifier en largeur mobile (~375 px)**

- Titre réduit (`text-6xl`), cards empilées, pas de débordement horizontal.

- [ ] **Step 4: Vérifier reduced-motion**

Émuler `prefers-reduced-motion: reduce` (DevTools → Rendering) : pas de particules visibles, pas d'animation de dégradé/halo, page utilisable.

- [ ] **Step 5: Corriger les éventuels ajustements visuels puis committer**

```bash
git add -A web/src
git commit -m "fix: ajustements visuels de la home après vérification navigateur"
```

(Uniquement si des ajustements ont été nécessaires.)
