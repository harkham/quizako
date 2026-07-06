import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../api'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import Avatar from '../components/Avatar'

type LeaderRow = { userId: number; pseudo: string; avatar: string; correctCount: number; totalMs: number }
type ReviewRow = { idx: number; text: string; answer: string; given?: string; correct?: boolean }
type Result = { correctCount: number; totalMs: number; rank: number | null }
type PlayQuestion = { id: number; idx: number; text: string }

type Today = {
  date: string
  theme: string
  total: number
  leaderboard: LeaderRow[]
} & (
  | { alreadyPlayed: true; result: Result; review: ReviewRow[]; questions?: undefined }
  | { alreadyPlayed: false; questions: PlayQuestion[]; result?: undefined; review?: undefined }
)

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

type Submitted = { questionId: number; text: string; responseMs: number }

const RANK_STYLE: Record<number, string> = { 0: 'text-gold', 1: 'text-silver', 2: 'text-bronze' }

const fmtSeconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

function Leaderboard({ rows, meId }: { rows: LeaderRow[]; meId?: number }) {
  if (rows.length === 0) {
    return <p className="text-center text-sm text-slate-400">Personne n’a encore joué aujourd’hui. À toi de lancer les hostilités ! ⚡</p>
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
  const [today, setToday] = useState<Today | null>(null)
  const [history, setHistory] = useState<HistoryDay[] | null>(null)
  const [error, setError] = useState('')

  // État de jeu
  const [playing, setPlaying] = useState(false)
  const [index, setIndex] = useState(0)
  const [input, setInput] = useState('')
  const [answers, setAnswers] = useState<Submitted[]>([])
  const [outcome, setOutcome] = useState<{ result: Result; review: ReviewRow[]; leaderboard: LeaderRow[] } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const startRef = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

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

  const begin = () => {
    setPlaying(true)
    setIndex(0)
    setInput('')
    setAnswers([])
    setOutcome(null)
    startRef.current = Date.now()
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const answerCurrent = async (e: FormEvent) => {
    e.preventDefault()
    if (!today || today.alreadyPlayed || !today.questions) return
    const q = today.questions[index]
    const next = [...answers, { questionId: q.id, text: input.trim(), responseMs: Date.now() - startRef.current }]
    if (index + 1 < today.questions.length) {
      setAnswers(next)
      setIndex(index + 1)
      setInput('')
      startRef.current = Date.now()
      setTimeout(() => inputRef.current?.focus(), 0)
      return
    }
    // Dernière question : on soumet
    setSubmitting(true)
    try {
      const res = await api<{ result: Result; review: ReviewRow[]; leaderboard: LeaderRow[] }>('/api/daily/submit', {
        method: 'POST',
        body: JSON.stringify({ answers: next }),
      })
      setOutcome(res)
      setPlaying(false)
      api<{ days: HistoryDay[] }>('/api/daily/history')
        .then((r) => setHistory(r.days))
        .catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
      setPlaying(false)
    } finally {
      setSubmitting(false)
    }
  }

  if (error && !today) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!today) return <p className="mt-16 text-center text-slate-400">Préparation du défi du jour… (ça peut prendre quelques secondes)</p>

  // Résultat final (juste après avoir joué) ou récap si déjà joué aujourd'hui
  const finished = outcome ?? (today.alreadyPlayed ? { result: today.result, review: today.review, leaderboard: today.leaderboard } : null)
  const meId = finished?.result.rank ? finished.leaderboard[finished.result.rank - 1]?.userId : undefined

  // Écran de jeu
  if (playing && !today.alreadyPlayed && today.questions) {
    const q = today.questions[index]
    return (
      <div className="mx-auto max-w-xl">
        <GlassCard glow="cyan" className="flex flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>Question {index + 1} / {today.questions.length}</span>
            <span>🗓️ Défi du jour</span>
          </div>
          <p className="text-lg font-medium text-slate-100">{q.text}</p>
          <form onSubmit={answerCurrent} className="flex flex-col gap-3">
            <NeonInput ref={inputRef} autoFocus placeholder="Ta réponse…" value={input} onChange={(e) => setInput(e.target.value)} />
            <div className="flex gap-3">
              <NeonButton type="submit" className="flex-1" disabled={submitting}>
                {index + 1 >= today.questions.length ? (submitting ? 'Envoi…' : 'Terminer') : 'Suivant'}
              </NeonButton>
            </div>
          </form>
          <p className="text-center text-xs text-slate-500">Une seule tentative — pas de retour en arrière. Réponds vite : le temps départage les ex æquo.</p>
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
          <GlassCard className="flex flex-col gap-3">
            <p className="text-sm tracking-widest text-slate-400 uppercase">Classement du jour</p>
            <Leaderboard rows={finished.leaderboard} meId={meId} />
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
            <NeonButton size="lg" onClick={begin}>🚀 Jouer le défi</NeonButton>
          </GlassCard>
          {today.leaderboard.length > 0 && (
            <GlassCard className="mt-4 flex flex-col gap-3">
              <p className="text-sm tracking-widest text-slate-400 uppercase">Classement du jour</p>
              <Leaderboard rows={today.leaderboard} />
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
