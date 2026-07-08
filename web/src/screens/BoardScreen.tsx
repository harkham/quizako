import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import Dice3D from '../components/Dice3D'
import BoardTrack, { CELL, COLS, ROWS, TILE_META, type PendingRoll } from '../components/BoardTrack'
import TimeBankGauge from '../components/TimeBankGauge'
import Avatar from '../components/Avatar'
import {
  bonusChime,
  jackpotChime,
  trapBuzz,
  stealSwipe,
  mysteryReveal as mysteryRevealSound,
  pawnStep as pawnStepSound,
} from '../sound'
import type { BoardView, Player, TileType } from './types'

export type RolledEvent = {
  userId: number
  die: number
  from: number
  to: number
  tile?: TileType
  effect?: { type: TileType; deltaMs: number; targetUserId?: number; bounceTo?: number }
  timeBanks: Record<number, number>
  auto: boolean
}

type Props = {
  board: BoardView
  players: Player[]
  myUserId: number
  displayPositions: Record<number, number>
  displayTimeBanks: Record<number, number>
  pendingRoll: RolledEvent | null
  onRoll: () => void
  onRollProcessed: (ev: RolledEvent, finalPos: number) => void
}

const MYSTERY_SUSPENSE_MS = 1000
const EFFECT_DURATION_MS = 1400
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function useCountdown(deadline?: number) {
  const [remaining, setRemaining] = useState(() => Math.max(0, (deadline ?? 0) - Date.now()))
  useEffect(() => {
    if (!deadline) return
    const id = setInterval(() => setRemaining(Math.max(0, deadline - Date.now())), 200)
    return () => clearInterval(id)
  }, [deadline])
  return remaining
}

function playEffectSound(effect?: RolledEvent['effect']) {
  if (!effect) return
  if (effect.type === 'bonus_small' || effect.type === 'bonus_big') bonusChime()
  else if (effect.type === 'jackpot') jackpotChime()
  else if (effect.type === 'trap') trapBuzz()
  else if (effect.type === 'steal') stealSwipe()
}

function GoldRain({ show }: { show: boolean }) {
  const reduced = useReducedMotion()
  if (!show || reduced) return null
  return (
    <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden" aria-hidden>
      {Array.from({ length: 16 }, (_, i) => (
        <motion.span
          key={i}
          className="absolute text-xl"
          style={{ left: `${(i * 37) % 100}%` }}
          initial={{ y: -20, opacity: 0, rotate: 0 }}
          animate={{ y: '110%', opacity: [0, 1, 1, 0], rotate: 360 }}
          transition={{ duration: 1.1 + (i % 5) * 0.1, delay: i * 0.05, ease: 'easeIn' }}
        >
          💰
        </motion.span>
      ))}
    </div>
  )
}

function ParticleBurst({ show, color }: { show: boolean; color: string }) {
  const reduced = useReducedMotion()
  if (!show || reduced) return null
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center" aria-hidden>
      {Array.from({ length: 10 }, (_, i) => {
        const angle = (i / 10) * Math.PI * 2
        return (
          <motion.span
            key={i}
            className="absolute h-2 w-2 rounded-full"
            style={{ background: color, boxShadow: `0 0 8px ${color}` }}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos(angle) * 70, y: Math.sin(angle) * 70, opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          />
        )
      })}
    </div>
  )
}

export default function BoardScreen({
  board,
  players,
  myUserId,
  displayPositions,
  displayTimeBanks,
  pendingRoll,
  onRoll,
  onRollProcessed,
}: Props) {
  const [stage, setStage] = useState<'idle' | 'dice' | 'walk' | 'mystery' | 'launch' | 'effect'>('idle')
  const [diceToken, setDiceToken] = useState(0)
  const [trackPendingRoll, setTrackPendingRoll] = useState<PendingRoll | null>(null)
  const [activeEffect, setActiveEffect] = useState<RolledEvent | null>(null)
  const [shakeKey, setShakeKey] = useState(0)
  const arrivedResolver = useRef<((pos: number) => void) | null>(null)
  const diceResolver = useRef<(() => void) | null>(null)
  const reduced = useReducedMotion()

  const activeUserId = board.turnOrder[board.currentTurnIdx]
  const isMyTurn = activeUserId === myUserId
  const canRoll = isMyTurn && !pendingRoll && stage === 'idle' && !board.finishedOrder.includes(myUserId)
  const remaining = useCountdown(board.deadline)

  useEffect(() => {
    if (!pendingRoll) return
    let cancelled = false
    const ev = pendingRoll

    const waitArrived = () => new Promise<number>((resolve) => { arrivedResolver.current = resolve })
    const waitDice = () => new Promise<void>((resolve) => { diceResolver.current = resolve })

    void (async () => {
      setStage('dice')
      setDiceToken((t) => t + 1)
      await waitDice()
      if (cancelled) return

      setStage('walk')
      setTrackPendingRoll({ userId: ev.userId, from: ev.from, to: ev.to })
      let finalPos = await waitArrived()
      if (cancelled) return

      if (ev.tile === 'mystery') {
        setStage('mystery')
        mysteryRevealSound()
        await sleep(MYSTERY_SUSPENSE_MS)
        if (cancelled) return
      }

      if (ev.effect?.bounceTo !== undefined) {
        setStage('launch')
        setTrackPendingRoll({ userId: ev.userId, from: ev.to, to: ev.to, bounceTo: ev.effect.bounceTo })
        finalPos = await waitArrived()
        if (cancelled) return
      }

      setStage('effect')
      setActiveEffect(ev)
      playEffectSound(ev.effect)
      if (ev.effect?.type === 'trap' && !reduced) setShakeKey((k) => k + 1)
      await sleep(EFFECT_DURATION_MS)
      if (cancelled) return

      setStage('idle')
      setActiveEffect(null)
      setTrackPendingRoll(null)
      onRollProcessed(ev, finalPos)
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRoll])

  const maxMs = Math.max(60_000, ...Object.values(displayTimeBanks))
  const activePlayer = players.find((p) => p.userId === activeUserId)
  const stealVictim = activeEffect?.effect?.targetUserId
  const stealNoEffect = activeEffect?.effect?.type === 'steal' && !activeEffect.effect.targetUserId
  const rocketBlocked =
    activeEffect?.effect?.type === 'rocket' && activeEffect.effect.deltaMs === 0 && activeEffect.effect.bounceTo === undefined

  const meta = activeEffect?.effect ? TILE_META[activeEffect.effect.type] : undefined

  return (
    <GlassCard glow="violet" className="flex flex-col items-center gap-6 py-8">
      <div className="text-center">
        <p className="font-display text-xs font-bold tracking-widest text-slate-400 uppercase">Phase plateau</p>
        <AnimatePresence mode="wait">
          <motion.h2
            key={activeUserId}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="mt-1 flex items-center justify-center gap-2 text-lg font-semibold text-slate-100"
          >
            {activePlayer && <Avatar seed={activePlayer.avatar} size={22} />}
            Au tour de <span className="text-neon-cyan">{activePlayer?.pseudo ?? '…'}</span>
          </motion.h2>
        </AnimatePresence>
        {isMyTurn && board.deadline && stage === 'idle' && (
          <p className="mt-1 text-xs text-slate-500">Lance sous {Math.ceil(remaining / 1000)}s ou le serveur lance pour toi</p>
        )}
        {pendingRoll?.auto && stage !== 'idle' && (
          <p className="mt-1 text-xs text-amber-300">⏱ Lancer automatique (AFK / déconnecté)</p>
        )}
      </div>

      <motion.div
        key={shakeKey}
        animate={shakeKey > 0 ? { x: [0, -6, 5, -4, 3, 0] } : {}}
        transition={{ duration: 0.4 }}
        className="relative w-full overflow-x-auto pb-2"
      >
        <div className="relative mx-auto" style={{ width: COLS * CELL, minWidth: COLS * CELL }}>
          <BoardTrack
            tiles={board.tiles}
            players={players.map((p) => ({ userId: p.userId, pseudo: p.pseudo, avatar: p.avatar, connected: p.connected }))}
            positions={displayPositions}
            activeUserId={activeUserId}
            finishedIds={board.finishedOrder}
            pendingRoll={trackPendingRoll}
            onPawnStep={pawnStepSound}
            onArrived={(userId, pos) => {
              arrivedResolver.current?.(pos)
              arrivedResolver.current = null
              void userId
            }}
          />

          <GoldRain show={stage === 'effect' && activeEffect?.effect?.type === 'jackpot'} />
          <ParticleBurst
            show={stage === 'effect' && (activeEffect?.effect?.type === 'bonus_small' || activeEffect?.effect?.type === 'bonus_big')}
            color="#22d3ee"
          />

          {stage === 'mystery' && (
            <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center" style={{ height: ROWS * CELL }}>
              <motion.div
                initial={{ rotateY: 0, scale: 0.6, opacity: 0 }}
                animate={{ rotateY: [0, 180, 360, 540], scale: 1, opacity: 1 }}
                transition={{ duration: MYSTERY_SUSPENSE_MS / 1000, ease: 'easeInOut' }}
                className="flex h-20 w-16 items-center justify-center rounded-xl border border-neon-violet/60 bg-night-soft text-4xl shadow-glow-violet"
              >
                ❓
              </motion.div>
            </div>
          )}

          <AnimatePresence>
            {stage === 'effect' && activeEffect?.effect && meta && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.9 }}
                className="absolute inset-x-0 top-1 z-40 mx-auto flex w-fit items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold backdrop-blur-xl"
                style={{ borderColor: `${meta.color}70`, background: `${meta.color}22`, color: meta.color, boxShadow: `0 0 20px ${meta.glow}` }}
              >
                <span className="text-xl">{meta.icon}</span>
                {stealNoEffect ? (
                  <span>Déjà en tête — rien à voler !</span>
                ) : rocketBlocked ? (
                  <span>Fusée bloquée — pas de second rebond</span>
                ) : stealVictim !== undefined ? (
                  <span>
                    vole 5s à {players.find((p) => p.userId === stealVictim)?.pseudo ?? '?'}
                  </span>
                ) : (
                  <span>
                    {meta.label} {activeEffect.effect.deltaMs > 0 ? '+' : ''}
                    {Math.round(activeEffect.effect.deltaMs / 1000)}s
                  </span>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      {isMyTurn ? (
        <div className="flex flex-col items-center gap-3">
          <Dice3D result={pendingRoll?.die} rollToken={diceToken} onRollComplete={() => diceResolver.current?.()} />
          <NeonButton size="lg" onClick={onRoll} disabled={!canRoll} className={canRoll ? 'animate-neon-pulse' : ''}>
            🎲 Lancer le dé
          </NeonButton>
        </div>
      ) : (
        <Dice3D result={pendingRoll?.die} rollToken={diceToken} onRollComplete={() => diceResolver.current?.()} size="md" />
      )}

      <div className="flex w-full flex-wrap items-end justify-center gap-3 border-t border-white/10 pt-5 sm:gap-5">
        {players.map((p) => (
          <TimeBankGauge
            key={p.userId}
            pseudo={p.pseudo}
            avatar={p.avatar}
            ms={displayTimeBanks[p.userId] ?? 0}
            maxMs={maxMs}
            active={p.userId === activeUserId}
            connected={p.connected}
            finished={board.finishedOrder.includes(p.userId)}
          />
        ))}
      </div>
    </GlassCard>
  )
}
