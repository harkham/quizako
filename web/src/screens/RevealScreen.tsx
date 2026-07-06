import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import AnimatedNumber from '../components/AnimatedNumber'
import Avatar from '../components/Avatar'
import Hearts from '../components/Hearts'
import WinStreak from '../components/WinStreak'
import StreakBadge from '../components/StreakBadge'
import type { QuestionResult, VoteView } from './types'

type Props = {
  result: QuestionResult
  votes: VoteView[]
  myUserId: number
  isHost: boolean
  playerLives?: Record<number, number>
  livesTotal?: number
  onVote: (authorUserId: number, accept: boolean) => void
  onNext: () => void
}

const MEDALS = ['text-gold', 'text-silver', 'text-bronze']

export default function RevealScreen({ result, votes, myUserId, isHost, playerLives, livesTotal, onVote, onNext }: Props) {
  const pointsByUser = useMemo(
    () => new Map(result.results.map((r) => [r.userId, r.points])),
    [result]
  )

  // Le classement s'affiche d'abord dans l'ordre d'avant la question,
  // puis se réordonne en glissant vers l'ordre final (layout animation).
  const previousOrder = useMemo(
    () =>
      [...result.ranking].sort(
        (a, b) =>
          b.score - (pointsByUser.get(b.userId) ?? 0) - (a.score - (pointsByUser.get(a.userId) ?? 0))
      ),
    [result, pointsByUser]
  )
  const [order, setOrder] = useState(previousOrder)

  useEffect(() => {
    setOrder(previousOrder)
    const t = setTimeout(() => setOrder(result.ranking), 1600)
    return () => clearTimeout(t)
  }, [result, previousOrder])

  // Combo du joueur courant : mis en avant en grand quand il a rapporté un bonus (série ≥ 2).
  const myResult = result.results.find((r) => r.userId === myUserId)
  const myCombo = myResult?.correct && myResult.bonus > 0 ? myResult : null

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px] lg:items-start">
      <div className="flex flex-col gap-5">
        <GlassCard glow="cyan" className="text-center">
          <p className="text-sm tracking-widest text-slate-400 uppercase">La réponse était</p>
          <motion.h2
            initial={{ opacity: 0, scale: 0.7, filter: 'blur(8px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="mt-2 font-display text-3xl font-black text-neon-cyan"
          >
            {result.answer}
          </motion.h2>
          {result.fastest && (
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
              className="mt-3 text-sm text-amber-300"
            >
              ⚡ Le plus rapide :{' '}
              <Avatar seed={result.fastest.avatar} size={18} className="mx-1 align-middle" />
              <span className="font-semibold">{result.fastest.pseudo}</span>{' '}
              ({(result.fastest.responseMs / 1000).toFixed(1).replace('.', ',')} s)
            </motion.p>
          )}
        </GlassCard>

        {myCombo && (
          <motion.div
            initial={{ opacity: 0, scale: 0.6, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 15, delay: 0.35 }}
            className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-gradient-to-br from-amber-500/10 via-pink-500/10 to-violet-500/15 py-4 text-center"
          >
            <p className="font-display text-xs font-bold tracking-[0.3em] text-slate-300 uppercase">
              {myCombo.streak} bonnes réponses d’affilée
            </p>
            <StreakBadge streak={myCombo.streak} bonus={myCombo.bonus} size="lg" />
            <p className="text-sm text-slate-300">
              Bonus de combo <span className="font-bold text-white">+{myCombo.bonus}</span> pts — total{' '}
              <span className="font-display font-bold text-neon-cyan">+{myCombo.points}</span> pts !
            </p>
          </motion.div>
        )}

        <GlassCard className="flex flex-col gap-2">
          {result.results.map((r, i) => (
            <motion.div
              key={r.userId}
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 + i * 0.12 }}
              className="flex items-center gap-3 rounded-lg px-3 py-2 odd:bg-white/[0.03]"
            >
              <span className="text-lg">{r.forfeited ? '🚪' : r.correct === null ? '⏳' : r.correct ? '✅' : '❌'}</span>
              <Avatar seed={r.avatar} size={22} />
              <span className="font-medium">{r.pseudo}</span>
              {r.forfeited ? (
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-red-400">
                  A quitté la fenêtre — question annulée
                </span>
              ) : (
                <span className="min-w-0 flex-1 truncate text-sm text-slate-400">
                  {r.text ? `« ${r.text} »` : '—'}
                </span>
              )}
              {r.responseMs !== null && !r.forfeited && (
                <span className="shrink-0 text-xs text-slate-500">
                  {(r.responseMs / 1000).toFixed(1).replace('.', ',')} s
                </span>
              )}
              {r.correct && r.bonus > 0 && <StreakBadge streak={r.streak} bonus={r.bonus} />}
              <span
                className={`font-display text-sm font-bold ${r.points > 0 ? 'text-neon-cyan' : r.points < 0 ? 'text-rose-400' : 'text-slate-500'}`}
              >
                {r.points > 0 ? '+' : ''}
                {r.points}
              </span>
            </motion.div>
          ))}
        </GlassCard>

        {votes.map((v) => {
          const isAuthor = v.authorUserId === myUserId
          const canVote = !isAuthor && !v.voted
          return (
            <GlassCard key={v.authorUserId} glow="violet" className="flex flex-col gap-3">
              <h3 className="text-center font-display text-sm font-bold tracking-widest uppercase">
                Cette réponse est-elle valable ?
              </h3>
              <p className="flex items-center justify-center gap-1.5 text-center text-sm text-slate-400">
                <Avatar seed={v.avatar} size={18} />
                <strong className="text-slate-200">{v.pseudo}</strong> a répondu : «&nbsp;{v.text}&nbsp;»
              </p>
              {isAuthor ? (
                <p className="text-center text-sm text-slate-400">En attente du vote des autres joueurs sur ta réponse…</p>
              ) : v.voted ? (
                <p className="text-center text-sm text-slate-400">Vote enregistré, en attente des autres joueurs…</p>
              ) : (
                <div className="flex justify-center gap-3">
                  <NeonButton variant="success" disabled={!canVote} onClick={() => onVote(v.authorUserId, true)}>
                    ✓ Accepter
                  </NeonButton>
                  <NeonButton variant="danger" disabled={!canVote} onClick={() => onVote(v.authorUserId, false)}>
                    ✗ Refuser
                  </NeonButton>
                </div>
              )}
              <p className="text-center text-xs text-slate-500">
                {v.yes} pour · {v.no} contre
              </p>
            </GlassCard>
          )
        })}

        {isHost && votes.length === 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.2 }}
            className="flex justify-center"
          >
            <NeonButton size="lg" onClick={onNext}>
              {result.isLast ? '🏆 Voir le podium' : 'Question suivante →'}
            </NeonButton>
          </motion.div>
        )}
      </div>

      <GlassCard className="flex flex-col gap-2 lg:sticky lg:top-4">
        <h3 className="mb-1 text-center font-display text-sm font-bold tracking-widest text-slate-300 uppercase">
          Classement{result.provisionalRanking ? ' (provisoire)' : ''}
        </h3>
        {votes.length > 0 && (
          <p className="mb-1 text-center text-xs text-slate-500">
            Des réponses ambiguës sont en cours de vote ci-dessus.
          </p>
        )}
        {order.map((r) => {
          const finalEntry = result.ranking.find((x) => x.userId === r.userId)!
          const prevScore = finalEntry.score - (pointsByUser.get(r.userId) ?? 0)
          return (
            <motion.div
              key={r.userId}
              layout
              transition={{ type: 'spring', stiffness: 300, damping: 28 }}
              className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 ${
                finalEntry.rank === 1
                  ? 'border-gold/30 bg-gold/5'
                  : 'border-white/5 bg-white/[0.03]'
              }`}
            >
              <span
                className={`font-display w-7 text-lg font-black ${MEDALS[finalEntry.rank - 1] ?? 'text-slate-400'}`}
              >
                {finalEntry.rank}
              </span>
              <Avatar seed={r.avatar} size={20} />
              <span className="flex-1 font-medium">{r.pseudo}</span>
              {livesTotal !== undefined && <Hearts lives={playerLives?.[r.userId] ?? 0} total={livesTotal} />}
              <StreakBadge streak={finalEntry.streak} />
              <WinStreak streak={finalEntry.winStreak} />
              <span className="font-display font-bold text-slate-200">
                <AnimatedNumber from={prevScore} value={finalEntry.score} /> pts
              </span>
            </motion.div>
          )
        })}
      </GlassCard>
    </div>
  )
}
