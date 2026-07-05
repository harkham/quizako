# Spec — Awards IA de fin de partie

Date : 2026-07-05
Statut : validé par l'utilisateur (design approuvé en session de brainstorming)

## Objectif

À la fin de chaque partie, l'IA décerne à **chaque joueur** un titre d'award
personnalisé et moqueur, basé sur ses vraies réponses pendant la partie
(« Le roi du hors-sujet », « A confondu Mozart et Mbappé »…). Les awards sont
révélés un par un sur l'écran de fin, façon cérémonie. Objectif : le moment de
rire collectif qui clôt la partie entre amis.

## Décisions de cadrage (validées)

- **Un award par joueur** : personne n'est oublié, chacun a son titre.
- **Ton moqueur sans pitié** : l'IA charrie franchement à partir des vraies
  réponses, mais reste drôle (pas d'insultes).
- **Cérémonie un par un** : révélation du dernier du classement au premier,
  automatique, ~3 s entre chaque award.
- **Éphémère** : aucun stockage en base, aucune migration. Les awards ne
  vivent que sur l'écran de fin ; un refresh les perd (comme le podium
  aujourd'hui). Persistance sur le profil = évolution possible plus tard,
  hors périmètre.

## Architecture

Réutilisation du pipeline de génération existant (`server/src/generation.ts` :
sous-processus `claude -p`, file d'attente in-process de concurrence 1,
timeout 90 s). Aucun nouveau service, aucun changement de schéma SQLite.

Flux :

1. La génération démarre **dès le dernier reveal** (fin de la dernière
   question, mode normal uniquement) : la latence CLI (~7 s mesurée) est
   absorbée pendant que les joueurs lisent les résultats, et les awards sont
   prêts à l'arrivée sur le podium (amendement validé le 2026-07-05 :
   latence perçue quasi nulle exigée).
2. `finishGame` sert de filet (mode survie ou chemin sans reveal final) et
   consomme la promesse ; démarrage idempotent, une seule génération par
   partie.
3. À la résolution, le manager émet `awards:ready` (ou `awards:failed`) vers
   la room Socket.IO `game:<code>` — les sockets restent joints à la room
   après la fin de partie, la diffusion fonctionne même si la partie n'est
   plus dans la map.

La fonction de génération des awards est injectée dans `GameManager` via
`ManagerOptions` (comme `generate` pour les questions), ce qui la rend
mockable dans les tests.

## Génération

### Données envoyées au modèle

Pour chaque joueur : `userId`, pseudo, score final, rang final, et pour chaque
question : l'énoncé, la réponse canonique, ce que le joueur a écrit (ou rien),
si c'était accepté, et son temps de réponse en ms. Les joueurs qui n'ont pas répondu à une
question apparaissent avec une réponse vide — matière à moquerie aussi.

### Prompt (esprit)

« Tu es le jury moqueur d'un quiz entre amis. Décerne à CHAQUE joueur un award
personnalisé en français : un titre court et percutant (2 à 6 mots) et une
phrase de justification drôle qui cite si possible une vraie réponse du
joueur. Ton : moqueur sans pitié mais bon enfant — on charrie des amis, on
n'humilie pas (pas d'insultes, pas d'attaques hors jeu). Appuie-toi sur les
faits marquants : pires réponses, lenteur, rapidité inutile, hors-sujet,
acharnement sur un même mot… Un award par joueur, tous différents. »

### Format de sortie et validation

Sortie JSON stricte, même mécanique d'extraction que pour les questions
(enveloppe `--output-format json`, extraction du premier `{` au dernier `}`) :

```json
{"awards":[{"userId":1,"title":"Le roi du hors-sujet","reason":"A répondu « Napoléon » à une question sur les volcans."}]}
```

Validation (`parseAwardsOutput`) :

- `awards` est un tableau contenant **exactement un élément par joueur** de la
  partie, `userId` correspondant aux joueurs (ni manquant, ni inconnu, ni
  doublon) ;
- `title` et `reason` : chaînes non vides (trim).

Toute violation rejette la génération → `awards:failed`.

## Événements Socket.IO

Deux nouveaux événements serveur → clients (aucun événement client → serveur) :

- `awards:ready { awards: [{ userId, pseudo, title, reason }] }` — le pseudo
  est résolu côté serveur depuis l'instantané.
- `awards:failed {}` — échec ou timeout de génération ; aucun retry.

## Front — cérémonie sur `FinishedScreen`

État dans `Game.tsx` (nouveaux listeners `awards:ready` / `awards:failed`),
affichage dans `FinishedScreen` sous le podium :

1. **En attente** : « 🏆 Le jury délibère… » avec animation d'attente discrète,
   affiché dès l'arrivée sur l'écran de fin.
2. **Cérémonie** : à réception de `awards:ready`, révélation un par un dans
   l'ordre inverse du classement (dernier → premier), un nouvel award toutes
   les ~3 s : titre en gros avec animation spring, pseudo, phrase de
   justification. Petit son à chaque révélation (réutilise `sound.ts`, respecte
   le mute). Les awards déjà révélés restent affichés en liste.
3. **Échec** : à réception de `awards:failed`, la zone affiche
   « Le jury s'est endormi 😴 » — le podium et le bouton retour restent
   intacts, la partie n'est jamais bloquée.

Aucune interaction requise : la cérémonie se déroule seule ; les réactions
emoji existantes servent d'applaudimètre.

## Gestion des erreurs

- Échec / timeout / sortie invalide de la CLI → `awards:failed`, pas de retry
  (la partie est finie, l'enjeu est faible).
- La génération des awards passe par la même file que celle des questions :
  si une autre partie génère ses questions, les awards attendent leur tour
  (le « jury délibère » couvre naturellement l'attente).
- Un refresh après la fin perd la cérémonie : assumé (cohérent avec le podium).

## Tests

- **`parseAwardsOutput`** (unitaires, même style que la validation des
  questions) : sortie valide, joueur manquant, `userId` inconnu, doublon,
  titre vide, JSON invalide.
- **`GameManager`** avec générateur d'awards mocké : à la fin d'une partie,
  l'event `awards:ready` est émis vers la room avec un award par joueur et le
  bon pseudo ; en cas de rejet du mock, `awards:failed` est émis.
- Cérémonie front : vérification manuelle avec deux navigateurs.

## Hors périmètre

- Persistance des awards (profil, historique) — évolution possible.
- Awards globaux de partie (« la pire réponse »…) — évolution possible.
- Retry ou régénération manuelle des awards.
- Le système anti-triche « sortie de fenêtre » (design séparé, mis de côté).
