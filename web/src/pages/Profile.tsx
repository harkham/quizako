import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'

type HistoryGame = { code: string; theme: string; date: string; score: number; rank: number; playerCount: number }

export default function Profile() {
  const { user } = useAuth()
  const [games, setGames] = useState<HistoryGame[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ games: HistoryGame[] }>('/api/history')
      .then((r) => setGames(r.games))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  if (error) return <p className="error center">{error}</p>
  if (!games) return <p className="center muted">Chargement…</p>

  return (
    <div>
      <h1>Historique de {user?.pseudo}</h1>
      {games.length === 0 ? (
        <p className="center muted">Aucune partie terminée pour l’instant.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Date</th><th>Thème</th><th>Score</th><th>Rang</th><th>Joueurs</th></tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.code + g.date}>
                {/* SQLite renvoie "YYYY-MM-DD HH:MM:SS" (UTC) : conversion en ISO avant parsing */}
                <td>{new Date(g.date.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR')}</td>
                <td>{g.theme}</td>
                <td>{g.score} pts</td>
                <td>{g.rank === 1 ? '🥇' : g.rank === 2 ? '🥈' : g.rank === 3 ? '🥉' : g.rank}</td>
                <td>{g.playerCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
