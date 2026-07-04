# Spec — Quiz multijoueur temps réel entre amis

Date : 2026-07-04
Statut : validé par l'utilisateur (design approuvé en session de brainstorming)

## Objectif

Application web de quiz multijoueur en temps réel (type Kahoot) pour un petit groupe
d'amis (< 20 joueurs simultanés), auto-hébergée sur un VPS via Docker. Les questions
sont générées à la volée par la CLI `claude` en mode headless (abonnement Claude,
pas d'API payante) à partir d'un thème libre. Les réponses sont saisies en champ
libre, avec validation manuelle des cas limites par l'hôte.

## Contraintes imposées

- Frontend en React.
- Déploiement simple via Docker (`docker compose up -d`) sur un VPS.
- Génération des questions via `claude -p` (mode headless), authentifié par
  `CLAUDE_CODE_OAUTH_TOKEN` (généré avec `claude setup-token`).
- Inscription pseudo + mot de passe (pas d'email, pas d'OAuth).
- Historique des scores persistant par joueur.

## Stack technique

| Composant | Choix | Justification |
|---|---|---|
| Frontend | React + Vite + TypeScript | Contrainte React ; Vite pour la simplicité |
| Backend | Node.js + Fastify + TypeScript | Léger, sert aussi les statiques du front |
| Temps réel | Socket.IO | Rooms, reconnexion, acquittements natifs |
| Base de données | SQLite (mode WAL) via better-sqlite3 | Zéro service externe, échelle largement suffisante |
| Auth | Sessions serveur (cookie HttpOnly) + argon2 | Same-origin, pas de besoin stateless |
| État des parties live | Mémoire (process Node unique) | Pas de Redis ; perte des parties en cours au redémarrage = acceptable |
| Génération questions | `claude -p` en sous-processus (`spawn`, pas de shell) | File in-process (concurrence 1), timeout 90 s |
| Déploiement | Docker multi-stage, un seul conteneur | Front buildé + back + CLI claude dans la même image |

Décision issue d'une double analyse (Claude + Codex, convergence quasi totale).

## Modèle de données (SQLite)

- `users` : id, pseudo (unique), hash argon2, date de création.
- `sessions` : id (token), user_id, expiration.
- `games` : id, code court (ex. `QZ4F`), thème, host_user_id, statut
  (`generating`, `lobby`, `playing`, `finished`, `failed`), nb questions, date.
- `game_players` : game_id, user_id, score final, rang final.
- `questions` : id, game_id, index, énoncé, réponse canonique, variantes
  acceptées (JSON).
- `answers` : id, question_id, user_id, texte saisi, statut
  (`auto_validated`, `host_validated`, `rejected`), temps de réponse (ms),
  points attribués.

L'état live d'une partie (question courante, timer, réponses en attente de
validation, sockets connectés) vit en mémoire uniquement ; seuls les faits
durables ci-dessus sont persistés.

## Déroulement d'une partie

1. **Création** : un joueur connecté saisit un thème libre et un nombre de
   questions (défaut 10). Il devient hôte et joueur. Le serveur crée la partie
   (statut `generating`) et lance la génération.
2. **Génération** : `claude -p` génère un JSON structuré : pour chaque question,
   l'énoncé, la réponse canonique et des variantes acceptées. Sortie validée
   (parsing + schéma) avant persistance. Pendant ce temps, les amis rejoignent
   le lobby via le code court. Écran d'attente avec statut.
3. **Question** : affichée à tous simultanément, timer de 25 s, saisie en champ
   libre. Chaque joueur soumet une seule réponse.
4. **Correction** (à la fin du timer) :
   - Normalisation : casse, accents, espaces superflus, articles initiaux
     (le/la/les/un/une/des/l').
   - Correspondance exacte avec la réponse canonique ou une variante après
     normalisation → validation automatique.
   - Sinon → file de validation affichée à l'hôte, qui accepte ou refuse chaque
     réponse (faute de frappe, préfixe manquant…). L'hôte juge aussi sa propre
     réponse (choix assumé par l'utilisateur).
5. **Scores** : réponse validée = 500 points + bonus de rapidité linéaire
   jusqu'à 500 points (`500 + 500 × temps_restant / temps_total`). Classement
   affiché entre chaque question.
6. **Fin** : podium, scores et rangs persistés. Page profil : historique des
   parties (thème, date, score, rang) + classement général cumulé.

## Intégration Claude headless

- CLI `claude` installée dans l'image Docker (`@anthropic-ai/claude-code`).
- Authentification par variable d'env `CLAUDE_CODE_OAUTH_TOKEN` (fournie dans le
  `.env` du VPS ; générée une fois sur la machine locale avec
  `claude setup-token`).
- Appel : `spawn` asynchrone, `shell: false`, `--output-format json`, prompt de
  génération avec thème injecté comme donnée (pas d'interpolation shell),
  timeout 90 s (kill), file in-process de concurrence 1.
- Échec ou timeout → partie en statut `failed`, message clair à l'hôte, bouton
  réessayer (nouvelle génération sur la même partie).

## Gestion des erreurs

- Déconnexion joueur en cours de partie : Socket.IO reconnecte et resynchronise
  l'état courant (question, temps restant, scores).
- Joueur qui ne répond pas dans le temps : 0 point, la partie continue.
- Hôte déconnecté pendant une validation : la partie attend son retour
  (les joueurs voient un message d'attente).
- Redémarrage serveur : parties en cours perdues, historique intact.

## Tests

Tests unitaires (vitest) sur la logique critique :
- normalisation et correction automatique des réponses ;
- calcul des points (rapidité, bornes) ;
- machine à états d'une partie (transitions valides uniquement).

Parsing/validation de la sortie de génération testée avec des fixtures JSON.
Le reste (UI, flux temps réel) est vérifié manuellement.

## Déploiement

- `Dockerfile` multi-stage : build du front, build du back, image finale
  `node:22-slim` avec la CLI claude et les artefacts.
- `docker-compose.yml` : un service, un volume pour SQLite, variables d'env
  `CLAUDE_CODE_OAUTH_TOKEN` et `SESSION_SECRET`.
- README : prérequis, génération du token, 3 commandes de mise en route.

## Hors périmètre (YAGNI)

- Reset de mot de passe, emails, OAuth.
- Plusieurs parties simultanées massives, scaling multi-instance, Redis,
  Postgres (voie d'évolution documentée par la double analyse si besoin).
- Banque de questions pré-générée ou fallback hors-ligne.
- Modération, rôles admin, i18n.
