import { useRef, useState } from 'react'

type Props = {
  value: string
  onChange: (value: string) => void
  length?: number
}

export default function CodeInput({ value, onChange, length = 4 }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  const chars = Array.from({ length }, (_, i) => value[i] ?? '')
  const activeIndex = Math.min(value.length, length - 1)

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
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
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
              focused && i === activeIndex
                ? c
                  ? 'border-neon-violet bg-neon-cyan/10 text-neon-cyan shadow-glow-violet'
                  : 'border-neon-violet bg-neon-violet/10 text-slate-500 shadow-glow-violet'
                : c
                  ? 'border-neon-cyan/60 bg-neon-cyan/10 text-neon-cyan shadow-glow-cyan'
                  : i === value.length
                    ? 'border-neon-violet/60 bg-white/5 text-slate-500'
                    : 'border-white/10 bg-white/5 text-slate-500'
            }`}
          >
            {c || (focused && i === activeIndex && (
              <span className="h-8 w-0.5 animate-pulse rounded-full bg-neon-violet" />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
