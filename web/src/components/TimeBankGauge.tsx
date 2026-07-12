import { motion } from 'motion/react'
import Avatar from './Avatar'
import AnimatedNumber from './AnimatedNumber'

type Props = {
  pseudo: string
  avatar: string
  ms: number
  maxMs: number
  active?: boolean
  connected?: boolean
  finished?: boolean
  size?: 'md' | 'sm'
  className?: string
}

// LA ressource du jeu : une fiole d'énergie néon qui se remplit proportionnellement à la banque de
// temps du joueur. Toujours visible, toujours lisible — avatar au-dessus, secondes en Orbitron.
export default function TimeBankGauge({
  pseudo,
  avatar,
  ms,
  maxMs,
  active = false,
  connected = true,
  finished = false,
  size = 'md',
  className = '',
}: Props) {
  const pct = Math.max(2, Math.min(100, (ms / Math.max(maxMs, 1)) * 100))
  const seconds = Math.max(0, Math.round(ms / 1000))
  const color = ms <= 10_000 ? '#fb7185' : ms <= 20_000 ? '#fb923c' : 'var(--color-neon-cyan)'
  const vial = size === 'md' ? 'h-28 w-9 sm:h-36 sm:w-11' : 'h-16 w-7'

  return (
    <div className={`flex flex-col items-center gap-1.5 ${className}`}>
      <div className="relative">
        {active && (
          <motion.div
            aria-hidden
            className="absolute inset-0 -m-2 rounded-full bg-neon-cyan/40 blur-md animate-halo-pulse"
          />
        )}
        <Avatar
          seed={avatar}
          size={active ? 36 : 26}
          className={`relative transition-all ${connected ? '' : 'opacity-40 grayscale'} ${
            active ? 'ring-2 ring-neon-cyan shadow-glow-cyan' : ''
          }`}
        />
        {finished && (
          <span className="absolute -right-1 -bottom-1 text-xs" aria-label="arrivé">
            🏁
          </span>
        )}
      </div>
      <div
        className={`relative overflow-hidden rounded-full border border-white/15 bg-white/5 backdrop-blur-sm ${vial}`}
        style={{ boxShadow: 'inset 0 2px 10px rgba(0,0,0,0.55)' }}
      >
        <motion.div
          className="absolute inset-x-0 bottom-0 rounded-full"
          style={{ background: `linear-gradient(to top, ${color}, color-mix(in srgb, ${color} 60%, white))` }}
          animate={{ height: `${pct}%`, boxShadow: `0 0 12px ${color}` }}
          transition={{ type: 'spring', stiffness: 110, damping: 18 }}
        />
      </div>
      <div className="font-display text-xs font-bold sm:text-sm" style={{ color }}>
        <AnimatedNumber value={seconds} />
        <span className="ml-0.5">s</span>
      </div>
      <span className="max-w-[4.5rem] truncate text-[0.65rem] text-slate-400 sm:text-xs">{pseudo}</span>
    </div>
  )
}
