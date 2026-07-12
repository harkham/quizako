// Configuration centrale du front : toutes les constantes « réglables » qui définissent le
// comportement de l'app (durées d'affichage, presets miroirs du serveur, courbe d'XP…) sont
// réunies ici, groupées par domaine. Le purement décoratif (classes CSS, couleurs, libellés de
// navigation, layout) reste dans les composants.

// ─── Progression / niveaux ───────────────────────────────────────────────────

// Courbe géométrique : 5000 XP pour passer au niveau 2, puis chaque niveau coûte 25 % de plus
// que le précédent (arrondi à l'entier).
export const LEVEL_BASE_XP = 5000
export const LEVEL_MULTIPLIER = 1.25

// ─── Miroirs des presets serveur ─────────────────────────────────────────────

// Plafond de la banque de temps du plateau historique de 24 cases : simple fallback des jauges
// quand le serveur n'envoie pas boardMaxBankMs (la vraie valeur dépend du preset de taille de la
// partie et arrive via GameState.boardMaxBankMs).
export const MAX_TIME_BANK_MS = 90_000

// Presets de taille du plateau (miroir des clés de BOARD_PRESETS côté serveur, config.ts) :
// proposés à l'hôte à la création, envoyés dans game:create sous `boardSize`.
export const BOARD_SIZE_PRESETS = [
  { key: 'short', label: 'Courte', tiles: 24, hint: '~10 min' },
  { key: 'normal', label: 'Normale', tiles: 36, hint: '~15 min' },
  { key: 'long', label: 'Longue', tiles: 48, hint: '~20 min' },
] as const

// Presets de banque de temps du mode Chrono (miroir des clés de CLOCK_PRESETS côté serveur,
// config.ts) : proposés à l'hôte à la création, envoyés dans game:create sous `clockPreset`.
export const CLOCK_PRESETS = [
  { key: 'short', label: 'Éclair', seconds: 60 },
  { key: 'normal', label: 'Normale', seconds: 120 },
  { key: 'long', label: 'Marathon', seconds: 180 },
] as const

// ─── Partie (pages Game / écrans) ────────────────────────────────────────────

// Délai avant de sanctionner une perte de focus (forfait), annulé si le focus revient aussitôt.
export const FORFEIT_HIDDEN_DELAY_MS = 1500
// Durée du récap affiché à la fin d'un run avant de rendre la main.
export const RUN_RECAP_MS = 2600
// Rotation des anecdotes pendant l'écran de génération.
export const GENERATING_FACT_ROTATION_MS = 6000
// Podium final : délai avant la première révélation, puis intervalle entre chaque place.
export const FINISHED_FIRST_REVEAL_MS = 800
export const FINISHED_REVEAL_INTERVAL_MS = 3000

// ─── Plateau ─────────────────────────────────────────────────────────────────

// Suspense avant de révéler l'issue d'une case mystère, puis durée d'affichage de l'effet.
export const BOARD_MYSTERY_SUSPENSE_MS = 1000
export const BOARD_EFFECT_DURATION_MS = 2600

// ─── Défi quotidien ──────────────────────────────────────────────────────────

// Durée d'affichage de la correction entre deux questions.
export const DAILY_FEEDBACK_MS = 1600
// Anti-triche : chaque question doit être répondue en 20 s (empêche d'aller chercher la réponse
// ailleurs). Passé ce délai, ou si l'onglet est masqué / perd le focus, la question est marquée
// fausse. Le serveur reste seul juge (il horodate le début via /start). Doit rester synchronisé
// avec DAILY_QUESTION_LIMIT_MS côté serveur (server/src/config.ts).
export const DAILY_QUESTION_LIMIT_MS = 20_000
// Petit délai avant de sanctionner une perte de focus, annulé si le focus revient aussitôt : évite
// les faux positifs (notification transitoire, clic dans la barre d'adresse).
export const DAILY_CHEAT_HIDDEN_DELAY_MS = 1500

// ─── Réactions (émojis en direct) ────────────────────────────────────────────

// Doit rester synchronisée avec REACTION_EMOJIS côté serveur (server/src/config.ts).
export const REACTION_EMOJIS = ['😂', '🔥', '😱', '👏', '🙈', '🤔']
export const REACTION_THROTTLE_MS = 500
// Overlay : nombre max d'émojis affichés simultanément et durée de vie de chacun.
export const REACTION_MAX_VISIBLE = 15
export const REACTION_LIFETIME_MS = 2000

// ─── Toasts / annonces ───────────────────────────────────────────────────────

export const ELIMINATION_TOAST_MS = 3000
export const FORFEIT_TOAST_MS = 3000
export const ACHIEVEMENT_TOAST_MS = 4500
// Annonce du vainqueur : délai d'apparition de l'étoile, durée totale de l'intro.
export const WINNER_INTRO_STAR_POP_DELAY_MS = 900
export const WINNER_INTRO_DURATION_MS = 3400

// ─── Panneau d'admin ─────────────────────────────────────────────────────────

export const ADMIN_DB_PAGE_SIZE = 50
