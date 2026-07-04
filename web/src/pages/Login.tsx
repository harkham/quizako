import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await login(pseudo, password)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <div>
      <h1>Quiz entre amis</h1>
      <form onSubmit={submit}>
        <h2>Connexion</h2>
        {error && <p className="error">{error}</p>}
        <input placeholder="Pseudo" value={pseudo} onChange={(e) => setPseudo(e.target.value)} />
        <input type="password" placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">Se connecter</button>
        <p className="center muted">
          Pas de compte ? <Link to="/register">S’inscrire</Link>
        </p>
      </form>
    </div>
  )
}
