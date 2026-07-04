# Spec — Quiz à questions aléatoires (culture générale)

**Date :** 2026-07-04
**Statut :** validé

## Objectif

Permettre de lancer une partie sans saisir de thème : le champ thème laissé vide déclenche un quiz « culture générale variée », où Claude génère des questions mélangeant les domaines (histoire, géographie, sciences, sport, cinéma, musique…) au lieu de se limiter à un thème unique.

## Comportement

- Sur l'écran d'accueil, le champ thème devient optionnel. Vide = mode aléatoire.
- Le bouton « Créer la partie » est cliquable même si le thème est vide.
- La partie créée en mode aléatoire affiche le thème « Culture générale » partout où le thème apparaît (lobby, écran de génération, historique, profil).
- Le déroulement de la partie (génération, lobby, questions, validation, podium, gestion d'erreur et retry) est strictement identique au mode thème.

## Conception

### Front — `web/src/pages/Home.tsx`

- Placeholder du champ thème : « Thème (vide = questions aléatoires) ».
- Texte descriptif : « Choisis un thème — ou laisse vide pour un quiz surprise. »
- Retirer `!theme.trim()` de la condition `disabled` du bouton de création.
- Aucun changement au payload `game:create` : le thème (éventuellement vide) est envoyé tel quel.

### Serveur — `server/src/gameManager.ts`

- `createGame` : supprimer le `throw new Error('Le thème est obligatoire.')`. Si `theme.trim()` est vide :
  - le jeu est créé et persisté avec `theme = 'Culture générale'` (aucun changement de schéma DB) ;
  - un flag interne `randomTheme: true` est posé sur `LiveGame` (non persisté).
- `runGeneration` appelle `generate(game.randomTheme ? null : game.theme, game.numQuestions)`.

### Serveur — `server/src/generation.ts`

- Signatures élargies : `buildPrompt(theme: string | null, n)` et `generateQuestions(theme: string | null, n)`.
- Quand `theme` est `null`, la consigne d'ouverture du prompt devient « questions de culture générale variée », avec instruction explicite de mélanger les domaines et de ne pas enchaîner deux questions du même domaine. Le reste du prompt (calibrage few-shot, règles de style, format JSON) est inchangé.

## Hors périmètre

- Pas de colonne `mode` ni de thème nullable en DB.
- Pas de liste de thèmes prédéfinis tirés au hasard.
- Pas de réutilisation de questions de parties passées.

## Tests

- `buildPrompt(null, n)` produit le prompt culture générale (et `buildPrompt('X', n)` reste inchangé).
- `createGame` sans thème crée une partie avec le libellé « Culture générale » et déclenche la génération en mode aléatoire (si le gameManager est couvert par des tests).

## Risques

- La variété des questions dépend du respect du prompt par le modèle ; le calibrage few-shot existant (déjà multi-domaines) limite ce risque.
