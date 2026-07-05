type Props = { lives: number; total: number }

export default function Hearts({ lives, total }: Props) {
  return (
    <span
      className="inline-flex gap-0.5 text-sm leading-none"
      role="img"
      aria-label={`${lives} vie${lives > 1 ? 's' : ''} sur ${total}`}
    >
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < lives ? '' : 'opacity-25 grayscale'}>
          ❤️
        </span>
      ))}
    </span>
  )
}
