import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../api'
import GlassCard from '../components/GlassCard'
import Loading from '../components/Loading'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'

type Overview = { totalQuestions: number; revisionCount: number; themes: { theme: string; count: number }[] }
type PracticeQuestion = { id: number; text: string; theme: string; domain: string }
type CheckResult = { correct: boolean; answer: string }
type Mode = 'training' | 'revision'

export default function Practice() {
  const [overview, setOverview] = useState<Overview | null>(null)
  const [mode, setMode] = useState<Mode>('training')
  const [theme, setTheme] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const [questions, setQuestions] = useState<PracticeQuestion[] | null>(null)
  const [index, setIndex] = useState(0)
  const [input, setInput] = useState('')
  const [feedback, setFeedback] = useState<CheckResult | null>(null)
  const [score, setScore] = useState(0)
  const [finished, setFinished] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const loadOverview = () => {
    api<Overview>('/api/practice/overview')
      .then(setOverview)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }

  useEffect(loadOverview, [])

  const start = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const params = new URLSearchParams({ mode })
      if (mode === 'training' && theme) params.set('theme', theme)
      const res = await api<{ questions: PracticeQuestion[] }>(`/api/practice/questions?${params}`)
      if (res.questions.length === 0) {
        setError('Aucune question disponible pour cette sélection.')
        return
      }
      setQuestions(res.questions)
      setIndex(0)
      setInput('')
      setFeedback(null)
      setScore(0)
      setFinished(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setLoading(false)
    }
  }

  const check = async (text: string) => {
    if (!questions || feedback) return
    try {
      const res = await api<CheckResult>('/api/practice/check', {
        method: 'POST',
        body: JSON.stringify({ questionId: questions[index].id, text, mode }),
      })
      setFeedback(res)
      if (res.correct) setScore((s) => s + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void check(input)
  }

  const next = () => {
    if (!questions) return
    if (index + 1 >= questions.length) {
      setFinished(true)
      return
    }
    setIndex(index + 1)
    setInput('')
    setFeedback(null)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const backToSetup = () => {
    setQuestions(null)
    setFinished(false)
    setError('')
    loadOverview()
  }

  if (!overview) {
    return error ? <p className="mt-24 text-center text-rose-400">{error}</p> : <Loading />
  }

  // Écran de fin
  if (questions && finished) {
    return (
      <div className="mx-auto max-w-xl">
        <GlassCard glow="violet" className="flex flex-col items-center gap-4 text-center">
          <h1 className="font-display text-2xl font-bold tracking-widest text-slate-200 uppercase">Terminé !</h1>
          <p className="text-5xl font-black text-neon-cyan">
            {score} / {questions.length}
          </p>
          <p className="text-slate-300">
            {score === questions.length
              ? 'Sans faute, impressionnant. 🏆'
              : score >= questions.length / 2
                ? 'Pas mal du tout — encore un petit effort !'
                : 'Ça se travaille… rejoue pour progresser !'}
          </p>
          <div className="mt-2 flex gap-3">
            <NeonButton onClick={backToSetup}>Rejouer</NeonButton>
          </div>
        </GlassCard>
      </div>
    )
  }

  // Écran de question
  if (questions) {
    const q = questions[index]
    return (
      <div className="mx-auto max-w-xl">
        <GlassCard glow="cyan" className="flex flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>
              Question {index + 1} / {questions.length}
            </span>
            <span>
              {q.theme}
              {q.domain ? ` · ${q.domain}` : ''}
            </span>
          </div>
          <p className="text-lg font-medium text-slate-100">{q.text}</p>
          {feedback ? (
            <div
              className={`rounded-xl border px-4 py-3 ${
                feedback.correct
                  ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-400/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              {feedback.correct ? '✅ Bonne réponse !' : '❌ Raté.'}{' '}
              <span className="text-slate-200">
                La réponse était : <strong>{feedback.answer}</strong>
              </span>
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-3">
              <NeonInput
                ref={inputRef}
                autoFocus
                placeholder="Ta réponse…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <div className="flex gap-3">
                <NeonButton type="submit" className="flex-1" disabled={!input.trim()}>
                  Valider
                </NeonButton>
                <NeonButton type="button" variant="ghost" onClick={() => void check('')}>
                  Je ne sais pas
                </NeonButton>
              </div>
            </form>
          )}
          {feedback && (
            <NeonButton onClick={next} autoFocus>
              {index + 1 >= questions.length ? 'Voir le résultat' : 'Question suivante'}
            </NeonButton>
          )}
          {error && <p className="text-sm text-rose-400">{error}</p>}
        </GlassCard>
      </div>
    )
  }

  // Écran de configuration
  const revisionEmpty = mode === 'revision' && overview.revisionCount === 0
  return (
    <div className="mx-auto max-w-xl">
      <GlassCard glow="violet" className="flex flex-col gap-4">
        <h1 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
          Entraînement
        </h1>
        <p className="text-sm text-slate-400">
          Rejoue les questions des parties passées, sans pression et sans chrono. Ça ne compte ni pour le
          classement ni pour les hauts faits.
        </p>
        <div className="flex gap-2 rounded-lg border border-white/10 bg-white/5 p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => setMode('training')}
            className={`flex-1 rounded-md py-1.5 transition-colors ${
              mode === 'training' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Entraînement ({overview.totalQuestions})
          </button>
          <button
            type="button"
            onClick={() => setMode('revision')}
            className={`flex-1 rounded-md py-1.5 transition-colors ${
              mode === 'revision' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Réviser mes erreurs ({overview.revisionCount})
          </button>
        </div>
        <form onSubmit={start} className="flex flex-col gap-4">
          {mode === 'training' && (
            <label className="flex flex-col gap-1.5 text-sm text-slate-300">
              Thème :
              <span className="relative">
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  className="w-full cursor-pointer appearance-none rounded-xl border border-white/10 bg-night-soft/80 px-4 py-3 pr-10 text-slate-100 transition-all duration-200 focus:border-neon-cyan/60 focus:shadow-glow-cyan focus:outline-none"
                >
                  <option value="">Tous les thèmes</option>
                  {overview.themes.map((t) => (
                    <option key={t.theme} value={t.theme}>
                      {t.theme} ({t.count})
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden
                  viewBox="0 0 12 12"
                  className="pointer-events-none absolute top-1/2 right-4 h-3 w-3 -translate-y-1/2 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 4.5 6 7.5 9 4.5" />
                </svg>
              </span>
            </label>
          )}
          {revisionEmpty && (
            <p className="text-sm text-slate-400">
              Rien à réviser pour l’instant — toutes tes réponses étaient bonnes, ou tu n’as pas encore joué.
            </p>
          )}
          {overview.totalQuestions === 0 && (
            <p className="text-sm text-slate-400">
              La banque de questions est vide : joue d’abord quelques parties pour la remplir.
            </p>
          )}
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <NeonButton type="submit" size="lg" disabled={loading || revisionEmpty || overview.totalQuestions === 0}>
            {loading ? 'Préparation…' : '🎯 Commencer'}
          </NeonButton>
        </form>
      </GlassCard>
    </div>
  )
}
