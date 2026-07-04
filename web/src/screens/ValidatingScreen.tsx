import { motion, AnimatePresence } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import type { PendingAnswer } from './types'

type Props = {
  isHost: boolean
  pending: PendingAnswer[]
  canonical: string
  onValidate: (userId: number, accepted: boolean) => void
}

export default function ValidatingScreen({ isHost, pending, canonical, onValidate }: Props) {
  if (!isHost || pending.length === 0) {
    return (
      <GlassCard className="flex flex-col items-center gap-4 py-12 text-center">
        <div className="animate-pulse text-3xl">🔍</div>
        <p className="text-slate-400">L’hôte vérifie les réponses…</p>
      </GlassCard>
    )
  }

  return (
    <GlassCard glow="violet" className="flex flex-col gap-4">
      <h2 className="text-center font-display text-lg font-bold tracking-widest uppercase">
        Validation des réponses
      </h2>
      <p className="text-center text-sm text-slate-400">
        Réponse attendue : <strong className="text-neon-cyan">{canonical}</strong>
      </p>
      <AnimatePresence>
        {pending.map((p) => (
          <motion.div
            key={p.userId}
            layout
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, x: 80, transition: { duration: 0.25 } }}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3"
          >
            <span className="min-w-0 flex-1">
              <strong>{p.pseudo}</strong> : «&nbsp;{p.text}&nbsp;»
            </span>
            <div className="flex gap-2">
              <NeonButton variant="success" onClick={() => onValidate(p.userId, true)}>
                ✓ Accepter
              </NeonButton>
              <NeonButton variant="danger" onClick={() => onValidate(p.userId, false)}>
                ✗ Refuser
              </NeonButton>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </GlassCard>
  )
}
