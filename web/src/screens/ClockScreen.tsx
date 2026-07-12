import type { FormEvent, Ref } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CircularTimer from '../components/CircularTimer'
import Avatar from '../components/Avatar'
import type { ClockView, Player } from './types'

// Verdict d'une réponse du mode chrono (broadcast : tout le monde voit la question ET les
// tentatives). `timeout` est synthétisé côté client à partir de clock:eliminated (question
// brûlée par l'élimination, réponse révélée).
export type ClockVerdict = {
  userId: number
  text: string
  correct: boolean
  skip?: boolean
  answer?: string
  timeout?: boolean
}

type Props = {
  clock: ClockView
  players: Player[]
  myUserId: number
  initialMs: number
  remainingMs: number // chrono live du joueur actif (recalculé depuis endsAt par Game.tsx)
  paused: boolean
  answerText: string
  onAnswerText: (v: string) => void
  onSubmit: (e: FormEvent) => void
  onSkip: () => void
  inputRef: Ref<HTMLInputElement>
  verdict: ClockVerdict | null
}

function fmtMs(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Mode Chrono (pendule d'échecs) : le joueur actif répond pendant que sa banque de temps
// s'épuise, les autres regardent (question et verdicts sont broadcastés). Bonne réponse = main
// au suivant ; mauvaise réponse ou passe = nouvelle question, chrono toujours en marche.
export default function ClockScreen({
  clock,
  players,
  myUserId,
  initialMs,
  remainingMs,
  paused,
  answerText,
  onAnswerText,
  onSubmit,
  onSkip,
  inputRef,
  verdict,
}: Props) {
  const byId = new Map(players.map((p) => [p.userId, p]))
  const active = byId.get(clock.activeUserId)
  const myTurn = clock.activeUserId === myUserId
  const iAmOut = clock.eliminatedUserIds.includes(myUserId)
  const verdictAuthor = verdict ? byId.get(verdict.userId) : undefined

  return (
    <GlassCard glow="cyan" className="relative flex flex-col items-center gap-6 overflow-hidden py-8">
      <AnimatePresence>
        {paused && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-night/85 backdrop-blur-sm"
          >
            <span className="text-4xl">⏸️</span>
            <p className="font-display text-lg font-bold text-slate-200">Chrono en pause — nouvelles questions en route…</p>
          </motion.div>
        )}
      </AnimatePresence>

      <p className="font-display text-xs font-bold tracking-widest text-slate-400 uppercase">
        Mode Chrono {myTurn ? '— à toi de jouer !' : active ? `— au tour de ${active.pseudo}` : ''}
      </p>

      {/* Banques de temps de tous les joueurs, dans l'ordre des tours. */}
      <div className="flex w-full flex-wrap items-stretch justify-center gap-2">
        {clock.turnOrder.map((id) => {
          const p = byId.get(id)
          const out = clock.eliminatedUserIds.includes(id)
          const isActive = id === clock.activeUserId && !out
          const ms = isActive ? remainingMs : (clock.remainingMs[id] ?? 0)
          const ratio = initialMs > 0 ? Math.max(0, Math.min(1, ms / initialMs)) : 0
          return (
            <div
              key={id}
              className={`flex w-28 flex-col items-center gap-1 rounded-xl border px-2 py-2 text-xs transition-colors ${
                out
                  ? 'border-white/5 bg-white/[0.02] opacity-40'
                  : isActive
                    ? 'border-neon-cyan/60 bg-neon-cyan/10 shadow-[0_0_14px_rgba(34,211,238,0.25)]'
                    : 'border-white/10 bg-white/5'
              }`}
            >
              <span className="flex items-center gap-1.5 text-slate-200">
                <Avatar seed={p?.avatar ?? '?'} size={18} />
                <span className="max-w-16 truncate">{p?.pseudo ?? '?'}</span>
              </span>
              <span className={`font-display text-sm font-bold tabular-nums ${out ? 'text-rose-400' : isActive ? 'text-neon-cyan' : 'text-slate-300'}`}>
                {out ? '💀' : fmtMs(ms)}
              </span>
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${ratio <= 0.2 ? 'bg-rose-400' : 'bg-neon-cyan'}`}
                  style={{ width: `${ratio * 100}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      <CircularTimer remainingMs={remainingMs} totalMs={initialMs} />

      <motion.h2
        key={clock.question?.idx ?? 'wait'}
        initial={{ opacity: 0, x: 30 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-xl text-center text-2xl font-semibold text-balance"
      >
        {clock.question?.text ?? '…'}
      </motion.h2>

      {myTurn && clock.question !== undefined && (
        <form onSubmit={onSubmit} className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <NeonInput
            ref={inputRef}
            placeholder="Ta réponse…"
            value={answerText}
            onChange={(e) => onAnswerText(e.target.value)}
            className="text-center text-lg sm:text-left"
            autoComplete="off"
            autoFocus
          />
          <NeonButton type="submit" className="shrink-0">
            Valider
          </NeonButton>
          <NeonButton type="button" variant="ghost" className="shrink-0" onClick={onSkip}>
            Passer
          </NeonButton>
        </form>
      )}
      {!myTurn && (
        <p className="text-sm text-slate-400">
          {iAmOut ? '💀 Tu es éliminé — profite du spectacle !' : `${active?.pseudo ?? '…'} joue, son chrono s'épuise…`}
        </p>
      )}

      {verdict && (
        <p className={`text-sm ${verdict.correct ? 'text-emerald-300' : 'text-rose-400'}`}>
          {verdict.correct ? (
            <>✔ {verdictAuthor?.pseudo ?? '?'} : « {verdict.text} »</>
          ) : (
            <>
              {verdict.timeout ? '⏰ Temps écoulé !' : verdict.skip ? `⏭ ${verdictAuthor?.pseudo ?? '?'} passe.` : <>« {verdict.text || '—'} » ✘</>}
              {verdict.answer && <span className="text-slate-400"> — réponse : {verdict.answer}</span>}
            </>
          )}
        </p>
      )}
    </GlassCard>
  )
}
