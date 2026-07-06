import { motion } from 'motion/react'
import AvatarWithLevel from './AvatarWithLevel'
import WinStreak from './WinStreak'
import StreakBadge from './StreakBadge'

type Props = {
  pseudo: string
  avatar: string
  totalScore: number
  winStreak?: number
  streak?: number
  isHost: boolean
  connected: boolean
  answered?: boolean
  eliminated?: boolean
}

export default function PlayerChip({
  pseudo,
  avatar,
  totalScore,
  winStreak = 0,
  streak = 0,
  isHost,
  connected,
  answered = false,
  eliminated = false,
}: Props) {
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.4, y: 12 }}
      animate={{ opacity: eliminated ? 0.4 : connected ? 1 : 0.35, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium ${
        isHost
          ? 'border-neon-violet/40 bg-neon-violet/10 text-violet-200'
          : 'border-white/10 bg-white/5 text-slate-200'
      } ${eliminated ? 'grayscale' : ''} ${answered && !eliminated ? 'ring-2 ring-neon-cyan/60 shadow-[0_0_12px_rgba(34,211,238,0.35)]' : ''}`}
    >
      {isHost && <span aria-label="hôte">👑</span>}
      <AvatarWithLevel seed={avatar} totalScore={totalScore} size={20} />
      {pseudo}
      <WinStreak streak={winStreak} />
      {!eliminated && <StreakBadge streak={streak} />}
      {eliminated ? (
        <span aria-label="éliminé" className="text-slate-500">💀</span>
      ) : (
        answered && <span aria-label="a répondu" className="text-neon-cyan">✓</span>
      )}
    </motion.span>
  )
}
