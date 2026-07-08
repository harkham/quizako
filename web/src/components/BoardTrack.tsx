import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import Avatar from './Avatar'
import { rocketLaunch as rocketLaunchSound } from '../sound'
import type { TileType } from '../screens/types'

export const CELL = 64
export const COLS = 7
export const ROWS = 5

export const TILE_META: Record<TileType, { icon: string; label: string; color: string; glow: string }> = {
  bonus_small: { icon: '⚡', label: 'Pichenette', color: '#22d3ee', glow: 'rgba(34,211,238,0.55)' },
  bonus_big: { icon: '🔋', label: 'Grosse pile', color: '#22d3ee', glow: 'rgba(34,211,238,0.8)' },
  jackpot: { icon: '💎', label: 'Jackpot', color: '#ffd700', glow: 'rgba(255,215,0,0.85)' },
  trap: { icon: '💩', label: 'Splat', color: '#fb7185', glow: 'rgba(251,113,133,0.6)' },
  steal: { icon: '🦝', label: 'Chapardeur', color: '#a78bfa', glow: 'rgba(167,139,250,0.65)' },
  rocket: { icon: '🚀', label: 'Fusée', color: '#f472b6', glow: 'rgba(244,114,182,0.7)' },
  mystery: { icon: '❓', label: 'Mystère', color: '#8b5cf6', glow: 'rgba(139,92,246,0.8)' },
}

// Position (0 = Départ, 25 = Arrivée, 1..24 = tiles[i-1]) → coordonnées de grille (col, row),
// disposition en serpentin 7 colonnes x 5 lignes (rangées alternées).
export function tileGrid(pos: number): { col: number; row: number } {
  if (pos <= 0) return { col: 0, row: 0 }
  if (pos >= 25) return { col: 1, row: 4 }
  const i = pos - 1
  const row = Math.floor(i / 6)
  const posInRow = i % 6
  const col = row % 2 === 0 ? posInRow + 1 : 6 - posInRow
  return { col, row }
}

export function tileCenter(pos: number): { x: number; y: number } {
  const { col, row } = tileGrid(pos)
  return { x: col * CELL + CELL / 2, y: row * CELL + CELL / 2 }
}

export type PendingRoll = {
  userId: number
  from: number
  to: number
  bounceTo?: number
}

type BoardPlayer = { userId: number; pseudo: string; avatar: string; connected: boolean }

type Props = {
  tiles: TileType[]
  players: BoardPlayer[]
  positions: Record<number, number>
  activeUserId?: number
  finishedIds: number[]
  pendingRoll?: PendingRoll | null
  onPawnStep?: () => void
  onArrived?: (userId: number, finalPos: number) => void
}

function TileCell({ pos, type }: { pos: number; type: TileType }) {
  const meta = TILE_META[type]
  const { col, row } = tileGrid(pos)
  const isJackpot = type === 'jackpot'
  const isMystery = type === 'mystery'
  const isRocket = type === 'rocket'
  return (
    <div
      className="absolute flex items-center justify-center rounded-2xl border backdrop-blur-sm"
      style={{
        left: col * CELL + 4,
        top: row * CELL + 4,
        width: CELL - 8,
        height: CELL - 8,
        borderColor: `${meta.color}55`,
        background: isRocket
          ? 'linear-gradient(120deg, rgba(244,114,182,0.25), rgba(139,92,246,0.25), rgba(34,211,238,0.25))'
          : `${meta.color}18`,
        backgroundSize: isRocket ? '200% auto' : undefined,
        boxShadow: `0 4px 14px rgba(0,0,0,0.45), inset 0 0 16px ${meta.glow}`,
      }}
    >
      <span
        className={`text-2xl ${isJackpot ? 'animate-neon-pulse' : ''} ${isRocket ? 'animate-gradient-shift' : ''} ${
          isMystery ? 'animate-mystery-shimmer' : ''
        }`}
        role="img"
        aria-label={meta.label}
        title={meta.label}
      >
        {meta.icon}
      </span>
    </div>
  )
}

function EndCell({ pos, label, icon }: { pos: number; label: string; icon: string }) {
  const { col, row } = tileGrid(pos)
  return (
    <div
      className="absolute flex flex-col items-center justify-center gap-0.5 rounded-2xl border border-neon-violet/40 bg-neon-violet/10 shadow-glow-violet"
      style={{ left: col * CELL + 2, top: row * CELL + 2, width: CELL - 4, height: CELL - 4 }}
    >
      <span className="text-xl">{icon}</span>
      <span className="font-display text-[0.55rem] font-bold tracking-wide text-violet-200 uppercase">{label}</span>
    </div>
  )
}

// Pion animé pas-par-pas (ou en vol pour une fusée) pour le joueur en train de bouger. Les autres
// pions restent statiques (position au repos), gérés par le parent.
function MovingPawn({
  player,
  from,
  to,
  bounceTo,
  onStepSound,
  onArrived,
}: {
  player: BoardPlayer
  from: number
  to: number
  bounceTo?: number
  onStepSound?: () => void
  onArrived?: (finalPos: number) => void
}) {
  const path = useRef<number[]>([])
  const [pos, setPos] = useState(from)
  const [phase, setPhase] = useState<'walk' | 'launch' | 'done'>('walk')

  useEffect(() => {
    const p: number[] = []
    const step = to >= from ? 1 : -1
    for (let v = from; v !== to; v += step) p.push(v)
    p.push(to)
    path.current = p
    setPos(from)
    setPhase('walk')
    let i = 0
    const id = setInterval(() => {
      i += 1
      if (i >= path.current.length) {
        clearInterval(id)
        if (bounceTo !== undefined && bounceTo !== to) {
          rocketLaunchSound()
          setPhase('launch')
          setTimeout(() => {
            setPos(bounceTo)
            setPhase('done')
            setTimeout(() => onArrived?.(bounceTo), 550)
          }, 350)
        } else {
          setPhase('done')
          onArrived?.(to)
        }
        return
      }
      setPos(path.current[i])
      onStepSound?.()
    }, 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, bounceTo])

  const { x, y } = tileCenter(pos)
  return (
    <motion.div
      className="absolute z-20 flex flex-col items-center"
      animate={{
        left: x,
        top: y,
        scale: phase === 'launch' ? 1.35 : 1,
        y: phase === 'launch' ? -34 : 0,
        rotate: phase === 'launch' ? -12 : 0,
      }}
      transition={
        phase === 'launch'
          ? { duration: 0.35, ease: 'easeOut' }
          : { type: 'spring', stiffness: 420, damping: 24 }
      }
      style={{ marginLeft: -14, marginTop: -14 }}
    >
      {phase === 'launch' && (
        <motion.span
          initial={{ opacity: 0.9, scale: 1 }}
          animate={{ opacity: 0, scale: 1.6 }}
          transition={{ duration: 0.4 }}
          className="absolute -bottom-1 text-lg"
          aria-hidden
        >
          🔥
        </motion.span>
      )}
      <motion.div
        animate={{ scaleY: [1, 0.8, 1.15, 1], scaleX: [1, 1.1, 0.95, 1] }}
        transition={{ duration: 0.25 }}
        key={pos}
      >
        <Avatar seed={player.avatar} size={28} className="ring-2 ring-neon-cyan shadow-glow-cyan" />
      </motion.div>
    </motion.div>
  )
}

export default function BoardTrack({ tiles, players, positions, activeUserId, finishedIds, pendingRoll, onPawnStep, onArrived }: Props) {
  const width = COLS * CELL
  const height = ROWS * CELL

  // Tracé lumineux continu Départ → case 1..24 → Arrivée.
  const points: string[] = []
  for (let pos = 0; pos <= 25; pos++) {
    const { x, y } = tileCenter(pos)
    points.push(`${x},${y}`)
  }

  const groups = new Map<number, BoardPlayer[]>()
  for (const p of players) {
    if (pendingRoll?.userId === p.userId) continue
    const pos = positions[p.userId] ?? 0
    groups.set(pos, [...(groups.get(pos) ?? []), p])
  }

  return (
    <div className="relative mx-auto" style={{ width, height }}>
      <svg width={width} height={height} className="absolute inset-0 overflow-visible" aria-hidden>
        <defs>
          <filter id="board-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke="rgb(139 92 246 / 0.5)"
          strokeWidth={4}
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#board-glow)"
        />
      </svg>

      <EndCell pos={0} icon="🏠" label="Départ" />
      {tiles.map((t, i) => (
        <TileCell key={i} pos={i + 1} type={t} />
      ))}
      <EndCell pos={25} icon="🏆" label="Arrivée" />

      {[...groups.entries()].map(([pos, group]) => {
        const { x, y } = tileCenter(pos)
        return group.map((p, gi) => {
          const fan = group.length > 1 ? (gi - (group.length - 1) / 2) * 14 : 0
          return (
            <motion.div
              key={p.userId}
              className="absolute z-10 flex flex-col items-center"
              animate={{ left: x + fan, top: y - Math.abs(fan) * 0.3 }}
              transition={{ type: 'spring', stiffness: 260, damping: 22 }}
              style={{ marginLeft: -13, marginTop: -13 }}
            >
              <Avatar
                seed={p.avatar}
                size={26}
                className={`${!p.connected ? 'opacity-40 grayscale' : ''} ${
                  p.userId === activeUserId ? 'ring-2 ring-neon-cyan shadow-glow-cyan' : 'ring-1 ring-white/20'
                } ${finishedIds.includes(p.userId) ? 'ring-gold shadow-glow-gold' : ''}`}
              />
            </motion.div>
          )
        })
      })}

      {pendingRoll &&
        (() => {
          const player = players.find((p) => p.userId === pendingRoll.userId)
          if (!player) return null
          return (
            <MovingPawn
              player={player}
              from={pendingRoll.from}
              to={pendingRoll.to}
              bounceTo={pendingRoll.bounceTo}
              onStepSound={onPawnStep}
              onArrived={(finalPos) => onArrived?.(pendingRoll.userId, finalPos)}
            />
          )
        })()}
    </div>
  )
}
