import type { FormEvent, Ref } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CircularTimer from '../components/CircularTimer'
import Avatar from '../components/Avatar'
import type { Player, RunView } from './types'

export type VerdictEvent = {
  userId: number
  text: string
  correct: boolean
  correctAnswer?: string
  correctCount: number
  streak: number
  comboBonusMs?: number
}

export type FinishedRun = { userId: number; pseudo: string; avatar: string; correctCount: number; bestStreak: number }

type Props = {
  run: RunView
  players: Player[]
  myUserId: number
  remainingMs: number
  totalMs: number
  paused: boolean
  answerText: string
  onAnswerText: (v: string) => void
  onSubmit: (e: FormEvent) => void
  onSkip: () => void
  inputRef: Ref<HTMLInputElement>
  lastVerdict: VerdictEvent | null
  finishedRuns: FinishedRun[]
  recap: FinishedRun | null
}

// Quiz final SIMULTANÉ : tous les joueurs répondent en même temps, chacun contre son propre
// chrono (= temps accumulé sur le plateau), sur un questionnaire commun. L'écran n'affiche que
// MA question (le serveur cible les envois — voir gameManager) ; les adversaires ne sont visibles
// que par leur progression (bonnes réponses, série, terminé), jamais par le contenu.
export default function RunScreen({
  run,
  players,
  myUserId,
  remainingMs,
  totalMs,
  paused,
  answerText,
  onAnswerText,
  onSubmit,
  onSkip,
  inputRef,
  lastVerdict,
  finishedRuns,
  recap,
}: Props) {
  const reduced = useReducedMotion()
  const iAmDone = run.finishedUserIds.includes(myUserId)
  const rivals = players.filter((p) => p.userId !== myUserId)
  const finishedByUser = new Map(finishedRuns.map((f) => [f.userId, f]))
  const myScore = finishedByUser.get(myUserId)

  const flash = lastVerdict ? (lastVerdict.correct ? 'correct' : 'wrong') : null

  return (
    <GlassCard glow="cyan" className="relative flex flex-col items-center gap-6 overflow-hidden py-8">
      <AnimatePresence>
        {flash && !iAmDone && (
          <motion.div
            key={`${lastVerdict?.correctCount}-${lastVerdict?.streak}-${lastVerdict?.text}`}
            initial={{ opacity: 0.55 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.9 }}
            className="pointer-events-none absolute inset-0 z-30"
            style={{ background: flash === 'correct' ? 'radial-gradient(circle, rgba(34,211,238,0.35), transparent 70%)' : 'radial-gradient(circle, rgba(251,113,133,0.4), transparent 70%)' }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {paused && !iAmDone && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-night/85 backdrop-blur-sm"
          >
            <span className="text-4xl">⏸️</span>
            <p className="font-display text-lg font-bold text-slate-200">Quiz en pause</p>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {recap && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-night/90 backdrop-blur-md"
          >
            <Avatar seed={recap.avatar} size={80} className="ring-4 ring-neon-pink shadow-glow-violet" />
            <motion.div
              initial={{ scale: 0.4, rotate: -8 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 14 }}
              className="text-center"
            >
              <p className="font-display text-2xl font-black text-neon-pink">Chrono écoulé !</p>
              <p className="mt-1 text-lg text-slate-200">
                <span className="font-display text-3xl font-black text-neon-cyan">{recap.correctCount}</span> bonnes réponses !
              </p>
              {recap.bestStreak > 1 && <p className="text-sm text-slate-400">🔥 Meilleure série : {recap.bestStreak}</p>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <p className="font-display text-xs font-bold tracking-widest text-slate-400 uppercase">
        {iAmDone ? 'Quiz final — terminé pour toi' : 'Quiz final — à toi de jouer !'}
      </p>

      {!iAmDone && (
        <>
          <CircularTimer remainingMs={remainingMs} totalMs={totalMs} />

          <div className="flex items-center gap-4 text-sm text-slate-300">
            <span>
              ✅ <span className="font-display font-bold text-neon-cyan">{run.correctCount[myUserId] ?? 0}</span>
            </span>
            {(run.currentStreak[myUserId] ?? 0) > 0 && (
              <motion.span
                animate={reduced ? undefined : { scale: [1, 1.15, 1] }}
                transition={{ duration: 1, repeat: Infinity }}
                className="flex items-center gap-1 font-semibold text-orange-300"
              >
                🔥 {run.currentStreak[myUserId]}
              </motion.span>
            )}
          </div>

          <AnimatePresence>
            {lastVerdict?.comboBonusMs && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.6 }}
                animate={{ opacity: 1, y: -6, scale: 1.15 }}
                exit={{ opacity: 0, y: -24, scale: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 14 }}
                className="font-display text-xl font-black text-emerald-300 drop-shadow-[0_0_14px_rgba(52,211,153,0.7)]"
              >
                COMBO +{Math.round(lastVerdict.comboBonusMs / 1000)}s !
              </motion.div>
            )}
          </AnimatePresence>

          <motion.h2
            key={run.question?.idx ?? 'wait'}
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-xl text-center text-2xl font-semibold text-balance"
          >
            {run.question?.text ?? '…'}
          </motion.h2>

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

          {lastVerdict && !lastVerdict.correct && lastVerdict.correctAnswer && (
            <p className="text-sm text-rose-400">
              « {lastVerdict.text || '—'} » ✘ <span className="text-slate-400">— réponse : {lastVerdict.correctAnswer}</span>
            </p>
          )}
        </>
      )}

      {iAmDone && (
        <div className="flex flex-col items-center gap-3 py-6">
          <p className="text-lg text-slate-200">
            <span className="font-display text-4xl font-black text-neon-cyan">{myScore?.correctCount ?? run.correctCount[myUserId] ?? 0}</span>{' '}
            bonnes réponses
          </p>
          {(myScore?.bestStreak ?? run.bestStreak[myUserId] ?? 0) > 1 && (
            <p className="text-sm text-slate-400">🔥 Meilleure série : {myScore?.bestStreak ?? run.bestStreak[myUserId]}</p>
          )}
          <p className="text-sm text-slate-400">En attente de la fin des autres chronos…</p>
        </div>
      )}

      {rivals.length > 0 && (
        <div className="flex w-full flex-wrap items-center justify-center gap-4 border-t border-white/10 pt-4 text-xs text-slate-400">
          {rivals.map((p) => {
            const done = run.finishedUserIds.includes(p.userId)
            return (
              <span key={p.userId} className={`flex items-center gap-1.5 ${done ? 'opacity-70' : ''}`}>
                <Avatar seed={p.avatar} size={18} />
                {p.pseudo} · {run.correctCount[p.userId] ?? 0}✅
                {!done && (run.currentStreak[p.userId] ?? 0) >= 3 && <span className="text-orange-300">🔥{run.currentStreak[p.userId]}</span>}
                {done && <span>🏁</span>}
              </span>
            )
          })}
        </div>
      )}
    </GlassCard>
  )
}
