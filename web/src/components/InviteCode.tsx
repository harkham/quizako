import { useEffect, useRef, useState } from 'react'

// Code de partie cliquable : un clic copie le code, le bouton « Inviter » partage le lien
// direct vers la partie (partage natif sur mobile, copie du lien sinon).
export default function InviteCode({ code }: { code: string }) {
  const [copied, setCopied] = useState<'code' | 'lien' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const flash = (what: 'code' | 'lien') => {
    setCopied(what)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(null), 2000)
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      flash('code')
    } catch {
      /* clipboard indisponible (http non sécurisé) : le code reste lisible à l'écran */
    }
  }

  const invite = async () => {
    const url = `${location.origin}${import.meta.env.BASE_URL}game/${code}`
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Quizako', text: `Rejoins ma partie Quizako avec le code ${code} !`, url })
        return
      } catch {
        return // partage annulé par l'utilisateur : ne rien copier derrière son dos
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      flash('lien')
    } catch {
      /* voir copyCode */
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        onClick={copyCode}
        title="Copier le code"
        className="animate-neon-pulse cursor-pointer font-display text-6xl font-black tracking-[0.35em] text-neon-cyan transition-transform hover:scale-[1.03] sm:text-7xl"
      >
        {code}
      </button>
      <div className="flex h-8 items-center gap-2">
        {copied ? (
          <span className="text-sm text-emerald-300">✓ {copied === 'code' ? 'Code copié !' : 'Lien copié !'}</span>
        ) : (
          <button
            type="button"
            onClick={invite}
            className="cursor-pointer rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-300 transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white"
          >
            🔗 Inviter des joueurs
          </button>
        )}
      </div>
    </div>
  )
}
