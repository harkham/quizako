// Configuration centrale du serveur : toutes les constantes « réglables » qui définissent le
// comportement de l'app (durées, tailles, seuils, presets, scoring…) sont réunies ici, groupées
// par domaine. Les mécanismes non réglables (regex, SQL, prompts, schéma) restent dans leurs
// modules. Les modules historiques ré-exportent leurs constantes depuis ce fichier, donc les
// imports existants (`from './board.js'`, `from './scoring.js'`…) continuent de fonctionner.

import type { BoardPreset, BoardPresetKey } from './board.js'
import type { JokerDef, JokerId } from './jokers.js'
import type { Tolerance } from './matching.js'

// ─── Serveur HTTP / sessions ────────────────────────────────────────────────

// Défauts surchargés par les variables d'environnement PORT et DB_PATH.
export const DEFAULT_PORT = 3000
export const DEFAULT_DB_PATH = './quiz.db'
// Durée de vie du cookie de session.
export const SESSION_DAYS = 30
// Anti brute-force des routes qui acceptent des identifiants (login/register) :
// AUTH_RATE_LIMIT_MAX tentatives par IP par fenêtre.
export const AUTH_RATE_LIMIT_MAX = 10
export const AUTH_RATE_LIMIT_WINDOW_MS = 60_000

// ─── Partie classique (mode normal) ─────────────────────────────────────────

// Fenêtre de réponse par question, puis fenêtre de vote de repêchage (surchargables via
// ManagerOptions dans les tests).
export const DEFAULT_QUESTION_MS = 25_000
export const DEFAULT_VOTE_MS = 15_000

// ─── Score ───────────────────────────────────────────────────────────────────

export const BASE_POINTS = 100
export const FIRST_BONUS = 50
export const SECOND_BONUS = 30
export const FORFEIT_PENALTY = -200
export const LONE_WOLF_SOLO_BONUS = 100
export const LONE_WOLF_DUO_BONUS = 50
export const STREAK_BONUS_STEP = 25
export const MAX_STREAK_BONUS = 100

// ─── Hauts faits ─────────────────────────────────────────────────────────────

// Nombre minimal de questions pour que le « Sans-faute » compte : évite de le débloquer sur une
// mini-partie de 2-3 questions. Les autres seuils vivent dans le catalogue (achievements.ts).
export const PERFECT_GAME_MIN_QUESTIONS = 5

// ─── Jokers ──────────────────────────────────────────────────────────────────

export const JOKERS: Record<JokerId, JokerDef> = {
  first_letter: { id: 'first_letter', label: 'Première lettre', defaultUses: 3, maxUses: 10, penaltyPoints: 50 },
  extra_time: { id: 'extra_time', label: '+30 secondes', defaultUses: 2, maxUses: 10, penaltyPoints: 0 },
  lone_wolf: { id: 'lone_wolf', label: 'Cavalier seul', defaultUses: 1, maxUses: 10, penaltyPoints: 0 },
}
export const EXTRA_TIME_MS = 30_000

// ─── Validation des réponses ─────────────────────────────────────────────────

// Tolérance orthographique par défaut de la validation automatique (0 = stricte, 1 = équilibrée,
// 2 = large — seuils dans matching.ts). Réglable depuis le panneau d'admin.
export const DEFAULT_ANSWER_TOLERANCE: Tolerance = 1

// ─── Mode survie ─────────────────────────────────────────────────────────────

export const SURVIVAL_MIN_LIVES = 1
export const SURVIVAL_MAX_LIVES = 99
export const SURVIVAL_BATCH_SIZE = 5

// ─── Anti-répétition (contrat GLOBAL, tous modes confondus) ──────────────────

// Fenêtres anti-répétition : le contrat est GLOBAL, tous modes confondus (normal, survie,
// plateau, défi quotidien). Un fait (factKey) déjà posé est une répétition quel que soit le
// thème ou le mode, donc exclu globalement mais sur une fenêtre bornée — jamais à vie. Une
// réponse déjà utilisée peut resservir pour un fait différent : elle n'est exclue que sur une
// fenêtre courte (par domaine tous modes confondus, plus une fenêtre par thème quand un thème
// est imposé), sinon le stock de réponses « grand public » s'épuise et la génération échoue.
export const FACT_EXCLUDE_WINDOW = 800
export const ANSWER_THEME_WINDOW = 100
export const ANSWER_SCAN_WINDOW = 800
export const ANSWERS_PER_DOMAIN = 40
// Réponses des défis quotidiens récents (10 questions/jour) exclues de toute partie : le défi
// est de la culture générale, ses réponses chevauchent donc tous les thèmes.
export const DAILY_ANSWER_WINDOW = 100
export const OVERUSED_DOMAIN_SAMPLE = 30
export const OVERUSED_DOMAIN_THRESHOLD = 6

// Questions-image (mode normal) : résolution d'une vignette Wikimedia comme indice.
export const IMAGE_THUMB_SIZE = 640 // largeur px de la vignette demandée à l'API REST Wikipédia
export const IMAGE_RESOLVE_TIMEOUT_MS = 4_000 // timeout d'un appel de résolution
export const VISUAL_QUESTION_FRACTION = 0.25 // fraction cible de questions visuelles (1re passe)

// ─── Purge des parties abandonnées ───────────────────────────────────────────

// finishGame est le seul autre point de sortie de la mémoire des parties, donc un lobby jamais
// lancé, une génération échouée sans retry ou une partie désertée resteraient en mémoire pour
// toujours. Une heure sans action joueur couvre largement toute partie réellement en cours
// (25 s par question, votes de 15 s).
export const IDLE_GAME_TTL_MS = 60 * 60_000
export const PURGE_INTERVAL_MS = 10 * 60_000

// ─── Mode plateau ────────────────────────────────────────────────────────────

// Thèmes prédéfinis des cases à question, proposés par défaut. La taxonomie n'est PAS fermée :
// l'hôte peut remplacer un preset par un thème libre (« Univers »…).
export const BOARD_THEMES: readonly string[] = ['sciences', 'geographie', 'histoire', 'sport', 'musique']
// Libellés canoniques des thèmes de case prédéfinis (clé normalisée → libellé). Un thème libre
// saisi par l'hôte qui normalise vers une de ces clés est rabattu sur le libellé canonique.
export const BOARD_THEME_LABELS: Record<string, string> = {
  sciences: 'Sciences',
  geographie: 'Géographie',
  histoire: 'Histoire',
  sport: 'Sport',
  musique: 'Musique',
}
// Bornes des thèmes de plateau configurables : 1 à 5 emplacements, libellé court.
export const BOARD_MAX_THEMES = 5
export const BOARD_THEME_LABEL_MAX = 40

// Banque de temps : dotation de départ, plancher, montants volés/gagnés.
export const BASE_TIME_MS = 20_000
export const MIN_TIME_BANK_MS = 10_000
export const STEAL_AMOUNT_MS = 5_000
// Case à question : gain du joueur actif s'il répond juste ; montant volé au joueur actif par le
// premier repêcheur qui répond juste (écrêté au plancher de la banque du joueur actif).
export const QUESTION_BONUS_MS = 10_000
export const QUESTION_STEAL_MS = 5_000

// Taille de plateau choisie par l'hôte à la création : clé fermée (pas de nombre de cases libre),
// chaque preset fige explicitement sa distribution — ~62 % de cases à question réparties sur les
// thèmes de l'hôte, le reste en cases spéciales (les bonus de temps passifs ont disparu du
// plateau : le temps se gagne en répondant, mais ils restent des issues possibles du mystère).
//
// maxTimeBankMs : plafond de la banque de temps. Sans lui, les gains (questions, bonus, arrivée)
// dépassent structurellement les pertes (trap/steal, écrêtés au plancher) et un joueur chanceux
// au plateau arrive en course avec un chrono qui décide seul du classement. Tout gain est écrêté
// à ce plafond. Il croît avec la taille : un plafond fixe saturerait à mi-parcours d'un grand
// plateau et les questions de fin de plateau ne rapporteraient plus rien.
export const BOARD_PRESETS: Record<BoardPresetKey, BoardPreset> = {
  short: {
    size: 24,
    questionTileCount: 15,
    specialTileCounts: { trap: 3, steal: 3, rocket: 2, mystery: 1 },
    maxTimeBankMs: 90_000,
  },
  normal: {
    size: 36,
    questionTileCount: 22,
    specialTileCounts: { trap: 5, steal: 4, rocket: 3, mystery: 2 },
    maxTimeBankMs: 120_000,
  },
  long: {
    size: 48,
    questionTileCount: 30,
    specialTileCounts: { trap: 6, steal: 6, rocket: 4, mystery: 2 },
    maxTimeBankMs: 150_000,
  },
}
// Défaut quand le client n'envoie pas de taille : le plateau historique de 24 cases.
export const DEFAULT_BOARD_PRESET: BoardPresetKey = 'short'

// Au-delà de 8 joueurs le plateau devient illisible (hypothèse de la spec).
export const BOARD_MAX_PLAYERS = 8
// Anti-AFK : lancer automatique du dé par le serveur si le joueur actif ne joue pas sous 15 s.
export const BOARD_ROLL_TIMEOUT_MS = 15_000
// Question de case : fenêtre de réponse du joueur actif, puis fenêtre de repêchage des autres.
export const BOARD_QUESTION_MS = 20_000
export const BOARD_STEAL_MS = 10_000
// Pools de questions par thème : taille initiale (générée pendant le statut 'generating'),
// seuil de réassort et taille des lots de réassort en tâche de fond.
export const BOARD_THEME_POOL_INITIAL = 3
export const BOARD_THEME_POOL_LOW = 2
export const BOARD_THEME_POOL_REFILL = 3
// Génération à la volée pendant la phase plateau : viser 3 lots d'avance (temps de génération
// gratuit pendant que les joueurs lancent le dé).
export const BOARD_BATCHES_AHEAD = 3
// Interlude avant le quiz final (« Quiz final ! » + décompte 3-2-1), durée fixe côté serveur.
export const RUN_INTRO_MS = 4_000
// Combo : 3 bonnes réponses d'affilée (répétable tous les 3) ajoutent 3 s au chrono du joueur.
export const COMBO_STREAK_STEP = 3
export const COMBO_BONUS_MS = 3_000

// ─── Mode chrono ─────────────────────────────────────────────────────────────

// Banque de temps de départ par preset (pendule d'échecs — le chrono ne court que pendant son
// propre tour). Clé fermée choisie par l'hôte, comme les tailles de plateau.
export const CLOCK_PRESETS: Record<string, number> = { short: 60_000, normal: 120_000, long: 180_000 }
export const DEFAULT_CLOCK_PRESET = 'normal'

// ─── Défi quotidien ──────────────────────────────────────────────────────────

export const DAILY_NUM_QUESTIONS = 10
export const DAILY_DEFAULT_THEME = 'Culture générale'
// Fenêtre d'anti-répétition : on interdit au défi du jour de retomber sur des faits/réponses
// déjà servis par les défis précédents ou par les parties classiques récentes.
export const DAILY_EXCLUDE_LIMIT = 200
// Timer par question : anti-triche pour empêcher d'aller chercher la réponse ailleurs (téléphone…).
// Le client affiche un compte à rebours de 20 s ; passé ce délai la question est marquée fausse.
export const DAILY_QUESTION_LIMIT_MS = 20_000
// Marge de tolérance côté serveur : couvre la latence réseau et le décalage de rendu entre le
// moment où le serveur horodate le début (POST /start) et l'affichage réel côté client.
export const DAILY_SERVER_GRACE_MS = 2_000

// ─── Génération de questions (CLI claude) ────────────────────────────────────

// Taxonomie fermée des domaines : chaque question générée est tagguée avec l'un d'eux, ce qui
// permet de fenêtrer l'anti-répétition par domaine (plutôt que par chaîne de thème) et
// d'équilibrer la variété en mode « Culture générale ».
export const DOMAINS = [
  'histoire',
  'geographie',
  'sciences',
  'sport',
  'cinema',
  'musique',
  'litterature',
  'arts',
  'gastronomie',
  'divertissement',
  'technologie',
  'nature',
] as const
export const FALLBACK_DOMAIN = 'autre'

export const GENERATION_TIMEOUT_MS = 90_000
export const OVERSAMPLE_FACTOR = 1.5
// Planchers de candidats : pour un petit n (ex. 1 question), un sursample ×1,5 ne produit que
// 2 candidats, trop peu face à l'historique d'exclusion — on génère toujours un minimum.
export const MIN_CANDIDATES = 6
export const MIN_RETRY_CANDIDATES = 4
// Nombre max d'exclusions montrées au modèle dans le prompt (les listes complètes restent
// appliquées par le filtre post-génération) : les listes étant triées de la plus récente à la
// plus ancienne, le modèle voit les interdictions les plus utiles.
export const MAX_PROMPT_EXCLUDE = 150
// Dernier recours de generateRound : l'exclusion par réponse est relâchée pour l'historique
// lointain, mais les réponses les plus récentes (début des listes, ordonnées de la plus récente
// à la plus ancienne) restent interdites — un doublon d'une partie ou d'un défi tout juste
// joués serait flagrant.
export const FALLBACK_RECENT_ANSWERS = 40
// Nombre max de questions demandées en un seul appel CLI : au-delà, un gros lot (ex. 30
// questions) prend trop de temps à produire par le modèle et risque le timeout/la troncature.
export const CHUNK_SIZE = 10
// Process `claude` simultanés autorisés sur tout le serveur (remplace l'ancienne sérialisation
// stricte, qui forçait un seul appel à la fois même entre parties différentes). Le lancement
// d'une partie plateau déclenche 6 appels d'un coup (5 pools de thème + 1 lot de runs) : la
// limite doit les couvrir pour éviter une seconde vague qui double le temps de préparation.
export const MAX_CONCURRENT_CLAUDE = 6
// Modèle imposé à la CLI : sans --model, elle utilise le modèle par défaut de la config
// utilisateur (potentiellement le plus puissant/lent, ex. Fable) — inadapté à la génération de
// questions, où Sonnet suffit largement et répond en ~15 s au lieu de plusieurs minutes.
export const CLAUDE_MODEL = process.env.QUIZ_CLAUDE_MODEL || 'claude-sonnet-5'

// ─── Réactions (émojis en direct) ────────────────────────────────────────────

export const REACTION_EMOJIS = ['😂', '🔥', '😱', '👏', '🙈', '🤔']
export const REACTION_THROTTLE_MS = 500

// ─── Panneau d'admin ─────────────────────────────────────────────────────────

export const ADMIN_SEARCH_LIMIT = 100
export const ADMIN_DB_ROWS_LIMIT_MAX = 200
export const ADMIN_DB_ROWS_LIMIT_DEFAULT = 50
