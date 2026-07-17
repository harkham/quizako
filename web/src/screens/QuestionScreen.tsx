import type { FormEvent, Ref } from 'react'
import { m } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CircularTimer from '../components/CircularTimer'
import Hearts from '../components/Hearts'
import PlayerChip from '../components/PlayerChip'
import type { Player } from './types'

type Props = {
  question: { index: number; total: number; text: string; imageUrl?: string }
  remainingMs: number
  totalMs: number
  answered: boolean
  answeredCount: number
  playerCount: number
  players: Player[]
  hostUserId: number
  answeredIds: number[]
  answerText: string
  onAnswerText: (v: string) => void
  onSubmit: (e: FormEvent) => void
  inputRef: Ref<HTMLInputElement>
  mode: 'normal' | 'survival'
  survivors?: number[]
  playerLives?: Record<number, number>
  livesTotal?: number
  isEliminated?: boolean
  jokerAvailable: boolean
  jokerUsesLeft: number
  jokerHint: string | null
  onUseJoker: () => void
  extraTimeAvailable: boolean
  extraTimeUsesLeft: number
  onUseExtraTime: () => void
  loneWolfAvailable: boolean
  loneWolfUsesLeft: number
  loneWolfActive: boolean
  onUseLoneWolf: () => void
}

export default function QuestionScreen({
  question,
  remainingMs,
  totalMs,
  answered,
  answeredCount,
  playerCount,
  players,
  hostUserId,
  answeredIds,
  answerText,
  onAnswerText,
  onSubmit,
  inputRef,
  mode,
  survivors,
  playerLives,
  livesTotal,
  isEliminated = false,
  jokerAvailable,
  jokerUsesLeft,
  jokerHint,
  onUseJoker,
  extraTimeAvailable,
  extraTimeUsesLeft,
  onUseExtraTime,
  loneWolfAvailable,
  loneWolfUsesLeft,
  loneWolfActive,
  onUseLoneWolf,
}: Props) {
  return (
    <GlassCard className="flex flex-col items-center gap-6 py-8">
      <p className="font-display text-sm tracking-widest text-slate-400 uppercase">
        {mode === 'survival'
          ? `Question ${question.index + 1} • ${survivors?.length ?? playerCount} survivants / ${playerCount}`
          : `Question ${question.index + 1} / ${question.total}`}
      </p>
      <CircularTimer remainingMs={remainingMs} totalMs={totalMs} />
      {question.imageUrl && (
        <figure className="flex flex-col items-center gap-1">
          <img
            src={question.imageUrl}
            alt="Indice visuel de la question"
            className="max-h-56 w-auto max-w-full rounded-xl object-contain shadow-lg"
            loading="eager"
          />
          <figcaption className="text-xs text-slate-400">Image : Wikimedia Commons</figcaption>
        </figure>
      )}
      <m.h2
        key={question.index}
        initial={{ opacity: 0, x: 40 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-xl text-center text-2xl font-semibold text-balance"
      >
        {question.text}
      </m.h2>
      {(jokerAvailable || extraTimeAvailable || loneWolfAvailable) && !isEliminated && !answered && (
        <div className="flex flex-col items-center gap-1">
          <div className="flex flex-wrap justify-center gap-2">
            {jokerAvailable && (
              <NeonButton
                type="button"
                variant="ghost"
                disabled={jokerUsesLeft <= 0 || jokerHint !== null}
                onClick={onUseJoker}
              >
                💡 Première lettre {jokerUsesLeft > 0 ? `(${jokerUsesLeft} restante${jokerUsesLeft > 1 ? 's' : ''})` : ''}
              </NeonButton>
            )}
            {extraTimeAvailable && (
              <NeonButton type="button" variant="ghost" disabled={extraTimeUsesLeft <= 0} onClick={onUseExtraTime}>
                ⏱️ +30 secondes{' '}
                {extraTimeUsesLeft > 0 ? `(${extraTimeUsesLeft} restante${extraTimeUsesLeft > 1 ? 's' : ''})` : ''}
              </NeonButton>
            )}
            {loneWolfAvailable && (
              <NeonButton
                type="button"
                variant="ghost"
                disabled={loneWolfUsesLeft <= 0 || loneWolfActive}
                onClick={onUseLoneWolf}
              >
                🐺 Cavalier seul{' '}
                {loneWolfUsesLeft > 0 ? `(${loneWolfUsesLeft} restante${loneWolfUsesLeft > 1 ? 's' : ''})` : ''}
              </NeonButton>
            )}
          </div>
          {jokerHint && (
            <p className="text-sm text-slate-400">
              Indice : <span className="font-semibold text-neon-cyan">{jokerHint}…</span> (−50 pts si tu ne trouves
              pas)
            </p>
          )}
          {loneWolfActive && (
            <p className="text-sm text-slate-400">
              🐺 Pari activé : <span className="font-semibold text-neon-violet">+100</span> si tu es le seul à trouver,{' '}
              <span className="font-semibold text-neon-violet">+50</span> si vous êtes deux.
            </p>
          )}
        </div>
      )}
      {isEliminated ? (
        <p className="text-sm text-slate-400">💀 Tu es éliminé — spectateur</p>
      ) : answered ? (
        <div className="flex flex-col items-center gap-2 py-2">
          <m.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 16 }}
            className="text-3xl"
          >
            📨
          </m.div>
          <p className="text-sm text-slate-400">
            Réponse envoyée — {answeredCount}/{playerCount} ont répondu
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <NeonInput
            ref={inputRef}
            placeholder="Ta réponse…"
            value={answerText}
            onChange={(e) => onAnswerText(e.target.value)}
            className="text-center text-lg sm:text-left"
            autoComplete="off"
          />
          <NeonButton type="submit" className="shrink-0">
            Valider
          </NeonButton>
        </form>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {players.map((p) => {
          const alive = mode !== 'survival' || survivors === undefined || survivors.includes(p.userId)
          return (
            <div key={p.userId} className="flex flex-col items-center gap-1">
              {mode === 'survival' && livesTotal !== undefined && (
                <Hearts lives={alive ? (playerLives?.[p.userId] ?? livesTotal) : 0} total={livesTotal} />
              )}
              <PlayerChip
                pseudo={p.pseudo}
                avatar={p.avatar}
                totalScore={p.totalScore}
                winStreak={p.winStreak}
                streak={p.streak}
                isHost={p.userId === hostUserId}
                connected={p.connected}
                answered={answeredIds.includes(p.userId)}
                eliminated={mode === 'survival' && !alive}
              />
            </div>
          )
        })}
      </div>
    </GlassCard>
  )
}
