import Avatar from './Avatar'
import LevelBadge from './LevelBadge'
import { levelFromXp } from '../level'

type Props = { seed: string; totalScore: number; size?: number; className?: string }

export default function AvatarWithLevel({ seed, totalScore, size = 24, className = '' }: Props) {
  const { level } = levelFromXp(totalScore)
  return (
    <span className={`relative inline-block shrink-0 ${className}`}>
      <Avatar seed={seed} size={size} />
      <LevelBadge level={level} />
    </span>
  )
}
