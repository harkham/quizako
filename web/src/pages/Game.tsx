import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useNavigate, useBlocker } from 'react-router-dom'
import { AnimatePresence, m } from 'motion/react'
import { socket, emitAck } from '../socket'
import { useAuth } from '../auth'
import { tick, ding, fanfare, combo, buzz, runEndHorn, isMuted, setMuted } from '../sound'
import NeonButton from '../components/NeonButton'
import ReactionBar from '../components/ReactionBar'
import ReactionOverlay from '../components/ReactionOverlay'
import EliminationToast from '../components/EliminationToast'
import ForfeitToast from '../components/ForfeitToast'
import AchievementToast from '../components/AchievementToast'
import Loading from '../components/Loading'
import GeneratingScreen from '../screens/GeneratingScreen'
import FailedScreen from '../screens/FailedScreen'
import LobbyScreen from '../screens/LobbyScreen'
import QuestionScreen from '../screens/QuestionScreen'
import RevealScreen from '../screens/RevealScreen'
import FinishedScreen from '../screens/FinishedScreen'
import BoardScreen, { type BoardQuiz, type RolledEvent } from '../screens/BoardScreen'
import RunIntroScreen from '../screens/RunIntroScreen'
import RunScreen, { type FinishedRun, type VerdictEvent } from '../screens/RunScreen'
import ClockScreen, { type ClockVerdict } from '../screens/ClockScreen'
import type { Award, GameState, JokerId, Player, QuestionResult, QuestionReview, Ranking, VoteView } from '../screens/types'
import { FORFEIT_HIDDEN_DELAY_MS, RUN_RECAP_MS } from '../config'

const LEAVE_CONFIRM_MESSAGE = 'Quitter mettra fin à la partie pour tous les joueurs. Continuer ?'

export default function Game() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()
  const [state, setState] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [question, setQuestion] = useState<{
    index: number
    total: number
    text: string
    endsAt: number
    totalMs: number
    imageUrl?: string
  } | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [answerText, setAnswerText] = useState('')
  const [answered, setAnswered] = useState(false)
  const [answeredCount, setAnsweredCount] = useState(0)
  const [answeredIds, setAnsweredIds] = useState<number[]>([])
  const [votes, setVotes] = useState<VoteView[]>([])
  const [result, setResult] = useState<QuestionResult | null>(null)
  const [podium, setPodium] = useState<Ranking | null>(null)
  const [review, setReview] = useState<QuestionReview[] | null>(null)
  const [awards, setAwards] = useState<Award[] | null>(null)
  const [awardsFailed, setAwardsFailed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const [muted, setMutedState] = useState(isMuted())
  const lastTickSecond = useRef(-1)
  const [playerLives, setPlayerLives] = useState<Record<number, number>>({})
  const [jokerHint, setJokerHint] = useState<string | null>(null)
  const [loneWolfActive, setLoneWolfActive] = useState(false)
  const [disconnected, setDisconnected] = useState(false)

  // --- Mode Plateau -------------------------------------------------------------------------
  // Affichage « au repos » du plateau (positions/banques) : ne bouge qu'une fois l'animation
  // d'un lancer entièrement jouée, pour ne jamais faire téléporter un pion ni sauter d'événement
  // en cas de rafale (plusieurs lancers auto AFK/déco enchaînés par le serveur).
  const [boardDisplay, setBoardDisplay] = useState<{ positions: Record<number, number>; timeBanks: Record<number, number> } | null>(
    null
  )
  const [rollQueue, setRollQueue] = useState<RolledEvent[]>([])
  const [pendingRoll, setPendingRoll] = useState<RolledEvent | null>(null)
  // Question de case (case à thème) : question du joueur actif, repêchage, puis bannière de
  // résultat auto-effacée. Null hors de ces sous-phases.
  const [boardQuiz, setBoardQuiz] = useState<BoardQuiz | null>(null)
  const quizResultTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const finishedBonusRef = useRef<Record<number, { rank: number; bonusMs: number }>>({})
  const [lastVerdict, setLastVerdict] = useState<VerdictEvent | null>(null)
  const [finishedRuns, setFinishedRuns] = useState<FinishedRun[]>([])
  const [runRecap, setRunRecap] = useState<FinishedRun | null>(null)
  const [runEndsAt, setRunEndsAt] = useState<number | null>(null)
  const [runRemaining, setRunRemaining] = useState(0)
  const [runPaused, setRunPaused] = useState(false)

  // --- Mode Chrono --------------------------------------------------------------------------
  // Chrono cosmétique du joueur actif (recalculé depuis le deadline absolu, comme les runs) et
  // dernier verdict affiché (question broadcastée : tout le monde voit les tentatives).
  const [clockEndsAt, setClockEndsAt] = useState<number | null>(null)
  const [clockRemaining, setClockRemaining] = useState(0)
  const [clockPaused, setClockPaused] = useState(false)
  const [clockVerdict, setClockVerdict] = useState<ClockVerdict | null>(null)
  const playersRef = useRef<Player[]>([])
  const userIdRef = useRef<number | null>(null)
  const rollBusyRef = useRef(false)
  const recapBusyRef = useRef(false)
  const deferredQueueRef = useRef<(() => void)[]>([])
  const recapTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const modeRef = useRef<GameState['mode'] | undefined>(undefined)
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout>>()

  const isHost = state !== null && user !== null && state.hostUserId === user.id
  playersRef.current = state?.players ?? []
  userIdRef.current = user?.id ?? null
  rollBusyRef.current = pendingRoll !== null || rollQueue.length > 0
  recapBusyRef.current = runRecap !== null
  modeRef.current = state?.mode

  // Applique les transitions serveur (run_intro, tick_sync, question, fin de partie) uniquement
  // une fois qu'il n'y a plus ni animation de lancer en cours, ni récap de fin de run affiché —
  // évite de couper brutalement un moment dramatique par l'événement serveur suivant. File FIFO
  // et non slot unique : le serveur enchaîne run:intro puis (4 s plus tard) run:tick_sync et
  // run:question sans attendre le client ; si l'animation du dernier lancer dépasse ces 4 s, ces
  // événements doivent s'appliquer APRÈS l'intro différée, dans l'ordre d'arrivée — sinon
  // tick_sync passe en statut 'run' sans state.run, la question est jetée, et l'intro différée
  // écrase ensuite le statut : partie bloquée sur l'écran d'intro.
  const tryFlushDeferred = () => {
    while (!rollBusyRef.current && !recapBusyRef.current) {
      const action = deferredQueueRef.current.shift()
      if (!action) return
      action()
    }
  }
  const deferAction = (action: () => void) => {
    deferredQueueRef.current.push(action)
    tryFlushDeferred()
  }

  useEffect(() => {
    // game:state n'est jamais broadcasté pendant status === 'question' ;
    // si ça change un jour, penser à synchroniser answeredIds ici aussi.
    const onState = (s: GameState) => {
      setState(s)
      setVotes(s.votes ?? [])
    }
    const onGeneration = (p: { status: string; error?: string }) =>
      setState((s) => (s ? { ...s, status: p.status === 'failed' ? 'failed' : 'generating', error: p.error } : s))
    const onLobby = (p: { players: Player[] }) => setState((s) => (s ? { ...s, players: p.players } : s))
    const onQuestionStart = (q: {
      index: number
      total: number
      text: string
      durationMs: number
      playerLives?: Record<number, number>
      imageUrl?: string
    }) => {
      if (q.imageUrl) { const img = new Image(); img.src = q.imageUrl }
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + q.durationMs, totalMs: q.durationMs, imageUrl: q.imageUrl })
      if (q.playerLives) setPlayerLives(q.playerLives)
      setAnswered(false)
      setAnswerText('')
      setAnsweredCount(0)
      setAnsweredIds([])
      lastTickSecond.current = -1
      setResult(null)
      setJokerHint(null)
      setLoneWolfActive(false)
      setState((s) => (s ? { ...s, status: 'question' } : s))
      setTimeout(() => inputRef.current?.focus(), 400)
    }
    const onAnswerReceived = (p: { userId: number; answeredCount: number }) => {
      setAnsweredCount(p.answeredCount)
      setAnsweredIds((ids) => (ids.includes(p.userId) ? ids : [...ids, p.userId]))
    }
    const onResult = (r: QuestionResult) => {
      const mine = r.results.find((x) => x.userId === user?.id)
      if (mine?.correct) {
        ding()
        if (mine.bonus > 0) combo(mine.streak)
      }
      // Retour haptique au reveal (mobile) ; rien tant que la réponse est en vote (correct === null).
      if (mine?.correct === true) navigator.vibrate?.(80)
      else if (mine?.correct === false) navigator.vibrate?.([40, 60, 40])
      setResult(r)
      setVotes(r.votes)
      if (r.playerLives) setPlayerLives(r.playerLives)
      setState((s) => (s ? { ...s, status: 'reveal', ...(r.survivors && { survivors: r.survivors }) } : s))
    }
    const onVoteTally = (p: { authorUserId: number; yes: number; no: number }) =>
      setVotes((vs) => vs.map((v) => (v.authorUserId === p.authorUserId ? { ...v, yes: p.yes, no: p.no } : v)))
    const onVoteResult = (p: {
      authorUserId: number
      accepted: boolean
      points: number
      bonus: number
      streak: number
      ranking: Ranking
      playerLives?: Record<number, number>
      survivors?: number[]
      isLast?: boolean
    }) => {
      setVotes((vs) => vs.filter((v) => v.authorUserId !== p.authorUserId))
      if (p.playerLives) setPlayerLives(p.playerLives)
      if (p.survivors) setState((s) => (s ? { ...s, survivors: p.survivors } : s))
      if (p.authorUserId === user?.id && p.accepted && p.bonus > 0) combo(p.streak)
      setResult((r) =>
        r
          ? {
              ...r,
              ranking: p.ranking,
              ...(p.isLast !== undefined && { isLast: p.isLast }),
              results: r.results.map((x) =>
                x.userId === p.authorUserId
                  ? { ...x, correct: p.accepted, points: p.points, bonus: p.bonus, streak: p.streak }
                  : x
              ),
            }
          : r
      )
    }
    const onFinished = (p: { ranking: Ranking; review: QuestionReview[] }) => {
      const apply = () => {
        fanfare()
        setPodium(p.ranking)
        setReview(p.review)
        setState((s) => (s ? { ...s, status: 'finished' } : s))
        void refreshUser()
      }
      if (modeRef.current === 'board') {
        // Pas d'awards IA pour ce mode (hors scope V1, cf. finishGame côté serveur qui ne les
        // déclenche jamais) : sans ça, FinishedScreen resterait bloqué sur « le jury délibère ».
        setAwards([])
        deferAction(apply)
      } else if (modeRef.current === 'clock') {
        // Pas d'awards IA non plus (cf. finishGame), mais rien à différer : aucune animation
        // de plateau à laisser se terminer.
        setAwards([])
        apply()
      } else {
        apply()
      }
    }
    const onAwards = (p: { awards: Award[] }) => setAwards(p.awards)
    const onAwardsFailed = () => setAwardsFailed(true)
    const onEliminated = (p: { userIds: number[]; remaining: number }) =>
      setState((s) => (s && s.survivors ? { ...s, survivors: s.survivors.filter((id) => !p.userIds.includes(id)) } : s))
    const onJokerUsed = (p: { jokerId: JokerId; hint?: string; usesLeft: number }) => {
      if (p.jokerId === 'first_letter') setJokerHint(p.hint ?? null)
      if (p.jokerId === 'lone_wolf') setLoneWolfActive(true)
      setState((s) => (s ? { ...s, jokerUsesLeft: { ...s.jokerUsesLeft, [p.jokerId]: p.usesLeft } } : s))
    }
    // Bonus « Cavalier seul » réglé après clôture de la question (et des votes) : met à jour le
    // classement et ajoute le bonus aux points de la réponse concernée, comme onVoteResult.
    const onRarityBonus = (p: { userId: number; bonus: number; correctCount: number; ranking: Ranking }) => {
      setResult((r) =>
        r
          ? {
              ...r,
              ranking: p.ranking,
              results: r.results.map((x) => (x.userId === p.userId ? { ...x, points: x.points + p.bonus } : x)),
            }
          : r
      )
    }
    const onTimeExtended = (p: { remainingMs: number; totalMs: number }) =>
      setQuestion((q) => (q ? { ...q, endsAt: Date.now() + p.remainingMs, totalMs: p.totalMs } : q))

    // --- Mode Plateau : phase plateau -----------------------------------------------------
    const onBoardTurn = (p: { userId: number; deadline: number }) => {
      setState((s) => {
        if (!s) return s
        if (!s.board) {
          // Premier board:turn de la phase : le layout complet (cases/positions/banques) n'est
          // jamais broadcasté, seul un resync via game:join le fournit (getState()).
          void join()
          return s
        }
        const currentTurnIdx = s.board.turnOrder.indexOf(p.userId)
        return {
          ...s,
          status: 'board',
          board: { ...s.board, currentTurnIdx: currentTurnIdx >= 0 ? currentTurnIdx : s.board.currentTurnIdx, deadline: p.deadline },
        }
      })
    }
    const onBoardRolled = (ev: RolledEvent) => {
      // Marque l'animation occupée immédiatement (sans attendre le re-rendu qui recalcule le
      // ref) : un run:intro reçu dans la foulée doit se mettre en file, pas s'appliquer.
      rollBusyRef.current = true
      setRollQueue((q) => [...q, ev])
    }

    // --- Questions de case (cases à thème) --------------------------------------------------
    const onBoardQuestion = (p: { userId: number; theme: BoardQuiz['theme']; text: string; deadline: number }) => {
      clearTimeout(quizResultTimerRef.current)
      setBoardQuiz({ kind: 'question', theme: p.theme, text: p.text, activeUserId: p.userId, deadline: p.deadline })
      setAnswerText('')
    }
    const onBoardStealStart = (p: {
      activeUserId: number
      activeText: string
      theme: BoardQuiz['theme']
      deadline: number
      eligibleUserIds: number[]
    }) => {
      buzz()
      setBoardQuiz((q) =>
        q
          ? {
              kind: 'steal',
              theme: p.theme,
              text: q.text,
              activeUserId: p.activeUserId,
              deadline: p.deadline,
              activeText: p.activeText,
              attemptedUserIds: [],
            }
          : q
      )
      setAnswerText('')
    }
    const onBoardStealAttempted = (p: { userId: number }) =>
      setBoardQuiz((q) =>
        q && q.kind === 'steal' ? { ...q, attemptedUserIds: [...q.attemptedUserIds, p.userId] } : q
      )
    const onBoardQuestionResult = (p: {
      theme: BoardQuiz['theme']
      activeUserId: number
      activeCorrect: boolean
      winnerUserId?: number
      deltaMs: number
      stolenMs?: number
      answer: string
      timeBanks: Record<number, number>
    }) => {
      if (p.activeCorrect) ding()
      else if (p.winnerUserId !== undefined) fanfare()
      setBoardQuiz((q) =>
        q
          ? {
              kind: 'result',
              theme: p.theme,
              text: q.text,
              activeUserId: p.activeUserId,
              activeCorrect: p.activeCorrect,
              winnerUserId: p.winnerUserId,
              deltaMs: p.deltaMs,
              stolenMs: p.stolenMs,
              answer: p.answer,
            }
          : q
      )
      setBoardDisplay((d) => (d ? { ...d, timeBanks: p.timeBanks } : d))
      setState((s) => (s && s.board ? { ...s, board: { ...s.board, timeBanks: p.timeBanks, phase: 'roll' } } : s))
      clearTimeout(quizResultTimerRef.current)
      quizResultTimerRef.current = setTimeout(() => setBoardQuiz(null), 3_000)
    }
    const onBoardQuestionSkipped = () => {
      // Pool de questions vide côté serveur : la case reste muette, le tour passe — rien à animer.
    }

    const onBoardFinishedPlayer = (p: { userId: number; rank: number; bonusMs: number }) => {
      finishedBonusRef.current[p.userId] = { rank: p.rank, bonusMs: p.bonusMs }
      setState((s) => (s && s.board ? { ...s, board: { ...s.board, finishedOrder: [...s.board.finishedOrder, p.userId] } } : s))
    }
    const onBoardPhaseEnd = (p: { timeBanks: Record<number, number> }) => {
      setBoardDisplay((d) => (d ? { ...d, timeBanks: p.timeBanks } : d))
      setState((s) => (s && s.board ? { ...s, board: { ...s.board, timeBanks: p.timeBanks } } : s))
    }

    // --- Mode Plateau : quiz final simultané -------------------------------------------------
    // Un seul run:intro pour tout le monde, puis chaque joueur reçoit SES événements en ciblé
    // (run:question / run:verdict / run:tick_sync / run:paused / run:resumed) — le questionnaire
    // est commun, le serveur ne broadcast jamais son contenu. Seuls run:progress et run:end
    // (sans contenu de question) sont diffusés à tous pour suivre les adversaires.
    const onRunIntro = (p: { timeBanks: Record<number, number> }) => {
      const apply = () => {
        setAnswerText('')
        setLastVerdict(null)
        setRunPaused(false)
        setRunEndsAt(null)
        setFinishedRuns([])
        setState((s) =>
          s
            ? {
                ...s,
                status: 'run_intro',
                board: s.board ? { ...s.board, timeBanks: p.timeBanks } : s.board,
                run: {
                  endsAt: {},
                  pausedUserIds: [],
                  finishedUserIds: [],
                  question: undefined,
                  correctCount: {},
                  bestStreak: {},
                  currentStreak: {},
                },
              }
            : s
        )
      }
      deferAction(apply)
    }
    // tick_sync et question suivent run:intro de 4 s côté serveur : ils passent par la même file
    // différée pour ne jamais s'appliquer avant l'intro si l'animation du dernier lancer traîne.
    const onRunTickSync = (p: { endsAt: number }) =>
      deferAction(() => {
        setRunEndsAt(p.endsAt)
        setState((s) => (s && s.status !== 'run' ? { ...s, status: 'run' } : s))
      })
    const onRunQuestion = (p: { idx: number; text: string }) =>
      deferAction(() => {
        setAnswerText('')
        setState((s) => (s && s.run ? { ...s, run: { ...s.run, question: { idx: p.idx, text: p.text } } } : s))
        setTimeout(() => inputRef.current?.focus(), 50)
      })
    // Verdict ciblé : toujours le mien (le serveur ne l'envoie qu'à l'auteur de la réponse).
    const onRunVerdict = (p: VerdictEvent) => {
      if (p.correct) {
        ding()
        if (p.comboBonusMs) combo(p.streak)
      } else {
        buzz()
      }
      setLastVerdict(p)
      setState((s) =>
        s && s.run
          ? {
              ...s,
              run: {
                ...s.run,
                correctCount: { ...s.run.correctCount, [p.userId]: p.correctCount },
                bestStreak: { ...s.run.bestStreak, [p.userId]: Math.max(s.run.bestStreak[p.userId] ?? 0, p.streak) },
                currentStreak: { ...s.run.currentStreak, [p.userId]: p.streak },
              },
            }
          : s
      )
    }
    // Progression broadcastée (sans contenu) : alimente les jauges des adversaires.
    const onRunProgress = (p: { userId: number; correctCount: number; streak: number }) => {
      setState((s) =>
        s && s.run
          ? {
              ...s,
              run: {
                ...s.run,
                correctCount: { ...s.run.correctCount, [p.userId]: p.correctCount },
                bestStreak: { ...s.run.bestStreak, [p.userId]: Math.max(s.run.bestStreak[p.userId] ?? 0, p.streak) },
                currentStreak: { ...s.run.currentStreak, [p.userId]: p.streak },
              },
            }
          : s
      )
    }
    const onRunPaused = () => setRunPaused(true)
    const onRunResumed = (p: { endsAt: number }) => {
      setRunPaused(false)
      setRunEndsAt(p.endsAt)
    }
    const onRunEnd = (p: { userId: number; correctCount: number; bestStreak: number }) => {
      const pl = playersRef.current.find((x) => x.userId === p.userId)
      const entry: FinishedRun = {
        userId: p.userId,
        pseudo: pl?.pseudo ?? '?',
        avatar: pl?.avatar ?? '',
        correctCount: p.correctCount,
        bestStreak: p.bestStreak,
      }
      setFinishedRuns((fr) => (fr.some((f) => f.userId === p.userId) ? fr : [...fr, entry]))
      setState((s) =>
        s && s.run
          ? {
              ...s,
              run: {
                ...s.run,
                finishedUserIds: s.run.finishedUserIds.includes(p.userId)
                  ? s.run.finishedUserIds
                  : [...s.run.finishedUserIds, p.userId],
                // Chrono écoulé : ma question en cours ne doit plus s'afficher ni être forfaitable.
                question: p.userId === userIdRef.current ? undefined : s.run.question,
              },
            }
          : s
      )
      // Le récap plein écran (et son klaxon) ne concerne que MA fin de chrono : les adversaires
      // jouent encore sur leur propre quiz, pas question de le leur masquer.
      if (p.userId !== userIdRef.current) return
      runEndHorn()
      setRunRecap(entry)
      clearTimeout(recapTimerRef.current)
      recapTimerRef.current = setTimeout(() => {
        setRunRecap(null)
        // recapBusyRef n'est mis à jour qu'au rendu suivant : on le force ici pour que
        // tryFlushDeferred (appelé dans la foulée, avant tout re-rendu) voie l'état à jour.
        recapBusyRef.current = false
        tryFlushDeferred()
      }, RUN_RECAP_MS)
    }

    // --- Mode Chrono ------------------------------------------------------------------------
    // Tous les événements sont broadcastés (un seul joueur répond, les autres regardent) ; la
    // reprise après pause repasse par clock:turn, il n'y a pas de clock:resumed.
    const onClockTurn = (p: { userId: number; endsAt: number; remainingMs: Record<number, number> }) => {
      setState((s) => {
        if (!s) return s
        if (!s.clock) {
          // Premier clock:turn de la partie : l'état complet (ordre des tours, banques) n'est
          // jamais broadcasté, seul un resync via game:join le fournit (comme board:turn).
          void join()
          return s
        }
        return {
          ...s,
          status: 'clock',
          clock: {
            ...s.clock,
            activeUserId: p.userId,
            remainingMs: p.remainingMs,
            endsAt: p.endsAt,
            question: undefined,
            paused: false,
          },
        }
      })
      setClockEndsAt(p.endsAt)
      setClockRemaining(Math.max(0, p.endsAt - Date.now()))
      setClockPaused(false)
      setAnswerText('')
    }
    const onClockQuestion = (p: { userId: number; idx: number; text: string }) => {
      setAnswerText('')
      setState((s) => (s && s.clock ? { ...s, clock: { ...s.clock, question: { idx: p.idx, text: p.text } } } : s))
      if (p.userId === userIdRef.current) setTimeout(() => inputRef.current?.focus(), 50)
    }
    const onClockVerdict = (p: ClockVerdict & { remainingMs: Record<number, number> }) => {
      if (p.correct) ding()
      else if (p.userId === userIdRef.current) buzz()
      setClockVerdict(p)
      setState((s) => (s && s.clock ? { ...s, clock: { ...s.clock, remainingMs: p.remainingMs } } : s))
    }
    const onClockEliminated = (p: { userId: number; answer?: string; remainingMs: Record<number, number> }) => {
      if (p.userId === userIdRef.current) runEndHorn()
      // Question brûlée par l'élimination : sa réponse est révélée façon verdict.
      if (p.answer) setClockVerdict({ userId: p.userId, text: '', correct: false, answer: p.answer, timeout: true })
      setState((s) =>
        s && s.clock
          ? {
              ...s,
              clock: {
                ...s.clock,
                remainingMs: p.remainingMs,
                question: undefined,
                eliminatedUserIds: s.clock.eliminatedUserIds.includes(p.userId)
                  ? s.clock.eliminatedUserIds
                  : [...s.clock.eliminatedUserIds, p.userId],
              },
            }
          : s
      )
    }
    const onClockPaused = () => setClockPaused(true)

    // L'hôte a quitté : le serveur a fermé la partie, on renvoie tout le monde au menu.
    const onClosed = () => navigate('/', { replace: true })

    socket.on('game:state', onState)
    socket.on('generation:status', onGeneration)
    socket.on('lobby:update', onLobby)
    socket.on('question:start', onQuestionStart)
    socket.on('answer:received', onAnswerReceived)
    socket.on('question:result', onResult)
    socket.on('vote:tally', onVoteTally)
    socket.on('vote:result', onVoteResult)
    socket.on('game:finished', onFinished)
    socket.on('awards:ready', onAwards)
    socket.on('awards:failed', onAwardsFailed)
    socket.on('player:eliminated', onEliminated)
    socket.on('joker:used', onJokerUsed)
    socket.on('joker:rarity_bonus', onRarityBonus)
    socket.on('question:time_extended', onTimeExtended)
    socket.on('board:turn', onBoardTurn)
    socket.on('board:rolled', onBoardRolled)
    socket.on('board:question', onBoardQuestion)
    socket.on('board:steal_start', onBoardStealStart)
    socket.on('board:steal_attempted', onBoardStealAttempted)
    socket.on('board:question_result', onBoardQuestionResult)
    socket.on('board:question_skipped', onBoardQuestionSkipped)
    socket.on('board:finished_player', onBoardFinishedPlayer)
    socket.on('board:phase_end', onBoardPhaseEnd)
    socket.on('run:intro', onRunIntro)
    socket.on('run:tick_sync', onRunTickSync)
    socket.on('run:question', onRunQuestion)
    socket.on('run:verdict', onRunVerdict)
    socket.on('run:progress', onRunProgress)
    socket.on('run:paused', onRunPaused)
    socket.on('run:resumed', onRunResumed)
    socket.on('run:end', onRunEnd)
    socket.on('clock:turn', onClockTurn)
    socket.on('clock:question', onClockQuestion)
    socket.on('clock:verdict', onClockVerdict)
    socket.on('clock:eliminated', onClockEliminated)
    socket.on('clock:paused', onClockPaused)
    socket.on('game:closed', onClosed)

    // (Re)join : récupère l'état courant (gère aussi le refresh de la page et la reconnexion)
    const join = () =>
      emitAck<{ ok: boolean; state: GameState }>('game:join', { code })
        .then((res) => {
          setState(res.state)
          if (res.state.status === 'question' && res.state.question) {
            setQuestion({
              ...res.state.question,
              endsAt: Date.now() + res.state.question.remainingMs,
              totalMs: res.state.question.totalMs,
            })
          }
          if (res.state.playerLives) setPlayerLives(res.state.playerLives)
          if (res.state.answeredUserIds) setAnsweredIds(res.state.answeredUserIds)
          setVotes(res.state.votes ?? [])
          if (res.state.board) {
            setBoardDisplay({ positions: res.state.board.positions, timeBanks: res.state.board.timeBanks })
            finishedBonusRef.current = {}
            setRollQueue([])
            setPendingRoll(null)
            // Reconnexion en pleine question de case : reconstruit l'overlay depuis la
            // projection publique (le texte de la réponse du joueur actif est perdu, sans enjeu).
            const b = res.state.board
            if (b.phase !== 'roll' && b.question) {
              setBoardQuiz(
                b.phase === 'question'
                  ? {
                      kind: 'question',
                      theme: b.question.theme,
                      text: b.question.text,
                      activeUserId: b.question.activeUserId,
                      deadline: b.deadline ?? Date.now(),
                    }
                  : {
                      kind: 'steal',
                      theme: b.question.theme,
                      text: b.question.text,
                      activeUserId: b.question.activeUserId,
                      deadline: b.deadline ?? Date.now(),
                      activeText: '',
                      attemptedUserIds: b.question.attemptedUserIds,
                    }
              )
            } else {
              setBoardQuiz(null)
            }
          }
          if (res.state.run) {
            // Reconnexion en plein quiz final : ne resynchronise que MON chrono/pause (les
            // événements ciblés manqués ne concernent que moi) et reconstruit les fins de course.
            const me = userIdRef.current
            const myEndsAt = me !== null ? res.state.run.endsAt[me] : undefined
            setRunEndsAt(myEndsAt !== undefined && myEndsAt > 0 ? myEndsAt : null)
            setRunPaused(me !== null && res.state.run.pausedUserIds.includes(me))
            setFinishedRuns(
              res.state.run.finishedUserIds.map((id) => {
                const pl = res.state.players.find((x) => x.userId === id)
                return {
                  userId: id,
                  pseudo: pl?.pseudo ?? '?',
                  avatar: pl?.avatar ?? '',
                  correctCount: res.state.run!.correctCount[id] ?? 0,
                  bestStreak: res.state.run!.bestStreak[id] ?? 0,
                }
              })
            )
          } else {
            setRunEndsAt(null)
          }
          if (res.state.clock) {
            // Reconnexion en pleine partie chrono : resynchronise le chrono du joueur actif et
            // l'état de pause ; le dernier verdict manqué est perdu, sans enjeu.
            setClockEndsAt(res.state.clock.endsAt ?? null)
            if (res.state.clock.endsAt !== undefined) setClockRemaining(Math.max(0, res.state.clock.endsAt - Date.now()))
            setClockPaused(res.state.clock.paused)
            setClockVerdict(null)
          } else {
            setClockEndsAt(null)
          }
          deferredQueueRef.current = []
          setRunRecap(null)
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))

    // Coupure réseau : socket.io retente tout seul, mais la nouvelle connexion serveur n'est
    // plus dans la room de la partie — il faut re-joindre pour recevoir à nouveau les
    // événements, et resynchroniser l'état manqué pendant la coupure.
    const onDisconnect = () => setDisconnected(true)
    const onConnect = () => {
      setDisconnected(false)
      void join()
    }
    socket.on('disconnect', onDisconnect)
    socket.on('connect', onConnect)

    void join()

    return () => {
      socket.off('disconnect', onDisconnect)
      socket.off('connect', onConnect)
      socket.off('game:state', onState)
      socket.off('generation:status', onGeneration)
      socket.off('lobby:update', onLobby)
      socket.off('question:start', onQuestionStart)
      socket.off('answer:received', onAnswerReceived)
      socket.off('question:result', onResult)
      socket.off('vote:tally', onVoteTally)
      socket.off('vote:result', onVoteResult)
      socket.off('game:finished', onFinished)
      socket.off('awards:ready', onAwards)
      socket.off('awards:failed', onAwardsFailed)
      socket.off('player:eliminated', onEliminated)
      socket.off('joker:used', onJokerUsed)
      socket.off('joker:rarity_bonus', onRarityBonus)
      socket.off('question:time_extended', onTimeExtended)
      socket.off('board:turn', onBoardTurn)
      socket.off('board:rolled', onBoardRolled)
      socket.off('board:question', onBoardQuestion)
      socket.off('board:steal_start', onBoardStealStart)
      socket.off('board:steal_attempted', onBoardStealAttempted)
      socket.off('board:question_result', onBoardQuestionResult)
      socket.off('board:question_skipped', onBoardQuestionSkipped)
      socket.off('board:finished_player', onBoardFinishedPlayer)
      socket.off('board:phase_end', onBoardPhaseEnd)
      socket.off('run:intro', onRunIntro)
      socket.off('run:tick_sync', onRunTickSync)
      socket.off('run:question', onRunQuestion)
      socket.off('run:verdict', onRunVerdict)
      socket.off('run:progress', onRunProgress)
      socket.off('run:paused', onRunPaused)
      socket.off('run:resumed', onRunResumed)
      socket.off('run:end', onRunEnd)
      socket.off('clock:turn', onClockTurn)
      socket.off('clock:question', onClockQuestion)
      socket.off('clock:verdict', onClockVerdict)
      socket.off('clock:eliminated', onClockEliminated)
      socket.off('clock:paused', onClockPaused)
      socket.off('game:closed', onClosed)
      clearTimeout(recapTimerRef.current)
      clearTimeout(quizResultTimerRef.current)
    }
  }, [code])

  // Départ volontaire de la page (navigation SPA : bouton Quitter, AppBar « Accueil », retour
  // navigateur) : prévenir le serveur pour qu'il ferme la partie si on en est l'hôte. La
  // fermeture d'onglet / le refresh ne passent PAS par ici (pas de cleanup fiable au unload) :
  // ils restent gérés par le disconnect socket et la reconnexion. Le setTimeout(0) neutralise le
  // cycle mount→unmount→mount de StrictMode en dev — le remount, synchrone, annule le départ
  // programmé avant qu'il ne parte.
  useEffect(() => {
    clearTimeout(leaveTimerRef.current)
    return () => {
      leaveTimerRef.current = setTimeout(() => socket.emit('game:leave', { code }), 0)
    }
  }, [code])

  // Confirmation avant toute navigation quittant la partie — liens AppBar, bouton « Quitter » ET
  // retour navigateur — pour l'hôte d'une partie en cours. useBlocker (data router, cf. App.tsx)
  // intercepte la navigation avant qu'elle ne s'engage : on la laisse passer si l'hôte confirme,
  // sinon on l'annule. La fermeture d'onglet / le refresh ne passent pas par ici (gérés par le
  // disconnect socket et la reconnexion).
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isHost && state?.status !== 'finished' && currentLocation.pathname !== nextLocation.pathname
  )
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(LEAVE_CONFIRM_MESSAGE)) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  // Vidange de la file de lancers plateau : passe l'événement suivant à animer dès que le
  // précédent est terminé (pendingRoll remis à null par BoardScreen via onRollProcessed), et
  // retente d'appliquer une transition différée (run_intro / fin de partie) à chaque évolution.
  useEffect(() => {
    if (pendingRoll === null && rollQueue.length > 0) {
      setPendingRoll(rollQueue[0])
      setRollQueue((q) => q.slice(1))
    }
    tryFlushDeferred()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRoll, rollQueue])

  // Chrono de run purement cosmétique, recalculé depuis endsAt (même pattern que le chrono de
  // question) ; gelé pendant une pause (file de questions vide en cours de génération).
  useEffect(() => {
    if (state?.status !== 'run' || runEndsAt === null || runPaused) return
    const id = setInterval(() => setRunRemaining(Math.max(0, runEndsAt - Date.now())), 200)
    return () => clearInterval(id)
  }, [state?.status, runEndsAt, runPaused])

  // Chrono du mode pendule : même pattern, gelé pendant une pause de génération.
  useEffect(() => {
    if (state?.status !== 'clock' || clockEndsAt === null || clockPaused) return
    const id = setInterval(() => setClockRemaining(Math.max(0, clockEndsAt - Date.now())), 200)
    return () => clearInterval(id)
  }, [state?.status, clockEndsAt, clockPaused])

  // Garde l'écran allumé pendant la partie : sur téléphone, la mise en veille entre deux
  // questions casse le rythme. Le navigateur libère le verrou quand l'onglet passe en
  // arrière-plan : on le re-demande au retour. Sans l'API (http, vieux navigateur) : no-op.
  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let released = false
    const acquire = () => {
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (released) l.release().catch(() => {})
          else lock = l
        })
        .catch(() => {})
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      released = true
      document.removeEventListener('visibilitychange', onVisibility)
      lock?.release().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!question || state?.status !== 'question') return
    const id = setInterval(() => {
      const ms = Math.max(0, question.endsAt - Date.now())
      setRemaining(ms)
      const sec = Math.ceil(ms / 1000)
      if (sec <= 3 && sec >= 1 && sec !== lastTickSecond.current) {
        lastTickSecond.current = sec
        tick()
      }
    }, 200)
    return () => clearInterval(id)
  }, [question, state?.status])

  // Anti-triche : signale au serveur si l'onglet reste caché OU si la fenêtre perd
  // le focus (ex. Alt+Tab vers une autre appli sans que l'onglet soit masqué) pendant
  // une question active à laquelle on n'a pas encore répondu. Le serveur reste seul
  // décisionnaire (pénalité + idempotence) ; on ne fait ici que reporter le signal.
  const answeredRef = useRef(answered)
  answeredRef.current = answered
  const questionActiveRef = useRef(false)
  // En quiz final, `state.run.question` est toujours la mienne (envois ciblés) : sa présence
  // suffit à dire que je suis en train de courir (ni terminé, ni spectateur).
  // En mode chrono, seul le joueur actif avec une question en cours a quelque chose à forfaiter.
  questionActiveRef.current =
    state?.status === 'question' ||
    (state?.status === 'run' && state.run?.question !== undefined) ||
    (state?.status === 'clock' &&
      state.clock !== undefined &&
      state.clock.activeUserId === user?.id &&
      state.clock.question !== undefined &&
      !clockPaused)
  const eliminatedRef = useRef(false)
  eliminatedRef.current =
    state?.mode === 'survival' && state.survivors !== undefined && user !== null && !state.survivors.includes(user.id)

  useEffect(() => {
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined
    const scheduleForfeit = () => {
      clearTimeout(hiddenTimer)
      hiddenTimer = setTimeout(() => {
        if (questionActiveRef.current && !answeredRef.current && !eliminatedRef.current) {
          socket.emit('answer:forfeit', { code })
        }
      }, FORFEIT_HIDDEN_DELAY_MS)
    }
    const cancelForfeit = () => clearTimeout(hiddenTimer)
    const onVisibilityChange = () => {
      if (document.hidden) scheduleForfeit()
      else cancelForfeit()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('blur', scheduleForfeit)
    window.addEventListener('focus', cancelForfeit)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('blur', scheduleForfeit)
      window.removeEventListener('focus', cancelForfeit)
      clearTimeout(hiddenTimer)
    }
  }, [code])

  const act = (fn: () => Promise<unknown>) => {
    setError('')
    fn().catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }

  // Départ explicite : on rentre à l'accueil. Le blocker ci-dessus confirme si besoin (hôte, partie
  // en cours) ; l'emit game:leave part au démontage de la page (effect ci-dessus).
  const leaveGame = () => navigate('/')

  const castVote = (authorUserId: number, accept: boolean) =>
    act(() =>
      emitAck('vote:cast', { code, authorUserId, accept }).then(() =>
        setVotes((vs) => vs.map((v) => (v.authorUserId === authorUserId ? { ...v, voted: true } : v)))
      )
    )

  const submitAnswer = (e: FormEvent) => {
    e.preventDefault()
    setAnswered(true)
    act(() => emitAck('answer:submit', { code, text: answerText }))
  }

  const useJoker = (jokerId: JokerId) => act(() => emitAck('joker:use', { code, jokerId }))

  const rollBoard = () => act(() => emitAck('board:roll', { code }))

  const submitBoardAnswer = (text: string) => {
    setAnswerText('')
    act(() => emitAck('board:answer', { code, text }))
  }

  const submitBoardStealAnswer = (text: string) => {
    setAnswerText('')
    act(() => emitAck('board:steal_answer', { code, text }))
  }

  const handleRollProcessed = (ev: RolledEvent, finalPos: number) => {
    setBoardDisplay((d) => {
      const base = d ?? { positions: {}, timeBanks: {} }
      const timeBanks = { ...ev.timeBanks }
      const bonus = finishedBonusRef.current[ev.userId]
      if (bonus) {
        timeBanks[ev.userId] = (timeBanks[ev.userId] ?? 0) + bonus.bonusMs
        delete finishedBonusRef.current[ev.userId]
      }
      return { positions: { ...base.positions, [ev.userId]: finalPos }, timeBanks }
    })
    setPendingRoll(null)
  }

  const submitRunAnswer = (e: FormEvent) => {
    e.preventDefault()
    const text = answerText
    setAnswerText('')
    act(() => emitAck('run:answer', { code, text }))
  }

  const skipRunAnswer = () => {
    setAnswerText('')
    act(() => emitAck('run:answer', { code, skip: true }))
  }

  const submitClockAnswer = (e: FormEvent) => {
    e.preventDefault()
    const text = answerText
    setAnswerText('')
    act(() => emitAck('clock:answer', { code, text }))
  }

  const skipClockAnswer = () => {
    setAnswerText('')
    act(() => emitAck('clock:answer', { code, skip: true }))
  }

  if (error && !state) {
    return (
      <div className="flex flex-col items-center gap-4 pt-16 text-center">
        <p className="text-rose-400">{error}</p>
        <NeonButton onClick={() => navigate('/')}>Retour à l’accueil</NeonButton>
      </div>
    )
  }
  if (!state) return <Loading />

  const screenKey = state.status === 'reveal' && !result ? 'reveal-wait' : state.status

  return (
    <div>
      {disconnected && (
        <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-center text-sm text-amber-300">
          Connexion perdue, reconnexion en cours…
        </p>
      )}
      {error && <p className="mb-4 text-center text-sm text-rose-400">{error}</p>}

      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={leaveGame}
          className="cursor-pointer rounded-lg border border-white/10 px-2.5 py-1 text-sm text-slate-400 transition-colors hover:text-white"
        >
          {isHost && state.status !== 'finished' ? '← Quitter (fin de partie)' : '← Quitter'}
        </button>
        <button
          type="button"
          onClick={() => {
            setMuted(!muted)
            setMutedState(!muted)
          }}
          className="cursor-pointer rounded-lg border border-white/10 px-2.5 py-1 text-sm text-slate-400 transition-colors hover:text-white"
          aria-label={muted ? 'Activer le son' : 'Couper le son'}
        >
          {muted ? '🔇' : '🔊'}
        </button>
      </div>

      <AnimatePresence mode="wait">
        <m.div
          key={screenKey}
          initial={{ opacity: 0, y: 28, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -28, scale: 0.985 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        >
          {state.status === 'generating' && (
            <GeneratingScreen
              theme={state.theme}
              numQuestions={state.numQuestions}
              players={state.players}
              hostUserId={state.hostUserId}
            />
          )}

          {state.status === 'failed' && (
            <FailedScreen
              error={state.error}
              isHost={isHost}
              onRetry={() => act(() => emitAck('game:retry', { code }))}
            />
          )}

          {state.status === 'lobby' && (
            <LobbyScreen
              state={state}
              isHost={isHost}
              onStart={() => act(() => emitAck('game:start', { code }))}
            />
          )}

          {state.status === 'question' && question && (
            <QuestionScreen
              question={question}
              remainingMs={remaining}
              totalMs={question.totalMs}
              answered={answered}
              answeredCount={answeredCount}
              playerCount={state.players.length}
              players={state.players}
              hostUserId={state.hostUserId}
              answeredIds={answeredIds}
              answerText={answerText}
              onAnswerText={setAnswerText}
              onSubmit={submitAnswer}
              inputRef={inputRef}
              mode={state.mode === 'survival' ? 'survival' : 'normal'}
              survivors={state.survivors}
              playerLives={playerLives}
              livesTotal={state.livesTotal}
              isEliminated={
                state.mode === 'survival' &&
                state.survivors !== undefined &&
                user !== null &&
                !state.survivors.includes(user.id)
              }
              jokerAvailable={state.jokerUsesLeft?.first_letter !== undefined}
              jokerUsesLeft={state.jokerUsesLeft?.first_letter ?? 0}
              jokerHint={jokerHint}
              onUseJoker={() => useJoker('first_letter')}
              extraTimeAvailable={state.jokerUsesLeft?.extra_time !== undefined}
              extraTimeUsesLeft={state.jokerUsesLeft?.extra_time ?? 0}
              onUseExtraTime={() => useJoker('extra_time')}
              loneWolfAvailable={state.jokerUsesLeft?.lone_wolf !== undefined}
              loneWolfUsesLeft={state.jokerUsesLeft?.lone_wolf ?? 0}
              loneWolfActive={loneWolfActive}
              onUseLoneWolf={() => useJoker('lone_wolf')}
            />
          )}

          {state.status === 'reveal' && result && user !== null && (
            <RevealScreen
              result={result}
              votes={votes}
              myUserId={user.id}
              isHost={isHost}
              playerLives={state.mode === 'survival' ? playerLives : undefined}
              livesTotal={state.mode === 'survival' ? state.livesTotal : undefined}
              onVote={castVote}
              onNext={() => act(() => emitAck('host:next', { code }))}
            />
          )}

          {state.status === 'reveal' && !result && (
            <p className="py-16 text-center text-slate-400">En attente de la prochaine question…</p>
          )}

          {state.status === 'board' && state.board && user !== null && boardDisplay && (
            <BoardScreen
              board={state.board}
              players={state.players}
              myUserId={user.id}
              themes={state.boardThemes}
              maxBankMs={state.boardMaxBankMs}
              displayPositions={boardDisplay.positions}
              displayTimeBanks={boardDisplay.timeBanks}
              pendingRoll={pendingRoll}
              quiz={boardQuiz}
              answerText={answerText}
              onAnswerText={setAnswerText}
              onRoll={rollBoard}
              onRollProcessed={handleRollProcessed}
              onAnswer={submitBoardAnswer}
              onStealAnswer={submitBoardStealAnswer}
            />
          )}

          {state.status === 'clock' && state.clock && user !== null && (
            <ClockScreen
              clock={state.clock}
              players={state.players}
              myUserId={user.id}
              initialMs={state.clockInitialMs ?? 60_000}
              remainingMs={clockRemaining}
              paused={clockPaused}
              answerText={answerText}
              onAnswerText={setAnswerText}
              onSubmit={submitClockAnswer}
              onSkip={skipClockAnswer}
              inputRef={inputRef}
              verdict={clockVerdict}
            />
          )}

          {state.status === 'run_intro' && state.run && user !== null && (
            <RunIntroScreen
              players={state.players}
              timeBanks={state.board?.timeBanks ?? {}}
              myUserId={user.id}
            />
          )}

          {state.status === 'run' && state.run && user !== null && (
            <RunScreen
              run={state.run}
              players={state.players}
              myUserId={user.id}
              remainingMs={runRemaining}
              totalMs={state.board?.timeBanks[user.id] ?? 20_000}
              paused={runPaused}
              answerText={answerText}
              onAnswerText={setAnswerText}
              onSubmit={submitRunAnswer}
              onSkip={skipRunAnswer}
              inputRef={inputRef}
              lastVerdict={lastVerdict}
              finishedRuns={finishedRuns}
              recap={runRecap}
            />
          )}

          {state.status === 'finished' && podium && (
            <FinishedScreen
              podium={podium}
              awards={awards}
              awardsFailed={awardsFailed}
              review={review}
              onHome={() => navigate('/')}
            />
          )}
        </m.div>
      </AnimatePresence>

      <ReactionOverlay />
      <EliminationToast players={state.players} />
      <ForfeitToast />
      <AchievementToast />
      <ReactionBar onReact={(emoji) => socket.emit('reaction:send', { code, emoji })} />
    </div>
  )
}
