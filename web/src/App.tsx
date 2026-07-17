import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { LazyMotion } from 'motion/react'
import { AuthProvider, useAuth } from './auth'
import Background from './components/Background'
import FloatingQuizSymbols from './components/FloatingQuizSymbols'
import AppBar from './components/AppBar'
import Loading from './components/Loading'
import Login from './pages/Login'
import Home from './pages/Home'

const Register = lazy(() => import('./pages/Register'))
const Game = lazy(() => import('./pages/Game'))
const Profile = lazy(() => import('./pages/Profile'))
const Leaderboard = lazy(() => import('./pages/Leaderboard'))
const History = lazy(() => import('./pages/History'))
const Practice = lazy(() => import('./pages/Practice'))
const Daily = lazy(() => import('./pages/Daily'))
const Admin = lazy(() => import('./pages/Admin'))
const BoardPreview = lazy(() => import('./pages/__BoardPreview'))

// domAnimation est chargé en async : les composants <m.*> rendent leur état initial
// statiquement puis s'animent dès que le chunk de features arrive.
const loadMotionFeatures = () => import('./motionFeatures').then((mod) => mod.default)

function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <AppBar />
      {children}
    </div>
  )
}

// Une fois connecté, l'utilisateur finira presque toujours par entrer dans une partie :
// on télécharge le chunk Game en tâche de fond pour que ce moment soit instantané.
function PrefetchGame() {
  const { user } = useAuth()
  useEffect(() => {
    if (!user) return
    const t = window.setTimeout(() => { void import('./pages/Game') }, 2000)
    return () => window.clearTimeout(t)
  }, [user])
  return null
}

function Private({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace />
  return <Layout>{children}</Layout>
}

export default function App() {
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <AuthProvider>
        <BrowserRouter>
          <PrefetchGame />
          <Background />
          <FloatingQuizSymbols />
          <div className="min-h-screen pt-4">
            <Suspense fallback={<Loading />}>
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
            </Suspense>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </LazyMotion>
  )
}
