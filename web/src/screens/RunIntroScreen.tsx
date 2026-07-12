import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import Avatar from '../components/Avatar'
import { countdownBeep } from '../sound'
import type { Player } from './types'

type Props = {
  players: Player[]
  timeBanks: Record<number, number>
  myUserId: number
}

// Interlude plein écran entre la phase plateau et le quiz final SIMULTANÉ : tous les joueurs
// démarrent en même temps, chacun avec le temps accumulé sur le plateau, sur un questionnaire
// commun (mêmes questions dans le même ordre — c'est l'équité du sprint final). Durée cosmétique
// (le serveur cadence réellement via RUN_INTRO_MS = 4000 ms) — on ne fait ici que rythmer
// visuellement cette fenêtre, sans dépendre d'un timestamp serveur.
export default function RunIntroScreen({ players, timeBanks, myUserId }: Props) {
  const [count, setCount] = useState<number | null>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    if (reduced) return
    const t1 = setTimeout(() => {
      setCount(3)
      countdownBeep()
    }, 1600)
    const t2 = setTimeout(() => {
      setCount(2)
      countdownBeep()
    }, 2350)
    const t3 = setTimeout(() => {
      setCount(1)
      countdownBeep()
    }, 3100)
    const t4 = setTimeout(() => {
      setCount(0)
      countdownBeep(true)
    }, 3850)
    return () => [t1, t2, t3, t4].forEach(clearTimeout)
  }, [reduced])

  const ranked = [...players].sort((a, b) => (timeBanks[b.userId] ?? 0) - (timeBanks[a.userId] ?? 0))

  return (
    <GlassCard glow="cyan" className="relative flex min-h-[70vh] flex-col items-center justify-center gap-6 overflow-hidden py-12">
      <div
        aria-hidden
        className="absolute top-1/2 left-1/2 -z-10 h-64 w-[40rem] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-cyan/25 blur-[100px] animate-halo-pulse"
      />
      <p className="font-display text-sm tracking-widest text-slate-400 uppercase">Tous ensemble, mêmes questions</p>

      <motion.h2
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 200, damping: 16 }}
        className="text-center font-display text-4xl font-black text-neon-cyan sm:text-5xl"
      >
        Quiz final !
      </motion.h2>

      <motion.p
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="max-w-md text-center text-sm text-balance text-slate-300"
      >
        Chacun enchaîne les questions avec le temps gagné sur le plateau. Le plus de bonnes réponses l’emporte !
      </motion.p>

      <div className="flex flex-wrap items-center justify-center gap-4">
        {ranked.map((p, i) => (
          <motion.div
            key={p.userId}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.4 + i * 0.12, type: 'spring', stiffness: 220 }}
            className={`flex flex-col items-center gap-1 rounded-xl px-4 py-3 ${
              p.userId === myUserId ? 'bg-neon-cyan/10 ring-1 ring-neon-cyan/50' : 'bg-white/5'
            }`}
          >
            <Avatar seed={p.avatar} size={48} className={p.userId === myUserId ? 'ring-2 ring-neon-cyan' : ''} />
            <span className="max-w-24 truncate text-xs text-slate-200">{p.pseudo}</span>
            <span className="font-display text-lg font-black text-neon-cyan">
              {Math.round((timeBanks[p.userId] ?? 0) / 1000)}s
            </span>
          </motion.div>
        ))}
      </div>

      {count !== null && (
        <motion.div
          key={count}
          initial={{ scale: 2, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.5, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 14 }}
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span className="font-display text-8xl font-black text-neon-pink drop-shadow-[0_0_30px_rgba(244,114,182,0.8)] sm:text-9xl">
            {count === 0 ? 'GO !' : count}
          </span>
        </motion.div>
      )}
    </GlassCard>
  )
}
