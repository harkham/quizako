// Page temporaire de prévisualisation visuelle du Mode Plateau — NE PAS COMMITTER.
import { useState } from 'react'
import BoardScreen, { type BoardQuiz } from '../screens/BoardScreen'
import Background from '../components/Background'
import type { BoardView, Player, TileType } from '../screens/types'

const tiles: TileType[] = [
  'quiz_sciences', 'trap', 'quiz_histoire', 'quiz_musique', 'steal', 'rocket',
  'quiz_geographie', 'quiz_sport', 'trap', 'mystery', 'quiz_sciences', 'steal',
  'rocket', 'quiz_musique', 'trap', 'quiz_histoire', 'quiz_geographie', 'quiz_sport',
  'steal', 'quiz_sciences', 'quiz_histoire', 'quiz_geographie', 'quiz_musique', 'quiz_sport',
]

const players: Player[] = [
  { userId: 1, pseudo: 'Fabien', avatar: 'fox', score: 0, connected: true, winStreak: 0, totalScore: 0, streak: 0 },
  { userId: 2, pseudo: 'Léa', avatar: 'cat', score: 0, connected: true, winStreak: 0, totalScore: 0, streak: 0 },
  { userId: 3, pseudo: 'Marco', avatar: 'owl', score: 0, connected: true, winStreak: 0, totalScore: 0, streak: 0 },
  { userId: 4, pseudo: 'Zoé', avatar: 'bee', score: 0, connected: false, winStreak: 0, totalScore: 0, streak: 0 },
]

const board: BoardView = {
  tiles,
  positions: { 1: 7, 2: 3, 3: 12, 4: 0 },
  timeBanks: { 1: 34_000, 2: 21_000, 3: 47_000, 4: 12_000 },
  turnOrder: [1, 2, 3, 4],
  currentTurnIdx: 0,
  finishedOrder: [],
  phase: 'roll',
  deadline: Date.now() + 12_000,
}

const QUESTION_TEXT = 'Quelle capitale asiatique abrite le quartier d’affaires de Shinjuku ?'

const quizStates: Record<string, BoardQuiz | null> = {
  plateau: null,
  question: { kind: 'question', theme: 'geographie', text: QUESTION_TEXT, activeUserId: 1, deadline: Date.now() + 3_600_000 },
  'question (spectateur)': {
    kind: 'question',
    theme: 'histoire',
    text: QUESTION_TEXT,
    activeUserId: 2,
    deadline: Date.now() + 3_600_000,
  },
  repêchage: {
    kind: 'steal',
    theme: 'sciences',
    text: QUESTION_TEXT,
    activeUserId: 2,
    deadline: Date.now() + 3_600_000,
    activeText: 'Pékin',
    attemptedUserIds: [3],
  },
  'résultat +10s': {
    kind: 'result',
    theme: 'sport',
    text: QUESTION_TEXT,
    activeUserId: 1,
    activeCorrect: true,
    deltaMs: 10_000,
    answer: 'Tokyo',
  },
  'résultat vol': {
    kind: 'result',
    theme: 'musique',
    text: QUESTION_TEXT,
    activeUserId: 1,
    activeCorrect: false,
    winnerUserId: 2,
    deltaMs: 0,
    stolenMs: 5_000,
    answer: 'Tokyo',
  },
  'résultat raté': {
    kind: 'result',
    theme: 'geographie',
    text: QUESTION_TEXT,
    activeUserId: 1,
    activeCorrect: false,
    deltaMs: 0,
    answer: 'Tokyo',
  },
}

export default function BoardPreview() {
  const [quizKey, setQuizKey] = useState('plateau')
  const [answerText, setAnswerText] = useState('')
  return (
    <>
      <Background />
      <div className="mx-auto max-w-5xl px-4 pt-4 pb-16">
        <div className="mb-4 flex flex-wrap justify-center gap-2">
          {Object.keys(quizStates).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setQuizKey(k)}
              className={`cursor-pointer rounded-lg border px-3 py-1 text-sm ${
                quizKey === k ? 'border-neon-cyan text-neon-cyan' : 'border-white/15 text-slate-400'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
        <BoardScreen
          board={board}
          players={players}
          myUserId={1}
          displayPositions={board.positions}
          displayTimeBanks={board.timeBanks}
          pendingRoll={null}
          quiz={quizStates[quizKey]}
          answerText={answerText}
          onAnswerText={setAnswerText}
          onRoll={() => {}}
          onRollProcessed={() => {}}
          onAnswer={() => setQuizKey('résultat +10s')}
          onStealAnswer={() => setQuizKey('résultat vol')}
        />
      </div>
    </>
  )
}
