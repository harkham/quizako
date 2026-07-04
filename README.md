# Quiz entre amis 🎲

Quiz multijoueur en temps réel (type Kahoot) : l'hôte choisit un thème libre,
Claude génère les questions, tout le monde répond en champ libre, l'hôte
valide les réponses approximatives. Comptes, historique des scores et
classement général inclus.

## Fonctionnement

- **Créer une partie** : choisir un thème (« cinéma des années 90 », « foot »,
  « Kaamelott »…) et un nombre de questions. Un code à 4 lettres est généré.
- **Rejoindre** : les amis entrent le code depuis leur compte.
- **Jouer** : 25 secondes par question, réponse en champ libre. Les réponses
  exactes (accents/majuscules/articles ignorés) sont validées automatiquement ;
  les autres sont soumises à l'hôte qui accepte ou refuse.
- **Points** : 500 pts par bonne réponse + jusqu'à 500 pts de bonus de rapidité.

## Prérequis

- Docker + Docker Compose sur le serveur (VPS ou machine locale).
- Un abonnement Claude (Pro/Max) : la génération des questions passe par la
  CLI `claude` en mode headless, **pas** par l'API payante.

## Installation

1. Sur **ta machine locale** (où la CLI `claude` est connectée) :

   ```bash
   claude setup-token
   ```

   Copier le token affiché.

2. Sur le **serveur** :

   ```bash
   git clone <ce-repo> quiz && cd quiz
   cp .env.example .env
   # éditer .env : coller le token + générer SESSION_SECRET (openssl rand -hex 32)
   docker compose up -d --build
   ```

3. Ouvrir `http://<ip-du-serveur>:3000`, créer les comptes et jouer.

Les données (comptes, historique) sont conservées dans le volume Docker
`quiz-data` ; `docker compose down` ne les supprime pas.

## Développement

```bash
cd server && npm install && npm run dev   # API + sockets sur :3000
cd web && npm install && npm run dev      # front Vite sur :5173 (proxy vers :3000)
cd server && npm test                     # tests vitest
```

## Limites connues

- Un redémarrage du serveur interrompt les parties en cours (l'historique est
  conservé). Relancer une partie suffit.
- La génération des questions prend 10 à 30 secondes selon le thème.
