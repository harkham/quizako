type Props = { remainingMs: number; totalMs: number; size?: 'lg' | 'sm' }

export default function CircularTimer({ remainingMs, totalMs, size = 'lg' }: Props) {
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs))
  const R = 54
  const C = 2 * Math.PI * R
  const seconds = Math.ceil(remainingMs / 1000)
  const color = ratio > 0.4 ? 'var(--color-neon-cyan)' : ratio > 0.16 ? '#fb923c' : '#fb7185'
  const critical = remainingMs > 0 && remainingMs <= 5000
  const dim = size === 'lg' ? 'h-32 w-32' : 'h-12 w-12'
  const textSize = size === 'lg' ? 'text-4xl' : 'text-xs'
  const strokeWidth = size === 'lg' ? '8' : '10'

  return (
    <div className={`relative ${dim} ${critical ? 'animate-timer-pulse' : ''}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90 overflow-visible">
        <circle cx="60" cy="60" r={R} fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth={strokeWidth} />
        <circle
          cx="60"
          cy="60"
          r={R}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - ratio)}
          style={{
            transition: 'stroke-dashoffset 0.2s linear, stroke 0.4s ease',
            filter: `drop-shadow(0 0 8px ${color})`,
          }}
        />
      </svg>
      <div className={`absolute inset-0 flex items-center justify-center font-display font-bold ${textSize}`} style={{ color }}>
        {seconds}
      </div>
    </div>
  )
}
