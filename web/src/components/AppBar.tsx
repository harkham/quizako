import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../auth'
import { levelFromXp } from '../level'
import Logo from './Logo'
import AvatarWithLevel from './AvatarWithLevel'
import WinStreak from './WinStreak'

// Deux groupes porteurs de sens : jouer, puis suivre sa progression.
const PLAY = [
  { to: '/', label: 'Accueil', end: true },
  { to: '/daily', label: 'Défi du jour' },
  { to: '/practice', label: 'Entraînement' },
]
const PROGRESS = [
  { to: '/leaderboard', label: 'Classement' },
  { to: '/history', label: 'Historique' },
]

function useDismiss(active: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!active) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [active, onClose])
  return ref
}

function NavItem({ to, end, onClick, children }: { to: string; end?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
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

function AccountMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))
  if (!user) return null
  const { level } = levelFromXp(user.totalScore)
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/5 py-1 pr-2 pl-1 text-sm text-slate-200 transition-colors hover:border-white/20 hover:bg-white/10"
      >
        <AvatarWithLevel seed={user.avatar} totalScore={user.totalScore} size={26} />
        <span className="hidden max-w-[12ch] truncate font-medium sm:inline">{user.pseudo}</span>
        <WinStreak streak={user.winStreak} />
        <svg
          viewBox="0 0 12 12"
          className={`h-3 w-3 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 mt-2 w-52 origin-top-right rounded-xl border border-white/10 bg-night-soft/95 p-1.5 shadow-glow-violet backdrop-blur-xl"
        >
          <div className="px-2.5 py-1.5">
            <p className="truncate text-sm font-semibold text-white">{user.pseudo}</p>
            <p className="text-xs text-slate-400">
              Niveau {level}
              {user.winStreak > 0 && ` · ${user.winStreak} victoire${user.winStreak > 1 ? 's' : ''} d'affilée`}
            </p>
          </div>
          <hr className="my-1 border-white/10" />
          <Link
            role="menuitem"
            to="/profile"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            Mon profil
          </Link>
          <Link
            role="menuitem"
            to="/admin"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            Admin
          </Link>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false)
              void logout()
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-rose-400/10 hover:text-rose-300"
          >
            Déconnexion
          </button>
        </div>
      )}
    </div>
  )
}

function MobileNav() {
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))
  return (
    <div ref={ref} className="relative lg:hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Menu de navigation"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 transition-colors hover:border-white/20 hover:bg-white/10"
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 mt-2 flex w-52 origin-top-right flex-col rounded-xl border border-white/10 bg-night-soft/95 p-1.5 shadow-glow-violet backdrop-blur-xl"
        >
          {PLAY.map((item) => (
            <NavItem key={item.to} to={item.to} end={item.end} onClick={() => setOpen(false)}>
              {item.label}
            </NavItem>
          ))}
          <hr className="my-1 border-white/10" />
          {PROGRESS.map((item) => (
            <NavItem key={item.to} to={item.to} onClick={() => setOpen(false)}>
              {item.label}
            </NavItem>
          ))}
        </div>
      )}
    </div>
  )
}

export default function AppBar() {
  return (
    <nav className="sticky top-3 z-10 mb-8 flex items-center gap-2 rounded-2xl border border-white/10 bg-night/70 px-3 py-2.5 backdrop-blur-xl">
      <Link to="/" className="mr-1 shrink-0">
        <Logo />
      </Link>
      <div className="hidden items-center gap-1 lg:flex">
        {PLAY.map((item) => (
          <NavItem key={item.to} to={item.to} end={item.end}>
            {item.label}
          </NavItem>
        ))}
        <span className="mx-1 h-4 w-px bg-white/10" />
        {PROGRESS.map((item) => (
          <NavItem key={item.to} to={item.to}>
            {item.label}
          </NavItem>
        ))}
      </div>
      <span className="flex-1" />
      <AccountMenu />
      <MobileNav />
    </nav>
  )
}
