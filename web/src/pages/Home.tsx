import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { emitAck } from '../socket'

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
    <div>
      {error && <p className="error center">{error}</p>}
      <form onSubmit={create}>
        <h2>Créer une partie</h2>
        <input placeholder="Thème (ex. cinéma des années 90)" value={theme} onChange={(e) => setTheme(e.target.value)} />
        <label className="row">
          <span>Questions :</span>
          <input
            type="number" min={1} max={30} style={{ width: '5rem' }}
            value={numQuestions} onChange={(e) => setNumQuestions(Number(e.target.value))}
          />
        </label>
        <button type="submit" disabled={creating || !theme.trim()}>
          {creating ? 'Création…' : 'Créer la partie'}
        </button>
      </form>
      <form onSubmit={join}>
        <h2>Rejoindre une partie</h2>
        <input placeholder="Code (ex. QZ4F)" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} maxLength={4} />
        <button type="submit" disabled={joinCode.trim().length !== 4}>Rejoindre</button>
      </form>
    </div>
  )
}
