import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { diceTumble } from '../sound'

type Props = {
  /** Résultat serveur (1-6). Absent tant qu'aucun lancer n'a eu lieu. */
  result?: number
  /** Valeur qui change à chaque nouveau lancer (ex. un compteur) : déclenche le tumble jusqu'à `result`. */
  rollToken: number
  onRollComplete?: () => void
  size?: 'md' | 'lg'
}

// Rotation (deg) à appliquer au cube pour amener la face `value` face à l'écran. Faces fixes en
// espace cube (voir CUBE_FACES ci-dessous) ; on tourne le parent de l'inverse de la rotation de
// la face pour l'amener de face.
const FACE_TARGET: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  6: { x: 0, y: 180 },
  3: { x: 0, y: -90 },
  4: { x: 0, y: 90 },
  2: { x: -90, y: 0 },
  5: { x: 90, y: 0 },
}

// Motifs de pips classiques (grille 3x3, row-major).
const PIP_PATTERNS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
}

function Face({ value, transform, size }: { value: number; transform: string; size: number }) {
  return (
    <div
      className="absolute inset-0 grid grid-cols-3 grid-rows-3 gap-1 rounded-xl border border-white/20 bg-gradient-to-br from-night-soft to-neon-violet/30 p-2.5 shadow-[inset_0_0_18px_rgba(139,92,246,0.35)]"
      style={{ transform, backfaceVisibility: 'hidden' }}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex items-center justify-center">
          {PIP_PATTERNS[value].includes(i) && (
            <span
              className="block rounded-full bg-neon-cyan"
              style={{
                width: size * 0.14,
                height: size * 0.14,
                boxShadow: '0 0 6px rgba(34,211,238,0.9), 0 0 2px white',
              }}
            />
          )}
        </div>
      ))}
    </div>
  )
}

function normalizeDelta(from: number, to: number): number {
  const fromMod = ((from % 360) + 360) % 360
  const toMod = ((to % 360) + 360) % 360
  return ((toMod - fromMod) + 360) % 360
}

export default function Dice3D({ result, rollToken, onRollComplete, size = 'lg' }: Props) {
  const dim = size === 'lg' ? 96 : 60
  const [rotation, setRotation] = useState({ x: -20, y: 25 })
  const reduced = useReducedMotion()
  const rolling = useRef(false)
  const tumbleTimer = useRef<ReturnType<typeof setInterval>>()
  const firstRun = useRef(true)

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    if (result === undefined) return
    rolling.current = true
    const target = FACE_TARGET[result] ?? FACE_TARGET[1]
    const spins = reduced ? 0 : 2 + Math.floor(Math.random() * 2)
    setRotation((r) => ({
      x: r.x + normalizeDelta(r.x, target.x) + spins * 360,
      y: r.y + normalizeDelta(r.y, target.y) + spins * 360,
    }))
    if (!reduced) {
      let n = 0
      clearInterval(tumbleTimer.current)
      tumbleTimer.current = setInterval(() => {
        diceTumble()
        n += 1
        if (n >= 8) clearInterval(tumbleTimer.current)
      }, 130)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollToken])

  useEffect(() => () => clearInterval(tumbleTimer.current), [])

  const faces = [
    { value: 1, transform: `translateZ(${dim / 2}px)` },
    { value: 6, transform: `rotateY(180deg) translateZ(${dim / 2}px)` },
    { value: 3, transform: `rotateY(90deg) translateZ(${dim / 2}px)` },
    { value: 4, transform: `rotateY(-90deg) translateZ(${dim / 2}px)` },
    { value: 2, transform: `rotateX(90deg) translateZ(${dim / 2}px)` },
    { value: 5, transform: `rotateX(-90deg) translateZ(${dim / 2}px)` },
  ]

  return (
    <div style={{ width: dim, height: dim, perspective: dim * 6 }} className="shrink-0">
      <motion.div
        className="relative"
        style={{ width: dim, height: dim, transformStyle: 'preserve-3d' }}
        animate={{ rotateX: rotation.x, rotateY: rotation.y }}
        transition={
          reduced
            ? { duration: 0.01 }
            : { duration: 1.2, ease: [0.13, 0.72, 0.29, 1] }
        }
        onAnimationComplete={() => {
          if (rolling.current) {
            rolling.current = false
            onRollComplete?.()
          }
        }}
      >
        {faces.map((f) => (
          <Face key={f.value} value={f.value} transform={f.transform} size={dim} />
        ))}
      </motion.div>
    </div>
  )
}
