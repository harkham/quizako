# Refonte UI « Arcade néon » — Plan d'implémentation

**Spec :** `docs/superpowers/specs/2026-07-04-refonte-ui-neon-design.md` (source de vérité :
stack, composants, écrans, DA, contraintes). Périmètre `web/` uniquement ; logique de jeu,
sockets et API strictement inchangés. Exécution inline (travail visuel fortement couplé),
un commit par tâche, gate `npm run build` à chaque tâche.

### Task 1 : Fondations
Deps (tailwindcss@^4, @tailwindcss/vite, motion@^12, canvas-confetti + types, Fontsource
Space Grotesk Variable + Orbitron), plugin Vite, `styles.css` réécrit (imports, `@theme`
tokens néon + fonts, keyframes orbes/pulse, base body), `Background.tsx`, navbar glass
dans `App.tsx`. Commit : `feat: fondations du thème arcade néon (tailwind, motion, fonts)`.

### Task 2 : Composants de base + écrans auth/accueil
`GlassCard`, `NeonButton`, `NeonInput`, `CodeInput`, `PageTransition` ; refonte
`Login.tsx`, `Register.tsx`, `Home.tsx`. Commit : `feat: composants néon et refonte auth/accueil`.

### Task 3 : Écran de partie
`CircularTimer`, `AnimatedNumber`, `Podium` (confettis) ; découpage de `Game.tsx` en
7 écrans purs sous `web/src/screens/` (logique socket inchangée dans Game.tsx),
transitions AnimatePresence, classement en layout animation. Commit :
`feat: refonte de l'écran de partie (timer, reveal animé, podium confettis)`.

### Task 4 : Profil + classement + finitions
Refonte `Profile.tsx`, `Leaderboard.tsx` (tables glass, apparitions décalées, médailles),
passe finale de cohérence (états vides, erreurs, chargements). Commit :
`feat: refonte profil et classement général`.

### Vérification finale
`npm run build` 0 erreur ; suite serveur inchangée verte ; parcours visuel complet au
navigateur (auth → partie complète → podium → profil/classement).
