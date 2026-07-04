const COLORS = ['bg-neon-violet', 'bg-neon-cyan', 'bg-neon-pink']

// Positions/durées pseudo-aléatoires mais déterministes, générées une seule fois.
const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  top: `${(i * 53 + 17) % 100}%`,
  size: 2 + ((i * 7) % 4),
  duration: 9 + ((i * 11) % 9),
  delay: -((i * 5) % 12),
  color: COLORS[i % COLORS.length],
}))

export default function HeroParticles() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          className={`absolute rounded-full ${p.color} animate-float-particle opacity-0`}
          style={{
            left: p.left,
            top: p.top,
            width: p.size,
            height: p.size,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            boxShadow: '0 0 8px 1px rgb(255 255 255 / 0.35)',
          }}
        />
      ))}
    </div>
  )
}
