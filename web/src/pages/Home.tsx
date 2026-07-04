import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { emitAck } from '../socket'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CodeInput from '../components/CodeInput'

export default function Home() {
  const navigate = useNavigate()
  const [theme, setTheme] = useState('')
  const [numQuestions, setNumQuestions] = useState(10)
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await emitAck<{ ok: boolean; code: string }>('game:create', { theme, numQuestions })
      navigate(`/game/${res.code}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setCreating(false)
    }
  }

  const join = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      await emitAck('game:join', { code: joinCode })
      navigate(`/game/${joinCode.trim().toUpperCase()}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <PageTransition>
      {error && <p className="mb-4 text-center text-sm text-rose-400">{error}</p>}
      <div className="grid gap-6 md:grid-cols-2">
        <GlassCard glow="violet" className="flex flex-col">
          <form onSubmit={create} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Créer une partie
            </h2>
            <p className="text-sm text-slate-400">
              Choisis n’importe quel thème, Claude invente les questions.
            </p>
            <NeonInput
              placeholder="Thème (ex. cinéma des années 90)"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            />
            <label className="flex items-center gap-3 text-sm text-slate-300">
              Questions :
              <NeonInput
                type="number"
                min={1}
                max={30}
                className="w-24"
                value={numQuestions}
                onChange={(e) => setNumQuestions(Number(e.target.value))}
              />
            </label>
            <div className="flex-1" />
            <NeonButton type="submit" size="lg" disabled={creating || !theme.trim()}>
              {creating ? 'Création…' : '🚀 Créer la partie'}
            </NeonButton>
          </form>
        </GlassCard>

        <GlassCard glow="cyan" className="flex flex-col">
          <form onSubmit={join} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Rejoindre
            </h2>
            <p className="text-sm text-slate-400">Entre le code affiché chez l’hôte.</p>
            <div className="flex flex-1 items-center justify-center py-2">
              <CodeInput value={joinCode} onChange={setJoinCode} />
            </div>
            <NeonButton type="submit" size="lg" disabled={joinCode.trim().length !== 4}>
              Rejoindre la partie
            </NeonButton>
          </form>
        </GlassCard>
      </div>
    </PageTransition>
  )
}
