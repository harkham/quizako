import GlassCard from '../components/GlassCard'
import InviteCode from '../components/InviteCode'
import NeonButton from '../components/NeonButton'
import PlayerChip from '../components/PlayerChip'
import { themeMeta } from '../components/BoardTrack'
import type { GameState } from './types'

type Props = { state: GameState; isHost: boolean; onStart: () => void }

export default function LobbyScreen({ state, isHost, onStart }: Props) {
  return (
    <GlassCard glow="cyan" className="flex flex-col items-center gap-7 py-10 text-center">
      <div>
        <p className="text-sm tracking-widest text-slate-400 uppercase">Salle d’attente</p>
        <h2 className="mt-1 text-xl font-semibold text-slate-100">{state.theme}</h2>
        {state.mode === 'board' && state.boardSize !== undefined && (
          <p className="mt-1 text-xs text-slate-400">Plateau de {state.boardSize} cases</p>
        )}
        {state.mode === 'clock' && state.clockInitialMs !== undefined && (
          <p className="mt-1 text-xs text-slate-400">
            ⏱️ Mode Chrono — {Math.round(state.clockInitialMs / 1000)} s de banque de temps par joueur
          </p>
        )}
        {state.mode === 'board' && state.boardThemes && (
          <div className="mt-2 flex flex-wrap justify-center gap-1.5">
            {state.boardThemes.map((t) => {
              const meta = themeMeta(t.key, state.boardThemes)
              return (
                <span
                  key={t.key}
                  className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs"
                  style={{ color: meta.color }}
                >
                  {meta.icon} {meta.label}
                </span>
              )
            })}
          </div>
        )}
      </div>
      <div>
        <p className="mb-3 text-sm text-slate-400">Code de la partie</p>
        <InviteCode code={state.code} />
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
