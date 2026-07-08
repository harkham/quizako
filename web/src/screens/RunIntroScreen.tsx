import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import Avatar from '../components/Avatar'
import CircularTimer from '../components/CircularTimer'
import { countdownBeep } from '../sound'
import type { Player } from './types'

type Props = {
  player: Player
  timeBankMs: number
  position: number
  total: number
  isMe: boolean
}

// Interlude plein écran entre la phase plateau et la course de questions : présente le joueur qui
// va courir, transfère visuellement sa fiole de temps vers le grand chrono, puis décompte 3-2-1.
// Durée cosmétique (le serveur cadence réellement via RUN_INTRO_MS = 4000ms côté sockets.ts) —
// on ne fait ici que rythmer visuellement cette fenêtre, sans dépendre d'un timestamp serveur.
export default function RunIntroScreen({ player, timeBankMs, position, total, isMe }: Props) {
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

  return (
    <GlassCard glow="cyan" className="relative flex min-h-[70vh] flex-col items-center justify-center gap-6 overflow-hidden py-12">
      <div
        aria-hidden
        className="absolute top-1/2 left-1/2 -z-10 h-64 w-[40rem] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-cyan/25 blur-[100px] animate-halo-pulse"
      />
      <p className="font-display text-sm tracking-widest text-slate-400 uppercase">
        Coureur {position} / {total}
      </p>

      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 200, damping: 16 }}
      >
        <Avatar seed={player.avatar} size={120} className="ring-4 ring-neon-cyan shadow-glow-cyan" />
      </motion.div>

      <motion.h2
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="text-center text-2xl font-bold text-balance sm:text-3xl"
      >
        {isMe ? 'Tu entres' : `${player.pseudo} entre`} dans l’arène !
      </motion.h2>

      <motion.div
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.4, type: 'spring', stiffness: 220 }}
      >
        <CircularTimer remainingMs={timeBankMs} totalMs={Math.max(timeBankMs, 1)} />
      </motion.div>
      <p className="text-sm text-slate-400">
        Banque de temps : <span className="font-display font-bold text-neon-cyan">{Math.round(timeBankMs / 1000)}s</span>
      </p>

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
