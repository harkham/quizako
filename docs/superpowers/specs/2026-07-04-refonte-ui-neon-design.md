# Spec — Refonte visuelle « Arcade néon »

Date : 2026-07-04
Statut : validé (design approuvé en session)
Périmètre : `web/` uniquement. Aucun changement backend, aucun changement de logique de jeu,
d'événements socket ou d'appels API.

## Objectif

Remplacer le CSS artisanal par un rendu spectaculaire et soigné, thème « arcade néon
sombre » : dégradés violet/cyan, glow, transitions d'écrans fluides, timer circulaire
animé, classement animé, confettis sur le podium.

## Stack retenue (double analyse, convergence)

| Besoin | Choix | Version |
|---|---|---|
| Système de design | Tailwind CSS v4 (plugin Vite, config CSS-first `@theme`) | `tailwindcss@^4`, `@tailwindcss/vite@^4` |
| Animations | Motion (successeur de Framer Motion), import `motion/react` | `motion@^12` |
| Confettis | canvas-confetti (burst impératif au podium) | `canvas-confetti@^1.9` + `@types/canvas-confetti` |
| Polices | Fontsource self-hosté : Space Grotesk (texte), Orbitron (titres/chiffres/codes) | `@fontsource-variable/space-grotesk`, `@fontsource/orbitron` |
| Composants | 100 % custom (surface minuscule) — pas de shadcn/Mantine/HeroUI | — |
| Timer circulaire | SVG custom animé (stroke-dashoffset), pas de librairie | — |

## Direction artistique

- Fond : quasi-noir bleuté (`#0a0a14`), avec 2-3 orbes de dégradé (violet, cyan, rose)
  flous (`blur` massif), animés en dérive lente ; grain léger optionnel.
- Accents néon : violet `#8b5cf6`, cyan `#22d3ee`, rose `#f472b6` ; or/argent/bronze pour
  les rangs 1-3.
- Surfaces : verre sombre — `bg-white/5`, bordure `white/10`, `backdrop-blur`, ombre
  portée colorée (glow) sur les éléments actifs.
- Typo : Orbitron pour logo, titres d'écran, code de partie, timer, points ; Space
  Grotesk pour le reste.
- Accessibilité : contrastes lisibles, `disableForReducedMotion` pour les confettis,
  animations réduites si `prefers-reduced-motion`.

## Composants (`web/src/components/`)

- `Background.tsx` — orbes dégradés animés en fond fixe (rendu une fois dans App).
- `GlassCard.tsx` — carte verre, prop `glow?: 'violet' | 'cyan' | 'none'`.
- `NeonButton.tsx` — variantes `primary` (dégradé violet→cyan), `success`, `danger`,
  `ghost` ; états hover (glow) et disabled ; prop `size`.
- `NeonInput.tsx` — input sombre, focus ring néon.
- `CodeInput.tsx` — saisie du code en 4 cases Orbitron majuscules (un seul input
  visuellement découpé, colle/complète automatiquement).
- `CircularTimer.tsx` — props `remainingMs`, `totalMs` ; anneau SVG, couleur
  cyan → orange → rouge selon le temps restant, pulsation sous 5 s, chiffre central Orbitron.
- `AnimatedNumber.tsx` — compte de l'ancienne valeur vers la nouvelle (spring Motion).
- `Podium.tsx` — 3 marches qui montent en cascade (2e, 1er, 3e), médailles, glow doré
  sur le vainqueur, joueurs 4+ listés dessous ; déclenche les confettis à l'apparition.
- `PageTransition.tsx` — wrapper `motion.div` fade+slide pour l'entrée de chaque écran.

## Écrans (refonte, logique inchangée)

- **Login/Register** : carte glass centrée, logo « QUIZ » Orbitron avec glow pulsant,
  transitions d'entrée.
- **Home** : deux GlassCard (Créer / Rejoindre), CodeInput pour le code, navbar glass.
- **Game.tsx** : conserve TOUTE la logique socket/état actuelle ; le rendu est découpé en
  écrans purs (`web/src/screens/`) : `GeneratingScreen`, `FailedScreen`, `LobbyScreen`,
  `QuestionScreen`, `ValidatingScreen`, `RevealScreen`, `FinishedScreen`. Transitions
  entre écrans via `AnimatePresence`.
  - Lobby : code géant pulsant, joueurs en chips avec apparition spring, hôte couronné.
  - Question : CircularTimer, question en grand (slide-in), champ réponse géant.
  - Validation : cartes réponse avec Accepter/Refuser glow, sortie animée à la décision.
  - Reveal : réponse dévoilée (scale-in), résultats ✓/✗, points en AnimatedNumber,
    classement réordonné en douceur (layout animation, clés stables par userId).
  - Podium : composant Podium + confettis.
- **Profile/Leaderboard** : tables glass, lignes en apparition décalée, médailles rangs 1-3.

## Contraintes techniques

- `web/src/styles.css` : remplacé par `@import "tailwindcss"`, imports Fontsource,
  tokens `@theme` (couleurs néon, fonts) et les quelques keyframes custom (orbes, pulse).
- Les classes CSS actuelles (`card`, `error`, `muted`…) disparaissent au profit de
  Tailwind + composants ; aucun sélecteur orphelin.
- Timer : source de vérité inchangée (endsAt serveur) ; le composant ne fait que le rendu.
- Build : `npm run build` (tsc + vite) reste le gate ; le bundle reste raisonnable
  (Motion tree-shakable, pas de lib de composants).

## Vérification

1. `cd web && npm run build` — 0 erreur TS.
2. Suite serveur inchangée verte (aucun fichier serveur touché).
3. Vérification visuelle navigateur : auth → création → lobby → question (timer) →
   validation → reveal (classement animé) → podium (confettis) + profil/classement.

## Hors périmètre (YAGNI)

- Sons, avatars, mode clair, i18n, responsive mobile poussé (doit rester utilisable
  sur mobile, sans optimisation dédiée).
