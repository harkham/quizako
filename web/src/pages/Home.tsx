import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, useReducedMotion, type Variants } from 'motion/react'
import { emitAck } from '../socket'
import GlassCard from '../components/GlassCard'
import NeonButton from '../components/NeonButton'
import NeonInput from '../components/NeonInput'
import CodeInput from '../components/CodeInput'
import HeroParticles from '../components/HeroParticles'
import FloatingQuizSymbols from '../components/FloatingQuizSymbols'
import { THEME_META } from '../components/BoardTrack'
import { ALL_BOARD_THEMES, type BoardTheme } from '../screens/types'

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

// Réglage d'un bonus : stepper +/− (0 = désactivé) avec un rappel de ce que fait le bonus.
function BonusRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint: string
  value: number
  onChange: (v: number) => void
}) {
  const stepBtn =
    'flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-base text-slate-200 transition-colors hover:border-white/20 hover:bg-white/10 disabled:cursor-default disabled:opacity-30'
  return (
    <div className="flex items-center gap-3 text-sm text-slate-300">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-slate-200">{label}</p>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={`Moins de bonus ${label}`} onClick={() => onChange(value - 1)} disabled={value <= 0} className={stepBtn}>
          −
        </button>
        <span className="w-6 text-center font-semibold text-slate-100 tabular-nums">{value}</span>
        <button type="button" aria-label={`Plus de bonus ${label}`} onClick={() => onChange(value + 1)} disabled={value >= 10} className={stepBtn}>
          +
        </button>
      </div>
    </div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'normal' | 'survival' | 'board'>('normal')
  const [theme, setTheme] = useState('')
  const [numQuestions, setNumQuestions] = useState(10)
  const [lives, setLives] = useState(3)
  const [boardThemes, setBoardThemes] = useState<BoardTheme[]>(ALL_BOARD_THEMES)
  const [bonusesEnabled, setBonusesEnabled] = useState(true)
  const [firstLetterUses, setFirstLetterUses] = useState(1)
  const [extraTimeUses, setExtraTimeUses] = useState(1)
  const [loneWolfUses, setLoneWolfUses] = useState(1)
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  // Toujours au moins un thème coché : cliquer le dernier thème actif ne fait rien. L'ordre
  // canonique (ALL_BOARD_THEMES) est conservé quel que soit l'ordre des clics.
  const toggleBoardTheme = (t: BoardTheme) =>
    setBoardThemes((prev) =>
      prev.includes(t)
        ? prev.length > 1
          ? prev.filter((x) => x !== t)
          : prev
        : ALL_BOARD_THEMES.filter((x) => prev.includes(x) || x === t)
    )

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      // Mode Plateau : pas de jokers (les bonus de temps du plateau en tiennent lieu) — il faut
      // envoyer explicitement {} sinon le serveur applique sa config de jokers par défaut.
      const jokers =
        mode === 'board'
          ? {}
          : bonusesEnabled
            ? {
                first_letter: firstLetterUses,
                extra_time: extraTimeUses,
                ...(mode === 'normal' ? { lone_wolf: loneWolfUses } : {}),
              }
            : {}
      const res = await emitAck<{ ok: boolean; code: string }>(
        'game:create',
        mode === 'survival'
          ? { theme, mode: 'survival', lives, jokers }
          : mode === 'board'
            ? { theme, mode: 'board', jokers, boardThemes }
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
      <FloatingQuizSymbols />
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
          Quizako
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
              <button
                type="button"
                onClick={() => setMode('board')}
                className={`flex-1 rounded-md py-1.5 transition-colors ${
                  mode === 'board' ? 'bg-neon-violet/20 text-violet-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Plateau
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
            {mode === 'normal' && (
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
            )}
            {mode === 'survival' && (
              <label className="flex items-center gap-3 text-sm text-slate-300">
                <span className="whitespace-nowrap">Vies par joueur :</span>
                <NeonInput
                  type="number"
                  min={1}
                  max={99}
                  className="w-24"
                  value={lives}
                  onChange={(e) => setLives(Number(e.target.value))}
                />
              </label>
            )}
            {mode === 'board' && (
              <>
                <div className="flex flex-col gap-2">
                  <span className="text-sm text-slate-300">Thèmes des cases :</span>
                  <div className="flex flex-wrap gap-2">
                    {ALL_BOARD_THEMES.map((t) => {
                      const meta = THEME_META[t]
                      const on = boardThemes.includes(t)
                      const last = on && boardThemes.length === 1
                      return (
                        <button
                          type="button"
                          key={t}
                          onClick={() => toggleBoardTheme(t)}
                          aria-pressed={on}
                          title={last ? 'Au moins un thème est requis' : undefined}
                          className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                            on
                              ? 'bg-white/10'
                              : 'border-white/10 bg-white/5 text-slate-500 hover:text-slate-300'
                          }`}
                          style={on ? { borderColor: meta.color, color: meta.color, boxShadow: `0 0 10px ${meta.glow}` } : undefined}
                        >
                          {meta.icon} {meta.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  🎲 Chaque joueur avance sur le plateau puis part en course de questions solo contre son propre chrono. Pas de jokers dans ce mode.
                </p>
              </>
            )}
            {mode !== 'board' && (
              <>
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
                  <div className="flex flex-col gap-3">
                    <BonusRow
                      label="💡 Première lettre"
                      hint="Révèle la première lettre de la réponse (−50 pts si tu rates quand même)."
                      value={firstLetterUses}
                      onChange={setFirstLetterUses}
                    />
                    <BonusRow
                      label="⏳ +30 secondes"
                      hint="Prolonge le chrono de 30 s pour toute la table."
                      value={extraTimeUses}
                      onChange={setExtraTimeUses}
                    />
                    {mode === 'normal' && (
                      <BonusRow
                        label="🐺 Cavalier seul"
                        hint="Parie que tu seras seul à trouver : +100 pts seul, +50 pts à deux."
                        value={loneWolfUses}
                        onChange={setLoneWolfUses}
                      />
                    )}
                  </div>
                )}
              </>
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
