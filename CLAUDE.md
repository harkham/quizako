# Quiz — notes projet

Monorepo : `server/` (Fastify + better-sqlite3, génération de questions via la CLI `claude`) et `web/` (React + Vite, port 5174). Modes de jeu : normal, survie, plateau (`mode: 'board'`), défi quotidien, révision.

## Anti-répétition : contrat GLOBAL, tous modes confondus

Le système anti-répétition des questions englobe **tous** les modes (normal, survie, plateau — pools de thème et runs inclus —, défi quotidien). Une question/réponse sortie dans un mode ne doit pas ressortir dans un autre : une réponse vue en mode standard ne doit pas réapparaître en mode plateau, et inversement.

- **Faits (`factKey`)** : exclus globalement sur une fenêtre bornée (`FACT_EXCLUDE_WINDOW`), toutes tables confondues (`questions` + `daily_questions`).
- **Réponses** : exclues sur une fenêtre globale par domaine (`ANSWER_SCAN_WINDOW` / `ANSWERS_PER_DOMAIN`) couvrant tous les modes, plus une fenêtre par thème (`ANSWER_THEME_WINDOW`) quand un thème est imposé, plus les défis quotidiens récents (`DAILY_ANSWER_WINDOW`). La réponse canonique ET ses variantes `accepted` comptent (« Corse » = doublon de « La Corse »).
- Point d'entrée : `GameManager.recentExclusions()` (`server/src/gameManager.ts`) — toute nouvelle source de génération (nouveau mode, nouveau pool) DOIT passer par lui ou reproduire le même décloisonnement. Le défi quotidien a son équivalent `recentExclude()` dans `server/src/daily.ts`, qui inclut aussi les questions de toutes les parties.
- Les fenêtres sont bornées, jamais « à vie » : sinon le stock de réponses grand public s'épuise et la génération échoue (voir le fallback de `generateRound` dans `server/src/generation.ts`).
- L'endpoint admin `/api/admin/duplicates` matérialise ce contrat (doublons de factKey et de réponse, globaux) : le garder aligné si le contrat évolue.

## Aperçu du plateau

Page de dev : http://localhost:5174/__board-preview (`web/src/pages/__BoardPreview.tsx`).
