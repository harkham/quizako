import { useEffect, useState } from 'react'
import { animate, motion, useMotionValue, useMotionValueEvent, useTransform } from 'motion/react'
import Avatar from './Avatar'
import LevelBadge from './LevelBadge'
import { levelFromXp } from '../level'

type Props = { pseudo: string; avatar: string; xpBefore: number; xpAfter: number }

export default function LevelProgressBar({ pseudo, avatar, xpBefore, xpAfter }: Props) {
  const before = levelFromXp(xpBefore)
  const gained = Math.max(0, xpAfter - xpBefore)

  // XP animée en continu : la largeur de la barre et le compteur de points
  // restants en dérivent, donc ils restent parfaitement synchronisés.
  const xp = useMotionValue(xpBefore)
  const [level, setLevel] = useState(before.level)

  useEffect(() => {
    const controls = animate(xp, xpAfter, { duration: 3, delay: 0.6, ease: 'easeInOut' })
    return () => controls.stop()
  }, [xp, xpAfter])

  useMotionValueEvent(xp, 'change', (v) => setLevel(levelFromXp(v).level))

  const width = useTransform(xp, (v) => `${levelFromXp(v).progress * 100}%`)
  const remaining = useTransform(xp, (v) => `+${Math.ceil(xpAfter - v).toLocaleString('fr-FR')} XP`)
  const remainingOpacity = useTransform(xp, (v) => (xpAfter - v > 0.5 ? 1 : 0))

  return (
    <div className="flex items-center gap-3 rounded-lg border border-white/5 bg-white/5 px-4 py-2.5">
      <span className="relative inline-block shrink-0">
        <Avatar seed={avatar} size={28} />
        <LevelBadge level={level} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
          <span className="truncate font-medium">{pseudo}</span>
          <span className="flex shrink-0 items-center gap-2">
            {level > before.level && (
              <motion.span
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                className="font-semibold text-neon-cyan"
              >
                Niveau supérieur ! 🎉
              </motion.span>
            )}
            {gained > 0 && (
              <motion.span
                className="font-display font-semibold text-neon-violet"
                style={{ opacity: remainingOpacity }}
              >
                {remaining}
              </motion.span>
            )}
          </span>
        </div>
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-violet"
            style={{ width }}
          />
        </div>
      </div>
    </div>
  )
}
