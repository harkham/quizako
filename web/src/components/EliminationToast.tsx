import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { socket } from '../socket'
import type { Player } from '../screens/types'
import Avatar from './Avatar'
import { ELIMINATION_TOAST_MS as LIFETIME_MS } from '../config'

type Entry = { id: number; pseudo: string; avatar: string }

export default function EliminationToast({ players }: { players: Player[] }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const nextId = useRef(0)
  const playersRef = useRef(players)
  playersRef.current = players

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const onEliminated = (p: { userIds: number[] }) => {
      const added = p.userIds.map((userId) => {
        const player = playersRef.current.find((pl) => pl.userId === userId)
        return { id: nextId.current++, pseudo: player?.pseudo ?? '???', avatar: player?.avatar ?? '???' }
      })
      setEntries((es) => [...es, ...added])
      for (const e of added) {
        timers.push(setTimeout(() => setEntries((es) => es.filter((x) => x.id !== e.id)), LIFETIME_MS))
      }
    }
    socket.on('player:eliminated', onEliminated)
    return () => {
      socket.off('player:eliminated', onEliminated)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-10 flex flex-col items-center gap-2" aria-hidden>
      <AnimatePresence>
        {entries.map((e) => (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, y: -16, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3 }}
            className="flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-4 py-1.5 text-sm text-rose-200"
          >
            💔 <Avatar seed={e.avatar} size={18} /> {e.pseudo} est éliminé
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
