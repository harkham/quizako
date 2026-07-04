import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Login from './pages/Login'
import Register from './pages/Register'
import Home from './pages/Home'
import Game from './pages/Game'
import Profile from './pages/Profile'
import Leaderboard from './pages/Leaderboard'

function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  return (
    <div>
      <nav>
        <Link to="/">Accueil</Link>
        <Link to="/leaderboard">Classement</Link>
        <Link to="/profile">Mon profil</Link>
        <span className="spacer" />
        <span className="muted">{user?.pseudo}</span>
        <button onClick={() => void logout()}>Déconnexion</button>
      </nav>
      {children}
    </div>
  )
}

function Private({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="center muted">Chargement…</p>
  if (!user) return <Navigate to="/login" replace />
  return <Layout>{children}</Layout>
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/" element={<Private><Home /></Private>} />
          <Route path="/game/:code" element={<Private><Game /></Private>} />
          <Route path="/profile" element={<Private><Profile /></Private>} />
          <Route path="/leaderboard" element={<Private><Leaderboard /></Private>} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
