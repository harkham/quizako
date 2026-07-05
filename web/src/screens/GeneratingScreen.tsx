import GlassCard from '../components/GlassCard'
import PlayerChip from '../components/PlayerChip'
import type { Player } from './types'

type Props = { theme: string; numQuestions: number; players: Player[]; hostUserId: number }

export default function GeneratingScreen({ theme, numQuestions, players, hostUserId }: Props) {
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
        <p className="mt-2 text-sm text-slate-400">
          Génération de {numQuestions} question{numQuestions > 1 ? 's' : ''} sur «&nbsp;{theme}&nbsp;» (10-30 s)
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {players.map((p) => (
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            avatar={p.avatar}
            winStreak={p.winStreak}
            isHost={p.userId === hostUserId}
            connected={p.connected}
          />
        ))}
      </div>
    </GlassCard>
  )
}
