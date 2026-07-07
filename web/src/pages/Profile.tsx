import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { api } from '../api'
import { useAuth } from '../auth'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import Loading from '../components/Loading'
import AvatarWithLevel from '../components/AvatarWithLevel'
import AvatarPicker from '../components/AvatarPicker'
import WinStreak from '../components/WinStreak'
import { levelFromXp } from '../level'

type HistoryGame = { code: string; theme: string; date: string; score: number; rank: number }
type AchievementDto = {
  key: string
  label: string
  emoji: string
  tier: 'bronze' | 'silver' | 'gold'
  description: string
  unlockedAt: string | null
}

const TIER_TEXT: Record<AchievementDto['tier'], string> = { bronze: 'text-bronze', silver: 'text-silver', gold: 'text-gold' }

export default function Profile() {
  const { user, updateAvatar } = useAuth()
  const [games, setGames] = useState<HistoryGame[] | null>(null)
  const [error, setError] = useState('')
  const [achievements, setAchievements] = useState<AchievementDto[] | null>(null)

  useEffect(() => {
    api<{ games: HistoryGame[] }>('/api/history')
      .then((r) => setGames(r.games))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
    api<{ achievements: AchievementDto[] }>('/api/achievements')
      .then((r) => setAchievements(r.achievements))
      .catch(() => {})
  }, [])

  if (error) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!games) return <Loading className="mt-16" />

  const totalScore = games.reduce((s, g) => s + g.score, 0)
  const wins = games.filter((g) => g.rank === 1).length
  const { level, xpIntoLevel, xpForNextLevel, progress } = levelFromXp(totalScore)

  return (
    <PageTransition>
      <div className="mb-6 flex flex-col items-center gap-3">
        <AvatarWithLevel seed={user?.avatar ?? ''} totalScore={totalScore} size={72} />
        <h1 className="flex items-center gap-2 text-center font-display text-2xl font-bold tracking-widest uppercase">
          {user?.pseudo}
          <WinStreak streak={user?.winStreak ?? 0} />
        </h1>
      </div>

      <GlassCard className="mb-6">
        <div className="mb-2 flex items-center justify-between gap-2 text-xs">
          <span className="font-display font-bold tracking-widest text-neon-cyan uppercase">Niveau {level}</span>
          <span className="text-slate-400 tabular-nums">
            {xpIntoLevel.toLocaleString('fr-FR')} / {xpForNextLevel.toLocaleString('fr-FR')} XP
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-violet"
            initial={{ width: 0 }}
            animate={{ width: `${progress * 100}%` }}
            transition={{ duration: 1, ease: 'easeOut' }}
          />
        </div>
        <div className="mt-2 text-center text-xs text-slate-500">
          Plus que {(xpForNextLevel - xpIntoLevel).toLocaleString('fr-FR')} XP jusqu'au niveau {level + 1}
        </div>
      </GlassCard>

      {user && (
        <GlassCard className="mb-6">
          <h2 className="mb-3 text-center text-xs tracking-widest text-slate-500 uppercase">Choisir un avatar</h2>
          <AvatarPicker value={user.avatar} onChange={(seed) => void updateAvatar(seed)} />
        </GlassCard>
      )}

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
              {/* Police de texte (pas Orbitron) : son zéro barré se lit comme un pictogramme. */}
              <div className="text-3xl font-black text-neon-cyan tabular-nums">
                {stat.value.toLocaleString('fr-FR')}
              </div>
              <div className="mt-1 text-xs tracking-widest text-slate-400 uppercase">{stat.label}</div>
            </GlassCard>
          </motion.div>
        ))}
      </div>

      {achievements && (
        <GlassCard className="mb-6">
          <h2 className="mb-3 text-xs tracking-widest text-slate-500 uppercase">Hauts faits</h2>
          <div className="grid grid-cols-3 gap-3">
            {achievements.map((a) => (
              <div
                key={a.key}
                title={a.description}
                className={`flex flex-col items-center gap-1 rounded-lg border px-3 py-3 text-center ${
                  a.unlockedAt ? 'border-white/10 bg-white/[0.03]' : 'border-white/5 bg-white/[0.01] opacity-40 grayscale'
                }`}
              >
                <span className="text-3xl">{a.emoji}</span>
                <span className={`text-xs font-medium ${a.unlockedAt ? TIER_TEXT[a.tier] : 'text-slate-500'}`}>
                  {a.label}
                </span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </PageTransition>
  )
}
