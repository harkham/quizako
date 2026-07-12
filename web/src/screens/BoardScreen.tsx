import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import Dice3D from '../components/Dice3D'
import BoardTrack, { COLS, boardRows, themeMeta, tileCenter, tileMeta, type PendingRoll } from '../components/BoardTrack'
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
import { MAX_TIME_BANK_MS, type BoardTheme, type BoardThemeDef, type BoardView, type Player, type TileType } from './types'
import { BOARD_MYSTERY_SUSPENSE_MS as MYSTERY_SUSPENSE_MS, BOARD_EFFECT_DURATION_MS as EFFECT_DURATION_MS } from '../config'

export type RolledEvent = {
  userId: number
  die: number
  from: number
  to: number
  tile?: TileType
  effect?: { type: TileType; deltaMs: number; targetUserId?: number; bounceTo?: number; questionTheme?: BoardTheme }
  timeBanks: Record<number, number>
  auto: boolean
}

// Question de case (case à thème) : trois moments successifs pilotés par Game.tsx depuis les
// événements serveur — question du joueur actif, repêchage des autres, bannière de résultat.
export type BoardQuiz =
  | { kind: 'question'; theme: BoardTheme; text: string; activeUserId: number; deadline: number }
  | {
      kind: 'steal'
      theme: BoardTheme
      text: string
      activeUserId: number
      deadline: number
      activeText: string
      attemptedUserIds: number[]
    }
  | {
      kind: 'result'
      theme: BoardTheme
      text: string
      activeUserId: number
      activeCorrect: boolean
      winnerUserId?: number
      deltaMs: number
      stolenMs?: number
      answer: string
    }

type Props = {
  board: BoardView
  players: Player[]
  myUserId: number
  // Défs des thèmes de la partie (state.boardThemes) — libellés/couleurs des thèmes libres.
  themes?: BoardThemeDef[]
  // Plafond de la banque de temps du preset de la partie (state.boardMaxBankMs) : échelle des
  // jauges. Fallback sur la valeur historique si absent (client plus récent que le serveur).
  maxBankMs?: number
  displayPositions: Record<number, number>
  displayTimeBanks: Record<number, number>
  pendingRoll: RolledEvent | null
  quiz: BoardQuiz | null
  answerText: string
  onAnswerText: (text: string) => void
  onRoll: () => void
  onRollProcessed: (ev: RolledEvent, finalPos: number) => void
  onAnswer: (text: string) => void
  onStealAnswer: (text: string) => void
}

const FRAME_PADDING = 18
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Taille de case dérivée de la largeur disponible ; en desktop (layout latéral), bornée aussi par
// la hauteur du viewport pour que tout l'écran de jeu tienne sans défilement. `rows` dépend de la
// taille du plateau (preset de la partie).
function useBoardCell(ref: React.RefObject<HTMLDivElement | null>, rows: number) {
  const [cell, setCell] = useState(64)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const compute = () => {
      const byWidth = Math.floor((el.clientWidth - FRAME_PADDING * 2 - 2) / COLS)
      const byHeight =
        window.innerWidth >= 1280
          ? Math.floor((window.innerHeight - 350) / rows)
          : Number.POSITIVE_INFINITY
      setCell(Math.max(48, Math.min(130, byWidth, byHeight)))
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    window.addEventListener('resize', compute)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', compute)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])
  return cell
}

// Ciel étoilé décoratif à l'intérieur du cadre du plateau.
function Starfield() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {Array.from({ length: 26 }, (_, i) => (
        <span
          key={i}
          className="animate-float-particle absolute rounded-full bg-white"
          style={{
            left: `${(i * 137) % 100}%`,
            top: `${(i * 61) % 100}%`,
            width: i % 3 === 0 ? 3 : 2,
            height: i % 3 === 0 ? 3 : 2,
            opacity: 0.5,
            animationDelay: `${(i % 7) * 1.7}s`,
            boxShadow: i % 4 === 0 ? '0 0 6px rgba(34,211,238,0.8)' : '0 0 4px rgba(255,255,255,0.6)',
          }}
        />
      ))}
    </div>
  )
}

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
    <div className="pointer-events-none absolute inset-0 z-50 overflow-hidden" aria-hidden>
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
    <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center" aria-hidden>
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

// Grande carte d'effet centrée sur le plateau : icône en grand, delta de temps en énorme et
// phrase explicite (qui gagne/perd quoi), avec la chaîne Mystère/Fusée → effet résolu et un
// projecteur sur la case atterrie. Remplace l'ancienne pastille discrète que les joueurs
// comprenaient mal.
function EffectOverlay({
  ev,
  players,
  cell,
  tileCount,
  themes,
}: {
  ev: RolledEvent
  players: Player[]
  cell: number
  tileCount: number
  themes?: BoardThemeDef[]
}) {
  const effect = ev.effect
  if (!effect) return null
  const meta = tileMeta(effect.type, themes)
  const player = players.find((p) => p.userId === ev.userId)
  const victim = effect.targetUserId !== undefined ? players.find((p) => p.userId === effect.targetUserId) : undefined
  const wasMystery = ev.tile === 'mystery'
  const viaRocket = effect.bounceTo !== undefined && effect.type !== 'rocket'
  const stealNoEffect = effect.type === 'steal' && effect.targetUserId === undefined
  const rocketBlocked = effect.type === 'rocket' && effect.deltaMs === 0 && effect.bounceTo === undefined
  const rocketToFinish = effect.type === 'rocket' && effect.bounceTo !== undefined
  const trapAtFloor = effect.type === 'trap' && effect.deltaMs === 0
  const secs = Math.round(Math.abs(effect.deltaMs) / 1000)
  const gain = effect.deltaMs > 0
  const showDelta = effect.deltaMs !== 0
  const deltaColor = gain ? '#34d399' : '#fb7185'

  // Étapes traversées avant l'effet final (case mystère révélée, rebond de fusée).
  const chain: string[] = []
  if (wasMystery) chain.push('❓ Mystère')
  if (viaRocket) chain.push('🚀 Fusée +3 cases')

  const spotlightPos = effect.bounceTo ?? ev.to
  const spot = tileCenter(spotlightPos, cell, tileCount)
  const ring = cell * 1.18

  const name = (p?: Player, color = '#e2e8f0') =>
    p ? (
      <span className="inline-flex items-center gap-1 align-middle">
        <Avatar seed={p.avatar} size={20} />
        <b style={{ color }}>{p.pseudo}</b>
      </span>
    ) : (
      <b>?</b>
    )

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="pointer-events-none absolute inset-0 z-40"
    >
      <div className="absolute inset-0" style={{ background: 'rgba(10,10,20,0.6)', backdropFilter: 'blur(3px)' }} />

      <motion.div
        aria-hidden
        className="absolute border-2"
        style={{
          left: spot.x - ring / 2,
          top: spot.y - ring / 2,
          width: ring,
          height: ring,
          borderRadius: ring * 0.24,
          borderColor: meta.color,
          boxShadow: `0 0 24px ${meta.glow}, inset 0 0 20px ${meta.glow}`,
        }}
        animate={{ scale: [1, 1.12, 1], opacity: [0.95, 0.55, 0.95] }}
        transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
      />

      <div className="absolute inset-0 flex items-center justify-center p-3">
        <motion.div
          initial={{ scale: 0.7, y: 16, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 20 }}
          className="flex w-fit max-w-md flex-col items-center gap-1 rounded-2xl border px-6 py-4 text-center backdrop-blur-xl sm:px-8 sm:py-5"
          style={{
            borderColor: `${meta.color}70`,
            background: `linear-gradient(160deg, ${meta.color}26, rgba(10,10,20,0.92))`,
            boxShadow: `0 18px 50px rgba(0,0,0,0.55), 0 0 34px ${meta.glow}`,
          }}
        >
          {chain.length > 0 && (
            <div className="flex items-center gap-2 font-display text-xs font-bold tracking-widest text-slate-300 uppercase">
              {chain.map((c) => (
                <span key={c} className="inline-flex items-center gap-2">
                  {c} <span aria-hidden>→</span>
                </span>
              ))}
            </div>
          )}

          <motion.span
            className="text-5xl sm:text-6xl"
            style={{ filter: `drop-shadow(0 0 14px ${meta.glow})` }}
            initial={{ scale: 0, rotate: -20 }}
            animate={{ scale: [0, 1.25, 1], rotate: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            role="img"
            aria-label={meta.label}
          >
            {meta.icon}
          </motion.span>

          <span className="font-display text-sm font-bold tracking-widest uppercase" style={{ color: meta.color }}>
            {meta.label}
          </span>

          {showDelta && (
            <motion.span
              className="font-display text-4xl font-bold sm:text-5xl"
              style={{ color: deltaColor, textShadow: `0 0 18px ${deltaColor}` }}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 16, delay: 0.15 }}
            >
              {gain ? '+' : '−'}
              {secs}s
            </motion.span>
          )}

          <p className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-200 sm:text-base">
            {stealNoEffect ? (
              <>{name(player, '#22d3ee')} est déjà en tête — personne à voler !</>
            ) : rocketBlocked ? (
              <>Fusée bloquée — pas de second rebond.</>
            ) : rocketToFinish ? (
              <>{name(player, '#22d3ee')} est propulsé jusqu’à l’Arrivée ! 🏆</>
            ) : trapAtFloor ? (
              <>{name(player, '#22d3ee')} est déjà au minimum — rien à perdre !</>
            ) : victim ? (
              <>
                {name(player, '#22d3ee')} vole {secs}s de temps à {name(victim, '#fb7185')}
              </>
            ) : gain ? (
              <>{name(player, '#22d3ee')} gagne {secs} secondes de temps de jeu</>
            ) : (
              <>{name(player, '#22d3ee')} perd {secs} secondes de temps de jeu</>
            )}
          </p>
        </motion.div>
      </div>
    </motion.div>
  )
}

// Compte à rebours (secondes entières) piloté par un deadline absolu serveur.
function useQuizCountdown(deadline?: number) {
  const [remaining, setRemaining] = useState(() => Math.max(0, (deadline ?? 0) - Date.now()))
  useEffect(() => {
    if (!deadline) return
    setRemaining(Math.max(0, deadline - Date.now()))
    const id = setInterval(() => setRemaining(Math.max(0, deadline - Date.now())), 200)
    return () => clearInterval(id)
  }, [deadline])
  return Math.ceil(remaining / 1000)
}

// Overlay plein-plateau d'une question de case : question + saisie (joueur actif ou repêcheur),
// vue spectateur sinon, puis bannière de résultat (+10 s, vol de temps ou réponse révélée).
function BoardQuizOverlay({
  quiz,
  players,
  myUserId,
  answerText,
  onAnswerText,
  onAnswer,
  onStealAnswer,
  themes,
}: {
  quiz: BoardQuiz
  players: Player[]
  myUserId: number
  answerText: string
  onAnswerText: (text: string) => void
  onAnswer: (text: string) => void
  onStealAnswer: (text: string) => void
  themes?: BoardThemeDef[]
}) {
  const meta = themeMeta(quiz.theme, themes)
  const seconds = useQuizCountdown(quiz.kind !== 'result' ? quiz.deadline : undefined)
  const inputRef = useRef<HTMLInputElement>(null)
  const active = players.find((p) => p.userId === quiz.activeUserId)
  const isActive = quiz.activeUserId === myUserId
  const isSteal = quiz.kind === 'steal'
  const alreadyTried = isSteal && quiz.attemptedUserIds.includes(myUserId)
  const canType = quiz.kind === 'question' ? isActive : isSteal && !isActive && !alreadyTried
  const [submitted, setSubmitted] = useState(false)

  // Nouvelle sous-phase : le champ redevient actif (un repêcheur n'a qu'une tentative, mais la
  // phase question et la phase steal sont deux saisies distinctes).
  useEffect(() => {
    setSubmitted(false)
    if (canType) setTimeout(() => inputRef.current?.focus(), 80)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz.kind])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!canType || submitted) return
    setSubmitted(true)
    if (quiz.kind === 'question') onAnswer(answerText)
    else onStealAnswer(answerText)
  }

  const winner = quiz.kind === 'result' && quiz.winnerUserId !== undefined
    ? players.find((p) => p.userId === quiz.winnerUserId)
    : undefined

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(10,10,20,0.72)', backdropFilter: 'blur(6px)' }}
    >
      <motion.div
        initial={{ scale: 0.85, y: 18, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 22 }}
        className="w-full max-w-xl rounded-2xl border p-5 text-center sm:p-6"
        style={{
          borderColor: `${meta.color}66`,
          background: `linear-gradient(160deg, ${meta.color}1f, rgba(10,10,20,0.92))`,
          boxShadow: `0 18px 50px rgba(0,0,0,0.55), 0 0 34px ${meta.glow}`,
        }}
      >
        <div className="flex items-center justify-center gap-2">
          <span className="text-2xl" aria-hidden>
            {meta.icon}
          </span>
          <span className="font-display text-sm font-bold tracking-widest uppercase" style={{ color: meta.color }}>
            {meta.label}
          </span>
          {quiz.kind !== 'result' && (
            <span
              className={`ml-2 rounded-full border px-2.5 py-0.5 font-display text-sm font-bold ${seconds <= 5 ? 'animate-timer-pulse' : ''}`}
              style={{ borderColor: `${meta.color}55`, color: seconds <= 5 ? '#fb7185' : meta.color }}
            >
              {seconds}s
            </span>
          )}
        </div>

        {quiz.kind === 'result' ? (
          <div className="mt-4 flex flex-col items-center gap-2">
            {quiz.activeCorrect ? (
              <>
                <p className="text-lg font-semibold text-emerald-300">
                  ✅ {active?.pseudo ?? '?'} a trouvé : <span className="text-white">{quiz.answer}</span>
                </p>
                <p className="font-display text-2xl font-bold text-neon-cyan">+{Math.round(quiz.deltaMs / 1000)}s</p>
              </>
            ) : winner ? (
              <>
                <p className="text-lg font-semibold text-slate-200">
                  La réponse était <span className="text-white">{quiz.answer}</span>
                </p>
                <p className="flex items-center gap-2 text-lg font-semibold" style={{ color: meta.color }}>
                  <Avatar seed={winner.avatar} size={24} /> {winner.pseudo} repêche et vole{' '}
                  <span className="font-display text-xl text-neon-cyan">{Math.round((quiz.stolenMs ?? 0) / 1000)}s</span> à{' '}
                  {active?.pseudo ?? '?'} 🦝
                </p>
              </>
            ) : (
              <>
                <p className="text-lg font-semibold text-slate-200">Personne n’a trouvé…</p>
                <p className="text-slate-300">
                  La réponse était <span className="font-semibold text-white">{quiz.answer}</span>
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="mt-3 flex items-center justify-center gap-2 text-sm text-slate-400">
              {active && <Avatar seed={active.avatar} size={20} />}
              {isSteal ? (
                <span>
                  <span className="font-semibold text-rose-300">{active?.pseudo ?? '?'} s’est trompé</span>
                  {quiz.activeText ? ` (« ${quiz.activeText} »)` : ''} — à vous de voler !
                </span>
              ) : (
                <span>
                  Question pour <span className="font-semibold text-neon-cyan">{active?.pseudo ?? '?'}</span>
                </span>
              )}
            </p>
            <p className="mt-3 text-lg leading-snug font-semibold text-slate-50 sm:text-xl">{quiz.text}</p>

            {canType ? (
              <form onSubmit={submit} className="mt-4 flex gap-2">
                <NeonInput
                  ref={inputRef}
                  value={answerText}
                  onChange={(e) => onAnswerText(e.target.value)}
                  placeholder={isSteal ? 'Une seule tentative…' : 'Ta réponse…'}
                  autoComplete="off"
                  disabled={submitted}
                />
                <NeonButton type="submit" disabled={submitted || !answerText.trim()}>
                  {isSteal ? '🦝 Voler' : 'Valider'}
                </NeonButton>
              </form>
            ) : (
              <p className="mt-4 text-sm text-slate-400">
                {isSteal
                  ? isActive
                    ? 'Les autres joueurs tentent de te voler du temps…'
                    : alreadyTried
                      ? 'Tentative jouée — la bonne réponse arrive…'
                      : ''
                  : `${active?.pseudo ?? '?'} réfléchit…`}
              </p>
            )}

            {isSteal && quiz.attemptedUserIds.length > 0 && (
              <div className="mt-3 flex items-center justify-center gap-1.5">
                <span className="text-xs text-slate-500">Ont raté :</span>
                {quiz.attemptedUserIds.map((id) => {
                  const p = players.find((x) => x.userId === id)
                  return p ? <Avatar key={id} seed={p.avatar} size={20} className="opacity-60 grayscale" /> : null
                })}
              </div>
            )}
          </>
        )}
      </motion.div>
    </motion.div>
  )
}

export default function BoardScreen({
  board,
  players,
  myUserId,
  themes,
  maxBankMs,
  displayPositions,
  displayTimeBanks,
  pendingRoll,
  quiz,
  answerText,
  onAnswerText,
  onRoll,
  onRollProcessed,
  onAnswer,
  onStealAnswer,
}: Props) {
  const [stage, setStage] = useState<'idle' | 'dice' | 'walk' | 'mystery' | 'launch' | 'effect'>('idle')
  const [diceToken, setDiceToken] = useState(0)
  const [trackPendingRoll, setTrackPendingRoll] = useState<PendingRoll | null>(null)
  const [activeEffect, setActiveEffect] = useState<RolledEvent | null>(null)
  const [shakeKey, setShakeKey] = useState(0)
  const arrivedResolver = useRef<((pos: number) => void) | null>(null)
  const diceResolver = useRef<(() => void) | null>(null)
  const reduced = useReducedMotion()
  const boardWrapRef = useRef<HTMLDivElement>(null)
  const cell = useBoardCell(boardWrapRef, boardRows(board.tiles.length))

  const activeUserId = board.turnOrder[board.currentTurnIdx]
  const isMyTurn = activeUserId === myUserId
  const canRoll = isMyTurn && !pendingRoll && stage === 'idle' && quiz === null && !board.finishedOrder.includes(myUserId)
  const remaining = useCountdown(board.deadline)
  // L'overlay de question attend la fin de l'animation du lancer (le pion doit être posé sur la
  // case avant que la question apparaisse).
  const quizVisible = quiz !== null && stage === 'idle' && !pendingRoll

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

      // Case à thème : pas de bannière d'effet (aucun delta immédiat), l'overlay de question
      // piloté par `quiz` prend le relais dès la fin de l'animation.
      if (!ev.effect?.questionTheme) {
        setStage('effect')
        setActiveEffect(ev)
        playEffectSound(ev.effect)
        if (ev.effect?.type === 'trap' && !reduced) setShakeKey((k) => k + 1)
        await sleep(EFFECT_DURATION_MS)
        if (cancelled) return
      }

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

  // Échelle fixe des jauges : le plafond serveur de la banque (celui du preset de la partie).
  // Une fiole pleine = banque au max.
  const maxMs = maxBankMs ?? MAX_TIME_BANK_MS
  const activePlayer = players.find((p) => p.userId === activeUserId)

  return (
    <div className="xl:-mx-28 2xl:-mx-52">
      <GlassCard glow="violet" className="py-6 sm:py-8">
        <div className="flex flex-col items-center gap-6 xl:grid xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-center xl:gap-x-8 xl:gap-y-5">
          <div className="text-center xl:col-start-2 xl:row-start-1">
            <p className="font-display text-xs font-bold tracking-widest text-slate-400 uppercase">Phase plateau</p>
            <AnimatePresence mode="wait">
              <motion.h2
                key={activeUserId}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="mt-1 flex items-center justify-center gap-2 text-xl font-semibold text-slate-100 sm:text-2xl"
              >
                {activePlayer && <Avatar seed={activePlayer.avatar} size={26} />}
                Au tour de <span className="text-neon-cyan">{activePlayer?.pseudo ?? '…'}</span>
              </motion.h2>
            </AnimatePresence>
            {isMyTurn && board.deadline && stage === 'idle' && quiz === null && (
              <p className="mt-1 text-xs text-slate-500">Lance sous {Math.ceil(remaining / 1000)}s ou le serveur lance pour toi</p>
            )}
            {pendingRoll?.auto && stage !== 'idle' && (
              <p className="mt-1 text-xs text-amber-300">⏱ Lancer automatique (AFK / déconnecté)</p>
            )}
          </div>

          <div
            ref={boardWrapRef}
            className="relative w-full overflow-x-auto pb-2 xl:col-start-1 xl:row-span-3 xl:row-start-1 xl:pb-0"
          >
        <motion.div
          key={shakeKey}
          animate={shakeKey > 0 ? { x: [0, -6, 5, -4, 3, 0] } : {}}
          transition={{ duration: 0.4 }}
          className="relative mx-auto w-fit overflow-hidden rounded-[1.75rem] border border-neon-violet/35"
          style={{
            padding: FRAME_PADDING,
            background:
              'radial-gradient(ellipse at 12% 8%, rgba(139,92,246,0.22), transparent 55%), radial-gradient(ellipse at 88% 92%, rgba(34,211,238,0.16), transparent 55%), radial-gradient(ellipse at 60% 40%, rgba(244,114,182,0.07), transparent 60%), #0a0a14',
            boxShadow:
              '0 20px 60px rgba(0,0,0,0.55), 0 0 42px rgba(139,92,246,0.28), inset 0 0 60px rgba(139,92,246,0.10)',
          }}
        >
          <Starfield />
          <div className="relative" style={{ width: COLS * cell }}>
            <BoardTrack
              cell={cell}
              themes={themes}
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
              <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center">
                <motion.div
                  initial={{ rotateY: 0, scale: 0.6, opacity: 0 }}
                  animate={{ rotateY: [0, 180, 360, 540], scale: 1, opacity: 1 }}
                  transition={{ duration: MYSTERY_SUSPENSE_MS / 1000, ease: 'easeInOut' }}
                  className="flex h-24 w-20 items-center justify-center rounded-xl border border-neon-violet/60 bg-night-soft text-5xl shadow-glow-violet"
                >
                  ❓
                </motion.div>
              </div>
            )}

            <AnimatePresence>
              {quizVisible && (
                <BoardQuizOverlay
                  quiz={quiz}
                  players={players}
                  myUserId={myUserId}
                  answerText={answerText}
                  onAnswerText={onAnswerText}
                  onAnswer={onAnswer}
                  onStealAnswer={onStealAnswer}
                  themes={themes}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {stage === 'effect' && activeEffect?.effect && (
                <EffectOverlay ev={activeEffect} players={players} cell={cell} tileCount={board.tiles.length} themes={themes} />
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>

          <div className="flex flex-col items-center gap-3 xl:col-start-2 xl:row-start-2">
            {isMyTurn ? (
              <>
                <Dice3D result={pendingRoll?.die} rollToken={diceToken} onRollComplete={() => diceResolver.current?.()} />
                <NeonButton size="lg" onClick={onRoll} disabled={!canRoll} className={canRoll ? 'animate-neon-pulse' : ''}>
                  🎲 Lancer le dé
                </NeonButton>
              </>
            ) : (
              <Dice3D result={pendingRoll?.die} rollToken={diceToken} onRollComplete={() => diceResolver.current?.()} size="md" />
            )}
          </div>

          <div className="flex w-full flex-wrap items-end justify-center gap-3 border-t border-white/10 pt-5 sm:gap-5 xl:col-start-2 xl:row-start-3 xl:gap-3">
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
        </div>
      </GlassCard>
    </div>
  )
}
