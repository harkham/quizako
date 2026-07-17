export type Player = {
  userId: number
  pseudo: string
  avatar: string
  score: number
  connected: boolean
  winStreak: number
  totalScore: number
  streak: number
}

export type JokerId = 'first_letter' | 'extra_time' | 'lone_wolf'

// Mode Plateau : types partagés avec le contrat serveur (server/src/board.ts / gameManager.ts).
// Un thème de case est identifié par une clé normalisée (libellé sans accents, en minuscules) :
// les 5 presets ci-dessous, ou un thème libre saisi par l'hôte.
export type BoardTheme = string
export type BoardThemeDef = { key: BoardTheme; label: string }
export const PRESET_BOARD_THEMES: BoardThemeDef[] = [
  { key: 'sciences', label: 'Sciences' },
  { key: 'geographie', label: 'Géographie' },
  { key: 'histoire', label: 'Histoire' },
  { key: 'sport', label: 'Sport' },
  { key: 'musique', label: 'Musique' },
]
// Clé normalisée d'un libellé de thème — MÊME normalisation que normalizeText côté serveur.
export function themeKey(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}
// Presets et plafonds déplacés dans config.ts ; ré-exportés ici pour les importeurs historiques.
import { BOARD_SIZE_PRESETS, CLOCK_PRESETS } from '../config'
export { MAX_TIME_BANK_MS, BOARD_SIZE_PRESETS, CLOCK_PRESETS } from '../config'
export type BoardSizeKey = (typeof BOARD_SIZE_PRESETS)[number]['key']
export type ClockPresetKey = (typeof CLOCK_PRESETS)[number]['key']

// Mode Chrono (pendule d'échecs) : projection publique de l'état du serveur. `question` est
// broadcastée à tous (un seul joueur répond, les autres regardent), `endsAt` est le deadline
// absolu du joueur actif (absent en pause), les banques des autres joueurs sont figées.
export type ClockView = {
  turnOrder: number[]
  activeUserId: number
  remainingMs: Record<number, number>
  endsAt?: number
  eliminatedUserIds: number[]
  question?: { idx: number; text: string }
  paused: boolean
}
export type TileType =
  | `quiz_${string}`
  | 'bonus_small'
  | 'bonus_big'
  | 'jackpot'
  | 'trap'
  | 'steal'
  | 'rocket'
  | 'mystery'

export type BoardView = {
  tiles: TileType[]
  positions: Record<number, number>
  timeBanks: Record<number, number>
  turnOrder: number[]
  currentTurnIdx: number
  finishedOrder: number[]
  phase: 'roll' | 'question' | 'steal'
  deadline?: number
  question?: { theme: BoardTheme; text: string; activeUserId: number; attemptedUserIds: number[] }
}

// Quiz final simultané : questionnaire commun à tous les joueurs, chacun avec son propre chrono.
// `question` est TOUJOURS celle du joueur courant (le serveur cible les envois) — jamais celle
// d'un adversaire.
export type RunView = {
  endsAt: Record<number, number>
  pausedUserIds: number[]
  finishedUserIds: number[]
  question?: { idx: number; text: string }
  correctCount: Record<number, number>
  bestStreak: Record<number, number>
  currentStreak: Record<number, number>
}

export type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'reveal' | 'finished' | 'failed' | 'board' | 'run_intro' | 'run' | 'clock'
  hostUserId: number
  mode: 'normal' | 'survival' | 'board' | 'clock'
  numQuestions: number
  currentIndex: number
  players: Player[]
  survivors?: number[]
  livesTotal?: number
  playerLives?: Record<number, number>
  question?: { index: number; total: number; text: string; remainingMs: number; totalMs: number; imageUrl?: string }
  answeredUserIds?: number[]
  votes?: VoteView[]
  error?: string
  jokerUsesLeft?: Partial<Record<JokerId, number>>
  // Mode 'board' : thèmes des cases à question choisis par l'hôte (affichés dès le lobby).
  boardThemes?: BoardThemeDef[]
  // Mode 'board' : nombre de cases et plafond de banque du preset choisi (dès le lobby).
  boardSize?: number
  boardMaxBankMs?: number
  board?: BoardView
  run?: RunView
  // Mode 'clock' : banque de temps de départ (dès le lobby) et état de la pendule.
  clockInitialMs?: number
  clock?: ClockView
}

export type VoteView = {
  authorUserId: number
  pseudo: string
  avatar: string
  text: string
  yes: number
  no: number
  voted: boolean
}

export type QuestionResult = {
  index: number
  answer: string
  results: {
    userId: number
    pseudo: string
    avatar: string
    text: string
    correct: boolean | null
    points: number
    forfeited: boolean
    responseMs: number | null
    bonus: number
    streak: number
  }[]
  ranking: { userId: number; pseudo: string; avatar: string; score: number; rank: number; winStreak: number; streak: number }[]
  fastest?: { userId: number; pseudo: string; avatar: string; responseMs: number }
  isLast: boolean
  provisionalRanking: boolean
  votes: VoteView[]
  playerLives?: Record<number, number>
  survivors?: number[]
}

export type Ranking = {
  userId: number
  pseudo: string
  avatar: string
  score: number
  // Mode plateau uniquement : bonnes réponses du quiz final, critère réel du classement —
  // affiché sur le podium à la place des points.
  correctCount?: number
  rank: number
  winStreak: number
  streak: number
  xpBefore: number
  xpAfter: number
}[]

export type Award = { userId: number; pseudo: string; avatar: string; title: string; reason: string }

export type QuestionReview = {
  index: number
  text: string
  answer: string
  answers: { userId: number; pseudo: string; avatar: string; text: string; correct: boolean; points: number }[]
}
