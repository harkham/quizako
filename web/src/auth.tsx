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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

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
