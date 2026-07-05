import { motion } from 'motion/react'
import Avatar from './Avatar'
import LevelBadge from './LevelBadge'
import { levelFromXp } from '../level'

type Props = { pseudo: string; avatar: string; xpBefore: number; xpAfter: number }

export default function LevelProgressBar({ pseudo, avatar, xpBefore, xpAfter }: Props) {
  const before = levelFromXp(xpBefore)
  const after = levelFromXp(xpAfter)
  const leveledUp = after.level > before.level

  return (
    <div className="flex items-center gap-3 rounded-lg border border-white/5 bg-white/5 px-4 py-2.5">
      <span className="relative inline-block shrink-0">
        <Avatar seed={avatar} size={28} />
        <LevelBadge level={after.level} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
          <span className="truncate font-medium">{pseudo}</span>
          {leveledUp && <span className="shrink-0 font-semibold text-neon-cyan">Niveau supérieur ! 🎉</span>}
        </div>
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-violet"
            initial={{ width: `${before.progress * 100}%` }}
            animate={{
              width: leveledUp
                ? [`${before.progress * 100}%`, '100%', '0%', `${after.progress * 100}%`]
                : `${after.progress * 100}%`,
            }}
            transition={
              leveledUp
                ? { duration: 1.6, times: [0, 0.45, 0.47, 1], ease: 'easeOut' }
                : { duration: 1, ease: 'easeOut', delay: 0.2 }
            }
          />
        </div>
      </div>
    </div>
  )
}
