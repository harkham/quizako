import { useEffect, useState } from 'react'
import GlassCard from '../components/GlassCard'
import PlayerChip from '../components/PlayerChip'
import { FUN_FACTS } from '../data/funFacts'
import type { Player } from './types'
import { GENERATING_FACT_ROTATION_MS as FACT_ROTATION_MS } from '../config'

type Props = { theme: string; numQuestions: number; players: Player[]; hostUserId: number }

// Mélange de Fisher-Yates : ordre de défilement aléatoire, propre à chaque montage de l'écran.
function shuffle(facts: string[]): string[] {
  const out = [...facts]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export default function GeneratingScreen({ players, hostUserId }: Props) {
  const [facts] = useState(() => shuffle(FUN_FACTS))
  const [factIndex, setFactIndex] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setFactIndex((i) => (i + 1) % facts.length)
    }, FACT_ROTATION_MS)
    return () => clearInterval(id)
  }, [facts.length])

  return (
    <GlassCard glow="violet" className="flex flex-col items-center gap-6 py-10 text-center">
      <div className="relative h-20 w-20">
        <div className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-neon-violet border-r-neon-cyan [animation-duration:1.2s]" />
        <div className="absolute inset-2 animate-spin rounded-full border-4 border-transparent border-b-neon-pink [animation-duration:1.8s] [animation-direction:reverse]" />
        <div className="absolute inset-0 flex items-center justify-center text-2xl">🧠</div>
      </div>
      <div>
        <h2 className="font-display text-xl font-bold tracking-widest uppercase">
          Préparation du quiz…
        </h2>
      </div>
      <div className="max-w-md">
        <p className="font-display text-xs font-bold tracking-widest text-neon-cyan uppercase">
          💡 Le saviez-vous ?
        </p>
        <p
          key={factIndex}
          className="mt-2 animate-fact-fade text-sm text-balance text-slate-300"
        >
          {facts[factIndex]}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {players.map((p) => (
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            avatar={p.avatar}
            totalScore={p.totalScore}
            winStreak={p.winStreak}
            isHost={p.userId === hostUserId}
            connected={p.connected}
          />
        ))}
      </div>
    </GlassCard>
  )
}
