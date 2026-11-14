# Quiz — notes projet

§)Monorepo : `server/` (Fastify + better-sqlite3, génération de questions via la CLI `claude`) et `web/` (React + Vite, port 5174). Modes de jeu : normal, survie, plateau (`mode: 'board'`), chrono (`mode: 'clock'`), défi quotidien, révision.

## Configuration

Toutes les constantes de comportement (durées, seuils, presets, scoring, fenêtres anti-répétition…) sont centralisées dans `server/src/config.ts` et `web/src/config.ts` — toute nouvelle constante réglable va là, pas dans le module qui l'utilise. Les modules historiques (`board.ts`, `scoring.ts`, `jokers.ts`, `gameManager.ts`, `sockets.ts`, `settings.ts`, `web/src/screens/types.ts`) ré-exportent leurs anciennes constantes depuis la config, donc les imports existants restent valides. Restent hors config : mécanismes non réglables (regex, SQL, prompts de génération) et le purement décoratif côté web (classes CSS, couleurs, layout).

## Mode chrono (`mode: 'clock'`)

Pendule d'échecs à élimination : chaque joueur démarre avec la même banque de temps (preset fermé `CLOCK_PRESETS` dans `server/src/config.ts`, colonne `games.initial_ms`). Le chrono du joueur actif s'épuise pendant qu'il répond ; bonne réponse = temps figé et main au suivant, mauvaise réponse/passe/forfait = nouvelle question au même joueur (la question brûlée ne ressert jamais), banque à zéro = éliminé, dernier survivant gagne. Réutilise les mécanismes existants : file commune par lots de 5 (`ensureNextBatch` → `recentExclusions`, contrat anti-répétition respecté, flag `fast` car pas de vote de repêchage — seul `isMatch` tranche), élimination/classement du mode survie (`eliminated`/`survivalRanking`), pause de génération façon runs (`pauseClock`/`waitForClockBatch`). Questions et verdicts broadcastés (un seul joueur répond, tout le monde regarde) — ne pas passer aux envois ciblés sans repenser l'écran spectateur. Pas de jokers ni d'awards IA dans ce mode.

## Génération : modèle et latence

La CLI `claude` est appelée avec `--model` explicite (`QUIZ_CLAUDE_MODEL`, défaut `claude-sonnet-5`) : sans ce flag elle prendrait le modèle par défaut de la config utilisateur (ex. Fable, ~2× plus lent pour cette tâche ; Haiku s'est révélé erratique via la CLI — ne pas y revenir sans re-benchmarker). Le lancement d'une partie plateau déclenche jusqu'à 6 générations en parallèle (1 pool par thème choisi par l'hôte — 5 max — + 1 lot de runs) : `MAX_CONCURRENT_CLAUDE` doit rester ≥ 6, et les pools sont préchauffés dès la création du lobby (`createGame` → `fillBoardPools`) pour que l'attente au lancement soit absorbée par la phase lobby. Moins de thèmes choisis = pools initiaux plus gros (`fillBoardPools` vise ~`questionTileCount / nbThèmes` questions par pool, borné à 8). La taille du plateau est un preset fermé choisi par l'hôte (`BOARD_PRESETS` dans `server/src/config.ts` : short 24 / normal 36 / long 48 cases, plafond de banque 90/120/150 s) — le rythme de consommation des pools ne dépend pas de la taille, seul le total consommé augmente.

## Anti-répétition : contrat GLOBAL, tous modes confondus

Le système anti-répétition des questions englobe **tous** les modes (normal, survie, plateau — pools de thème et runs inclus —, défi quotidien). Une question/réponse sortie dans un mode ne doit pas ressortir dans un autre : une réponse vue en mode standard ne doit pas réapparaître en mode plateau, et inversement.

- **Faits (`factKey`)** : exclus globalement sur une fenêtre bornée (`FACT_EXCLUDE_WINDOW`), toutes tables confondues (`questions` + `daily_questions`).
- **Réponses** : exclues sur une fenêtre globale par domaine (`ANSWER_SCAN_WINDOW` / `ANSWERS_PER_DOMAIN`) couvrant tous les modes, plus une fenêtre par thème (`ANSWER_THEME_WINDOW`) quand un thème est imposé, plus les défis quotidiens récents (`DAILY_ANSWER_WINDOW`). La réponse canonique ET ses variantes `accepted` comptent (« Corse » = doublon de « La Corse »).
- Point d'entrée : `GameManager.recentExclusions()` (`server/src/gameManager.ts`) — toute nouvelle source de génération (nouveau mode, nouveau pool) DOIT passer par lui ou reproduire le même décloisonnement. Le défi quotidien a son équivalent `recentExclude()` dans `server/src/daily.ts`, qui inclut aussi les questions de toutes les parties.
- Les fenêtres sont bornées, jamais « à vie » : sinon le stock de réponses grand public s'épuise et la génération échoue (voir le fallback de `generateRound` dans `server/src/generation.ts`).
- L'endpoint admin `/api/admin/duplicates` matérialise ce contrat (doublons de factKey et de réponse, globaux) : le garder aligné si le contrat évolue.

## Déploiement sous /quiz

L'appli est servie sous `fabienjegu.fr/quiz` (Caddy retire le préfixe avant de proxyfier : le serveur Fastify reste à la racine, seul le web porte le préfixe via `base` dans `web/vite.config.ts`, répercuté sur le basename du routeur et le lien d'invitation par `import.meta.env.BASE_URL`). `/api` et `/socket.io` restent à la racine du domaine (appelés en absolu par le web, routés par Caddy). Le manifest PWA (`web/public/manifest.webmanifest`) code le préfixe en dur — à garder aligné si le chemin change.

## Aperçu du plateau

Page de dev : http://localhost:5174/quiz/__board-preview (`web/src/pages/__BoardPreview.tsx`).
