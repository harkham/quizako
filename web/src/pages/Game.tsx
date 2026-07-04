import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { socket, emitAck } from '../socket'
import { useAuth } from '../auth'

type Player = { userId: number; pseudo: string; score: number; connected: boolean }
type GameState = {
  code: string
  theme: string
  status: 'generating' | 'lobby' | 'question' | 'validating' | 'reveal' | 'finished' | 'failed'
  hostUserId: number
  numQuestions: number
  currentIndex: number
  players: Player[]
  question?: { index: number; total: number; text: string; remainingMs: number }
  pendingValidation?: PendingAnswer[]
  canonicalAnswer?: string
  error?: string
}
type PendingAnswer = { userId: number; pseudo: string; text: string }
type QuestionResult = {
  index: number
  answer: string
  results: { userId: number; pseudo: string; text: string; correct: boolean; points: number }[]
  ranking: { userId: number; pseudo: string; score: number; rank: number }[]
  isLast: boolean
}
type Ranking = { userId: number; pseudo: string; score: number; rank: number }[]

export default function Game() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [state, setState] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [question, setQuestion] = useState<{ index: number; total: number; text: string; endsAt: number } | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [answerText, setAnswerText] = useState('')
  const [answered, setAnswered] = useState(false)
  const [answeredCount, setAnsweredCount] = useState(0)
  const [pending, setPending] = useState<PendingAnswer[]>([])
  const [canonical, setCanonical] = useState('')
  const [result, setResult] = useState<QuestionResult | null>(null)
  const [podium, setPodium] = useState<Ranking | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const isHost = state !== null && user !== null && state.hostUserId === user.id

  useEffect(() => {
    const onState = (s: GameState) => {
      setState(s)
      if (s.pendingValidation) setPending(s.pendingValidation)
      if (s.canonicalAnswer) setCanonical(s.canonicalAnswer)
    }
    const onGeneration = (p: { status: string; error?: string }) =>
      setState((s) => (s ? { ...s, status: p.status === 'failed' ? 'failed' : 'generating', error: p.error } : s))
    const onLobby = (p: { players: Player[] }) => setState((s) => (s ? { ...s, players: p.players } : s))
    const onQuestionStart = (q: { index: number; total: number; text: string; durationMs: number }) => {
      setQuestion({ index: q.index, total: q.total, text: q.text, endsAt: Date.now() + q.durationMs })
      setAnswered(false)
      setAnswerText('')
      setAnsweredCount(0)
      setPending([])
      setResult(null)
      setState((s) => (s ? { ...s, status: 'question' } : s))
      setTimeout(() => inputRef.current?.focus(), 50)
    }
    const onAnswerReceived = (p: { answeredCount: number }) => setAnsweredCount(p.answeredCount)
    const onValidation = (p: { canonical: string; answers: PendingAnswer[] }) => {
      setCanonical(p.canonical)
      setPending(p.answers)
    }
    const onResult = (r: QuestionResult) => {
      setResult(r)
      setPending([])
      setState((s) => (s ? { ...s, status: 'reveal' } : s))
    }
    const onFinished = (p: { ranking: Ranking }) => {
      setPodium(p.ranking)
      setState((s) => (s ? { ...s, status: 'finished' } : s))
    }

    socket.on('game:state', onState)
    socket.on('generation:status', onGeneration)
    socket.on('lobby:update', onLobby)
    socket.on('question:start', onQuestionStart)
    socket.on('answer:received', onAnswerReceived)
    socket.on('validation:pending', onValidation)
    socket.on('question:result', onResult)
    socket.on('game:finished', onFinished)

    // (Re)join : récupère l'état courant (gère aussi le refresh de la page)
    emitAck<{ ok: boolean; state: GameState }>('game:join', { code })
      .then((res) => {
        setState(res.state)
        if (res.state.status === 'question' && res.state.question) {
          setQuestion({ ...res.state.question, endsAt: Date.now() + res.state.question.remainingMs })
        }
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
    }
  }, [code])

  useEffect(() => {
    if (!question || state?.status !== 'question') return
    const id = setInterval(() => setRemaining(Math.max(0, question.endsAt - Date.now())), 200)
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
      <div className="center">
        <p className="error">{error}</p>
        <button onClick={() => navigate('/')}>Retour à l’accueil</button>
      </div>
    )
  }
  if (!state) return <p className="center muted">Chargement…</p>

  return (
    <div>
      {error && <p className="error center">{error}</p>}

      {state.status === 'generating' && (
        <div className="card center">
          <h2>Préparation du quiz…</h2>
          <p className="muted">Claude génère {state.numQuestions} questions sur « {state.theme} » (10-30 s).</p>
          <PlayerList players={state.players} hostUserId={state.hostUserId} />
        </div>
      )}

      {state.status === 'failed' && (
        <div className="card center">
          <h2>La génération a échoué</h2>
          {state.error && <p className="error">{state.error}</p>}
          {isHost && <button onClick={() => act(() => emitAck('game:retry', { code }))}>Réessayer</button>}
        </div>
      )}

      {state.status === 'lobby' && (
        <div className="card center">
          <h2>Salle d’attente — {state.theme}</h2>
          <p>Code de la partie : <span className="code-badge">{state.code}</span></p>
          <PlayerList players={state.players} hostUserId={state.hostUserId} />
          {isHost ? (
            <button onClick={() => act(() => emitAck('game:start', { code }))}>Lancer la partie</button>
          ) : (
            <p className="muted">En attente du lancement par l’hôte…</p>
          )}
        </div>
      )}

      {state.status === 'question' && question && (
        <div className="card">
          <p className="muted center">Question {question.index + 1} / {question.total}</p>
          <div className="big-timer">{Math.ceil(remaining / 1000)}s</div>
          <h2>{question.text}</h2>
          {answered ? (
            <p className="center muted">Réponse envoyée ({answeredCount}/{state.players.length} ont répondu)</p>
          ) : (
            <form onSubmit={submitAnswer}>
              <input ref={inputRef} placeholder="Ta réponse…" value={answerText} onChange={(e) => setAnswerText(e.target.value)} />
              <button type="submit">Valider</button>
            </form>
          )}
        </div>
      )}

      {state.status === 'validating' && (
        <div className="card">
          {isHost && pending.length > 0 ? (
            <>
              <h2>Validation des réponses</h2>
              <p className="muted">Réponse attendue : <strong>{canonical}</strong></p>
              {pending.map((p) => (
                <div className="row" key={p.userId}>
                  <span><strong>{p.pseudo}</strong> : « {p.text} »</span>
                  <span className="spacer" />
                  <button className="success" onClick={() => validate(p.userId, true)}>Accepter</button>
                  <button className="danger" onClick={() => validate(p.userId, false)}>Refuser</button>
                </div>
              ))}
            </>
          ) : (
            <p className="center muted">L’hôte vérifie les réponses…</p>
          )}
        </div>
      )}

      {state.status === 'reveal' && result && (
        <div className="card">
          <h2 className="center">Réponse : {result.answer}</h2>
          <table>
            <tbody>
              {result.results.map((r) => (
                <tr key={r.userId}>
                  <td>{r.pseudo}</td>
                  <td>{r.text ? `« ${r.text} »` : <span className="muted">—</span>}</td>
                  <td>{r.correct ? '✅' : '❌'}</td>
                  <td>+{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="center">Classement</h3>
          <RankingTable ranking={result.ranking} />
          {isHost && (
            <button onClick={() => act(() => emitAck('host:next', { code }))}>
              {result.isLast ? 'Voir le podium' : 'Question suivante'}
            </button>
          )}
        </div>
      )}

      {state.status === 'reveal' && !result && (
        <div className="card center">
          <p className="muted">En attente de la prochaine question…</p>
        </div>
      )}

      {state.status === 'finished' && podium && (
        <div className="card center">
          <h2>🏆 Podium</h2>
          {podium.map((p) => (
            <p key={p.userId} className={p.rank <= 3 ? `podium-${p.rank}` : ''}>
              {p.rank}. {p.pseudo} — {p.score} pts
            </p>
          ))}
          <button onClick={() => navigate('/')}>Retour à l’accueil</button>
        </div>
      )}
    </div>
  )
}

function PlayerList({ players, hostUserId }: { players: Player[]; hostUserId: number }) {
  return (
    <p>
      {players.map((p) => (
        <span key={p.userId} style={{ marginRight: '0.8rem', opacity: p.connected ? 1 : 0.4 }}>
          {p.userId === hostUserId ? '👑 ' : ''}{p.pseudo}
        </span>
      ))}
    </p>
  )
}

function RankingTable({ ranking }: { ranking: Ranking }) {
  return (
    <table>
      <tbody>
        {ranking.map((r) => (
          <tr key={r.userId}>
            <td>{r.rank}</td>
            <td>{r.pseudo}</td>
            <td>{r.score} pts</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
