import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import Logo from '../components/Logo'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    try {
      await register(pseudo, password)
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
        <GlassCard glow="cyan" className="w-full max-w-md">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <h2 className="text-center font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Inscription
            </h2>
            {error && <p className="text-center text-sm text-rose-400">{error}</p>}
            <NeonInput
              placeholder="Pseudo (2-20 caractères)"
              autoComplete="username"
              required
              minLength={2}
              maxLength={20}
              value={pseudo}
              onChange={(e) => setPseudo(e.target.value)}
            />
            <NeonInput
              type="password"
              placeholder="Mot de passe (6 caractères min.)"
              autoComplete="new-password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <NeonButton type="submit" size="lg" disabled={pending}>
              {pending ? 'Création…' : 'Créer mon compte'}
            </NeonButton>
            <p className="text-center text-sm text-slate-400">
              Déjà un compte ?{' '}
              <Link to="/login" className="text-neon-cyan hover:underline">
                Se connecter
              </Link>
            </p>
          </form>
        </GlassCard>
      </div>
    </PageTransition>
  )
}
