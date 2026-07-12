// Page temporaire de prévisualisation visuelle du Mode Plateau — NE PAS COMMITTER.
import { useEffect, useState } from 'react'
import BoardScreen, { type BoardQuiz, type RolledEvent } from '../screens/BoardScreen'
import Background from '../components/Background'
import type { BoardView, Player, TileType } from '../screens/types'

const tiles: TileType[] = [
  'quiz_sciences', 'trap', 'quiz_histoire', 'quiz_musique', 'steal', 'rocket',
  'quiz_geographie', 'quiz_sport', 'trap', 'mystery', 'quiz_sciences', 'steal',
  'rocket', 'quiz_musique', 'trap', 'quiz_histoire', 'quiz_geographie', 'quiz_sport',
  'steal', 'quiz_sciences', 'quiz_histoire', 'quiz_geographie', 'quiz_musique', 'quiz_sport',
]

// Tailles de plateau des presets serveur (short/normal/long) avec leur plafond de banque, pour
// prévisualiser le serpentin et l'échelle des jauges à chaque taille.
const SIZE_OPTIONS = [
  { size: 24, maxBankMs: 90_000 },
  { size: 36, maxBankMs: 120_000 },
  { size: 48, maxBankMs: 150_000 },
] as const

const THEME_TILES: TileType[] = ['quiz_sciences', 'quiz_geographie', 'quiz_histoire', 'quiz_sport', 'quiz_musique']
const SPECIAL_TILES: TileType[] = ['trap', 'steal', 'rocket', 'trap', 'steal', 'mystery']

// Plateau factice déterministe pour les tailles étendues : cases spéciales espacées régulièrement,
// cases à question en rotation de thèmes (la vraie distribution vient du serveur).
function makeTiles(size: number): TileType[] {
  if (size === 24) return tiles
  const out: TileType[] = []
  let themeIdx = 0
  let specialIdx = 0
  for (let i = 0; i < size; i++) {
    if (i % 3 === 2) out.push(SPECIAL_TILES[specialIdx++ % SPECIAL_TILES.length])
    else out.push(THEME_TILES[themeIdx++ % THEME_TILES.length])
  }
  return out
}

const players: Player[] = [
  { userId: 1, pseudo: 'Fabien', avatar: 'fox', score: 0, connected: true, winStreak: 0, totalScore: 0, streak: 0 },
  { userId: 2, pseudo: 'Léa', avatar: 'cat', score: 0, connected: true, winStreak: 0, totalScore: 0, streak: 0 },
  { userId: 3, pseudo: 'Marco', avatar: 'owl', score: 0, connected: true, winStreak: 0, totalScore: 0, streak: 0 },
  { userId: 4, pseudo: 'Zoé', avatar: 'bee', score: 0, connected: false, winStreak: 0, totalScore: 0, streak: 0 },
]

function makeBoard(size: number): BoardView {
  return {
    tiles: makeTiles(size),
    positions: { 1: 7, 2: 3, 3: 12, 4: 0 },
    timeBanks: { 1: 34_000, 2: 21_000, 3: 47_000, 4: 12_000 },
    turnOrder: [1, 2, 3, 4],
    currentTurnIdx: 0,
    finishedOrder: [],
    phase: 'roll',
    deadline: Date.now() + 12_000,
  }
}

const board: BoardView = makeBoard(24)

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

// Scénarios de lancer pour prévisualiser l'overlay d'effet des cases non-question (le lancer
// complet est rejoué : dé, déplacement, puis carte d'effet).
const effectEvents: Record<string, RolledEvent> = {
  '💩 piège': { userId: 1, die: 2, from: 7, to: 9, tile: 'trap', effect: { type: 'trap', deltaMs: -5_000 }, timeBanks: board.timeBanks, auto: false },
  '💎 jackpot': { userId: 1, die: 4, from: 7, to: 11, tile: 'jackpot', effect: { type: 'jackpot', deltaMs: 15_000 }, timeBanks: board.timeBanks, auto: false },
  '🦝 vol': { userId: 1, die: 5, from: 7, to: 12, tile: 'steal', effect: { type: 'steal', deltaMs: 5_000, targetUserId: 3 }, timeBanks: board.timeBanks, auto: false },
  '🦝 vol raté': { userId: 1, die: 5, from: 7, to: 12, tile: 'steal', effect: { type: 'steal', deltaMs: 0 }, timeBanks: board.timeBanks, auto: false },
  '🚀 fusée → piège': { userId: 1, die: 6, from: 7, to: 13, tile: 'rocket', effect: { type: 'trap', deltaMs: -5_000, bounceTo: 15 }, timeBanks: board.timeBanks, auto: false },
  '🚀 bloquée': { userId: 1, die: 6, from: 7, to: 13, tile: 'rocket', effect: { type: 'rocket', deltaMs: 0 }, timeBanks: board.timeBanks, auto: false },
  '❓ mystère': { userId: 1, die: 3, from: 7, to: 10, tile: 'mystery', effect: { type: 'bonus_big', deltaMs: 10_000 }, timeBanks: board.timeBanks, auto: false },
}

export default function BoardPreview() {
  const [quizKey, setQuizKey] = useState('plateau')
  const [answerText, setAnswerText] = useState('')
  const [pendingRoll, setPendingRoll] = useState<RolledEvent | null>(null)
  const [sizeIdx, setSizeIdx] = useState(0)
  const { size, maxBankMs } = SIZE_OPTIONS[sizeIdx]
  const sizedBoard = size === 24 ? board : makeBoard(size)

  // `?effect=piège` (recherche partielle sur les clés) : déclenche le scénario au chargement,
  // pratique pour les captures d'écran automatisées.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('effect')
    if (!wanted) return
    const key = Object.keys(effectEvents).find((k) => k.includes(wanted))
    if (key) setPendingRoll(effectEvents[key])
  }, [])
  return (
    <>
      <Background />
      <div className="mx-auto max-w-5xl px-4 pt-4 pb-16">
        <div className="mb-2 flex flex-wrap justify-center gap-2">
          {SIZE_OPTIONS.map((o, i) => (
            <button
              key={o.size}
              type="button"
              onClick={() => setSizeIdx(i)}
              className={`cursor-pointer rounded-lg border px-3 py-1 text-sm ${
                sizeIdx === i ? 'border-neon-violet text-neon-violet' : 'border-white/15 text-slate-400'
              }`}
            >
              {o.size} cases
            </button>
          ))}
        </div>
        <div className="mb-2 flex flex-wrap justify-center gap-2">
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
        <div className="mb-4 flex flex-wrap justify-center gap-2">
          {Object.entries(effectEvents).map(([k, ev]) => (
            <button
              key={k}
              type="button"
              disabled={pendingRoll !== null}
              onClick={() => {
                setQuizKey('plateau')
                setPendingRoll(ev)
              }}
              className="cursor-pointer rounded-lg border border-white/15 px-3 py-1 text-sm text-slate-400 disabled:opacity-40"
            >
              {k}
            </button>
          ))}
        </div>
        <BoardScreen
          board={sizedBoard}
          players={players}
          myUserId={1}
          maxBankMs={maxBankMs}
          displayPositions={sizedBoard.positions}
          displayTimeBanks={sizedBoard.timeBanks}
          pendingRoll={pendingRoll}
          quiz={quizStates[quizKey]}
          answerText={answerText}
          onAnswerText={setAnswerText}
          onRoll={() => {}}
          onRollProcessed={() => setPendingRoll(null)}
          onAnswer={() => setQuizKey('résultat +10s')}
          onStealAnswer={() => setQuizKey('résultat vol')}
        />
      </div>
    </>
  )
}
