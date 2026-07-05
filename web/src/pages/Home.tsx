import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, useReducedMotion, type Variants } from 'motion/react'
import { emitAck } from '../socket'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CodeInput from '../components/CodeInput'
import HeroParticles from '../components/HeroParticles'

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.13 } },
}

const item: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.97 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] },
  },
}

function TiltCard({ glow, children }: { glow: 'violet' | 'cyan'; children: ReactNode }) {
  const reduced = useReducedMotion()

  const hoverGlow =
    glow === 'violet'
      ? 'hover:shadow-[0_0_24px_2px_rgb(139_92_246/0.4)]'
      : 'hover:shadow-[0_0_24px_2px_rgb(34_211_238/0.35)]'

  return (
    <motion.div
      variants={item}
      whileHover={reduced ? undefined : { scale: 1.02 }}
      transition={{ type: 'spring', stiffness: 200, damping: 20 }}
    >
      <GlassCard glow={glow} className={`flex h-full flex-col transition-shadow duration-300 ${hoverGlow}`}>
        {children}
      </GlassCard>
    </motion.div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'normal' | 'survival'>('normal')
  const [theme, setTheme] = useState('')
  const [numQuestions, setNumQuestions] = useState(10)
  const [initialSec, setInitialSec] = useState(60)
  const [bonusesEnabled, setBonusesEnabled] = useState(true)
  const [firstLetterUses, setFirstLetterUses] = useState(3)
  const [extraTimeUses, setExtraTimeUses] = useState(2)
  const [loneWolfUses, setLoneWolfUses] = useState(1)
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const jokers = bonusesEnabled
        ? {
            first_letter: firstLetterUses,
            ...(mode === 'normal' ? { extra_time: extraTimeUses, lone_wolf: loneWolfUses } : {}),
          }
        : {}
      const res = await emitAck<{ ok: boolean; code: string }>(
        'game:create',
        mode === 'survival'
          ? { theme, mode: 'survival', initialMs: initialSec * 1000, jokers }
          : { theme, numQuestions, jokers }
      )
      navigate(`/game/${res.code}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setCreating(false)
    }
  }

  const join = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      await emitAck('game:join', { code: joinCode })
      navigate(`/game/${joinCode.trim().toUpperCase()}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    }
  }

  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="flex min-h-[calc(100dvh-11rem)] flex-col justify-center"
    >
      <section className="relative mb-12 text-center">
        <HeroParticles />
        <div
          aria-hidden
          className="absolute top-1/2 left-1/2 -z-10 h-48 w-[36rem] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-violet/25 blur-[90px] animate-halo-pulse"
        />
        <motion.h1
          variants={item}
          className="animate-gradient-shift bg-gradient-to-r from-neon-violet via-neon-cyan to-neon-pink bg-[length:200%_auto] bg-clip-text font-display text-6xl font-black tracking-[0.2em] text-transparent select-none sm:text-8xl"
        >
          ComanIA
        </motion.h1>
        <motion.p variants={item} className="mt-5 text-lg text-slate-300 sm:text-xl">
          Défie tes amis en direct — crée une partie ou rejoins-en une.
        </motion.p>
      </section>

      {error && <p className="mb-4 text-center text-sm text-rose-400">{error}</p>}

      <div className="grid gap-6 md:grid-cols-2" style={{ perspective: 1200 }}>
        <TiltCard glow="violet">
          <form onSubmit={create} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Créer une partie
            </h2>
            <div className="flex gap-2 rounded-lg border border-white/10 bg-white/5 p-1 text-sm font-medium">
              <button
                type="button"
                onClick={() => setMode('normal')}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  mode === 'normal' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Normal
              </button>
              <button
                type="button"
                onClick={() => setMode('survival')}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  mode === 'survival' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Survie
              </button>
            </div>
            <p className="text-sm text-slate-400">
              Choisis un thème — ou laisse vide pour un quiz surprise.
            </p>
            <NeonInput
              placeholder="Thème (vide = questions aléatoires)"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            />
            {mode === 'normal' ? (
              <label className="flex items-center gap-3 text-sm text-slate-300">
                <span className="whitespace-nowrap">Questions :</span>
                <NeonInput
                  type="number"
                  min={1}
                  max={20}
                  className="w-24"
                  value={numQuestions}
                  onChange={(e) => setNumQuestions(Number(e.target.value))}
                />
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-slate-300">Chrono initial :</p>
                <div className="flex gap-2">
                  {[30, 60, 120, 180].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setInitialSec(sec)}
                      className={`flex-1 rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                        initialSec === sec
                          ? 'border-neon-cyan/50 bg-neon-cyan/10 text-neon-cyan'
                          : 'border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2 rounded-lg border border-white/10 bg-white/5 p-1 text-sm font-medium">
              <button
                type="button"
                onClick={() => setBonusesEnabled(true)}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  bonusesEnabled ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Bonus activés
              </button>
              <button
                type="button"
                onClick={() => setBonusesEnabled(false)}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  !bonusesEnabled ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Bonus désactivés
              </button>
            </div>
            {bonusesEnabled && (
              <label className="flex items-center gap-3 text-sm text-slate-300">
                Bonus première lettre :
                <NeonInput
                  type="number"
                  min={0}
                  max={10}
                  className="w-24"
                  value={firstLetterUses}
                  onChange={(e) => setFirstLetterUses(Number(e.target.value))}
                />
              </label>
            )}
            {bonusesEnabled && mode === 'normal' && (
              <label className="flex items-center gap-3 text-sm text-slate-300">
                Bonus +30 secondes :
                <NeonInput
                  type="number"
                  min={0}
                  max={10}
                  className="w-24"
                  value={extraTimeUses}
                  onChange={(e) => setExtraTimeUses(Number(e.target.value))}
                />
              </label>
            )}
            {bonusesEnabled && mode === 'normal' && (
              <label className="flex items-center gap-3 text-sm text-slate-300">
                Bonus cavalier seul :
                <NeonInput
                  type="number"
                  min={0}
                  max={10}
                  className="w-24"
                  value={loneWolfUses}
                  onChange={(e) => setLoneWolfUses(Number(e.target.value))}
                />
              </label>
            )}
            <div className="flex-1" />
            <NeonButton type="submit" size="lg" disabled={creating}>
              {creating ? 'Création…' : '🚀 Créer la partie'}
            </NeonButton>
          </form>
        </TiltCard>

        <TiltCard glow="cyan">
          <form onSubmit={join} className="flex flex-1 flex-col gap-4">
            <h2 className="font-display text-lg font-bold tracking-widest text-slate-200 uppercase">
              Rejoindre
            </h2>
            <p className="text-sm text-slate-400">Entre le code affiché chez l’hôte.</p>
            <div className="flex flex-1 items-center justify-center py-2">
              <CodeInput value={joinCode} onChange={setJoinCode} />
            </div>
            <NeonButton type="submit" size="lg" disabled={joinCode.trim().length !== 4}>
              Rejoindre la partie
            </NeonButton>
          </form>
        </TiltCard>
      </div>
    </motion.div>
  )
}
