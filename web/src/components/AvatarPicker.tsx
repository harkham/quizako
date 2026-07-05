import { useState } from 'react'
import Avatar from './Avatar'

type Props = { value: string; onChange: (seed: string) => void }

function randomSeed() {
  return Math.random().toString(36).slice(2, 10)
}

export default function AvatarPicker({ value, onChange }: Props) {
  const [presets, setPresets] = useState(() => {
    const seeds = Array.from({ length: 7 }, randomSeed)
    return seeds.includes(value) ? seeds : [value, ...seeds.slice(1)]
  })

  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {presets.map((seed) => (
        <button
          key={seed}
          type="button"
          onClick={() => onChange(seed)}
          className={`rounded-full border p-1 transition-colors ${
            seed === value ? 'border-neon-cyan bg-neon-cyan/10' : 'border-white/10 hover:border-white/30'
          }`}
        >
          <Avatar seed={seed} size={40} />
        </button>
      ))}
      <button
        type="button"
        onClick={() => setPresets(Array.from({ length: 7 }, randomSeed))}
        className="rounded-full border border-white/10 px-3 py-2 text-sm text-slate-300 transition-colors hover:border-white/30 hover:text-white"
      >
        🎲 Autres
      </button>
    </div>
  )
}
