# Mode Survie — Front-end — Design

**Statut :** validé par l'utilisateur, en attente d'auto-revue avant plan.

## Contexte

Le backend du mode Survie est livré et testé (`docs/superpowers/specs/2026-07-05-mode-survie-design.md`, plan `docs/superpowers/plans/2026-07-05-mode-survie-backend.md`, 7 tâches, revue finale « Ready to merge »). Le front-end (`web/`) n'a aucun code lié au mode Survie : `game:create` n'envoie jamais `mode`/`initialMs`, `GameState` local ne connaît pas `survivors`/`playerRemainingMs`, et aucun écran ne gère les chronos individuels ni les éliminations. Ce design couvre l'implémentation front nécessaire pour rendre le mode Survie jouable de bout en bout.

## Prérequis backend

Un gap a été découvert pendant ce brainstorm : `question:start` envoie aujourd'hui `durationMs: game.initialMs` (identique pour tous, à chaque question). Or en mode Survie le chrono est **cumulatif** — il ne se réinitialise jamais entre les questions, seul le fait de répondre le fige. Dès la 2e question, le temps restant réel d'un joueur diverge de `initialMs` (et diverge d'un joueur à l'autre). Le seul endroit où cette valeur existe déjà côté serveur est `stateOf`'s `playerRemainingMs`, mais cet état n'est pas redistribué à chaque nouvelle question.

**Décision :** étendre le payload `question:start`, en mode survie uniquement, avec un snapshot du temps restant réel de chaque joueur vivant au moment `questionStartedAt` :

```ts
// server/src/gameManager.ts, méthode startQuestion (~ligne 297)
this.send(game.code, 'question:start', {
  index: idx,
  total: game.questions.length,
  text: q.text,
  durationMs: game.mode === 'survival' ? game.initialMs : this.questionMs,
  ...(game.mode === 'survival' && {
    playerRemainingMs: Object.fromEntries(
      this.livingIds(game).map((id) => [id, game.remainingMs.get(id) ?? game.initialMs])
    ),
  }),
})
```

Absent en mode normal — aucun changement de contrat pour l'existant. Cette tâche fait partie du plan front (elle touche `server/`, mais elle est le prérequis direct de tout affichage de chrono côté client) et doit être testée par TDD dans `server/test/gameManager.test.ts` (vérifier que `playerRemainingMs` du payload de la 2e question reflète le budget réellement consommé, pas `initialMs`).

## Types partagés (`web/src/screens/types.ts`)

```ts
export type GameState = {
  // ... champs existants inchangés
  mode: 'normal' | 'survival'
  initialMs?: number
  survivors?: number[]                          // userIds encore vivants (mode survie)
  playerRemainingMs?: Record<number, number>    // ms restantes par joueur (mode survie)
}
```

`question:start` (type d'événement local dans `Game.tsx`) gagne un champ optionnel `playerRemainingMs?: Record<number, number>`.

Nouvel événement à typer : `player:eliminated: { userIds: number[]; remaining: number }`.

`Ranking` (déjà existant, inchangé en forme) : en mode survie plusieurs entrées peuvent partager le même `rank` (égalité) — impacte `Podium.tsx` (voir plus bas), qui ne peut plus supposer un rang unique par entrée.

## Écran de création (`web/src/pages/Home.tsx`)

Toggle "Normal / Survie" en haut de la carte de création (deux onglets, style cohérent avec le champ thème existant).

- **Normal** (inchangé) : `theme` + `numQuestions`.
- **Survie** : `theme` + 4 boutons presets pour le chrono initial — 30s / 60s / 120s / 180s — un seul actif à la fois (état local `initialSec`, défaut 60s). Pas de champ `numQuestions` (les questions sont générées à la volée côté serveur).

Payload envoyé selon le mode :

```ts
mode === 'survival'
  ? emitAck('game:create', { theme, mode: 'survival', initialMs: initialSec * 1000 })
  : emitAck('game:create', { theme, numQuestions })
```

Ne touche pas au reste de `Home.tsx` (un diff cosmétique de rebranding est en cours dans une autre session — non lié, laissé intact).

## Écran de question (`web/src/pages/Game.tsx` + `web/src/screens/QuestionScreen.tsx`)

**`Game.tsx`** :
- Sur `question:start`, si `mode === 'survival'`, calcule un `endsAt` **par joueur** à partir de `playerRemainingMs` (au lieu d'un `endsAt` unique partagé comme en mode normal).
- Nouveau listener `player:eliminated` : ajoute les `userIds` reçus à la liste des toasts d'élimination (voir plus bas). La liste des survivants elle-même provient de `state.survivors` (mis à jour par les broadcasts `game:state`/`question:start`), pas d'un état local dérivé du toast.
- L'indicateur de progression passe de "Question X/Y" à **"Question X • N survivants / M"** quand `mode === 'survival'` (M = nombre total de joueurs de la partie).

**`QuestionScreen.tsx`** :
- En mode survie, chaque `PlayerChip` s'accompagne d'une **mini-jauge circulaire** (version réduite de `CircularTimer`, props `{remainingMs, totalMs: initialMs}`), alimentée par l'`endsAt` par joueur calculé côté client (décompte local uniquement, pas de re-fetch serveur pendant la question — cohérent avec le mode normal existant).
- Joueur éliminé : chip grisée (état déjà porté par `PlayerChip`, à étendre), mini-jauge à zéro ou masquée.
- Si le joueur courant est éliminé (son id `∉ state.survivors`) : le formulaire de réponse est remplacé par une vue lecture seule (texte de la question affiché, pas de saisie), avec un bandeau "Tu es éliminé — spectateur". Les réponses des autres restent visibles seulement au moment du reveal, comme aujourd'hui (`RevealScreen`, inchangé).

**Écran de génération à la volée** : réutilise `GeneratingScreen.tsx` tel quel (même statut `'generating'`, même événement `generation:status`), sans texte différencié entre le lot initial et un lot suivant — pas de valeur ajoutée à distinguer les deux pour l'utilisateur.

## Notifications d'élimination & Podium à égalités

**`EliminationToast`** (nouveau composant, calqué sur le pattern existant de `web/src/components/ReactionOverlay.tsx` — overlay flottant piloté par socket, liste locale avec auto-dismiss par `setTimeout`) : à chaque `player:eliminated`, affiche un toast "⏱️ *Pseudo* est éliminé" par joueur éliminé (plusieurs si élimination simultanée), qui disparaît après ~3s. Complète la chip grisée, qui elle reste affichée en permanence.

**`Podium.tsx`** : la logique actuelle (`bySlot = [steps[1], steps[0], steps[2]]`) suppose 3 rangs strictement distincts parmi les 3 premières entrées du tableau. Nouvelle logique : grouper `ranking` par `rank` (`Map<rank, entries[]>`), prendre les 3 premiers **rangs distincts** (pas les 3 premières entrées brutes), et afficher côte à côte les joueurs partageant un même rang sur la même marche (largeur de marche flexible, retour à la ligne des pseudos si plus de 2 joueurs sur une marche). La liste "autres" sous le podium (déjà existante) continue de lister le reste, un par ligne avec son rang — plusieurs lignes peuvent porter le même rang.

## Tests & vérification

Pas de suite de tests front automatisée dans `web/` (aucun fichier `*.test.tsx`/vitest côté web dans ce repo, cohérent avec les features précédentes). La vérification reste :
- `npx tsc --noEmit` côté `web/` après chaque tâche du plan.
- Vérification manuelle E2E en fin de plan (build + partie réelle en mode survie, 2-3 onglets, incluant une élimination simultanée pour vérifier l'égalité au podium).

Côté `server/`, le seul changement de cette section (l'extension de `question:start`) a un test TDD dédié dans `server/test/gameManager.test.ts`.

## Hors scope

- Déduplication des questions entre lots générés à la volée (déjà hors scope du backend).
- Historique/statistiques spécifiques au mode survie (le mode normal n'en a pas non plus au-delà du podium).
- Tests automatisés front (aucun n'existe dans ce repo à ce jour — cohérence avec l'existant, pas une régression introduite par ce plan).
