import { useEffect } from 'react'
import { motion, useSpring, useTransform } from 'motion/react'

type Props = { value: number; from?: number; className?: string }

export default function AnimatedNumber({ value, from = 0, className }: Props) {
  const spring = useSpring(from, { stiffness: 60, damping: 18 })

  useEffect(() => {
    spring.set(value)
  }, [value, spring])

  const display = useTransform(spring, (v) => Math.round(v).toLocaleString('fr-FR'))
  return <motion.span className={className}>{display}</motion.span>
}
