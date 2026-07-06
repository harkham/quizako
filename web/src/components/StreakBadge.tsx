import { motion } from 'motion/react'

// Courbe dupliquée depuis le serveur (scoring.ts / streakBonus) pour dériver le bonus à partir de
// la seule série broadcastée dans PlayerView. Garder les deux synchronisées.
export function streakBonus(streak: number): number {
  return Math.min(Math.max(streak - 1, 0), 4) * 25
}

// Palier visuel : la couleur et l'intensité du halo grimpent avec le bonus, de l'ambre tranquille
// (+25) au violet incandescent (+100).
const TIERS: Record<number, { text: string; ring: string; glow: string }> = {
  25: { text: 'text-amber-300', ring: 'border-amber-400/50 bg-amber-400/10', glow: '0 0 10px rgba(251,191,36,0.55)' },
  50: { text: 'text-orange-300', ring: 'border-orange-400/60 bg-orange-400/15', glow: '0 0 16px rgba(251,146,60,0.6)' },
  75: { text: 'text-pink-300', ring: 'border-pink-400/60 bg-pink-400/15', glow: '0 0 22px rgba(244,114,182,0.65)' },
  100: { text: 'text-violet-200', ring: 'border-violet-400/70 bg-violet-400/20', glow: '0 0 30px rgba(167,139,250,0.85)' },
}

type Props = {
  streak: number
  /** Bonus exact fourni par le serveur ; sinon dérivé de la série. */
  bonus?: number
  size?: 'sm' | 'lg'
  className?: string
}

export default function StreakBadge({ streak, bonus, size = 'sm', className = '' }: Props) {
  const value = bonus ?? streakBonus(streak)
  if (value <= 0) return null
  const tier = TIERS[value] ?? TIERS[100]
  const lg = size === 'lg'
  return (
    <motion.span
      initial={{ scale: 0, rotate: -14 }}
      animate={{ scale: 1, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 500, damping: 13 }}
      style={{ boxShadow: tier.glow }}
      title={`${streak} bonnes réponses d'affilée — +${value} pts`}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border font-display font-black ${tier.ring} ${tier.text} ${
        lg ? 'gap-1 px-3.5 py-1 text-xl' : 'px-1.5 py-0.5 text-xs'
      } ${className}`}
    >
      <motion.span
        aria-hidden
        animate={{ scale: [1, 1.25, 1] }}
        transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
        className={lg ? 'text-2xl' : ''}
      >
        🔥
      </motion.span>
      +{value}
    </motion.span>
  )
}
