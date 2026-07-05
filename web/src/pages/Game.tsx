import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { socket, emitAck } from '../socket'
import { useAuth } from '../auth'
import { tick, ding, fanfare, isMuted, setMuted } from '../sound'
import NeonButton from '../components/NeonButton'
import ReactionBar from '../components/ReactionBar'
import ReactionOverlay from '../components/ReactionOverlay'
import GeneratingScreen from '../screens/GeneratingScreen'
import FailedScreen from '../screens/FailedScreen'
import LobbyScreen from '../screens/LobbyScreen'
import QuestionScreen from '../screens/QuestionScreen'
import ValidatingScreen from '../screens/ValidatingScreen'
import RevealScreen from '../screens/RevealScreen'
import FinishedScreen from '../screens/FinishedScreen'
import type { Award, GameState, PendingAnswer, Player, QuestionResult, Ranking } from '../screens/types'

const QUESTION_MS = 25_000

export default function Game() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [state, setState] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [question, setQuestion] = useState<{
    index: number
    total: number
    text: string
    endsAt: number
    totalMs: number
  } | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [answerText, setAnswerText] = useState('')
  const [answered, setAnswered] = useState(false)
  const [answeredCount, setAnsweredCount] = useState(0)
  const [answeredIds, setAnsweredIds] = useState<number[]>([])
  const [pending, setPending] = useState<PendingAnswer[]>([])
  const [canonical, setCanonical] = useState('')
  const [result, setResult] = useState<QuestionResult | null>(null)
  const [podium, setPodium] = useState<Ranking | null>(null)
  const [awards, setAwards] = useState<Award[] | null>(null)
  const [awardsFailed, setAwardsFailed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const [muted, setMutedState] = useState(isMuted())
  const lastTickSecond = useRef(-1)

  const isHost = state !== null && user !== null && state.hostUserId === user.id

  useEffect(() => {
    // game:state n'est jamais broadcasté pendant status === 'question' ;
    // si ça change un jour, penser à synchroniser answeredIds ici aussi.
    const onState = (s: GameState) => {
      setState(s)
      if (s.pendingValidation) setPending(s.pendingValidation)
      if (s.canonicalAnswer) setCanonical(s.canonicalAnswer)
    }
    const onGeneration = (p: { status: string; error?: string }) =>
      setState((s) => (s ? { ...s, status: p.status === 'failed' ? 'failed' : 'generating', error: p.error } : s))
    const onLobby = (p: { players: Player[] }) => setState((s) => (s ? { ...s, players: p.players } : s))
    const onQuestionStart = (q: { index: number; total: number; text: string; durationMs: number }) => {
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + q.durationMs, totalMs: q.durationMs })
      setAnswered(false)
      setAnswerText('')
      setAnsweredCount(0)
      setAnsweredIds([])
      lastTickSecond.current = -1
      setPending([])
      setResult(null)
      setState((s) => (s ? { ...s, status: 'question' } : s))
      setTimeout(() => inputRef.current?.focus(), 400)
    }
    const onAnswerReceived = (p: { userId: number; answeredCount: number }) => {
      setAnsweredCount(p.answeredCount)
      setAnsweredIds((ids) => (ids.includes(p.userId) ? ids : [...ids, p.userId]))
    }
    const onValidation = (p: { canonical: string; answers: PendingAnswer[] }) => {
      setCanonical(p.canonical)
      setPending(p.answers)
    }
    const onResult = (r: QuestionResult) => {
      if (r.results.find((x) => x.userId === user?.id)?.correct) ding()
      setResult(r)
      setPending([])
      setState((s) => (s ? { ...s, status: 'reveal' } : s))
    }
    const onFinished = (p: { ranking: Ranking }) => {
      fanfare()
      setPodium(p.ranking)
      setState((s) => (s ? { ...s, status: 'finished' } : s))
    }
    const onAwards = (p: { awards: Award[] }) => setAwards(p.awards)
    const onAwardsFailed = () => setAwardsFailed(true)

    socket.on('game:state', onState)
    socket.on('generation:status', onGeneration)
    socket.on('lobby:update', onLobby)
    socket.on('question:start', onQuestionStart)
    socket.on('answer:received', onAnswerReceived)
    socket.on('validation:pending', onValidation)
    socket.on('question:result', onResult)
    socket.on('game:finished', onFinished)
    socket.on('awards:ready', onAwards)
    socket.on('awards:failed', onAwardsFailed)

    // (Re)join : récupère l'état courant (gère aussi le refresh de la page)
    emitAck<{ ok: boolean; state: GameState }>('game:join', { code })
      .then((res) => {
        setState(res.state)
        if (res.state.status === 'question' && res.state.question) {
          setQuestion({
            ...res.state.question,
            endsAt: Date.now() + res.state.question.remainingMs,
            totalMs: QUESTION_MS,
          })
        }
        if (res.state.answeredUserIds) setAnsweredIds(res.state.answeredUserIds)
        if (res.state.pendingValidation) setPending(res.state.pendingValidation)
        if (res.state.canonicalAnswer) setCanonical(res.state.canonicalAnswer)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))

    return () => {
      socket.off('game:state', onState)
      socket.off('generation:status', onGeneration)
      socket.off('lobby:update', onLobby)
      socket.off('question:start', onQuestionStart)
      socket.off('answer:received', onAnswerReceived)
      socket.off('validation:pending', onValidation)
      socket.off('question:result', onResult)
      socket.off('game:finished', onFinished)
      socket.off('awards:ready', onAwards)
      socket.off('awards:failed', onAwardsFailed)
    }
  }, [code])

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

  const act = (fn: () => Promise<unknown>) => {
    setError('')
    fn().catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }

  const validate = (targetUserId: number, accepted: boolean) =>
    act(() =>
      emitAck('host:validate', { code, targetUserId, accepted }).then(() =>
        setPending((ps) => ps.filter((x) => x.userId !== targetUserId))
      )
    )

  const submitAnswer = (e: FormEvent) => {
    e.preventDefault()
    setAnswered(true)
    act(() => emitAck('answer:submit', { code, text: answerText }))
  }

  if (error && !state) {
    return (
      <div className="flex flex-col items-center gap-4 pt-16 text-center">
        <p className="text-rose-400">{error}</p>
        <NeonButton onClick={() => navigate('/')}>Retour à l’accueil</NeonButton>
      </div>
    )
  }
  if (!state) return <p className="mt-24 text-center text-slate-400">Chargement…</p>

  const screenKey = state.status === 'reveal' && !result ? 'reveal-wait' : state.status

  return (
    <div>
      {error && <p className="mb-4 text-center text-sm text-rose-400">{error}</p>}

      <div className="mb-2 flex justify-end">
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
        <motion.div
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
            />
          )}

          {state.status === 'validating' && (
            <ValidatingScreen isHost={isHost} pending={pending} canonical={canonical} onValidate={validate} />
          )}

          {state.status === 'reveal' && result && (
            <RevealScreen
              result={result}
              isHost={isHost}
              onNext={() => act(() => emitAck('host:next', { code }))}
            />
          )}

          {state.status === 'reveal' && !result && (
            <p className="py-16 text-center text-slate-400">En attente de la prochaine question…</p>
          )}

          {state.status === 'finished' && podium && (
            <FinishedScreen podium={podium} awards={awards} awardsFailed={awardsFailed} onHome={() => navigate('/')} />
          )}
        </motion.div>
      </AnimatePresence>

      <ReactionOverlay />
      <ReactionBar onReact={(emoji) => socket.emit('reaction:send', { code, emoji })} />
    </div>
  )
}
