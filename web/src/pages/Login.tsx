import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import Logo from '../components/Logo'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    try {
      await login(pseudo, password)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setPending(false)
    }
  }

  return (
    <PageTransition>
      <div className="flex min-h-[85vh] flex-col items-center justify-center gap-10 px-4">
        <Logo size="lg" />
        <GlassCard glow="violet" className="w-full max-w-md">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <h2 className="text-center font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Connexion
            </h2>
            {error && <p className="text-center text-sm text-rose-400">{error}</p>}
            <NeonInput
              placeholder="Pseudo"
              autoComplete="username"
              required
              value={pseudo}
              onChange={(e) => setPseudo(e.target.value)}
            />
            <NeonInput
              type="password"
              placeholder="Mot de passe"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <NeonButton type="submit" size="lg" disabled={pending}>
              {pending ? 'Connexion…' : 'Se connecter'}
            </NeonButton>
            <p className="text-center text-sm text-slate-400">
              Pas de compte ?{' '}
              <Link to="/register" className="text-neon-cyan hover:underline">
                S’inscrire
              </Link>
            </p>
          </form>
        </GlassCard>
      </div>
    </PageTransition>
  )
}
