import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'

type Props = { error?: string; isHost: boolean; onRetry: () => void }

export default function FailedScreen({ error, isHost, onRetry }: Props) {
  return (
    <GlassCard className="flex flex-col items-center gap-4 py-10 text-center">
      <div className="text-4xl">💥</div>
      <h2 className="font-display text-xl font-bold tracking-widest uppercase">
        La génération a échoué
      </h2>
      {error && <p className="max-w-md text-sm text-rose-400">{error}</p>}
      {isHost ? (
        <NeonButton size="lg" onClick={onRetry}>
          Réessayer
        </NeonButton>
      ) : (
        <p className="text-sm text-slate-400">En attente d’une nouvelle tentative de l’hôte…</p>
      )}
    </GlassCard>
  )
}
