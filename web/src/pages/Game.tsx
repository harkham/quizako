import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { socket, emitAck } from '../socket'
import { useAuth } from '../auth'
import { tick, ding, fanfare, combo, isMuted, setMuted } from '../sound'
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
import type { Award, GameState, JokerId, Player, QuestionResult, QuestionReview, Ranking, VoteView } from '../screens/types'

const FORFEIT_HIDDEN_DELAY_MS = 1500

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

  const isHost = state !== null && user !== null && state.hostUserId === user.id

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
    }) => {
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + q.durationMs, totalMs: q.durationMs })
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
      fanfare()
      setPodium(p.ranking)
      setReview(p.review)
      setState((s) => (s ? { ...s, status: 'finished' } : s))
      void refreshUser()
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
    }
  }, [code])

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
  questionActiveRef.current = state?.status === 'question'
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
              mode={state.mode}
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

          {state.status === 'finished' && podium && (
            <FinishedScreen
              podium={podium}
              awards={awards}
              awardsFailed={awardsFailed}
              review={review}
              onHome={() => navigate('/')}
            />
          )}
        </motion.div>
      </AnimatePresence>

      <ReactionOverlay />
      <EliminationToast players={state.players} />
      <ForfeitToast />
      <AchievementToast />
      <ReactionBar onReact={(emoji) => socket.emit('reaction:send', { code, emoji })} />
    </div>
  )
}
