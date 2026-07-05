import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'
import { fanfare } from '../sound'
import Avatar from './Avatar'

const LIFETIME_MS = 3500

type Tier = 'bronze' | 'silver' | 'gold'
type Entry = { id: number; pseudo: string; avatar: string; label: string; emoji: string; tier: Tier }

const TIER_STYLE: Record<Tier, string> = {
  bronze: 'border-bronze/30 bg-bronze/10 text-bronze',
  silver: 'border-silver/30 bg-silver/10 text-silver',
  gold: 'border-gold/30 bg-gold/10 text-gold',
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
            initial={{ opacity: 0, x: 40, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ type: 'spring', duration: 0.4 }}
            className={`rounded-lg border px-4 py-2 text-sm ${TIER_STYLE[e.tier]}`}
          >
            <span className="mr-1.5 text-lg">{e.emoji}</span>
            <Avatar seed={e.avatar} size={18} className="mr-1 align-middle" />
            <strong>{e.pseudo}</strong> — {e.label}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
