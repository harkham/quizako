import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { api } from '../api'
import { useAuth } from '../auth'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'

type HistoryGame = { code: string; theme: string; date: string; score: number; rank: number; playerCount: number }

const MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' }

export default function Profile() {
  const { user } = useAuth()
  const [games, setGames] = useState<HistoryGame[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ games: HistoryGame[] }>('/api/history')
      .then((r) => setGames(r.games))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!games) return <p className="mt-16 text-center text-slate-400">Chargement…</p>

  const totalScore = games.reduce((s, g) => s + g.score, 0)
  const wins = games.filter((g) => g.rank === 1).length

  return (
    <PageTransition>
      <h1 className="mb-6 text-center font-display text-2xl font-bold tracking-widest uppercase">
        {user?.pseudo}
      </h1>

      <div className="mb-6 grid grid-cols-3 gap-4">
        {[
          { label: 'Parties', value: games.length },
          { label: 'Victoires', value: wins },
          { label: 'Points cumulés', value: totalScore },
        ].map((stat, i) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
          >
            <GlassCard glow={i === 1 ? 'violet' : 'none'} className="py-4 text-center">
              <div className="font-display text-2xl font-black text-neon-cyan">
                {stat.value.toLocaleString('fr-FR')}
              </div>
              <div className="mt-1 text-xs tracking-widest text-slate-400 uppercase">{stat.label}</div>
            </GlassCard>
          </motion.div>
        ))}
      </div>

      {games.length === 0 ? (
        <GlassCard className="py-10 text-center text-slate-400">
          Aucune partie terminée pour l’instant. Lance ton premier quiz ! 🚀
        </GlassCard>
      ) : (
        <GlassCard className="flex flex-col gap-1.5">
          <div className="mb-1 grid grid-cols-[5.5rem_1fr_5rem_3.5rem_3.5rem] gap-2 px-3 text-xs tracking-widest text-slate-500 uppercase">
            <span>Date</span>
            <span>Thème</span>
            <span className="text-right">Score</span>
            <span className="text-center">Rang</span>
            <span className="text-center">Joueurs</span>
          </div>
          {games.map((g, i) => (
            <motion.div
              key={g.code + g.date}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15 + i * 0.06 }}
              className={`grid grid-cols-[5.5rem_1fr_5rem_3.5rem_3.5rem] items-center gap-2 rounded-lg px-3 py-2.5 text-sm ${
                g.rank === 1 ? 'border border-gold/20 bg-gold/5' : 'bg-white/[0.03]'
              }`}
            >
              {/* SQLite renvoie "YYYY-MM-DD HH:MM:SS" (UTC) : conversion en ISO avant parsing */}
              <span className="text-slate-400">
                {new Date(g.date.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR')}
              </span>
              <span className="truncate font-medium">{g.theme}</span>
              <span className="font-display text-right text-neon-cyan">
                {g.score.toLocaleString('fr-FR')}
              </span>
              <span className="text-center">{MEDALS[g.rank] ?? g.rank}</span>
              <span className="text-center text-slate-400">{g.playerCount}</span>
            </motion.div>
          ))}
        </GlassCard>
      )}
    </PageTransition>
  )
}
