import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'
import Avatar from './Avatar'
import { REACTION_MAX_VISIBLE as MAX_VISIBLE, REACTION_LIFETIME_MS as LIFETIME_MS } from '../config'

type Floating = { id: number; emoji: string; pseudo: string; avatar: string; x: number }

export default function ReactionOverlay() {
  const [reactions, setReactions] = useState<Floating[]>([])
  const nextId = useRef(0)

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const onReaction = (p: { pseudo: string; avatar: string; emoji: string }) => {
      const id = nextId.current++
      const x = 10 + Math.random() * 80 // % de la largeur, marges pour ne pas déborder
      setReactions((rs) => [...rs, { id, emoji: p.emoji, pseudo: p.pseudo, avatar: p.avatar, x }].slice(-MAX_VISIBLE))
      timers.push(setTimeout(() => setReactions((rs) => rs.filter((r) => r.id !== id)), LIFETIME_MS))
    }
    socket.on('reaction:new', onReaction)
    return () => {
      socket.off('reaction:new', onReaction)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-10 h-64" aria-hidden>
      <AnimatePresence>
        {reactions.map((r) => (
          <motion.div
            key={r.id}
            initial={{ opacity: 0, y: 0, scale: 0.5 }}
            animate={{ opacity: 1, y: -180, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: LIFETIME_MS / 1000, ease: 'easeOut' }}
            className="absolute bottom-0 flex flex-col items-center"
            style={{ left: `${r.x}%` }}
          >
            <span className="text-3xl">{r.emoji}</span>
            <span className="flex items-center gap-1 text-xs text-slate-400">
              <Avatar seed={r.avatar} size={14} />
              {r.pseudo}
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
