import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { api } from '../api'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import Loading from '../components/Loading'
import Avatar from '../components/Avatar'
import WinStreak from '../components/WinStreak'

type Opponent = { pseudo: string; avatar: string; winStreak: number }
type HistoryGame = {
  code: string
  theme: string
  date: string
  score: number
  rank: number
  playerCount: number
  opponents: Opponent[]
}

type QuestionReview = {
  index: number
  text: string
  answer: string
  answers: {
    userId: number
    pseudo: string
    avatar: string
    text: string
    correct: boolean
    points: number
    responseMs: number | null
  }[]
}

type GameDetail = {
  game: { code: string; theme: string; date: string }
  ranking: { userId: number; pseudo: string; avatar: string; score: number; rank: number }[]
  review: QuestionReview[]
}

const MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' }

function formatDate(date: string) {
  // SQLite renvoie "YYYY-MM-DD HH:MM:SS" (UTC) : conversion en ISO avant parsing
  return new Date(date.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR')
}

function GameDetailPanel({ code }: { code: string }) {
  const [detail, setDetail] = useState<GameDetail | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<GameDetail>(`/api/history/${code}`)
      .then(setDetail)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [code])

  if (error) return <p className="px-3 py-3 text-sm text-rose-400">{error}</p>
  if (!detail) return <p className="px-3 py-3 text-sm text-slate-400">Chargement…</p>

  return (
    <div className="flex flex-col gap-1 px-1 pb-2">
      {detail.review.map((q) => (
        <details key={q.index} className="rounded-lg odd:bg-white/[0.03]">
          <summary className="cursor-pointer rounded-lg px-3 py-2 font-medium text-slate-200 select-none">
            Question {q.index + 1} · {q.text}
          </summary>
          <div className="px-3 pb-3">
            <p className="mb-2 text-sm text-slate-400">
              Réponse : <span className="font-semibold text-neon-cyan">{q.answer}</span>
            </p>
            <div className="flex flex-col gap-1">
              {q.answers.map((a) => (
                <div key={a.userId} className="flex items-center gap-3 rounded-lg px-3 py-1.5 odd:bg-white/[0.03]">
                  <span>{a.correct ? '✅' : '❌'}</span>
                  <Avatar seed={a.avatar} size={20} />
                  <span className="font-medium">{a.pseudo}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-400">
                    {a.text ? `« ${a.text} »` : '—'}
                  </span>
                  {a.responseMs !== null && (
                    <span className="shrink-0 text-xs text-slate-500">
                      {(a.responseMs / 1000).toFixed(1).replace('.', ',')} s
                    </span>
                  )}
                  <span
                    className={`font-display text-sm font-bold ${a.points > 0 ? 'text-neon-cyan' : a.points < 0 ? 'text-rose-400' : 'text-slate-500'}`}
                  >
                    {a.points > 0 ? '+' : ''}
                    {a.points}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </details>
      ))}
    </div>
  )
}

export default function History() {
  const [games, setGames] = useState<HistoryGame[] | null>(null)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    api<{ games: HistoryGame[] }>('/api/history')
      .then((r) => setGames(r.games))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!games) return <Loading className="mt-16" />

  return (
    <PageTransition>
      <h1 className="mb-6 text-center font-display text-2xl font-bold tracking-widest uppercase">
        📜 Historique des parties
      </h1>
      {games.length === 0 ? (
        <GlassCard className="py-10 text-center text-slate-400">
          Aucune partie terminée pour l’instant. Lance ton premier quiz ! 🚀
        </GlassCard>
      ) : (
        <GlassCard className="flex flex-col gap-1.5">
          <div className="mb-1 grid grid-cols-[5.5rem_1fr_1fr_5rem_3.5rem] gap-2 px-3 text-xs tracking-widest text-slate-500 uppercase">
            <span>Date</span>
            <span>Thème</span>
            <span>Adversaires</span>
            <span className="text-right">Score</span>
            <span className="text-center">Rang</span>
          </div>
          {games.map((g, i) => (
            <div key={g.code}>
              <motion.button
                type="button"
                onClick={() => setExpanded((c) => (c === g.code ? null : g.code))}
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 + i * 0.06 }}
                className={`grid w-full grid-cols-[5.5rem_1fr_1fr_5rem_3.5rem] items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-white/[0.06] ${
                  g.rank === 1 ? 'border border-gold/20 bg-gold/5' : 'bg-white/[0.03]'
                }`}
              >
                <span className="text-slate-400">{formatDate(g.date)}</span>
                <span className="truncate font-medium">{g.theme}</span>
                <span className="flex min-w-0 items-center gap-1 truncate text-slate-400">
                  {g.opponents.length === 0 ? (
                    <span className="text-slate-600">solo</span>
                  ) : (
                    g.opponents.map((o) => (
                      <span key={o.pseudo} title={o.pseudo} className="inline-flex items-center gap-0.5">
                        <Avatar seed={o.avatar} size={20} />
                        <WinStreak streak={o.winStreak} />
                      </span>
                    ))
                  )}
                </span>
                <span className="font-display text-right text-neon-cyan">{g.score.toLocaleString('fr-FR')}</span>
                <span className="text-center">{MEDALS[g.rank] ?? g.rank}</span>
              </motion.button>
              <AnimatePresence initial={false}>
                {expanded === g.code && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <GameDetailPanel code={g.code} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </GlassCard>
      )}
    </PageTransition>
  )
}
