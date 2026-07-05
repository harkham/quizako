export type Player = { userId: number; pseudo: string; score: number; connected: boolean }

export type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'reveal' | 'finished' | 'failed'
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
  votes?: VoteView[]
  error?: string
}

export type VoteView = {
  authorUserId: number
  pseudo: string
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
    text: string
    correct: boolean | null
    points: number
    forfeited: boolean
  }[]
  ranking: { userId: number; pseudo: string; score: number; rank: number }[]
  fastest?: { userId: number; pseudo: string; responseMs: number }
  isLast: boolean
  provisionalRanking: boolean
  votes: VoteView[]
}

export type Ranking = { userId: number; pseudo: string; score: number; rank: number }[]

export type Award = { userId: number; pseudo: string; title: string; reason: string }

export type QuestionReview = {
  index: number
  text: string
  answer: string
  answers: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[]
}
