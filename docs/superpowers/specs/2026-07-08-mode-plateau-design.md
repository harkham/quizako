# Mode Plateau (« La Course au Temps ») — Design

**Statut :** spec rédigée par Fable, à implémenter par Sonnet. Décisions marquées *(hypothèse)* = choix faits sans validation utilisateur, à confirmer si besoin.

## Contexte

L'application propose trois modes : Normal, Survie (multijoueur temps réel via socket.io, partagés dans `GameManager`) et Défi quotidien (solo REST). Ce design ajoute un quatrième mode, **« Plateau »**, sélectionné par l'hôte à la création de la partie, coexistant avec les modes existants sans les modifier.

C'est le mode « fun/party game » de l'application : l'accent est mis autant sur le spectacle visuel et l'ambiance que sur le quiz lui-même. **L'exigence UI/UX est maximale** — voir la section « Direction artistique ».

## Principe

La partie se joue en deux phases :

1. **Phase plateau** — Les joueurs avancent à tour de rôle sur un plateau serpentin en lançant un dé. Chaque case rapporte (ou retire) du **temps de quiz**. Quand tous les joueurs ont atteint l'arrivée, la phase se termine.
2. **Phase quiz (les « runs »)** — Chaque joueur, à tour de rôle, enchaîne des questions en flux illimité pendant que son chrono personnel (constitué du temps ramassé sur le plateau) s'écoule en continu. Plus de temps ramassé = plus de questions possibles. Le gagnant est celui qui donne le plus de bonnes réponses.

Le twist : la phase plateau est de la chance et de la mesquinerie (voler du temps aux copains), la phase quiz est du skill pur — mais le skill ne sert à rien sans munitions.

## Déroulé détaillé

### Phase plateau

- Plateau **linéaire de 24 cases** + case Départ + case Arrivée, généré aléatoirement par le serveur au lancement (types de cases tirés selon la distribution ci-dessous, seed par partie). Tous les joueurs parcourent le même plateau.
- Ordre de jeu : ordre des joueurs mélangé aléatoirement au lancement (serveur).
- À son tour, le joueur actif clique « Lancer le dé » → le serveur tire 1d6, le pion avance du résultat, l'effet de la case d'atterrissage s'applique.
- **Timeout anti-AFK** : si le joueur actif n'a pas lancé sous **15 s**, le serveur lance automatiquement pour lui. Un joueur déconnecté est auto-lancé immédiatement (pas d'attente de 15 s).
- Un joueur qui atteint ou dépasse la case Arrivée a terminé son parcours ; ses tours sont sautés ensuite. **Le premier arrivé gagne un bonus de +10 s** (enjeu de course), le deuxième +5 s. *(hypothèse)*
- La phase se termine quand **tous** les joueurs ont atteint l'Arrivée. Durée typique : 5-7 lancers par joueur.
- **Temps de base garanti : 20 s** pour chaque joueur, auquel s'ajoutent les gains du plateau. La banque de temps d'un joueur ne peut jamais descendre sous **10 s** (plancher, les pièges/vols sont écrêtés).

### Types de cases

| Type | Icône/nom fun | Effet | Poids dans la distribution |
|---|---|---|---|
| `bonus_small` | ⚡ « Pichenette » | +5 s | 9/24 |
| `bonus_big` | 🔋 « Grosse pile » | +10 s | 5/24 |
| `jackpot` | 💎 « Jackpot » | +15 s | 2/24 |
| `trap` | 💩 « Splat » | −5 s (plancher 10 s) | 3/24 |
| `steal` | 🦝 « Chapardeur » | Vole 5 s au joueur ayant la plus grosse banque (autre que soi ; égalité → au hasard parmi les ex æquo ; si le voleur est seul en tête → case sans effet, message moqueur) | 2/24 |
| `rocket` | 🚀 « Fusée » | Avance immédiatement de 3 cases supplémentaires et applique la nouvelle case. Une fusée qui atterrit sur une fusée ne rebondit **pas** une seconde fois (chaînage limité à 1) | 2/24 |
| `mystery` | ❓ « Mystère » | Effet tiré au hasard parmi tous les autres types (serveur), révélé avec suspense côté client | 1/24 |

La distribution est mélangée aléatoirement sur les 24 positions à la génération du plateau. Ni la case Départ ni l'Arrivée n'ont d'effet.

### Phase quiz — les runs

- **Ordre de passage : banque de temps croissante** (le joueur le moins bien loti passe en premier, le mieux loti clôture — crescendo dramatique). Égalité → ordre de la phase plateau. *(hypothèse)*
- Avant chaque run : écran d'interlude ~4 s « Au tour de **{pseudo}** — {N} s au compteur ! » puis décompte 3-2-1.
- Pendant un run :
  - Le chrono du joueur **s'écoule en continu** (pas de limite par question). Il démarre à l'affichage de la première question.
  - Les questions s'enchaînent immédiatement : réponse soumise → validation serveur → flash de feedback (~0,8 s, non bloquant : le champ de la question suivante est déjà actif) → question suivante.
  - Champ libre, validation via `isMatch()` existant (`server/src/matching.ts`). **Pas de vote d'ambiguïté** dans ce mode : une réponse non reconnue automatiquement est comptée fausse (le rythme du run est incompatible avec un vote). Les questions générées doivent donc privilégier des réponses courtes et non ambiguës (à préciser dans le prompt de génération).
  - Bouton **« Passer »** : compte comme une réponse fausse, enchaîne immédiatement (le temps continue de couler de toute façon).
  - **Combo** : 3 bonnes réponses d'affilée → **+3 s** ajoutées au chrono en cours (répétable tous les 3 : à 6, 9, …). Petit jackpot visuel + sonore. C'est la seule façon de gagner du temps pendant un run.
  - Le run se termine quand le chrono atteint 0. La question en cours au moment du zéro est annulée (pas comptée fausse).
- **File de questions commune et consommable** : chaque question servie à un joueur est définitivement consommée (les spectateurs la voient en direct, elle ne peut pas resservir au joueur suivant). Génération par lots de 5 à la volée (même mécanique que le mode Survie), avec toujours ≥ 1 lot d'avance ; premier lot généré pendant la phase plateau (temps masqué → pas d'écran d'attente en début de quiz dans le cas nominal). Si la file se vide en plein run, **le chrono du joueur est mis en pause** et un mini-écran « génération » s'affiche (cas dégradé, ne doit presque jamais arriver).
- **Spectateurs** : voient en direct la question du joueur actif, son chrono, le verdict de chaque réponse (texte soumis + juste/faux) et son compteur de bonnes réponses. Ils ne voient pas la frappe en direct (V2). La `ReactionBar` existante est active pour les spectateurs pendant les runs.
- **Anti-triche** : la mécanique forfeit existante (onglet masqué/perte de focus > 1,5 s, `answer:forfeit`) s'applique au joueur actif pendant son run : la question en cours est comptée fausse et la suivante s'affiche ; le chrono ne s'arrête jamais. Pas de risque de fuite de questions : un joueur ne voit en spectateur que des questions déjà consommées.

### Score et fin de partie

- **1 bonne réponse = 100 points** (persistés dans `game_players.score` — garde l'homogénéité avec l'XP qui somme les scores, cf. `totalScoreOf`). Le classement affiché parle en « bonnes réponses », les points ne sont qu'une conversion ×100.
- Classement final : nombre de bonnes réponses décroissant ; égalité départagée par la plus longue série de bonnes réponses ; puis ex æquo. *(hypothèse)*
- Écran de fin : `FinishedScreen` existant réutilisé (podium, confettis). Les awards IA sont **hors scope V1** pour ce mode (le pipeline actuel est spécifique au mode Normal).

## Décisions de conception

| Sujet | Décision |
|---|---|
| Nombre de cases | 24, non configurable en V1 (seule config à la création : le thème, libre comme les autres modes). |
| Autorité | Serveur strictement autoritaire, comme l'existant : dés tirés serveur, effets de cases appliqués serveur, chronos de run = `setTimeout` serveur, le client n'affiche que. |
| Lancer de dé | Le client envoie une intention `board:roll` sans paramètre ; l'animation client « rejoue » le résultat serveur (le tirage n'est jamais côté client). |
| Minimum de joueurs | 2 (comme la Survie). Maximum : illisible au-delà de 8, borner à 8. *(hypothèse)* |
| Déconnexion en phase plateau | Le joueur reste dans la partie, ses lancers sont joués automatiquement par le serveur (aucun blocage de la table). |
| Déconnexion pendant son run | Le chrono continue de couler (le serveur est autoritaire) ; à la reconnexion le joueur reprend sur la question en cours. Un run n'est jamais mis en pause pour cause de déconnexion. |
| Reconnexion / resync | Comme l'existant : réémission de `game:join` sur `connect`, le `game:state` complet (plateau inclus) resynchronise tout. |
| Vote d'ambiguïté | Absent de ce mode (voir ci-dessus). |
| Jokers | Absents de ce mode en V1 (les bonus de temps du plateau jouent ce rôle). |
| Achievements | Aucun nouveau badge en V1 ; les badges existants dont la condition est générique (`win`, `win_streak`) fonctionnent naturellement. |
| Persistance | Questions et réponses persistées dans les tables `questions`/`answers` existantes (idx global séquentiel dans l'ordre de consommation). L'état live (plateau, positions, banques, run en cours) reste en mémoire, comme tout l'état live actuel — un restart serveur perd la partie en cours, limite déjà documentée. |

## Architecture

Branché dans le `GameManager` existant (`server/src/gameManager.ts`), suivant le précédent du mode Survie : la tuyauterie partagée (lobby, codes, join, reconnexion, rooms socket, purge) reste commune. `GameMode` devient `'normal' | 'survival' | 'board'`.

> Alternative envisagée : une classe `BoardGameManager` séparée. Rejetée pour rester dans la convention établie (un seul manager, divergence par `mode`), mais si le branchement devient illisible pendant l'implémentation, extraire la logique plateau dans un module `server/src/board.ts` (fonctions pures : génération du plateau, application d'effet de case, ordre des runs) appelé par le manager — recommandé d'office pour la testabilité.

### Nouveaux statuts de partie

`GameState.status` gagne : `'board'` (phase plateau), `'run_intro'` (interlude avant un run), `'run'` (run en cours). Les statuts `lobby`, `generating`, `finished`, `failed` sont réutilisés tels quels. Machine à états :

```
lobby → generating (1er lot) → board → run_intro → run → run_intro → run → … → finished
```

*(hypothèse : on réutilise l'écran `generating` existant entre le lobby et le plateau pour garantir qu'au moins un lot est prêt avant même de commencer à jouer — dans les faits la génération continue pendant la phase plateau.)*

### État serveur (extension de `LiveGame`)

```ts
board?: {
  tiles: TileType[]                       // 24 types, index 0 = première case après Départ
  positions: Record<number, number>       // userId → index (0 = Départ, 25 = Arrivée)
  timeBankMs: Record<number, number>      // banque de temps par joueur (base 20 000 incluse)
  turnOrder: number[]                     // userIds mélangés
  currentTurnIdx: number
  finishedOrder: number[]                 // userIds arrivés, dans l'ordre
  rollTimer?: NodeJS.Timeout              // timeout anti-AFK 15 s
}
run?: {
  order: number[]                         // userIds triés par timeBank croissante
  currentIdx: number
  activeUserId: number
  endsAt: number                          // Date.now() + banque restante
  timer: NodeJS.Timeout                   // fin de run
  correctCount: Record<number, number>
  bestStreak: Record<number, number>
  currentStreak: number
  questionCursor: number                  // curseur global dans la file de questions
}
```

### Contrat socket

`game:create` accepte `mode: 'board'` (ni `numQuestions` ni `initialMs`, ignorés si présents).

Nouveaux événements client → serveur (avec ack `{ok, ...}` comme l'existant) :

| Event | Payload | Rôle |
|---|---|---|
| `board:roll` | `{}` | Le joueur actif demande son lancer. Rejeté si ce n'est pas son tour. |
| `run:answer` | `{ text: string }` | Réponse (ou `{ skip: true }`) à la question en cours du run. Rejeté si l'émetteur n'est pas le joueur actif. |

Nouveaux événements serveur → clients (room `game:${code}`) :

| Event | Payload (essentiel) | Rôle |
|---|---|---|
| `board:turn` | `{ userId, deadline }` | Début du tour d'un joueur (arme le décompte anti-AFK affiché). |
| `board:rolled` | `{ userId, die, from, to, tile, effect: { type, deltaMs, targetUserId?, bounceTo? }, timeBanks, auto }` | Résultat complet d'un lancer : le client anime dé → déplacement → effet à partir de ce seul événement. `auto: true` si lancé par le serveur (AFK/déco). `bounceTo` présent pour une fusée. |
| `board:finished_player` | `{ userId, rank, bonusMs }` | Un joueur atteint l'Arrivée. |
| `board:phase_end` | `{ timeBanks, runOrder }` | Fin de la phase plateau, récap des banques et annonce de l'ordre des runs. |
| `run:intro` | `{ userId, timeBankMs, position, total }` | Interlude avant le run de `userId`. |
| `run:question` | `{ idx, text }` | Question courante (au joueur actif ET aux spectateurs). |
| `run:verdict` | `{ userId, text, correct, correctAnswer?, correctCount, streak, comboBonusMs? }` | Verdict d'une réponse, diffusé à toute la room (`correctAnswer` seulement si faux). |
| `run:tick_sync` | `{ endsAt }` | Resynchronisation du chrono (émis au start du run, après un combo +3 s, et après une pause génération). Le client recalcule l'affichage depuis `endsAt`, comme le pattern `question:start` existant. |
| `run:paused` / `run:resumed` | `{ endsAt? }` | Cas dégradé file de questions vide. |
| `run:end` | `{ userId, correctCount, bestStreak }` | Fin d'un run, avant l'intro suivante (ou `game:finished`). |

`game:state` (resync complet) inclut une projection publique de `board`/`run` (sans les timers, avec `endsAt`/`deadline` absolus).

### Génération des questions

Réutilise `generation.ts` par lots de 5 (mécanique Survie). Deux ajustements :
- Le prompt du mode plateau exige des questions **rapides** : énoncé court, réponse en 1-2 mots, non ambiguë (rappeler dans le prompt que la validation est automatique sans repêchage humain).
- Déclencheur d'avance : dès qu'un lot entame sa consommation, générer le suivant ; pendant la phase plateau, viser 3 lots d'avance (le plateau dure ~2-3 min, c'est du temps de génération gratuit).

## Direction artistique — « très joli et impressionnant » (exigence centrale)

Palette et fondations existantes (thème néon/nuit, `GlassCard`, `NeonButton`, fonts Orbitron/Space Grotesk, animations `styles.css`) : le mode doit ressembler à un **jeu télévisé rétro-futuriste**, pas à un formulaire. Tous les effets respectent `prefers-reduced-motion` (convention existante, `styles.css:137-145`).

### Le plateau (`BoardScreen`)

- **Serpentin néon** : 24 cases arrondies disposées en serpentin (rangées alternées gauche→droite / droite→gauche), tracé lumineux continu reliant les cases (SVG path avec glow, style circuit imprimé). Chaque type de case a sa couleur : bonus = cyan, jackpot = or pulsant (`neon-pulse`), piège = rose/rouge, vol = violet, fusée = dégradé animé, mystère = « ? » qui scintille.
- **Pions = avatars DiceBear** des joueurs (composant `Avatar` existant), empilés en éventail quand plusieurs partagent une case. Déplacement **case par case** (pas de téléportation) : petit saut avec squash & stretch (spring de `motion`), ~250 ms par case, traînée lumineuse, son de « pop » à chaque pas.
- **Dé 3D en CSS** (cube `transform-style: preserve-3d`, 6 faces) : gros bouton « LANCER » pour le joueur actif, le cube culbute avec un tumble aléatoire ~1,2 s puis s'arrête pile sur la face du résultat serveur. Pour les spectateurs, le même dé roule automatiquement.
- **Effets de case** à l'atterrissage :
  - Bonus : burst de particules cyan, un « +5 s » flottant vole de la case jusqu'à la jauge du joueur (`AnimatedNumber` pour l'incrément).
  - Jackpot : pluie dorée + flash, son de machine à sous.
  - Piège : screen-shake léger, splat, « −5 s » rouge qui tombe.
  - Vol : l'icône ⏱ s'arrache de la jauge de la victime et vole en arc jusqu'au voleur, la victime « tremble ».
  - Fusée : le pion décolle avec flamme et retombe 3 cases plus loin.
  - Mystère : carte qui se retourne avec 1 s de suspense (roulement de tambour) avant de révéler l'effet.
- **Jauges de temps** : bandeau latéral (ou inférieur en mobile) avec, par joueur, avatar + une **fiole d'énergie néon** qui se remplit (hauteur proportionnelle à la banque, nombre de secondes en Orbitron). C'est LA ressource du jeu, elle doit être hyper lisible en permanence.
- **Tour actif** : spotlight sur le pion et la jauge du joueur actif, bandeau « Au tour de {pseudo} » + décompte anti-AFK discret.
- **Mobile** : le plateau tient en largeur (serpentin plus compact), auto-scroll doux pour garder le pion actif visible.

### Les runs (`RunIntroScreen` + `RunScreen`)

- **Interlude** : plein écran dramatique — avatar géant du joueur, « {pseudo} entre dans l'arène », sa fiole de temps qui se vide dans un **chrono central géant** (réutiliser `CircularTimer` en grande taille), décompte 3-2-1 avec sons.
- **Vue joueur actif** : question en gros, champ de saisie (`NeonInput`) toujours focus, chrono circulaire géant qui change de couleur (comportement `CircularTimer` existant), compteur de bonnes réponses, flammes de streak (`StreakBadge` existant en base). Feedback : flash vert + son sur juste, flash rouge + affichage bref de la bonne réponse sur faux — sans jamais bloquer la saisie suivante. Combo +3 s : explosion « COMBO +3s » avec la fiole qui se recharge.
- **Vue spectateur** : même scène en « mode régie » — question visible, chrono, verdicts qui défilent en ticker, `ReactionBar` active, les emojis pleuvent sur l'écran (`ReactionOverlay` existant).
- **Fin de run** : le chrono explose en particules, récap « {N} bonnes réponses ! », transition vers l'interlude suivant.
- **Sons** (via `sound.ts` existant, en ajouter au besoin) : dé, pas de pion, bonus, jackpot, piège, vol, fusée, tick de fin de chrono, juste/faux, combo, klaxon de fin de run.

### Écrans (nouveaux fichiers, pattern `web/src/screens/`)

- `BoardScreen.tsx` — phase plateau (contient dé, plateau, jauges).
- `RunIntroScreen.tsx` — interlude entre runs.
- `RunScreen.tsx` — run actif, variantes joueur/spectateur dans le même écran.
- Composants extraits si utiles : `Dice3D.tsx`, `BoardTrack.tsx`, `TimeBankGauge.tsx` dans `web/src/components/`.
- `Game.tsx` : la state machine existante gagne les cas `board` / `run_intro` / `run` ; `Home.tsx` : le toggle de mode devient un sélecteur à 3 choix (Normal / Survie / Plateau).

## Hors scope (V2)

- Frappe du joueur actif visible en direct par les spectateurs.
- Case « ×2 prochain bonus », duels entre joueurs sur une même case, plateaux à embranchements, mini-événements aléatoires.
- Configuration du plateau par l'hôte (taille, distribution).
- Awards IA de fin de partie pour ce mode.
- Jokers.
- Nouveaux achievements dédiés (ex. « Rat des cases » : voler 3 fois dans une partie).

## Points de vigilance pour l'implémentation

- `gameManager.test.ts` est le gros filet de sécurité : ajouter des tests serveur pour la génération de plateau (distribution, bornes), l'application des effets (plancher 10 s, vol, fusée sans double rebond), l'ordre des runs, le cycle combo, la fin de partie et les égalités. La logique plateau en fonctions pures dans `server/src/board.ts` rend ça trivial.
- Le chrono de run côté client est purement cosmétique (`endsAt` local recalculé), le `setTimeout` serveur fait foi — même pattern que `question:start` existant, ne pas réinventer.
- Bien vérifier que `game:join` en cours de partie resynchronise un client arrivé en plein run (statut, question courante, `endsAt`).
- Score persisté ×100 pour l'homogénéité XP (voir section Score) — ne pas persister le compte brut de bonnes réponses.
