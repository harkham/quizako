import type { HTMLAttributes } from 'react'

type Props = HTMLAttributes<HTMLDivElement> & {
  glow?: 'violet' | 'cyan' | 'none'
}

export default function GlassCard({ glow = 'none', className = '', children, ...rest }: Props) {
  const glowClass =
    glow === 'violet'
      ? 'shadow-glow-violet border-neon-violet/30'
      : glow === 'cyan'
        ? 'shadow-glow-cyan border-neon-cyan/30'
        : 'border-white/10'
  return (
    <div
      className={`rounded-2xl border bg-white/5 p-6 backdrop-blur-xl ${glowClass} ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
}
