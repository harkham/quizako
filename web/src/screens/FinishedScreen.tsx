import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import Podium from '../components/Podium'
import { ding } from '../sound'
import type { Award, Ranking } from './types'

type Props = { podium: Ranking; awards: Award[] | null; awardsFailed: boolean; onHome: () => void }

const FIRST_REVEAL_MS = 800
const REVEAL_INTERVAL_MS = 3000

// Le serveur envoie les awards déjà triés dans l'ordre de cérémonie
// (du dernier du classement au premier) : on les révèle un par un.
export default function FinishedScreen({ podium, awards, awardsFailed, onHome }: Props) {
  const [revealed, setRevealed] = useState(0)

  useEffect(() => {
    if (!awards || revealed >= awards.length) return
    const t = setTimeout(
      () => {
        ding()
        setRevealed((n) => n + 1)
      },
      revealed === 0 ? FIRST_REVEAL_MS : REVEAL_INTERVAL_MS
    )
    return () => clearTimeout(t)
  }, [awards, revealed])

  const waiting = (
    <motion.p
      animate={{ opacity: [0.4, 1, 0.4] }}
      transition={{ duration: 1.8, repeat: Infinity }}
      className="text-center text-sm text-slate-300"
    >
      🏆 Le jury délibère…
    </motion.p>
  )

  return (
    <GlassCard glow="violet" className="flex flex-col items-center gap-8 py-10">
      <h2 className="animate-neon-pulse font-display text-3xl font-black tracking-widest uppercase">
        Podium
      </h2>
      <Podium ranking={podium} />

      {awardsFailed ? (
        <p className="text-sm text-slate-400">Le jury s’est endormi 😴</p>
      ) : awards === null ? (
        waiting
      ) : (
        <div className="flex w-full max-w-md flex-col gap-3">
          {awards.slice(0, revealed).map((a) => (
            <motion.div
              key={a.userId}
              initial={{ opacity: 0, y: 24, scale: 0.8 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-center"
            >
              <p className="font-display text-lg font-black text-neon-cyan">{a.title}</p>
              <p className="text-sm font-semibold text-slate-200">{a.pseudo}</p>
              <p className="mt-1 text-sm text-slate-400">{a.reason}</p>
            </motion.div>
          ))}
          {revealed < awards.length && waiting}
        </div>
      )}

      <NeonButton size="lg" onClick={onHome}>
        Retour à l’accueil
      </NeonButton>
    </GlassCard>
  )
}
