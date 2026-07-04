# Avatars joueurs — Design

**Statut :** validé par l'utilisateur, en attente d'auto-revue avant plan.

## Contexte

Aujourd'hui, un joueur n'est identifié visuellement que par son pseudo (table `users` : `id`, `pseudo`, `password_hash`, `created_at`). Aucune notion d'avatar ou de personnalisation visuelle n'existe. En jeu, `PlayerChip.tsx` (lobby), `Podium.tsx` (fin de partie) et les écrans de question/reveal n'affichent que le pseudo.

Ce design ajoute un avatar composable (forme de base + couleur + un accessoire optionnel) affiché partout où le joueur apparaît en jeu, personnalisable depuis la page Profil. Les accessoires sont débloqués progressivement selon le nombre de victoires cumulées du joueur, toutes parties confondues (mode Normal + Survie).

## Décisions de conception

| Sujet | Décision |
|---|---|
| Type d'avatar | Composable : une forme de base + une couleur de fond + un accessoire optionnel en overlay. |
| Rendu visuel | Entièrement en emoji (pas de SVG dessiné à la main, pas d'upload d'image). |
| Forme de base | Choix libre parmi une liste fixe d'emojis (visages/silhouettes), débloqué dès le départ. |
| Couleur de fond | Choix libre parmi une palette fixe reprenant les couleurs néon de `styles.css` (violet, cyan, pink, gold, + ajouts), débloqué dès le départ. |
| Accessoire | Un seul slot (pas de cumul). Débloqué par palier de victoires. |
| Compteur de victoires | Toutes victoires confondues, tous modes de jeu (Normal + Survie), même calcul que le `wins` déjà utilisé par le leaderboard. |
| Paliers de déblocage | Fixes, codés en dur côté serveur (pas de table catalogue en base). |
| Lieu de personnalisation | Page Profil uniquement (pas de sélecteur rapide avant de rejoindre une partie). |
| Mise à jour en jeu | L'avatar est lu une fois à l'entrée en partie et diffusé via Socket.IO ; un changement d'avatar pendant une partie en cours ne se répercute pas en direct sur cette partie. |

### Catalogue d'accessoires

| Seuil (victoires) | Accessoire | Emoji |
|---|---|---|
| 5 | Lunettes de soleil | 😎 |
| 10 | Chapeau haut-de-forme | 🎩 |
| 25 | Couronne | 👑 |
| 50 | Trophée | 🏆 |

Note : le 👑 est déjà utilisé dans `PlayerChip` pour désigner l'hôte de la partie. Cet usage reste inchangé et distinct (position différente à l'écran) de l'accessoire couronne de l'avatar — pas d'ambiguïté visuelle attendue car le badge hôte et l'avatar ne se superposent pas.

### Formes de base (débloquées dès le départ)

😀 🤖 🐱 🦊 🐸 👽 🐵 🦁

### Couleurs de fond (débloquées dès le départ)

| Nom | Couleur | Source |
|---|---|---|
| Violet | `#8b5cf6` | `--color-neon-violet` |
| Cyan | `#22d3ee` | `--color-neon-cyan` |
| Rose | `#f472b6` | `--color-neon-pink` |
| Or | `#ffd700` | `--color-gold` |
| Argent | `#c0c0c0` | `--color-silver` |
| Bronze | `#cd7f32` | `--color-bronze` |

## Modèle de données

Sur la table `users` (`server/src/db.ts`), ajout de 3 colonnes via `ALTER TABLE` conditionnel (pattern existant basé sur `PRAGMA table_info`) :

```sql
avatar_base TEXT NOT NULL DEFAULT '😀'
avatar_color TEXT NOT NULL DEFAULT '#8b5cf6'
avatar_accessory TEXT NULL
```

Pas de nouvelle table : le catalogue d'accessoires (id, emoji, seuil de victoires) et la liste des formes/couleurs disponibles vivent en code, dans un nouveau fichier `server/src/avatarCatalog.ts`, partagé entre les routes et la logique de validation.

## API backend

Nouveau fichier `server/src/avatar.ts` (même structure que `history.ts`), monté sur les routes existantes, auth par session (`req.session.user`) :

- `GET /api/avatar` — retourne :
  - l'avatar actuel du joueur (`base`, `color`, `accessory`)
  - son nombre de victoires (réutilise la requête `wins` de `history.ts`)
  - le catalogue complet des formes/couleurs/accessoires, chaque accessoire avec un flag `unlocked` calculé à partir du nombre de victoires
- `PUT /api/avatar` — body `{ base, color, accessory }` :
  - `base`/`color` : acceptés si présents dans les listes fixes du catalogue
  - `accessory` : accepté seulement si `null` ou si le serveur revalide qu'il est débloqué pour ce joueur (jamais de confiance dans le front) ; sinon 400
  - persiste en base et retourne l'avatar mis à jour

## Diffusion en jeu

`PlayerView` (`server/src/gameManager.ts`) et `Player` (front `web/src/screens/types.ts`) gagnent 3 champs optionnels : `avatarBase`, `avatarColor`, `avatarAccessory`. Le `GameManager` lit l'avatar du joueur en base au moment où il crée/rétablit son entrée dans la partie (join initial, reconnexion), et le diffuse aux autres joueurs via Socket.IO comme le pseudo — pas de requête HTTP additionnelle pendant la partie.

## Rendu frontend

Nouveau composant `web/src/components/Avatar.tsx` :
- Props : `{ base: string, color: string, accessory?: string | null, size?: 'sm' | 'md' | 'lg' }`
- Rendu : disque de couleur `color` en fond, emoji `base` centré ; si `accessory` est défini, un second emoji plus petit en overlay (coin bas-droit)

Intégration :
- `PlayerChip.tsx` (lobby) : remplace/complète l'affichage du pseudo seul par `<Avatar size="sm" .../>` + pseudo
- `Podium.tsx` (fin de partie) : `<Avatar size="lg" .../>` sur le podium
- Écrans de question/reveal affichant la liste des joueurs : même traitement que `PlayerChip`
- `Profile.tsx` : nouveau bloc « Mon avatar » avec sélecteurs de forme, couleur et accessoire (accessoires non débloqués grisés, avec le seuil requis affiché, ex. « 🎩 débloqué à 10 victoires ») ; appelle `GET/PUT /api/avatar`

## Hors scope

- Personnalisation rapide avant de rejoindre/créer une partie (uniquement sur la page Profil).
- Mise à jour temps réel de l'avatar pendant une partie déjà en cours.
- Upload d'image ou SVG dessiné à la main.
- Table de catalogue en base de données (accessoires et seuils codés en dur, pas d'interface d'admin).
- Cumul de plusieurs accessoires simultanés (un seul slot).
- Palier de déblocage à 1 victoire (retiré, le premier palier est à 5).
