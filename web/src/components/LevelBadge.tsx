type Props = { level: number; className?: string }

export default function LevelBadge({ level, className = '' }: Props) {
  return (
    <span
      title={`Niveau ${level}`}
      className={`absolute -right-1 -bottom-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-slate-900 bg-neon-cyan px-1 text-[10px] font-black leading-none text-slate-900 ${className}`}
    >
      {level}
    </span>
  )
}
