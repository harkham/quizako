type Props = { seed: string; size?: number; className?: string }

export default function Avatar({ seed, size = 24, className = '' }: Props) {
  const src = `https://api.dicebear.com/9.x/fun-emoji/svg?seed=${encodeURIComponent(seed)}`
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={`inline-block shrink-0 rounded-full bg-white/10 ${className}`}
    />
  )
}
