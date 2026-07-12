import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'
import Avatar from './Avatar'
import { FORFEIT_TOAST_MS as LIFETIME_MS } from '../config'

type Entry = { id: number; pseudo: string; avatar: string; penalty: 'zero_points' | 'lose_heart' }

export default function ForfeitToast() {
  const [entries, setEntries] = useState<Entry[]>([])
  const nextId = useRef(0)

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const onForfeited = (p: { userId: number; pseudo: string; avatar: string; penalty: 'zero_points' | 'lose_heart' }) => {
      const entry = { id: nextId.current++, pseudo: p.pseudo, avatar: p.avatar, penalty: p.penalty }
      setEntries((es) => [...es, entry])
      timers.push(setTimeout(() => setEntries((es) => es.filter((x) => x.id !== entry.id)), LIFETIME_MS))
    }
    socket.on('player:forfeited', onForfeited)
    return () => {
      socket.off('player:forfeited', onForfeited)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-x-0 top-32 z-10 flex flex-col items-center gap-2" aria-hidden>
      <AnimatePresence>
        {entries.map((e) => (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, y: -16, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3 }}
            className="flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/10 px-4 py-1.5 text-sm text-amber-200"
          >
            🚪 <Avatar seed={e.avatar} size={18} /> {e.pseudo} a quitté la fenêtre —{' '}
            {e.penalty === 'lose_heart' ? '−1 ❤️ et −200 points' : '-200 points'}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
