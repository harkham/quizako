import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { createBrowserRouter, RouterProvider, Navigate, Outlet } from 'react-router-dom'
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

// Chrome partagé (décor + prefetch) et frontière Suspense pour les pages chargées en lazy.
function Root() {
  return (
    <>
      <PrefetchGame />
      <Background />
      <FloatingQuizSymbols />
      <div className="min-h-screen pt-4">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </div>
    </>
  )
}

// Data router (createBrowserRouter) : requis par useBlocker, dont la page de jeu se sert pour
// confirmer le départ de l'hôte avant toute navigation (liens AppBar comme retour navigateur).
const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: '/login', element: <Login /> },
      { path: '/register', element: <Register /> },
      { path: '/', element: <Private><Home /></Private> },
      { path: '/game/:code', element: <Private><Game /></Private> },
      { path: '/profile', element: <Private><Profile /></Private> },
      { path: '/leaderboard', element: <Private><Leaderboard /></Private> },
      { path: '/history', element: <Private><History /></Private> },
      { path: '/practice', element: <Private><Practice /></Private> },
      { path: '/daily', element: <Private><Daily /></Private> },
      { path: '/admin', element: <Private><Admin /></Private> },
      { path: '/__board-preview', element: <BoardPreview /> },
    ],
  },
  // BASE_URL ('/quiz/') vient de `base` dans vite.config.ts — voir le commentaire là-bas.
], { basename: import.meta.env.BASE_URL.replace(/\/$/, '') })

export default function App() {
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </LazyMotion>
  )
}
