import { useEffect, useState } from 'react'
import { api } from '../api'

type Row = { pseudo: string; totalScore: number; gamesPlayed: number; wins: number }

export default function Leaderboard() {
  const [players, setPlayers] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ players: Row[] }>('/api/leaderboard')
      .then((r) => setPlayers(r.players))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="error center">{error}</p>
  if (!players) return <p className="center muted">Chargement…</p>

  return (
    <div>
      <h1>Classement général</h1>
      {players.length === 0 ? (
        <p className="center muted">Aucune partie terminée pour l’instant.</p>
      ) : (
        <table>
          <thead>
            <tr><th>#</th><th>Joueur</th><th>Score cumulé</th><th>Parties</th><th>Victoires</th></tr>
          </thead>
          <tbody>
            {players.map((p, i) => (
              <tr key={p.pseudo}>
                <td>{i + 1}</td>
                <td>{p.pseudo}</td>
                <td>{p.totalScore} pts</td>
                <td>{p.gamesPlayed}</td>
                <td>{p.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
