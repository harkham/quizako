# Questions-image (mode normal) — design

Date : 2026-07-17

## Objectif

Ajouter un **sous-type de question « visuelle »** au mode normal : la réponse
est une entité illustrable (monument, personnalité, animal, drapeau, œuvre,
logo…), l'énoncé est court (« Quel est ce monument ? ») et une **image issue de
Wikimedia Commons** est affichée en support de l'énoncé, comme indice.

L'image *est* le sujet, la réponse l'identifie : il n'y a donc pas de spoiler.
La fonctionnalité est limitée au **mode normal** pour un premier jet validable.

## Décisions cadrées (brainstorming)

- **Rôle de l'image** : indice dans la question (affichée *avant*), pas
  illustration à la révélation.
- **Portée** : mode normal uniquement (ni défi quotidien, ni plateau, ni
  chrono) pour ce premier jet.
- **Source des images** : Wikimedia Commons / Wikipédia, **hotlink** de la
  vignette (URL `upload.wikimedia.org`, CDN, CORS ouvert). Pas de
  téléchargement local, pas d'API payante, aucune dépendance nouvelle.
- **Image introuvable** : la question est **écartée** (voir §Génération), jamais
  diffusée sans image.
- **Attribution** : crédit générique discret en v1 (« Image : Wikimedia
  Commons » avec lien vers la page du fichier), pas de récupération
  auteur/licence exacte.

## Contraintes existantes réutilisées

- Génération par lots avec passe de *retry* : un lot qui contribue 0 candidat
  est comblé par le retry de `generateRound` (`server/src/generation.ts`).
- Migrations `ALTER TABLE ... ADD COLUMN ... DEFAULT` idempotentes
  (`server/src/db.ts`, cf. `fact_key`, `answer_normalized`, `domain`).
- Préchargement anticipé des ressources côté client (commit « chargements
  anticipés »).
- Contrat anti-répétition global (`factKey` + réponse) inchangé.

## Architecture

### 1. Génération (`server/src/generation.ts`, `server/src/config.ts`)

- Le type `GeneratedQuestion` gagne deux champs optionnels :
  - `imageQuery?: string` — titre exact de l'article Wikipédia FR de la réponse,
    fourni par le modèle ;
  - `imageUrl?: string` — URL de la vignette, **résolue côté serveur** après le
    parsing (jamais fournie par le modèle).
- Le prompt (**uniquement la passe normale**, jamais le mode `fast`) demande au
  modèle de marquer **une fraction** des questions comme visuelles : quand la
  réponse est une entité concrète et visuellement identifiable, produire un
  énoncé court « Quel est ce/cette X ? » **sans indice textuel révélateur** et
  fournir `imageQuery`. La fraction cible est plafonnée (constante de config,
  ~25 %).
- **Bornage anti-boucle** : seule la **première passe** de génération demande
  des questions visuelles. Les **passes de retry** de `generateRound` restent
  100 % texte. Ainsi, tout manque provoqué par des images non résolues est
  toujours comblé par du texte, sans risque de boucle.
- `parseGenerationOutput` : tolérer/valider `imageQuery` (chaîne optionnelle) ;
  ne fait pas échouer un lot si absent.

### 2. Résolution image (nouveau module `server/src/images.ts`)

- `resolveWikimediaImage(query: string): Promise<string | null>`
  - `GET https://fr.wikipedia.org/api/rest_v1/page/summary/{titre}` (encodage du
    titre), avec fallback `en.wikipedia.org` si l'article FR est absent ou sans
    image.
  - Lit `thumbnail.source` (à défaut `originalimage.source`) et retourne l'URL
    `upload.wikimedia.org`, sinon `null`.
  - `fetch` natif (Node 22, **aucune dépendance ajoutée**), timeout court.
  - Cache mémoire simple `Map<query, string | null>` pour éviter les refetch.
- Étape de résolution **parallèle et bornée** appliquée après le parsing, sur
  les seules questions portant un `imageQuery`.
- **Si l'image ne résout pas (`null`) → la question est écartée** du lot (elle
  contribue 0 candidat, exactement comme une question « déjà vue » filtrée par
  `filterUnseenQuestions` ou un lot raté). Un énoncé « Quel est ce X ? » sans
  image n'est **jamais** diffusé.
- Constantes déplacées dans `config.ts` : dimension de la vignette, timeout de
  résolution, fraction cible de questions visuelles.

### 3. Persistance (`server/src/db.ts`, `gameManager.persistQuestions`)

- Nouvelle colonne `questions.image_url TEXT NOT NULL DEFAULT ''`, ajoutée par
  migration `ALTER TABLE` idempotente (même schéma que `fact_key`/`domain`).
- `persistQuestions` insère `image_url` (chaîne vide pour les questions texte).

### 4. Diffusion (`server/src/gameManager.ts`)

- Le payload `question` du mode normal
  (`{ index, total, text, remainingMs, totalMs }`) gagne `imageUrl?: string`.
- Les modes plateau/chrono/run ne sont **pas** modifiés : leur génération `fast`
  ne produit pas d'`imageQuery`, donc jamais d'`imageUrl`.

### 5. Client (`web/src/screens/types.ts`, `web/src/screens/QuestionScreen.tsx`)

- `imageUrl?: string` ajouté au type `question` de l'état de jeu et au prop de
  `QuestionScreen`.
- Rendu : image au-dessus de l'énoncé, `object-contain` + `max-height` borné,
  état de chargement, respect de `prefers-reduced-motion`.
- **Préchargement** dès réception du payload (`new Image()`), cohérent avec le
  préchargement anticipé déjà en place.
- À la révélation, l'image **reste visible** (pas de traitement spécifique).
- Crédit d'attribution générique discret sous l'image (« Image : Wikimedia
  Commons », lien vers la page du fichier).

### 6. Anti-répétition

- **Inchangé.** Les questions-image passent par le même `factKey` et la même
  fenêtre de réponses. Le contrat global (tous modes confondus) est respecté
  sans modification.

## Tests

- `generation` :
  - parsing d'un lot contenant des questions avec `imageQuery` ;
  - retrait des questions dont l'image ne résout pas (`resolveWikimediaImage`
    mocké à `null`) ;
  - la passe de retry ne demande pas de questions visuelles.
- `images` : `resolveWikimediaImage` avec `fetch` mocké — succès, article 404,
  `thumbnail` absent, fallback `en.` après échec `fr.`.
- `gameManager` : `image_url` persistée puis diffusée dans le payload du **mode
  normal uniquement**.

## Risques et limites

- **Pertinence de l'image** : l'image « vedette » d'un article Wikipédia n'est
  pas garantie parfaitement représentative (mauvais article via titre inexact,
  cadrage discutable). Mitigé par le titre exact fourni par le modèle et le
  *discard* si l'image est absente, mais pas garanti à 100 %.
- **Latence** : le chargement d'une image ajoute du délai côté client ; mitigé
  par le préchargement anticipé.
- **Dépendance réseau** : appel à Wikimedia au moment de la génération ; mitigé
  par un timeout court et le *discard* en cas d'échec.
- **Attribution/licences** : crédit générique en v1 ; une conformité stricte par
  image (auteur + licence exacte) est un travail supplémentaire non retenu ici.

## Hors périmètre (v1)

- Défi quotidien, plateau, chrono, révision.
- Génération d'images par IA / API payante.
- Téléchargement et hébergement local des images.
- Attribution précise par image (auteur + licence).
- Image d'illustration à la révélation (rôle « reveal »).
