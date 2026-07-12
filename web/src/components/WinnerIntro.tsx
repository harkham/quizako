import { useEffect } from 'react'
import { motion } from 'motion/react'
import confetti from 'canvas-confetti'
import Avatar from './Avatar'
import { ding } from '../sound'
import type { RankingEntry } from './Podium'
import { WINNER_INTRO_STAR_POP_DELAY_MS as STAR_POP_DELAY_MS, WINNER_INTRO_DURATION_MS as DURATION_MS } from '../config'

type Props = { winners: RankingEntry[]; onDone: () => void }

function StarGain({ streak }: { streak: number }) {
  const previous = Math.max(streak - 1, 0)
  return (
    <div className="relative flex items-center gap-1">
      {Array.from({ length: previous }).map((_, i) => (
        <span key={i} className="text-2xl">
          ⭐
        </span>
      ))}
      <motion.span
        initial={{ scale: 0, rotate: -160, opacity: 0 }}
        animate={{ scale: [0, 1.5, 1], rotate: 0, opacity: 1 }}
        transition={{ delay: STAR_POP_DELAY_MS / 1000, duration: 0.6, ease: 'backOut' }}
        className="text-2xl"
      >
        ⭐
      </motion.span>
      <motion.span
        initial={{ opacity: 0, y: 0 }}
        animate={{ opacity: [0, 1, 0], y: -28 }}
        transition={{ delay: STAR_POP_DELAY_MS / 1000, duration: 1.1 }}
        className="absolute -top-1 -right-5 text-sm font-bold text-emerald-400"
      >
        +1
      </motion.span>
    </div>
  )
}

export default function WinnerIntro({ winners, onDone }: Props) {
  useEffect(() => {
    const burst = () =>
      confetti({ particleCount: 180, spread: 110, origin: { y: 0.5 }, ticks: 260, gravity: 0.85, disableForReducedMotion: true })
    const timers = [
      setTimeout(burst, 250),
      setTimeout(ding, STAR_POP_DELAY_MS),
      setTimeout(onDone, DURATION_MS),
    ]
    return () => timers.forEach(clearTimeout)
  }, [onDone])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-night/95 backdrop-blur-md"
    >
      <motion.p
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="font-display text-sm tracking-[0.3em] text-gold uppercase"
      >
        🏆 Victoire !
      </motion.p>
      <div className="flex flex-wrap items-center justify-center gap-10">
        {winners.map((w, i) => (
          <motion.div
            key={w.userId}
            initial={{ scale: 0.3, opacity: 0, y: 30 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ delay: 0.2 + i * 0.12, type: 'spring', stiffness: 200, damping: 15 }}
            className="flex flex-col items-center gap-3"
          >
            <motion.div
              animate={{
                boxShadow: [
                  '0 0 0px rgba(250,204,21,0)',
                  '0 0 70px rgba(250,204,21,0.65)',
                  '0 0 25px rgba(250,204,21,0.35)',
                ],
              }}
              transition={{ duration: 1.4, repeat: Infinity, repeatType: 'reverse' }}
              className="rounded-full"
            >
              <Avatar seed={w.avatar} size={104} />
            </motion.div>
            <p className="font-display text-xl font-black tracking-widest text-white uppercase">{w.pseudo}</p>
            <StarGain streak={w.winStreak} />
          </motion.div>
        ))}
      </div>
    </motion.div>
  )
}
