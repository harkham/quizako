import { useRef } from 'react'

type Props = {
  value: string
  onChange: (value: string) => void
  length?: number
}

export default function CodeInput({ value, onChange, length = 4 }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const chars = Array.from({ length }, (_, i) => value[i] ?? '')

  return (
    <div className="relative cursor-text" onClick={() => inputRef.current?.focus()}>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) =>
          onChange(
            e.target.value
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, '')
              .slice(0, length)
          )
        }
        className="absolute inset-0 opacity-0"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        aria-label="Code de la partie"
      />
      <div className="pointer-events-none flex justify-center gap-3">
        {chars.map((c, i) => (
          <div
            key={i}
            className={`flex h-16 w-14 items-center justify-center rounded-xl border font-display text-3xl font-bold transition-all duration-200 ${
              c
                ? 'border-neon-cyan/60 bg-neon-cyan/10 text-neon-cyan shadow-glow-cyan'
                : i === value.length
                  ? 'border-neon-violet/60 bg-white/5 text-slate-500'
                  : 'border-white/10 bg-white/5 text-slate-500'
            }`}
          >
            {c}
          </div>
        ))}
      </div>
    </div>
  )
}
