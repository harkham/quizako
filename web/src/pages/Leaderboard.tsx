import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { api } from '../api'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import Loading from '../components/Loading'
import AvatarWithLevel from '../components/AvatarWithLevel'
import WinStreak from '../components/WinStreak'

type Row = {
  pseudo: string
  avatar: string
  winStreak: number
  totalScore: number
  gamesPlayed: number
  wins: number
  winRate: number
}

const RANK_STYLE: Record<number, string> = {
  0: 'text-gold',
  1: 'text-silver',
  2: 'text-bronze',
}

export default function Leaderboard() {
  const [players, setPlayers] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ players: Row[] }>('/api/leaderboard')
      .then((r) => setPlayers(r.players))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!players) return <Loading className="mt-16" />

  return (
    <PageTransition>
      <h1 className="mb-6 text-center font-display text-2xl font-bold tracking-widest uppercase">
        🏆 Classement général
      </h1>
      {players.length === 0 ? (
        <GlassCard className="py-10 text-center text-slate-400">
          Aucune partie terminée pour l’instant. Le trône est à prendre ! 👑
        </GlassCard>
      ) : (
        <GlassCard className="flex flex-col gap-1.5">
          <div className="mb-1 grid grid-cols-[2.5rem_1fr_6rem_4rem_4.5rem_4.5rem] gap-2 px-3 text-xs tracking-widest text-slate-500 uppercase">
            <span>#</span>
            <span>Joueur</span>
            <span className="text-right">Score</span>
            <span className="text-center">Parties</span>
            <span className="text-center">Victoires</span>
            <span className="text-center">% Victoires</span>
          </div>
          {players.map((p, i) => (
            <motion.div
              key={p.pseudo}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 + i * 0.07 }}
              className={`grid grid-cols-[2.5rem_1fr_6rem_4rem_4.5rem_4.5rem] items-center gap-2 rounded-lg px-3 py-3 text-sm ${
                i === 0 ? 'border border-gold/25 bg-gold/5 shadow-glow-gold' : 'bg-white/[0.03]'
              }`}
            >
              <span className={`font-display text-lg font-black ${RANK_STYLE[i] ?? 'text-slate-400'}`}>
                {i + 1}
              </span>
              <span className="flex min-w-0 items-center gap-2 truncate font-medium">
                <AvatarWithLevel seed={p.avatar} totalScore={p.totalScore} size={22} />
                <span className="truncate">{p.pseudo}</span>
                <WinStreak streak={p.winStreak} />
              </span>
              <span className="font-display text-right font-bold text-neon-cyan">
                {p.totalScore.toLocaleString('fr-FR')}
              </span>
              <span className="text-center text-slate-400">{p.gamesPlayed}</span>
              <span className="text-center text-slate-300">{p.wins}</span>
              <span className="text-center text-slate-400">{p.winRate}%</span>
            </motion.div>
          ))}
        </GlassCard>
      )}
    </PageTransition>
  )
}
