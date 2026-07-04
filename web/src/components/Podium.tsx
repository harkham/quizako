import { useEffect } from 'react'
import { motion } from 'motion/react'
import confetti from 'canvas-confetti'
import AnimatedNumber from './AnimatedNumber'

export type RankingEntry = { userId: number; pseudo: string; score: number; rank: number }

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
  const steps = ranking.slice(0, 3)
  const others = ranking.slice(3)
  const bySlot = [steps[1], steps[0], steps[2]] // 2e, 1er, 3e

  useEffect(() => {
    const t = setTimeout(fireConfetti, 1500)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className="flex flex-col items-center gap-8">
      <div className="flex items-end justify-center gap-4">
        {bySlot.map((entry) => {
          if (!entry) return null
          const cfg = STEP[Math.min(entry.rank, 3) as 1 | 2 | 3]
          return (
            <div key={entry.userId} className="flex w-28 flex-col items-center gap-2 sm:w-36">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: cfg.delay + 0.35 }}
                className="text-center"
              >
                <div className="text-3xl">{cfg.medal}</div>
                <div className={`max-w-full truncate font-semibold ${cfg.color}`}>{entry.pseudo}</div>
                <div className="font-display text-sm text-slate-300">
                  <AnimatedNumber value={entry.score} /> pts
                </div>
              </motion.div>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: cfg.delay, type: 'spring', stiffness: 160, damping: 20 }}
                className={`w-full origin-bottom rounded-t-xl border border-b-0 bg-gradient-to-t from-white/5 to-white/15 ${cfg.height} ${cfg.glow} flex items-start justify-center pt-3`}
              >
                <span className={`font-display text-2xl font-black ${cfg.color}`}>{entry.rank}</span>
              </motion.div>
            </div>
          )
        })}
      </div>
      {others.length > 0 && (
        <div className="flex w-full max-w-sm flex-col gap-1.5">
          {others.map((p, i) => (
            <motion.div
              key={p.userId}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 1.6 + i * 0.1 }}
              className="flex items-center gap-3 rounded-lg border border-white/5 bg-white/5 px-4 py-2 text-sm"
            >
              <span className="font-display w-6 text-slate-400">{p.rank}</span>
              <span className="flex-1">{p.pseudo}</span>
              <span className="font-display text-slate-300">{p.score.toLocaleString('fr-FR')} pts</span>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  )
}
