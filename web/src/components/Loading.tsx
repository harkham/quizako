// État de chargement commun : anneau qui tourne + message, à la place d'un texte nu.
export default function Loading({ label = 'Chargement…', className = 'mt-24' }: { label?: string; className?: string }) {
  return (
    <div className={`flex flex-col items-center gap-3 text-center ${className}`} role="status">
      <span
        aria-hidden
        className="h-8 w-8 animate-spin rounded-full border-2 border-white/10 border-t-neon-cyan"
      />
      <p className="text-slate-400">{label}</p>
    </div>
  )
}
