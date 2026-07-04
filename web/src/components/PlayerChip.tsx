import { motion } from 'motion/react'

type Props = { pseudo: string; isHost: boolean; connected: boolean; answered?: boolean }

export default function PlayerChip({ pseudo, isHost, connected, answered = false }: Props) {
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.4, y: 12 }}
      animate={{ opacity: connected ? 1 : 0.35, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium ${
        isHost
          ? 'border-neon-violet/40 bg-neon-violet/10 text-violet-200'
          : 'border-white/10 bg-white/5 text-slate-200'
      } ${answered ? 'ring-2 ring-neon-cyan/60 shadow-[0_0_12px_rgba(34,211,238,0.35)]' : ''}`}
    >
      {isHost && <span aria-label="hôte">👑</span>}
      {pseudo}
      {answered && <span aria-label="a répondu" className="text-neon-cyan">✓</span>}
    </motion.span>
  )
}
