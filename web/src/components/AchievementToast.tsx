import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'
import { fanfare } from '../sound'
import Avatar from './Avatar'
import { ACHIEVEMENT_TOAST_MS as LIFETIME_MS } from '../config'

type Tier = 'bronze' | 'silver' | 'gold'
type Entry = { id: number; pseudo: string; avatar: string; label: string; emoji: string; tier: Tier }

const TIER_STYLE: Record<Tier, string> = {
  bronze: 'border-bronze/60 bg-bronze/20 text-bronze shadow-lg',
  silver: 'border-silver/60 bg-silver/20 text-silver shadow-lg',
  gold: 'border-gold/60 bg-gold/20 text-gold shadow-lg shadow-glow-gold',
}

export default function AchievementToast() {
  const [entries, setEntries] = useState<Entry[]>([])
  const nextId = useRef(0)

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const onUnlocked = (p: { pseudo: string; avatar: string; label: string; emoji: string; tier: Tier }) => {
      const entry = {
        id: nextId.current++,
        pseudo: p.pseudo,
        avatar: p.avatar,
        label: p.label,
        emoji: p.emoji,
        tier: p.tier,
      }
      setEntries((es) => [...es, entry])
      fanfare()
      timers.push(setTimeout(() => setEntries((es) => es.filter((x) => x.id !== entry.id)), LIFETIME_MS))
    }
    socket.on('achievement:unlocked', onUnlocked)
    return () => {
      socket.off('achievement:unlocked', onUnlocked)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div className="pointer-events-none fixed right-6 bottom-6 z-10 flex flex-col items-end gap-2" aria-hidden>
      <AnimatePresence>
        {entries.map((e) => (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, x: 40, scale: 0.8 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.9 }}
            transition={{ type: 'spring', duration: 0.5, bounce: 0.5 }}
            className={`rounded-xl border-2 px-5 py-3 text-base ${TIER_STYLE[e.tier]}`}
          >
            <div className="mb-0.5 text-[11px] font-bold tracking-wide uppercase opacity-80">Haut fait débloqué</div>
            <div className="flex items-center gap-1.5">
              <span className="text-2xl">{e.emoji}</span>
              <Avatar seed={e.avatar} size={22} />
              <strong>{e.pseudo}</strong> — {e.label}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
