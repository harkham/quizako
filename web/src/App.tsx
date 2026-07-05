import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Link, NavLink } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Background from './components/Background'
import Logo from './components/Logo'
import AvatarWithLevel from './components/AvatarWithLevel'
import WinStreak from './components/WinStreak'
import Login from './pages/Login'
import Register from './pages/Register'
import Home from './pages/Home'
import Game from './pages/Game'
import Profile from './pages/Profile'
import Leaderboard from './pages/Leaderboard'
import History from './pages/History'
import Practice from './pages/Practice'

function NavItem({ to, children }: { to: string; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
          isActive ? 'bg-white/10 text-neon-cyan' : 'text-slate-300 hover:bg-white/5 hover:text-white'
        }`
      }
    >
      {children}
    </NavLink>
  )
}

function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <nav className="sticky top-3 z-10 mb-8 flex items-center gap-1 rounded-2xl border border-white/10 bg-night/70 px-4 py-2.5 backdrop-blur-xl">
        <Link to="/" className="mr-3">
          <Logo />
        </Link>
        <NavItem to="/">Accueil</NavItem>
        <NavItem to="/practice">Entraînement</NavItem>
        <NavItem to="/leaderboard">Classement</NavItem>
        <NavItem to="/history">Historique</NavItem>
        <NavItem to="/profile">Mon profil</NavItem>
        <span className="flex-1" />
        {user && (
          <span className="hidden items-center gap-1.5 text-sm text-slate-400 sm:flex">
            <AvatarWithLevel seed={user.avatar} totalScore={user.totalScore} size={22} />
            {user.pseudo}
            <WinStreak streak={user.winStreak} />
          </span>
        )}
        <button
          onClick={() => void logout()}
          className="ml-2 cursor-pointer rounded-lg border border-white/10 px-3 py-1.5 text-sm text-slate-300 transition-colors hover:border-rose-400/40 hover:text-rose-300"
        >
          Déconnexion
        </button>
      </nav>
      {children}
    </div>
  )
}

function Private({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mt-24 text-center text-slate-400">Chargement…</p>
  if (!user) return <Navigate to="/login" replace />
  return <Layout>{children}</Layout>
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Background />
        <div className="min-h-screen pt-4">
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/" element={<Private><Home /></Private>} />
            <Route path="/game/:code" element={<Private><Game /></Private>} />
            <Route path="/profile" element={<Private><Profile /></Private>} />
            <Route path="/leaderboard" element={<Private><Leaderboard /></Private>} />
            <Route path="/history" element={<Private><History /></Private>} />
            <Route path="/practice" element={<Private><Practice /></Private>} />
          </Routes>
        </div>
      </BrowserRouter>
    </AuthProvider>
  )
}
