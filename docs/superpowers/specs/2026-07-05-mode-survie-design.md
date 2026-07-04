# Mode Survie — Design

**Statut :** validé par l'utilisateur, en attente d'auto-revue avant plan.

## Contexte

L'application propose aujourd'hui un seul mode de jeu (« Normal ») : un lot fixe de N questions (1-30) est généré en amont, chaque question dure un temps fixe partagé (`questionMs`, 25s par défaut), et la partie se termine quand toutes les questions sont épuisées.

Ce design ajoute un second mode, **« Survie »**, sélectionné par l'hôte à la création de la partie, coexistant avec le mode Normal sans le modifier.

## Principe

Chaque joueur a un chrono individuel initial (durée choisie par l'hôte). Ce chrono s'épuise en continu tant que le joueur n'a pas répondu à la question en cours — juste ou faux n'a pas d'importance, seul le fait de répondre fige son chrono jusqu'à la question suivante. Le nombre de questions n'est pas défini à l'avance : la partie continue tant qu'il reste plus d'un joueur dont le chrono n'est pas épuisé. Un joueur dont le chrono atteint zéro devient spectateur pour le reste de la partie. La partie se termine dès qu'il ne reste plus qu'un seul joueur non éliminé (ou zéro, en cas d'élimination simultanée des deux derniers).

## Décisions de conception

| Sujet | Décision |
|---|---|
| Durée d'une question | Pas de limite fixe — une question reste ouverte tant qu'un joueur vivant n'a pas répondu. |
| Chrono initial | Choisi par l'hôte à la création de la partie. |
| Élimination | Le joueur devient spectateur (reste connecté, voit la partie continuer) mais ne peut plus répondre. |
| Classement des éliminés | Score de points classique (vitesse/justesse) en départage, en plus de l'ordre d'élimination. |
| Affichage du score | En direct pendant la partie (comme le mode Normal), en plus du chrono de survie. |
| Génération des questions | Par lots (~5) à la volée, avec un lot d'avance généré en arrière-plan ; écran d'attente si le lot suivant n'est pas prêt. |
| Minimum de joueurs | 2 joueurs requis pour démarrer une partie Survie (contrairement au mode Normal, démarrable seul). |
| Visibilité des chronos | Le chrono restant de tous les joueurs est visible par tous. |

## Architecture

Le mode Survie est branché dans le `GameManager` existant (`server/src/gameManager.ts`), pas dans une classe séparée : la tuyauterie partagée (lobby, join, reconnexion, déclenchement de la génération, socket rooms) reste commune aux deux modes. `LiveGame` et `GameState` gagnent un champ `mode: 'normal' | 'survival'`, et les méthodes de cycle de vie de la question (`startQuestion`, `submitAnswer`, `endQuestion`/fin de partie) divergent selon ce champ.

### Chronos par joueur

Pas de `setInterval` par joueur. Chaque joueur vivant a un `remainingMs` figé entre les questions. Au démarrage d'une question, le temps restant d'un joueur qui n'a pas encore répondu se calcule à la demande :

```
remaining = player.remainingMs - (now() - questionStartedAt)
```

Quand un joueur répond, son `remainingMs` est figé à cette valeur (ne bouge plus jusqu'à la question suivante).

La détection d'élimination utilise un unique timer par question (comme le timer existant `game.timer`), reprogrammé en cascade : il est armé pour se déclencher à l'instant où le joueur vivant-non-répondu ayant le `remainingMs` le plus faible doit atteindre zéro. À ce déclenchement, ce joueur est éliminé et retiré des vivants ; le timer est reprogrammé pour le prochain candidat le plus faible parmi les vivants restants. Ce cycle continue jusqu'à ce que :
- il ne reste plus qu'un joueur vivant → fin de partie, ou
- tous les vivants restants ont répondu → fin de question normale (comme aujourd'hui).

### Génération à la volée

Au lancement de la partie, un premier lot (~5 questions) est généré avant la première question (écran `generating` existant). Dès l'entrée dans ce lot, la génération du lot suivant est déclenchée en arrière-plan. Si le lot suivant n'est pas prêt à la fin du lot courant, l'état `generating` est réémis le temps qu'il arrive — aucun chrono ne tourne pendant cet état puisqu'aucune question n'est active. Pas de gestion de doublons inter-lots (hors scope, YAGNI).

### Élimination et fin de partie

`LiveGame` gagne un ordre d'élimination (`eliminatedUserIds` avec rang et score au moment de l'élimination). Un joueur éliminé reste dans `game.players` mais :
- `submitAnswer` rejette sa tentative avec un message clair,
- il n'est plus compté dans la condition « tous les vivants ont répondu ».

Classement final : dernier survivant = 1er ; les autres classés par ordre inverse d'élimination (dernier éliminé = 2e, etc.) ; égalité de rang (élimination simultanée) départagée par le score cumulé au moment de l'élimination.

### Score

Réutilise `computePoints(responseMs, totalMs)` tel quel (`server/src/scoring.ts`, inchangé) mais avec `totalMs` = chrono initial de la partie (`initialMs`, fixe pour toute la partie), au lieu du `questionMs` fixe du mode Normal.

### Contrat serveur

`game:create` accepte un nouveau paramètre `mode` :

```ts
game:create { theme: string, mode: 'normal' | 'survival', numQuestions?: number, initialMs?: number }
```

- `mode === 'normal'` : `numQuestions` requis (1-30), `initialMs` ignoré (comportement actuel inchangé).
- `mode === 'survival'` : `initialMs` requis, borné 30 000-600 000 ms (30s-10min), `numQuestions` ignoré.

`GameState` gagne (survival uniquement) :
```ts
mode: 'normal' | 'survival'
survivors?: number[]                         // userIds encore vivants
playerRemainingMs?: Record<number, number>   // temps restant calculé, pour affichage
```

## Hors scope

- Déduplication des questions entre lots générés à la volée.
- Front-end (formulaire de création, affichage des chronos par joueur, écran spectateur, écran d'attente de génération) : **différé** — l'utilisateur modifie actuellement la page d'accueil (`web/src/pages/Home.tsx`) dans une autre session et souhaite valider ces changements avant qu'on touche au front pour ce mode. Le plan d'implémentation qui suit ce design couvre uniquement la logique serveur ; le front fera l'objet d'un plan séparé une fois le feu vert donné.
