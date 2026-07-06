type Props = { lives: number; total: number }

export default function Hearts({ lives, total }: Props) {
  const label = `${lives} vie${lives > 1 ? 's' : ''} sur ${total}`
  // Au-delà de 5 vies, un cœur par vie déborderait : rendu compact « ❤️ n/total ».
  if (total > 5) {
    return (
      <span className="inline-flex items-center gap-1 text-sm leading-none" role="img" aria-label={label}>
        <span className={lives > 0 ? '' : 'opacity-25 grayscale'}>❤️</span>
        <span className="text-xs font-medium">
          {lives}/{total}
        </span>
      </span>
    )
  }
  return (
    <span className="inline-flex gap-0.5 text-sm leading-none" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < lives ? '' : 'opacity-25 grayscale'}>
          ❤️
        </span>
      ))}
    </span>
  )
}
