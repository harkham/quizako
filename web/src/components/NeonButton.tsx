import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'success' | 'danger' | 'ghost'
  size?: 'md' | 'lg'
}

const VARIANTS: Record<NonNullable<Props['variant']>, string> = {
  primary:
    'bg-gradient-to-r from-neon-violet to-neon-cyan text-white hover:shadow-glow-violet focus-visible:ring-neon-violet',
  success:
    'bg-emerald-500/90 text-white hover:bg-emerald-400 hover:shadow-[0_0_20px_2px_rgb(16_185_129/0.5)] focus-visible:ring-emerald-400',
  danger:
    'bg-rose-500/90 text-white hover:bg-rose-400 hover:shadow-[0_0_20px_2px_rgb(244_63_94/0.5)] focus-visible:ring-rose-400',
  ghost:
    'bg-white/5 text-slate-200 border border-white/10 hover:bg-white/10 focus-visible:ring-white/40',
}

export default function NeonButton({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: Props) {
  return (
    <button
      className={`relative cursor-pointer overflow-hidden rounded-xl font-semibold tracking-wide transition-all duration-200 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/20 before:to-transparent before:transition-transform before:duration-700 hover:before:translate-x-full focus-visible:ring-2 focus-visible:outline-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:shadow-none ${
        size === 'lg' ? 'px-8 py-4 text-lg' : 'px-5 py-2.5 text-sm'
      } ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}
