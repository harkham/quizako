import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import Podium from '../components/Podium'
import type { Ranking } from './types'

type Props = { podium: Ranking; onHome: () => void }

export default function FinishedScreen({ podium, onHome }: Props) {
  return (
    <GlassCard glow="violet" className="flex flex-col items-center gap-8 py-10">
      <h2 className="animate-neon-pulse font-display text-3xl font-black tracking-widest uppercase">
        Podium
      </h2>
      <Podium ranking={podium} />
      <NeonButton size="lg" onClick={onHome}>
        Retour à l’accueil
      </NeonButton>
    </GlassCard>
  )
}
