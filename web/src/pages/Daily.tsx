import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import Loading from '../components/Loading'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import Avatar from '../components/Avatar'
import CircularTimer from '../components/CircularTimer'
import { fanfare } from '../sound'

type LeaderRow = { userId: number; pseudo: string; avatar: string; correctCount: number; totalMs: number }
type ReviewRow = { idx: number; text: string; answer: string; given?: string; correct?: boolean }
type Result = { correctCount: number; totalMs: number; rank: number | null }
type PlayQuestion = { id: number; idx: number; text: string }

type Today = {
  date: string
  theme: string
  total: number
  leaderboard: LeaderRow[]
  weekly: LeaderRow[]
} & (
  | { alreadyPlayed: true; result: Result; review: ReviewRow[]; questions?: undefined }
  | {
      alreadyPlayed: false
      questions: PlayQuestion[]
      // Reprise d'une partie interrompue : questions déjà répondues et chrono cumulé.
      answeredQuestionIds: number[]
      elapsedMs: number
      result?: undefined
      review?: undefined
    }
)

type UnlockedAchievement = { key: string; label: string; emoji: string; tier: 'bronze' | 'silver' | 'gold' }

type AnswerResponse = {
  correct: boolean
  answer: string
  done: boolean
  result?: Result
  review?: ReviewRow[]
  leaderboard?: LeaderRow[]
  weekly?: LeaderRow[]
  // Hauts faits débloqués en figeant le résultat du jour (flux REST : pas d'event socket).
  achievements?: UnlockedAchievement[]
}

// Durées déplacées dans config.ts (préfixe DAILY_) : correction entre deux questions, limite
// anti-triche par question, délai de grâce sur perte de focus.
import {
  DAILY_FEEDBACK_MS as FEEDBACK_MS,
  DAILY_QUESTION_LIMIT_MS as QUESTION_LIMIT_MS,
  DAILY_CHEAT_HIDDEN_DELAY_MS as CHEAT_HIDDEN_DELAY_MS,
} from '../config'

type HistoryDay = {
  date: string
  theme: string
  total: number
  players: number
  correctCount: number | null
  totalMs: number | null
  played: boolean
  rank: number | null
}

const RANK_STYLE: Record<number, string> = { 0: 'text-gold', 1: 'text-silver', 2: 'text-bronze' }
const TIER_TEXT: Record<UnlockedAchievement['tier'], string> = { bronze: 'text-bronze', silver: 'text-silver', gold: 'text-gold' }

const fmtSeconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

function Leaderboard({
  rows,
  meId,
  emptyLabel = 'Personne n’a encore joué aujourd’hui. À toi de lancer les hostilités ! ⚡',
}: {
  rows: LeaderRow[]
  meId?: number
  emptyLabel?: string
}) {
  if (rows.length === 0) {
    return <p className="text-center text-sm text-slate-400">{emptyLabel}</p>
  }
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((p, i) => (
        <div
          key={p.userId}
          className={`grid grid-cols-[2rem_1fr_3.5rem_4.5rem] items-center gap-2 rounded-lg px-3 py-2 text-sm ${
            p.userId === meId ? 'border border-neon-cyan/25 bg-neon-cyan/5' : 'bg-white/[0.03]'
          }`}
        >
          <span className={`font-display text-base font-black ${RANK_STYLE[i] ?? 'text-slate-400'}`}>{i + 1}</span>
          <span className="flex min-w-0 items-center gap-2 truncate font-medium">
            <Avatar seed={p.avatar} size={22} />
            <span className="truncate">{p.pseudo}</span>
          </span>
          <span className="text-right font-bold text-neon-cyan">{p.correctCount}</span>
          <span className="text-right text-slate-400">{fmtSeconds(p.totalMs)}</span>
        </div>
      ))}
    </div>
  )
}

export default function Daily() {
  const { user } = useAuth()
  const [today, setToday] = useState<Today | null>(null)
  const [history, setHistory] = useState<HistoryDay[] | null>(null)
  const [error, setError] = useState('')

  // État de jeu : file des questions restantes, correction affichée entre deux questions,
  // chrono cumulé (les questions déjà répondues + celle en cours).
  const [playing, setPlaying] = useState(false)
  const [queue, setQueue] = useState<PlayQuestion[]>([])
  const [input, setInput] = useState('')
  const [feedback, setFeedback] = useState<{ correct: boolean; answer: string; reason?: 'timeout' | 'cheat' } | null>(null)
  const [outcome, setOutcome] = useState<{ result: Result; review: ReviewRow[]; leaderboard: LeaderRow[]; weekly: LeaderRow[]; achievements: UnlockedAchievement[] } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [displayMs, setDisplayMs] = useState(0)
  // Compte à rebours de la question en cours (anti-triche). Échéance calculée sur l'horloge locale
  // mais initialisée avec le temps restant renvoyé par le serveur (/start), seule référence.
  const [remainingMs, setRemainingMs] = useState(QUESTION_LIMIT_MS)
  const deadlineRef = useRef(0)
  const startRef = useRef(0)
  const feedbackTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const inputRef = useRef<HTMLInputElement>(null)
  // Verrou de soumission : évite qu'expiration, détection de triche et clic manuel ne partent en double.
  const inFlightRef = useRef(false)

  useEffect(() => () => clearTimeout(feedbackTimer.current), [])

  // Chrono affiché : cumul des questions répondues + question en cours (en pause pendant la correction).
  useEffect(() => {
    if (!playing) return
    if (feedback) {
      setDisplayMs(elapsedMs)
      return
    }
    const id = setInterval(() => setDisplayMs(elapsedMs + (Date.now() - startRef.current)), 100)
    return () => clearInterval(id)
  }, [playing, feedback, elapsedMs])

  const load = () => {
    setError('')
    api<Today>('/api/daily/today')
      .then(setToday)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
    api<{ days: HistoryDay[] }>('/api/daily/history')
      .then((r) => setHistory(r.days))
      .catch(() => {})
  }

  useEffect(load, [])

  // Démarre le chrono serveur d'une question et amorce le compte à rebours local avec le temps
  // restant renvoyé. Idempotent côté serveur : reprendre une question déjà commencée ne redonne
  // pas 20 s (remainingMs peut valoir 0 → la réponse sera marquée fausse à l'envoi).
  const beginQuestionTimer = async (questionId: number) => {
    startRef.current = Date.now()
    deadlineRef.current = Date.now() + QUESTION_LIMIT_MS
    setRemainingMs(QUESTION_LIMIT_MS)
    setTimeout(() => inputRef.current?.focus(), 0)
    try {
      const { remainingMs: left } = await api<{ remainingMs: number }>('/api/daily/start', {
        method: 'POST',
        body: JSON.stringify({ questionId }),
      })
      deadlineRef.current = Date.now() + left
      setRemainingMs(left)
    } catch {
      // Si /start échoue, on garde le plein temps localement ; le serveur reste seul juge à l'envoi.
    }
  }

  const begin = () => {
    if (!today || today.alreadyPlayed) return
    const remaining = today.questions.filter((q) => !today.answeredQuestionIds.includes(q.id))
    setPlaying(true)
    setQueue(remaining)
    setElapsedMs(today.elapsedMs)
    setDisplayMs(today.elapsedMs)
    setInput('')
    setFeedback(null)
    setOutcome(null)
    if (remaining[0]) beginQuestionTimer(remaining[0].id)
  }

  // Envoi d'une réponse : manuelle, ou forcée fausse (forfeit) par l'expiration du timer ou la
  // détection de triche. Le serveur verrouille la question et renvoie la correction ; à la dernière
  // il fige le résultat du jour.
  const submit = async (text: string, forfeit: boolean, reason?: 'timeout' | 'cheat') => {
    const q = queue[0]
    if (!q || inFlightRef.current || feedback) return
    inFlightRef.current = true
    const next = queue[1]
    const responseMs = Date.now() - startRef.current
    setSubmitting(true)
    try {
      const res = await api<AnswerResponse>('/api/daily/answer', {
        method: 'POST',
        body: JSON.stringify({ questionId: q.id, text: text.trim(), responseMs, forfeit }),
      })
      setElapsedMs((ms) => ms + Math.min(responseMs, QUESTION_LIMIT_MS))
      setFeedback({ correct: res.correct, answer: res.answer, reason })
      feedbackTimer.current = setTimeout(() => {
        setFeedback(null)
        if (res.done && res.result && res.review && res.leaderboard) {
          setOutcome({ result: res.result, review: res.review, leaderboard: res.leaderboard, weekly: res.weekly ?? [], achievements: res.achievements ?? [] })
          if (res.achievements?.length) fanfare()
          setPlaying(false)
          api<{ days: HistoryDay[] }>('/api/daily/history')
            .then((r) => setHistory(r.days))
            .catch(() => {})
        } else {
          setQueue((qs) => qs.slice(1))
          setInput('')
          if (next) beginQuestionTimer(next.id)
        }
      }, FEEDBACK_MS)
    } catch (err) {
      // Conflit (réponse déjà enregistrée dans un autre onglet…) : on recharge l'état du jour.
      setError(err instanceof Error ? err.message : 'Erreur.')
      setPlaying(false)
      load()
    } finally {
      setSubmitting(false)
      inFlightRef.current = false
    }
  }

  const answerCurrent = (e: FormEvent) => {
    e.preventDefault()
    submit(input, false)
  }

  // Compte à rebours anti-triche : à 0, la question en cours est marquée fausse (« temps écoulé »).
  useEffect(() => {
    if (!playing || feedback || !queue[0]) return
    const id = setInterval(() => {
      const left = Math.max(0, deadlineRef.current - Date.now())
      setRemainingMs(left)
      if (left <= 0) submit('', true, 'timeout')
    }, 200)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, feedback, queue])

  // Anti-triche : onglet masqué ou fenêtre qui perd le focus pendant une question → question annulée
  // (marquée fausse). Court délai annulable si le focus revient, pour éviter les faux positifs.
  useEffect(() => {
    if (!playing || feedback || !queue[0]) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => submit('', true, 'cheat'), CHEAT_HIDDEN_DELAY_MS)
    }
    const cancel = () => clearTimeout(timer)
    const onVisibility = () => (document.hidden ? schedule() : cancel())
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', schedule)
    window.addEventListener('focus', cancel)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', schedule)
      window.removeEventListener('focus', cancel)
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, feedback, queue])

  if (error && !today) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!today) return <Loading className="mt-16" label="Préparation du défi du jour… (ça peut prendre quelques secondes)" />

  // Résultat final (juste après avoir joué) ou récap si déjà joué aujourd'hui
  const finished = outcome ?? (today.alreadyPlayed ? { result: today.result, review: today.review, leaderboard: today.leaderboard, weekly: today.weekly } : null)
  const meId = finished?.result.rank ? finished.leaderboard[finished.result.rank - 1]?.userId : undefined

  // Écran de jeu
  if (playing && !today.alreadyPlayed && queue.length > 0) {
    const q = queue[0]
    const answeredCount = today.total - queue.length + (feedback ? 1 : 0)
    return (
      <div className="mx-auto max-w-xl">
        <GlassCard glow="cyan" className="flex flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>Question {Math.min(today.total - queue.length + 1, today.total)} / {today.total}</span>
            <span className="flex items-center gap-3">
              {!feedback && <CircularTimer remainingMs={remainingMs} totalMs={QUESTION_LIMIT_MS} size="sm" />}
              <span className="font-medium tabular-nums text-slate-300">⏱ {fmtSeconds(displayMs)}</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-neon-violet to-neon-cyan transition-[width] duration-500"
              style={{ width: `${(answeredCount / today.total) * 100}%` }}
            />
          </div>
          <p className="text-lg font-medium text-slate-100">{q.text}</p>
          {feedback ? (
            <div
              className={`rounded-xl border px-4 py-3 text-center ${
                feedback.correct ? 'border-emerald-400/30 bg-emerald-400/10' : 'border-rose-400/30 bg-rose-400/10'
              }`}
            >
              <p className={`font-semibold ${feedback.correct ? 'text-emerald-300' : 'text-rose-300'}`}>
                {feedback.correct
                  ? '✅ Bonne réponse !'
                  : feedback.reason === 'timeout'
                    ? '⏱ Temps écoulé !'
                    : feedback.reason === 'cheat'
                      ? '🚫 Question annulée (tu as quitté l’écran)'
                      : '❌ Raté…'}
              </p>
              {!feedback.correct && (
                <p className="mt-1 text-sm text-slate-300">
                  La réponse était : <strong className="text-slate-100">{feedback.answer}</strong>
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={answerCurrent} className="flex flex-col gap-3">
              <NeonInput ref={inputRef} autoFocus placeholder="Ta réponse…" value={input} onChange={(e) => setInput(e.target.value)} />
              <div className="flex gap-3">
                <NeonButton type="submit" className="flex-1" disabled={submitting}>
                  {submitting ? 'Vérification…' : queue.length === 1 ? 'Terminer' : 'Valider'}
                </NeonButton>
              </div>
            </form>
          )}
          <p className="text-center text-xs text-slate-500">Une seule tentative, 20 s par question — ne quitte pas l’écran, la question serait annulée. Réponds vite : le temps départage les ex æquo.</p>
        </GlassCard>
      </div>
    )
  }

  return (
    <PageTransition>
      <h1 className="mb-1 text-center font-display text-2xl font-bold tracking-widest uppercase">🗓️ Défi du jour</h1>
      <p className="mb-6 text-center text-sm text-slate-400">
        {fmtDate(today.date)} · {today.theme} · {today.total} questions · un seul essai
      </p>

      {finished ? (
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <GlassCard glow="violet" className="flex flex-col items-center gap-2 text-center">
            <p className="text-sm tracking-widest text-slate-400 uppercase">Ton résultat</p>
            <p className="text-5xl font-black text-neon-cyan">{finished.result.correctCount} / {today.total}</p>
            <p className="text-slate-300">
              {finished.result.rank ? `${finished.result.rank}ᵉ aujourd’hui` : ''} · {fmtSeconds(finished.result.totalMs)}
            </p>
          </GlassCard>
          {outcome && outcome.achievements.length > 0 && (
            <GlassCard className="flex flex-col gap-2">
              <p className="text-sm tracking-widest text-slate-400 uppercase">Hauts faits débloqués</p>
              {outcome.achievements.map((a) => (
                <div key={a.key} className={`flex items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-sm font-medium ${TIER_TEXT[a.tier]}`}>
                  <span className="text-xl">{a.emoji}</span>
                  <span>{a.label}</span>
                </div>
              ))}
            </GlassCard>
          )}
          <GlassCard className="flex flex-col gap-3">
            <p className="text-sm tracking-widest text-slate-400 uppercase">Classement du jour</p>
            <Leaderboard rows={finished.leaderboard} meId={meId} />
          </GlassCard>
          <GlassCard className="flex flex-col gap-3">
            <p className="text-sm tracking-widest text-slate-400 uppercase">Classement de la semaine (provisoire)</p>
            <Leaderboard rows={finished.weekly} meId={user?.id} emptyLabel="Aucun défi joué cette semaine pour l’instant." />
          </GlassCard>
          <GlassCard className="flex flex-col gap-2">
            <p className="text-sm tracking-widest text-slate-400 uppercase">Correction</p>
            {finished.review.map((r) => (
              <div key={r.idx} className="rounded-lg bg-white/[0.03] px-3 py-2 text-sm">
                <p className="text-slate-200">{r.text}</p>
                <p className="mt-1 text-slate-400">
                  {r.correct != null && (r.correct ? '✅ ' : '❌ ')}
                  Réponse : <strong className="text-slate-200">{r.answer}</strong>
                  {r.given != null && !r.correct && r.given !== '' && <span className="text-rose-300"> · tu as dit « {r.given} »</span>}
                </p>
              </div>
            ))}
          </GlassCard>
        </div>
      ) : (
        <div className="mx-auto max-w-xl">
          <GlassCard glow="cyan" className="flex flex-col items-center gap-4 text-center">
            <p className="text-slate-300">
              Le même quiz pour tout le monde aujourd’hui. {today.leaderboard.length > 0 ? `${today.leaderboard.length} joueur${today.leaderboard.length > 1 ? 's ont' : ' a'} déjà tenté leur chance.` : 'Sois le premier à le tenter !'}
            </p>
            {error && <p className="text-sm text-rose-400">{error}</p>}
            <NeonButton size="lg" onClick={begin}>
              {!today.alreadyPlayed && today.answeredQuestionIds.length > 0 ? '▶️ Reprendre le défi' : '🚀 Jouer le défi'}
            </NeonButton>
          </GlassCard>
          {today.leaderboard.length > 0 && (
            <GlassCard className="mt-4 flex flex-col gap-3">
              <p className="text-sm tracking-widest text-slate-400 uppercase">Classement du jour</p>
              <Leaderboard rows={today.leaderboard} />
            </GlassCard>
          )}
          {today.weekly.length > 0 && (
            <GlassCard className="mt-4 flex flex-col gap-3">
              <p className="text-sm tracking-widest text-slate-400 uppercase">Classement de la semaine (provisoire)</p>
              <Leaderboard rows={today.weekly} meId={user?.id} emptyLabel="Aucun défi joué cette semaine pour l’instant." />
            </GlassCard>
          )}
        </div>
      )}

      {history && history.filter((d) => d.date !== today.date).length > 0 && (
        <div className="mx-auto mt-8 max-w-xl">
          <h2 className="mb-3 text-center font-display text-lg font-bold tracking-widest text-slate-300 uppercase">Jours précédents</h2>
          <GlassCard className="flex flex-col gap-1.5">
            <div className="grid grid-cols-[1fr_4rem_3.5rem_3.5rem] gap-2 px-3 text-xs tracking-widest text-slate-500 uppercase">
              <span>Jour</span>
              <span className="text-right">Score</span>
              <span className="text-center">Rang</span>
              <span className="text-center">Joueurs</span>
            </div>
            {history
              .filter((d) => d.date !== today.date)
              .map((d) => (
                <div key={d.date} className="grid grid-cols-[1fr_4rem_3.5rem_3.5rem] items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate text-slate-200">{fmtDate(d.date)}</span>
                    <span className="block truncate text-xs text-slate-500">{d.theme}</span>
                  </span>
                  <span className="text-right font-bold text-neon-cyan">
                    {d.played ? `${d.correctCount}/${d.total}` : <span className="text-slate-500">—</span>}
                  </span>
                  <span className="text-center text-slate-300">{d.played && d.rank ? `${d.rank}ᵉ` : '—'}</span>
                  <span className="text-center text-slate-400">{d.players}</span>
                </div>
              ))}
          </GlassCard>
        </div>
      )}
    </PageTransition>
  )
}
