# Spec — Présence & réactions live

**Date :** 2026-07-04
**Statut :** validé

## Objectif

Rendre les parties à distance vivantes : les joueurs se voient et se sentent jouer ensemble. Quatre briques, toutes sur l'écran de partie : des réactions émojis flottantes, l'indication en direct de qui a répondu, la célébration du joueur le plus rapide au reveal, et des sons d'ambiance discrets.

## Comportement

- **Réactions émojis** : une barre fixe de 6 émojis (😂 🔥 😱 👏 🙈 🤔) est visible en bas de l'écran de partie à toutes les phases (lobby, question, validation, reveal, podium). Un clic envoie l'émoji à tous les joueurs de la partie : il apparaît sur chaque écran, flotte vers le haut avec le pseudo de l'émetteur en petit, puis disparaît après ~2 s. Rien n'est persisté.
- **Qui a répondu** : pendant une question, la chip d'un joueur s'illumine (halo néon + coche) dès qu'il a soumis sa réponse. L'état est remis à zéro à chaque nouvelle question et survit à un refresh de page.
- **Plus rapide** : au reveal, si au moins une réponse est correcte, le joueur correct le plus rapide est mis en avant (badge ⚡ + pseudo + temps en secondes, animation d'apparition).
- **Sons** : tic-tac sur les 3 dernières secondes du timer, ding quand sa propre réponse est révélée correcte, mini-fanfare à l'affichage du podium. Un bouton mute (icône haut-parleur) dans l'écran de partie ; préférence conservée en `localStorage`, son activé par défaut.

## Conception

### Serveur — `server/src/sockets.ts`

- Nouvel événement client→serveur `reaction:send { code, emoji }` :
  - rejet si l'émoji n'est pas dans la palette fixe (constante partagée côté serveur) ou si le joueur n'est pas dans la partie ;
  - throttle par joueur : au plus 1 réaction / 500 ms, les envois excédentaires sont ignorés silencieusement (pas d'erreur) ;
  - rediffusion à la room : `reaction:new { userId, pseudo, emoji }`. Aucune écriture en DB.

### Serveur — `server/src/gameManager.ts`

- `stateOf` : quand `status === 'question'`, ajouter `answeredUserIds: number[]` (clés de `game.answers`) pour que le re-join après refresh restitue les chips illuminées.
- `finalizeQuestion` : ajouter au payload `question:result` le champ `fastest?: { userId, pseudo, responseMs }` — la réponse correcte au plus petit `responseMs` (absent si aucune réponse correcte). `responseMs` existe déjà sur chaque réponse ; aucun changement de schéma DB.

### Front — `web/src/pages/Game.tsx` et composants

- **Barre de réactions** : nouveau composant `ReactionBar` (les 6 émojis, throttle local de 500 ms en miroir du serveur). Émet `reaction:send`.
- **Overlay de réactions** : nouveau composant `ReactionOverlay` écoutant `reaction:new` ; animation de flottement via `motion` (déjà utilisé), pseudo affiché sous l'émoji, plafond de ~15 réactions simultanées affichées (les plus anciennes sont retirées d'abord).
- **Chips répondants** : état local `answeredUserIds` alimenté par `answer:received` (le `userId` y figure déjà) et initialisé depuis `GameState.answeredUserIds` au join ; reset sur `question:start`. `PlayerChip` reçoit une prop `answered` (halo + coche).
- **Badge plus rapide** : sur l'écran de reveal, si `question:result.fastest` est présent, affichage ⚡ `pseudo` (`X,X s`) avec animation d'apparition.
- **Sons** : nouveau module `web/src/sound.ts` — sons courts synthétisés en Web Audio API (aucun asset, aucune dépendance) : `tick()`, `ding()`, `fanfare()`. Fonction `setMuted`/`isMuted` adossées à `localStorage`. L'AudioContext est créé paresseusement au premier son joué (les interactions préalables — rejoindre, cliquer — satisfont la politique d'autoplay). Bouton mute dans l'en-tête de l'écran de partie.

## Hors périmètre

- Persistance des réactions ou des records de vitesse (les records durables viendront avec le pack « Rivalités & saisons »).
- Émojis personnalisés ou palette configurable.
- Sons sur les réactions émojis.
- Chat texte.

## Tests

- `reaction:send` : rediffuse `reaction:new` aux joueurs de la partie ; rejette un émoji hors palette et un joueur hors partie ; ignore les envois au-delà du throttle.
- `question:result.fastest` : désigne la réponse correcte la plus rapide ; absent quand aucune réponse n'est correcte.
- `GameState.answeredUserIds` : présent pendant une question et reflète les réponses soumises (scénario re-join).
- Front (pas d'infra de test web) : vérification manuelle multi-onglets — réactions visibles chez tous, chips illuminées, badge ⚡, sons et mute.

## Risques

- Spam de réactions : contenu par le double throttle (serveur autoritaire, client en confort) et le plafond d'affichage.
- Politique d'autoplay des navigateurs : si aucun geste n'a eu lieu, le premier son est simplement ignoré (échec silencieux de l'AudioContext) ; cas marginal accepté.
- `timer.unref()` et fin de question au timeout : le calcul de `fastest` se fait dans `finalizeQuestion`, chemin commun aux deux issues (tous répondu / timeout), donc pas de cas particulier.
