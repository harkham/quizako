import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import PlayerChip from '../components/PlayerChip'
import type { GameState } from './types'

type Props = { state: GameState; isHost: boolean; onStart: () => void }

export default function LobbyScreen({ state, isHost, onStart }: Props) {
  return (
    <GlassCard glow="cyan" className="flex flex-col items-center gap-7 py-10 text-center">
      <div>
        <p className="text-sm tracking-widest text-slate-400 uppercase">Salle d’attente</p>
        <h2 className="mt-1 text-xl font-semibold text-slate-100">{state.theme}</h2>
      </div>
      <div>
        <p className="mb-3 text-sm text-slate-400">Code de la partie</p>
        <div className="animate-neon-pulse font-display text-6xl font-black tracking-[0.35em] text-neon-cyan sm:text-7xl">
          {state.code}
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {state.players.map((p) => (
          <PlayerChip
            key={p.userId}
            pseudo={p.pseudo}
            avatar={p.avatar}
            totalScore={p.totalScore}
            winStreak={p.winStreak}
            isHost={p.userId === state.hostUserId}
            connected={p.connected}
          />
        ))}
      </div>
      {isHost ? (
        <div className="flex flex-col items-center gap-2">
          <NeonButton size="lg" onClick={onStart} disabled={state.players.length < 2}>
            ⚡ Lancer la partie
          </NeonButton>
          {state.players.length < 2 && (
            <p className="text-sm text-slate-400">En attente d’au moins 2 joueurs…</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-400">En attente du lancement par l’hôte…</p>
      )}
    </GlassCard>
  )
}
