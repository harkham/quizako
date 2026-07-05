type Props = { streak: number; className?: string }

export default function WinStreak({ streak, className = '' }: Props) {
  if (streak <= 0) return null
  return (
    <span
      title={`${streak} victoire${streak > 1 ? 's' : ''} d'affilée`}
      className={`inline-flex shrink-0 items-center gap-0.5 text-xs font-bold text-amber-300 ${className}`}
    >
      ⭐{streak}
    </span>
  )
}
