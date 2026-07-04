import { useRef } from 'react'

// Doit rester synchronisée avec REACTION_EMOJIS côté serveur (server/src/sockets.ts)
const EMOJIS = ['😂', '🔥', '😱', '👏', '🙈', '🤔']
const THROTTLE_MS = 500

type Props = { onReact: (emoji: string) => void }

export default function ReactionBar({ onReact }: Props) {
  const lastAt = useRef(0)

  const react = (emoji: string) => {
    const now = Date.now()
    if (now - lastAt.current < THROTTLE_MS) return
    lastAt.current = now
    onReact(emoji)
  }

  return (
    <div className="fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-full border border-white/10 bg-night/80 px-3 py-1.5 backdrop-blur-xl">
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => react(emoji)}
          className="cursor-pointer rounded-full px-1.5 py-0.5 text-xl transition-transform hover:scale-125 active:scale-95"
          aria-label={`Réagir ${emoji}`}
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}
