import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import Podium from '../components/Podium'
import Avatar from '../components/Avatar'
import WinnerIntro from '../components/WinnerIntro'
import { ding } from '../sound'
import type { Award, QuestionReview, Ranking } from './types'
import {
  FINISHED_FIRST_REVEAL_MS as FIRST_REVEAL_MS,
  FINISHED_REVEAL_INTERVAL_MS as REVEAL_INTERVAL_MS,
} from '../config'

type Props = {
  podium: Ranking
  awards: Award[] | null
  awardsFailed: boolean
  review: QuestionReview[] | null
  onHome: () => void
}

// Le serveur envoie les awards déjà triés dans l'ordre de cérémonie
// (du dernier du classement au premier) : on les révèle un par un.
export default function FinishedScreen({ podium, awards, awardsFailed, review, onHome }: Props) {
  const [revealed, setRevealed] = useState(0)
  const [showReview, setShowReview] = useState(false)
  const [showIntro, setShowIntro] = useState(() => podium.length > 1 && podium.some((p) => p.rank === 1))

  useEffect(() => {
    if (!awards || revealed >= awards.length) return
    const t = setTimeout(
      () => {
        ding()
        setRevealed((n) => n + 1)
      },
      revealed === 0 ? FIRST_REVEAL_MS : REVEAL_INTERVAL_MS
    )
    return () => clearTimeout(t)
  }, [awards, revealed])

  const waiting = (
    <motion.p
      animate={{ opacity: [0.4, 1, 0.4] }}
      transition={{ duration: 1.8, repeat: Infinity }}
      className="text-center text-sm text-slate-300"
    >
      🏆 Le jury délibère…
    </motion.p>
  )

  if (showIntro) {
    return <WinnerIntro winners={podium.filter((p) => p.rank === 1)} onDone={() => setShowIntro(false)} />
  }

  return (
    <GlassCard glow="violet" className="flex flex-col items-center gap-8 py-10">
      <h2 className="animate-neon-pulse font-display text-3xl font-black tracking-widest uppercase">
        Podium
      </h2>
      <Podium ranking={podium} />

      {awardsFailed ? (
        <p className="text-sm text-slate-400">Le jury s’est endormi 😴</p>
      ) : awards === null ? (
        waiting
      ) : (
        <div className="flex w-full max-w-md flex-col gap-3">
          {awards.slice(0, revealed).map((a) => (
            <motion.div
              key={a.userId}
              initial={{ opacity: 0, y: 24, scale: 0.8 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-center"
            >
              <p className="font-display text-lg font-black text-neon-cyan">{a.title}</p>
              <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-200">
                <Avatar seed={a.avatar} size={18} />
                {a.pseudo}
              </p>
              <p className="mt-1 text-sm text-slate-400">{a.reason}</p>
            </motion.div>
          ))}
          {revealed < awards.length && waiting}
        </div>
      )}

      {review && review.length > 0 && (
        <div className="flex w-full max-w-2xl flex-col gap-3">
          <NeonButton variant="ghost" onClick={() => setShowReview((s) => !s)}>
            {showReview ? 'Masquer les réponses' : '📋 Revoir les réponses'}
          </NeonButton>
          {showReview && (
            <GlassCard className="flex flex-col gap-1">
              {review.map((q) => (
                <details key={q.index} className="rounded-lg odd:bg-white/[0.03]">
                  <summary className="cursor-pointer rounded-lg px-3 py-2 font-medium text-slate-200 select-none">
                    Question {q.index + 1} · {q.text}
                  </summary>
                  <div className="px-3 pb-3">
                    <p className="mb-2 text-sm text-slate-400">
                      Réponse : <span className="font-semibold text-neon-cyan">{q.answer}</span>
                    </p>
                    <div className="flex flex-col gap-1">
                      {q.answers.map((a) => (
                        <div
                          key={a.userId}
                          className="flex items-center gap-3 rounded-lg px-3 py-1.5 odd:bg-white/[0.03]"
                        >
                          <span>{a.correct ? '✅' : '❌'}</span>
                          <Avatar seed={a.avatar} size={20} />
                          <span className="font-medium">{a.pseudo}</span>
                          <span className="min-w-0 flex-1 truncate text-sm text-slate-400">
                            {a.text ? `« ${a.text} »` : '—'}
                          </span>
                          <span
                            className={`font-display text-sm font-bold ${a.points > 0 ? 'text-neon-cyan' : a.points < 0 ? 'text-rose-400' : 'text-slate-500'}`}
                          >
                            {a.points > 0 ? '+' : ''}
                            {a.points}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              ))}
            </GlassCard>
          )}
        </div>
      )}

      <NeonButton size="lg" onClick={onHome}>
        Retour à l’accueil
      </NeonButton>
    </GlassCard>
  )
}
