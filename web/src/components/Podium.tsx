import { useEffect } from 'react'
import { motion } from 'motion/react'
import confetti from 'canvas-confetti'
import AnimatedNumber from './AnimatedNumber'
import AvatarWithLevel from './AvatarWithLevel'
import WinStreak from './WinStreak'
import LevelProgressBar from './LevelProgressBar'

export type RankingEntry = {
  userId: number
  pseudo: string
  avatar: string
  score: number
  // Mode plateau : bonnes réponses du quiz final, critère réel du classement — affichées à la
  // place des points quand présentes.
  correctCount?: number
  rank: number
  winStreak: number
  xpBefore: number
  xpAfter: number
}

const STEP = {
  1: { height: 'h-44', delay: 1.1, color: 'text-gold', glow: 'shadow-glow-gold border-gold/40', medal: '🥇' },
  2: { height: 'h-32', delay: 0.55, color: 'text-silver', glow: 'border-silver/30', medal: '🥈' },
  3: { height: 'h-24', delay: 0.15, color: 'text-bronze', glow: 'border-bronze/30', medal: '🥉' },
} as const

function fireConfetti() {
  const opts = { spread: 70, ticks: 220, gravity: 0.9, disableForReducedMotion: true }
  confetti({ ...opts, particleCount: 90, origin: { x: 0.2, y: 0.8 }, angle: 60 })
  confetti({ ...opts, particleCount: 90, origin: { x: 0.8, y: 0.8 }, angle: 120 })
  setTimeout(
    () => confetti({ ...opts, particleCount: 140, origin: { x: 0.5, y: 0.6 }, spread: 120 }),
    500
  )
}

export default function Podium({ ranking }: { ranking: RankingEntry[] }) {
  const groups = new Map<number, RankingEntry[]>()
  for (const r of ranking) groups.set(r.rank, [...(groups.get(r.rank) ?? []), r])
  const ranks = [...groups.keys()].sort((a, b) => a - b)
  const stepRanks = ranks.slice(0, 3)
  const otherRanks = ranks.slice(3)
  const bySlot = [stepRanks[1], stepRanks[0], stepRanks[2]] // 2e, 1er, 3e

  useEffect(() => {
    const t = setTimeout(fireConfetti, 1500)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className="flex flex-col items-center gap-8">
      <div className="flex w-full items-end justify-center gap-2 sm:gap-4">
        {bySlot.map((rank) => {
          if (rank === undefined) return null
          const group = groups.get(rank)!
          const cfg = STEP[Math.min(rank, 3) as 1 | 2 | 3]
          return (
            <div key={rank} className="flex min-w-0 w-20 flex-col items-center gap-2 sm:w-36">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: cfg.delay + 0.35 }}
                className="text-center"
              >
                <div className="text-2xl sm:text-3xl">{cfg.medal}</div>
                <div className="flex flex-wrap justify-center gap-x-2">
                  {group.map((entry) => (
                    <span
                      key={entry.userId}
                      className={`inline-flex max-w-full items-center gap-1 truncate font-semibold ${cfg.color}`}
                    >
                      <AvatarWithLevel seed={entry.avatar} totalScore={entry.xpAfter} size={20} />
                      {entry.pseudo}
                      <WinStreak streak={entry.winStreak} />
                    </span>
                  ))}
                </div>
                <div className="font-display text-sm text-slate-300">
                  {group.map((entry) => (
                    <div key={entry.userId}>
                      {entry.correctCount !== undefined ? (
                        <>
                          <AnimatedNumber value={entry.correctCount} />{' '}
                          {entry.correctCount > 1 ? 'bonnes réponses' : 'bonne réponse'}
                        </>
                      ) : (
                        <>
                          <AnimatedNumber value={entry.score} /> pts
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </motion.div>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: cfg.delay, type: 'spring', stiffness: 160, damping: 20 }}
                className={`w-full origin-bottom rounded-t-xl border border-b-0 bg-gradient-to-t from-white/5 to-white/15 ${cfg.height} ${cfg.glow} flex items-start justify-center pt-3`}
              >
                <span className={`font-display text-2xl font-black ${cfg.color}`}>{rank}</span>
              </motion.div>
            </div>
          )
        })}
      </div>
      {otherRanks.length > 0 && (
        <div className="flex w-full max-w-sm flex-col gap-1.5">
          {otherRanks.flatMap((rank) => groups.get(rank)!).map((p, i) => (
            <motion.div
              key={p.userId}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 1.6 + i * 0.1 }}
              className="flex items-center gap-3 rounded-lg border border-white/5 bg-white/5 px-4 py-2 text-sm"
            >
              <span className="font-display w-6 text-slate-400">{p.rank}</span>
              <AvatarWithLevel seed={p.avatar} totalScore={p.xpAfter} size={20} />
              <span className="flex-1">{p.pseudo}</span>
              <WinStreak streak={p.winStreak} />
              <span className="font-display text-slate-300">
                {p.correctCount !== undefined
                  ? `${p.correctCount} ${p.correctCount > 1 ? 'bonnes réponses' : 'bonne réponse'}`
                  : `${p.score.toLocaleString('fr-FR')} pts`}
              </span>
            </motion.div>
          ))}
        </div>
      )}
      <div className="flex w-full max-w-sm flex-col gap-2">
        {ranking
          .slice()
          .sort((a, b) => a.rank - b.rank)
          .map((entry, i) => (
            <motion.div
              key={entry.userId}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1.8 + i * 0.1 }}
            >
              <LevelProgressBar
                pseudo={entry.pseudo}
                avatar={entry.avatar}
                xpBefore={entry.xpBefore}
                xpAfter={entry.xpAfter}
              />
            </motion.div>
          ))}
      </div>
    </div>
  )
}
