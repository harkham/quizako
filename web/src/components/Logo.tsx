type Props = { size?: 'sm' | 'lg' }

export default function Logo({ size = 'sm' }: Props) {
  return (
    <span
      className={`font-display font-black tracking-[0.25em] text-transparent select-none ${
        size === 'lg' ? 'animate-neon-pulse text-5xl' : 'text-xl'
      } bg-gradient-to-r from-neon-violet via-neon-cyan to-neon-pink bg-clip-text`}
    >
      ComanIA
    </span>
  )
}
