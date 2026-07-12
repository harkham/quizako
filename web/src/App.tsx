import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Background from './components/Background'
import AppBar from './components/AppBar'
import Loading from './components/Loading'
import Login from './pages/Login'
import Register from './pages/Register'
import Home from './pages/Home'
import Game from './pages/Game'
import Profile from './pages/Profile'
import Leaderboard from './pages/Leaderboard'
import History from './pages/History'
import Practice from './pages/Practice'
import Daily from './pages/Daily'
import Admin from './pages/Admin'
import BoardPreview from './pages/__BoardPreview'

function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <AppBar />
      {children}
    </div>
  )
}

function Private({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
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
            <Route path="/daily" element={<Private><Daily /></Private>} />
            <Route path="/admin" element={<Private><Admin /></Private>} />
            <Route path="/__board-preview" element={<BoardPreview />} />
          </Routes>
        </div>
      </BrowserRouter>
    </AuthProvider>
  )
}
