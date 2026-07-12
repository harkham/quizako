import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { connectSocket, disconnectSocket, reconnectSocket } from './socket'

type User = { id: number; pseudo: string; avatar: string; winStreak: number; totalScore: number }
type AuthCtx = {
  user: User | null
  loading: boolean
  login: (pseudo: string, password: string) => Promise<void>
  register: (pseudo: string, password: string) => Promise<void>
  logout: () => Promise<void>
  updateAvatar: (avatar: string) => Promise<void>
  refreshUser: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

// Dernier utilisateur connu, pour afficher l'app immédiatement au retour sans attendre /api/me.
// La session reste validée en arrière-plan : si elle a expiré, on retombe sur /login.
const USER_CACHE_KEY = 'quiz:user'

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY)
    if (!raw) return null
    const u = JSON.parse(raw) as User
    return typeof u?.id === 'number' && typeof u?.pseudo === 'string' ? u : null
  } catch {
    return null
  }
}

function writeCachedUser(u: User | null) {
  try {
    if (u) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(u))
    else localStorage.removeItem(USER_CACHE_KEY)
  } catch {
    // stockage indisponible (navigation privée…) : on garde juste le comportement sans cache
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, rawSetUser] = useState<User | null>(readCachedUser)
  const [loading, setLoading] = useState(user === null)

  const setUser = (u: User | null) => {
    rawSetUser(u)
    writeCachedUser(u)
  }

  useEffect(() => {
    api<User>('/api/me')
      .then((u) => { setUser(u); connectSocket() })
      .catch(() => setUser(null))
      .finally(() => setLoading(false))
  }, [])

  const login = async (pseudo: string, password: string) => {
    const u = await api<User>('/api/login', { method: 'POST', body: JSON.stringify({ pseudo, password }) })
    setUser(u)
    reconnectSocket()
  }
  const register = async (pseudo: string, password: string) => {
    const u = await api<User>('/api/register', { method: 'POST', body: JSON.stringify({ pseudo, password }) })
    setUser(u)
    reconnectSocket()
  }
  const logout = async () => {
    await api('/api/logout', { method: 'POST' })
    disconnectSocket()
    setUser(null)
  }
  const updateAvatar = async (avatar: string) => {
    const u = await api<User>('/api/me/avatar', { method: 'PATCH', body: JSON.stringify({ avatar }) })
    setUser(u)
  }
  const refreshUser = async () => {
    const u = await api<User>('/api/me')
    setUser(u)
  }

  return (
    <Ctx.Provider value={{ user, loading, login, register, logout, updateAvatar, refreshUser }}>{children}</Ctx.Provider>
  )
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth hors AuthProvider')
  return ctx
}
