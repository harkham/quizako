export type Player = { userId: number; pseudo: string; score: number; connected: boolean }

export type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'validating' | 'reveal' | 'finished' | 'failed'
  hostUserId: number
  mode: 'normal' | 'survival'
  numQuestions: number
  currentIndex: number
  players: Player[]
  initialMs?: number
  survivors?: number[]
  playerRemainingMs?: Record<number, number>
  question?: { index: number; total: number; text: string; remainingMs: number }
  answeredUserIds?: number[]
  pendingValidation?: PendingAnswer[]
  canonicalAnswer?: string
  error?: string
}

export type PendingAnswer = { userId: number; pseudo: string; text: string }

export type QuestionResult = {
  index: number
  answer: string
  results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[]
  ranking: { userId: number; pseudo: string; score: number; rank: number }[]
  fastest?: { userId: number; pseudo: string; responseMs: number }
  isLast: boolean
}

export type Ranking = { userId: number; pseudo: string; score: number; rank: number }[]

export type Award = { userId: number; pseudo: string; title: string; reason: string }

export type QuestionReview = {
  index: number
  text: string
  answer: string
  answers: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[]
}
