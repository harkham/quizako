# Refonte de la home page — Design

**Date :** 2026-07-05
**Statut :** validé par l'utilisateur

## Objectif

Rendre l'écran d'accueil plus impressionnant et moderne : aujourd'hui la home se réduit à deux cards tassées en haut d'un conteneur de 768 px, sans hero ni animation d'entrée. La refonte ajoute un hero animé spectaculaire et centre le contenu sur la hauteur de l'écran, sans changer le comportement fonctionnel (création / rejointe de partie via socket).

## Décisions de cadrage (validées)

- **Structure :** hero + actions — grand logo néon animé avec tagline, puis les deux cards Créer / Rejoindre en dessous, le tout centré verticalement sur la hauteur visible.
- **Niveau d'animation :** spectaculaire — cascade d'entrée, dégradé animé, halo pulsant, particules flottantes, tilt 3D au hover, shimmer sur les boutons. Neutralisé par `prefers-reduced-motion` (bloc global déjà présent dans `styles.css`).
- **Largeur :** le layout global (`Layout` dans `App.tsx`) passe de `max-w-3xl` à `max-w-5xl` ; la nav et toutes les pages en profitent.
- **Approche technique :** approche « A » — `motion` (déjà installé) pour la cascade et le tilt, keyframes CSS Tailwind pour le dégradé animé et les particules DOM (~20). Aucune nouvelle dépendance.
- **Branche :** travail directement sur `main` (demande explicite de l'utilisateur, autres modifs en cours).

## Composants et fichiers touchés

| Fichier | Changement |
|---|---|
| `web/src/App.tsx` | `max-w-3xl` → `max-w-5xl` dans `Layout`. |
| `web/src/pages/Home.tsx` | Nouvelle structure hero + actions, cascade d'entrée `motion`, tilt 3D sur les cards. Formulaires et appels socket (`game:create`, `game:join`) inchangés. |
| `web/src/components/HeroParticles.tsx` | **Nouveau.** ~20 particules DOM néon aux positions/durées pseudo-aléatoires générées une seule fois (pas de `Math.random` à chaque render — `useMemo` ou constante module). |
| `web/src/styles.css` | Nouvelles keyframes : `gradient-shift` (déplacement du dégradé du titre), `float-particle` (dérive des particules), shimmer bouton si nécessaire. |
| `web/src/components/NeonButton.tsx` | Effet shimmer au hover (balayage lumineux CSS). |

`GlassCard`, `CodeInput`, `NeonInput`, `Logo` : inchangés (le hero gère son propre titre géant ; le tilt est géré dans `Home.tsx` via des wrappers `motion.div`, pas de refactor des composants partagés).

## Détail du hero

- Titre « QUIZ » en Orbitron, ~`text-7xl`/`text-8xl` desktop (réduit sur mobile), dégradé violet → cyan → rose en `background-clip: text`, avec animation continue de la position du dégradé (`gradient-shift`).
- Halo lumineux pulsant derrière le titre (div floue absolue réutilisant les couleurs néon).
- Tagline « Défie tes amis en direct » sous le titre, apparition en fondu.
- `HeroParticles` en arrière-plan absolu du hero, `aria-hidden`, `pointer-events-none`.

## Détail des animations

- **Cascade d'entrée (`motion`) :** logo (fade + scale), tagline, puis card Créer et card Rejoindre avec délais échelonnés (~0,1–0,15 s d'écart), montée + fondu.
- **Tilt 3D au hover :** rotation X/Y légère (~6°) suivant la position du curseur sur la card, retour élastique à la sortie, glow renforcé. Implémenté dans `Home.tsx` avec `motion` (`useMotionValue`/`useTransform` ou équivalent simple).
- **Shimmer :** pseudo-élément en dégradé translucide balayant le `NeonButton` au hover.
- **Accessibilité :** le bloc `prefers-reduced-motion` global neutralise toutes les animations CSS et les transitions ; les animations `motion` doivent aussi respecter la préférence (durées quasi nulles ou `useReducedMotion`).

## Hors périmètre

- Aucun changement serveur, socket, routes ou autres pages.
- Pas de nouvelle dépendance.
- Pas de refonte des composants partagés au-delà du shimmer de `NeonButton`.

## Vérification

1. `npm run build` dans `web/` (tsc `--noEmit` + vite build).
2. Vérification visuelle navigateur : desktop large (hero centré, cascade, tilt, particules), largeur mobile (empilement propre, tailles réduites), et mode reduced-motion.
