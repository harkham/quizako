import { useEffect } from 'react'
import { motion, useMotionValue, useReducedMotion, useSpring, useTime, useTransform, type MotionValue } from 'motion/react'

type Kind = 'q' | 'bang' | 'bulb' | 'bolt' | 'spark'
type Depth = 'far' | 'mid' | 'near'

type Item = {
  kind: Kind
  left: string
  top: string
  size: number
  color: string
  depth: Depth
  duration: number
  delay: number
  rotFrom: number
  rotTo: number
}

// Placement à la main : les gros symboles restent dans les gouttières
// latérales pour ne pas gêner la lecture de la colonne centrale.
const ITEMS: Item[] = [
  { kind: 'q', left: '7%', top: '16%', size: 84, color: 'text-neon-violet', depth: 'near', duration: 16, delay: -3, rotFrom: -12, rotTo: 6 },
  { kind: 'bulb', left: '88%', top: '18%', size: 62, color: 'text-neon-cyan', depth: 'near', duration: 13, delay: -8, rotFrom: -6, rotTo: 10 },
  { kind: 'bang', left: '91%', top: '64%', size: 70, color: 'text-neon-pink', depth: 'near', duration: 15, delay: -5, rotFrom: 8, rotTo: -8 },
  { kind: 'bolt', left: '6%', top: '68%', size: 56, color: 'text-neon-cyan', depth: 'near', duration: 12, delay: -10, rotFrom: 10, rotTo: -6 },

  { kind: 'q', left: '78%', top: '7%', size: 48, color: 'text-neon-pink', depth: 'mid', duration: 14, delay: -2, rotFrom: 6, rotTo: -10 },
  { kind: 'bang', left: '3%', top: '40%', size: 40, color: 'text-neon-violet', depth: 'mid', duration: 17, delay: -7, rotFrom: -10, rotTo: 8 },
  { kind: 'q', left: '15%', top: '84%', size: 44, color: 'text-neon-cyan', depth: 'mid', duration: 13, delay: -11, rotFrom: -6, rotTo: 12 },
  { kind: 'bulb', left: '70%', top: '87%', size: 42, color: 'text-neon-violet', depth: 'mid', duration: 16, delay: -4, rotFrom: 8, rotTo: -6 },
  { kind: 'bolt', left: '94%', top: '42%', size: 36, color: 'text-neon-pink', depth: 'mid', duration: 11, delay: -9, rotFrom: -8, rotTo: 8 },
  { kind: 'spark', left: '30%', top: '9%', size: 20, color: 'text-neon-cyan', depth: 'mid', duration: 12, delay: -6, rotFrom: 0, rotTo: 45 },

  { kind: 'q', left: '42%', top: '5%', size: 30, color: 'text-neon-violet', depth: 'far', duration: 15, delay: -1, rotFrom: -8, rotTo: 8 },
  { kind: 'bang', left: '62%', top: '13%', size: 26, color: 'text-neon-cyan', depth: 'far', duration: 13, delay: -12, rotFrom: 6, rotTo: -10 },
  { kind: 'q', left: '85%', top: '80%', size: 28, color: 'text-neon-violet', depth: 'far', duration: 17, delay: -5, rotFrom: -10, rotTo: 6 },
  { kind: 'q', left: '50%', top: '91%', size: 26, color: 'text-neon-cyan', depth: 'far', duration: 14, delay: -8, rotFrom: 8, rotTo: -8 },
  { kind: 'spark', left: '12%', top: '7%', size: 16, color: 'text-neon-pink', depth: 'far', duration: 11, delay: -3, rotFrom: 0, rotTo: -45 },
  { kind: 'spark', left: '68%', top: '34%', size: 14, color: 'text-neon-pink', depth: 'far', duration: 13, delay: -10, rotFrom: 45, rotTo: 0 },
]

const DEPTH_CLASS: Record<Depth, string> = {
  far: 'opacity-[0.14] blur-[2px]',
  mid: 'opacity-[0.22] blur-[0.5px]',
  near: 'opacity-[0.32]',
}

// Facteur de parallaxe : les plans proches bougent plus, à l'opposé du curseur.
const DEPTH_PARALLAX: Record<Depth, number> = { far: -8, mid: -18, near: -32 }

// Poids du curseur dans la dérive : léger, pour rester subtil.
const MOUSE_WEIGHT = 0.5

const DEPTH_GLOW: Record<Depth, number> = { far: 4, mid: 7, near: 11 }

function Glyph({ item }: { item: Item }) {
  const glow = DEPTH_GLOW[item.depth]

  if (item.kind === 'q' || item.kind === 'bang') {
    return (
      <span
        className="font-display font-black select-none"
        style={{
          fontSize: item.size,
          lineHeight: 1,
          WebkitTextFillColor: 'transparent',
          WebkitTextStrokeWidth: item.size > 50 ? 2.5 : 1.5,
          WebkitTextStrokeColor: 'currentcolor',
          filter: `drop-shadow(0 0 ${glow}px currentcolor)`,
        }}
      >
        {item.kind === 'q' ? '?' : '!'}
      </span>
    )
  }

  const paths: Record<'bulb' | 'bolt' | 'spark', string> = {
    bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.7 1 1.5 1 2.5h6c0-1 .2-1.8 1-2.5A6 6 0 0 0 12 3z',
    bolt: 'M13 2 5 13h6l-2 9 8-13h-6z',
    spark: 'M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z',
  }

  return (
    <svg
      width={item.size}
      height={item.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={item.kind === 'spark' ? 1.8 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ filter: `drop-shadow(0 0 ${glow}px currentcolor)` }}
    >
      <path d={paths[item.kind]} />
    </svg>
  )
}

function Layer({ depth, x, y }: { depth: Depth; x: MotionValue<number>; y: MotionValue<number> }) {
  return (
    <motion.div style={{ x, y }} className={`absolute inset-0 ${DEPTH_CLASS[depth]}`}>
      {ITEMS.filter((it) => it.depth === depth).map((it, i) => (
        <span
          key={i}
          className={`absolute ${it.color} animate-float-symbol ${it.depth === 'near' ? 'hidden sm:block' : ''}`}
          style={{
            left: it.left,
            top: it.top,
            animationDuration: `${it.duration}s`,
            animationDelay: `${it.delay}s`,
            '--sym-rot-from': `${it.rotFrom}deg`,
            '--sym-rot-to': `${it.rotTo}deg`,
          } as React.CSSProperties}
        >
          <Glyph item={it} />
        </span>
      ))}
    </motion.div>
  )
}

export default function FloatingQuizSymbols() {
  const reduced = useReducedMotion()
  const time = useTime()

  // Position du curseur normalisée [-1, 1] par rapport au centre du viewport,
  // lissée par un ressort pour un suivi doux plutôt qu'un collage instantané.
  const pointerX = useMotionValue(0)
  const pointerY = useMotionValue(0)
  const mx = useSpring(pointerX, { stiffness: 60, damping: 20 })
  const my = useSpring(pointerY, { stiffness: 60, damping: 20 })

  useEffect(() => {
    if (reduced) return
    const onMove = (e: PointerEvent) => {
      pointerX.set((e.clientX / window.innerWidth) * 2 - 1)
      pointerY.set((e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [reduced, pointerX, pointerY])

  // Dérive autonome et lente : deux sinusoïdes de périodes différentes en X/Y
  // tracent une courbe de Lissajous, pour un flottement organique en apesanteur.
  const sx = useTransform(time, (t) => (reduced ? 0 : Math.sin(t / 6500) * 0.8))
  const sy = useTransform(time, (t) => (reduced ? 0 : Math.cos(t / 8500) * 0.8))

  // Chaque plan combine la dérive autonome et un léger décalage lié au curseur.
  const farX = useTransform([sx, mx], ([s, m]: number[]) => s * DEPTH_PARALLAX.far + m * DEPTH_PARALLAX.far * MOUSE_WEIGHT)
  const farY = useTransform([sy, my], ([s, m]: number[]) => s * DEPTH_PARALLAX.far + m * DEPTH_PARALLAX.far * MOUSE_WEIGHT)
  const midX = useTransform([sx, mx], ([s, m]: number[]) => s * DEPTH_PARALLAX.mid + m * DEPTH_PARALLAX.mid * MOUSE_WEIGHT)
  const midY = useTransform([sy, my], ([s, m]: number[]) => s * DEPTH_PARALLAX.mid + m * DEPTH_PARALLAX.mid * MOUSE_WEIGHT)
  const nearX = useTransform([sx, mx], ([s, m]: number[]) => s * DEPTH_PARALLAX.near + m * DEPTH_PARALLAX.near * MOUSE_WEIGHT)
  const nearY = useTransform([sy, my], ([s, m]: number[]) => s * DEPTH_PARALLAX.near + m * DEPTH_PARALLAX.near * MOUSE_WEIGHT)

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <Layer depth="far" x={farX} y={farY} />
      <Layer depth="mid" x={midX} y={midY} />
      <Layer depth="near" x={nearX} y={nearY} />
    </div>
  )
}
