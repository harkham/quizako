import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import Avatar from './Avatar'
import { rocketLaunch as rocketLaunchSound } from '../sound'
import type { BoardTheme, BoardThemeDef, TileType } from '../screens/types'

export const COLS = 7
export const ROWS = 5

export type TileMeta = { icon: string; label: string; color: string; glow: string }

const SPECIAL_TILE_META: Record<string, TileMeta> = {
  bonus_small: { icon: '⚡', label: 'Pichenette', color: '#22d3ee', glow: 'rgba(34,211,238,0.55)' },
  bonus_big: { icon: '🔋', label: 'Grosse pile', color: '#22d3ee', glow: 'rgba(34,211,238,0.8)' },
  jackpot: { icon: '💎', label: 'Jackpot', color: '#ffd700', glow: 'rgba(255,215,0,0.85)' },
  trap: { icon: '💩', label: 'Splat', color: '#fb7185', glow: 'rgba(251,113,133,0.6)' },
  steal: { icon: '🦝', label: 'Chapardeur', color: '#a78bfa', glow: 'rgba(167,139,250,0.65)' },
  rocket: { icon: '🚀', label: 'Fusée', color: '#f472b6', glow: 'rgba(244,114,182,0.7)' },
  mystery: { icon: '❓', label: 'Mystère', color: '#8b5cf6', glow: 'rgba(139,92,246,0.8)' },
}

// Méta figée des 5 thèmes prédéfinis (icône/couleur reconnaissables d'une partie à l'autre).
export const PRESET_THEME_META: Record<string, TileMeta> = {
  sciences: { icon: '🧪', label: 'Sciences', color: '#4ade80', glow: 'rgba(74,222,128,0.6)' },
  geographie: { icon: '🌍', label: 'Géographie', color: '#38bdf8', glow: 'rgba(56,189,248,0.6)' },
  histoire: { icon: '🏛️', label: 'Histoire', color: '#fbbf24', glow: 'rgba(251,191,36,0.6)' },
  sport: { icon: '⚽', label: 'Sport', color: '#fb923c', glow: 'rgba(251,146,60,0.6)' },
  musique: { icon: '🎵', label: 'Musique', color: '#e879f9', glow: 'rgba(232,121,249,0.6)' },
}

// Thèmes libres : méta attribuée par emplacement dans la liste des thèmes de la partie (couleurs
// distinctes entre elles et des presets, icônes génériques).
const CUSTOM_THEME_META: Omit<TileMeta, 'label'>[] = [
  { icon: '✨', color: '#f0abfc', glow: 'rgba(240,171,252,0.6)' },
  { icon: '🧠', color: '#5eead4', glow: 'rgba(94,234,212,0.6)' },
  { icon: '📚', color: '#fca5a5', glow: 'rgba(252,165,165,0.6)' },
  { icon: '🎯', color: '#a5b4fc', glow: 'rgba(165,180,252,0.6)' },
  { icon: '🌟', color: '#fde047', glow: 'rgba(253,224,71,0.6)' },
]

// Méta d'un thème de case : preset si la clé en est un, sinon méta d'emplacement + libellé fourni
// par les défs de la partie (state.boardThemes). Sans défs (ou clé inconnue), fallback lisible.
export function themeMeta(key: BoardTheme, themes?: BoardThemeDef[]): TileMeta {
  const preset = PRESET_THEME_META[key]
  if (preset) return preset
  const idx = themes?.findIndex((t) => t.key === key) ?? -1
  const base = CUSTOM_THEME_META[(idx >= 0 ? idx : 0) % CUSTOM_THEME_META.length]
  return { ...base, label: idx >= 0 ? themes![idx].label : key }
}

export function tileMeta(type: TileType, themes?: BoardThemeDef[]): TileMeta {
  return type.startsWith('quiz_') ? themeMeta(type.slice('quiz_'.length), themes) : SPECIAL_TILE_META[type]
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

export function tileCenter(pos: number, cell: number): { x: number; y: number } {
  const { col, row } = tileGrid(pos)
  return { x: col * cell + cell / 2, y: row * cell + cell / 2 }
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
  /** Taille d'une case en px — le plateau entier est dérivé de cette valeur. */
  cell: number
  /** Défs des thèmes de la partie (state.boardThemes) — libellés/couleurs des thèmes libres. */
  themes?: BoardThemeDef[]
}

function TileCell({ pos, type, cell, themes }: { pos: number; type: TileType; cell: number; themes?: BoardThemeDef[] }) {
  const meta = tileMeta(type, themes)
  const { col, row } = tileGrid(pos)
  const gap = Math.max(3, Math.round(cell * 0.055))
  const size = cell - gap * 2
  const showLabel = cell >= 84
  const isJackpot = type === 'jackpot'
  const isMystery = type === 'mystery'
  const isRocket = type === 'rocket'
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.4 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20, delay: pos * 0.03 }}
      className={`absolute flex flex-col items-center justify-center ${isRocket ? 'animate-gradient-shift' : ''}`}
      style={{
        left: col * cell + gap,
        top: row * cell + gap,
        width: size,
        height: size,
        gap: showLabel ? size * 0.05 : 0,
        borderRadius: size * 0.24,
        border: `1px solid ${meta.color}66`,
        background: isRocket
          ? 'linear-gradient(120deg, rgba(244,114,182,0.32), rgba(139,92,246,0.32), rgba(34,211,238,0.32))'
          : `radial-gradient(circle at 30% 22%, ${meta.color}42, ${meta.color}14 62%, rgba(10,10,20,0.35))`,
        backgroundSize: isRocket ? '220% auto' : undefined,
        boxShadow: `0 ${Math.round(cell * 0.05)}px ${Math.round(cell * 0.2)}px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.14), inset 0 0 ${Math.round(cell * 0.3)}px ${meta.glow}`,
        backdropFilter: 'blur(4px)',
      }}
    >
      <span
        className="absolute font-display font-bold"
        style={{ top: size * 0.06, left: size * 0.1, fontSize: Math.max(9, size * 0.11), color: 'rgba(226,232,240,0.4)' }}
        aria-hidden
      >
        {pos}
      </span>
      <span
        className={`${isJackpot ? 'animate-neon-pulse' : ''} ${isMystery ? 'animate-mystery-shimmer' : ''}`}
        style={{ fontSize: size * (showLabel ? 0.34 : 0.42), lineHeight: 1, filter: `drop-shadow(0 0 ${Math.round(size * 0.12)}px ${meta.glow})` }}
        role="img"
        aria-label={meta.label}
        title={meta.label}
      >
        {meta.icon}
      </span>
      {showLabel && (
        <span
          className="max-w-full truncate px-1 font-display font-bold uppercase"
          style={{
            fontSize: Math.max(8, size * 0.095),
            letterSpacing: '0.04em',
            color: `color-mix(in srgb, ${meta.color} 55%, white)`,
            textShadow: `0 0 8px ${meta.glow}`,
          }}
        >
          {meta.label}
        </span>
      )}
    </motion.div>
  )
}

function EndCell({ pos, label, icon, variant, cell }: { pos: number; label: string; icon: string; variant: 'start' | 'finish'; cell: number }) {
  const { col, row } = tileGrid(pos)
  const gap = Math.max(2, Math.round(cell * 0.03))
  const size = cell - gap * 2
  const gold = variant === 'finish'
  const color = gold ? '#ffd700' : '#8b5cf6'
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.4 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20, delay: (pos === 0 ? 0 : 26) * 0.03 }}
      className="absolute flex flex-col items-center justify-center"
      style={{
        left: col * cell + gap,
        top: row * cell + gap,
        width: size,
        height: size,
        gap: size * 0.04,
        borderRadius: size * 0.24,
        border: `1px solid ${color}88`,
        background: `radial-gradient(circle at 50% 28%, ${color}45, ${color}12 70%, rgba(10,10,20,0.35))`,
        boxShadow: `0 0 ${Math.round(size * 0.35)}px ${color}55, inset 0 0 ${Math.round(size * 0.35)}px ${color}44`,
      }}
    >
      <span
        className={gold ? 'animate-timer-pulse' : ''}
        style={{ fontSize: size * 0.36, lineHeight: 1, filter: `drop-shadow(0 0 ${Math.round(size * 0.14)}px ${color})` }}
      >
        {icon}
      </span>
      <span
        className="font-display font-bold tracking-widest uppercase"
        style={{ fontSize: Math.max(8, size * 0.115), color: gold ? '#ffe066' : '#ddd6fe', textShadow: `0 0 10px ${color}` }}
      >
        {label}
      </span>
    </motion.div>
  )
}

// Pion animé pas-par-pas (ou en vol pour une fusée) pour le joueur en train de bouger. Les autres
// pions restent statiques (position au repos), gérés par le parent.
function MovingPawn({
  player,
  from,
  to,
  bounceTo,
  cell,
  onStepSound,
  onArrived,
}: {
  player: BoardPlayer
  from: number
  to: number
  bounceTo?: number
  cell: number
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

  const { x, y } = tileCenter(pos, cell)
  const pawn = Math.round(cell * 0.46)
  return (
    <motion.div
      className="absolute z-20 flex flex-col items-center"
      initial={false}
      animate={{
        left: x,
        top: y,
        scale: phase === 'launch' ? 1.35 : 1,
        y: phase === 'launch' ? -Math.round(cell * 0.55) : 0,
        rotate: phase === 'launch' ? -12 : 0,
      }}
      transition={
        phase === 'launch'
          ? { duration: 0.35, ease: 'easeOut' }
          : { type: 'spring', stiffness: 420, damping: 24 }
      }
      style={{ marginLeft: -pawn / 2, marginTop: -pawn / 2 }}
    >
      {phase === 'launch' && (
        <motion.span
          initial={{ opacity: 0.9, scale: 1 }}
          animate={{ opacity: 0, scale: 1.6 }}
          transition={{ duration: 0.4 }}
          className="absolute -bottom-1"
          style={{ fontSize: Math.round(cell * 0.3) }}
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
        <Avatar seed={player.avatar} size={pawn} className="ring-2 ring-neon-cyan shadow-glow-cyan" />
      </motion.div>
    </motion.div>
  )
}

export default function BoardTrack({ tiles, players, positions, activeUserId, finishedIds, pendingRoll, onPawnStep, onArrived, cell, themes }: Props) {
  const width = COLS * cell
  const height = ROWS * cell
  const pawn = Math.round(cell * 0.42)

  // Tracé lumineux continu Départ → case 1..24 → Arrivée.
  const points: string[] = []
  for (let pos = 0; pos <= 25; pos++) {
    const { x, y } = tileCenter(pos, cell)
    points.push(`${x},${y}`)
  }
  const dash = Math.max(4, cell * 0.09)
  const dashGap = dash * 2.2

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
          stroke="rgb(139 92 246 / 0.45)"
          strokeWidth={cell * 0.11}
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#board-glow)"
        />
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke="rgb(34 211 238 / 0.85)"
          strokeWidth={cell * 0.045}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={`${dash} ${dashGap}`}
          className="animate-path-flow"
          style={{ '--dash-cycle': `${-(dash + dashGap)}px` } as React.CSSProperties}
        />
      </svg>

      <EndCell pos={0} icon="🏠" label="Départ" variant="start" cell={cell} />
      {tiles.map((t, i) => (
        <TileCell key={i} pos={i + 1} type={t} cell={cell} themes={themes} />
      ))}
      <EndCell pos={25} icon="🏆" label="Arrivée" variant="finish" cell={cell} />

      {[...groups.entries()].map(([pos, group]) => {
        const { x, y } = tileCenter(pos, cell)
        return group.map((p, gi) => {
          const fan = group.length > 1 ? (gi - (group.length - 1) / 2) * cell * 0.22 : 0
          const isActive = p.userId === activeUserId
          return (
            <motion.div
              key={p.userId}
              className="absolute z-10 flex flex-col items-center"
              initial={false}
              animate={{ left: x + fan, top: y - Math.abs(fan) * 0.3 }}
              transition={{ type: 'spring', stiffness: 260, damping: 22 }}
              style={{ marginLeft: -pawn / 2, marginTop: -pawn / 2 }}
            >
              <div className="relative">
                {isActive && (
                  <div
                    aria-hidden
                    className="animate-halo-pulse absolute top-1/2 left-1/2 rounded-full bg-neon-cyan/40 blur-md"
                    style={{ width: pawn * 1.9, height: pawn * 1.9 }}
                  />
                )}
                <Avatar
                  seed={p.avatar}
                  size={pawn}
                  className={`relative ${!p.connected ? 'opacity-40 grayscale' : ''} ${
                    isActive ? 'ring-2 ring-neon-cyan shadow-glow-cyan' : 'ring-1 ring-white/20'
                  } ${finishedIds.includes(p.userId) ? 'ring-gold shadow-glow-gold' : ''}`}
                />
              </div>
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
              cell={cell}
              onStepSound={onPawnStep}
              onArrived={(finalPos) => onArrived?.(pendingRoll.userId, finalPos)}
            />
          )
        })()}
    </div>
  )
}
