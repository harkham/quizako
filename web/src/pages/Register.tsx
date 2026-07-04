import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await register(pseudo, password)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <div>
      <h1>Quiz entre amis</h1>
      <form onSubmit={submit}>
        <h2>Inscription</h2>
        {error && <p className="error">{error}</p>}
        <input placeholder="Pseudo (2-20 caractères)" value={pseudo} onChange={(e) => setPseudo(e.target.value)} />
        <input type="password" placeholder="Mot de passe (6 caractères min.)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">Créer mon compte</button>
        <p className="center muted">
          Déjà un compte ? <Link to="/login">Se connecter</Link>
        </p>
      </form>
    </div>
  )
}
