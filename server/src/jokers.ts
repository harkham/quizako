export type JokerId = 'first_letter' | 'extra_time' | 'lone_wolf'

export type JokerDef = {
  id: JokerId
  label: string
  defaultUses: number
  maxUses: number
  penaltyPoints: number
}

export const JOKERS: Record<JokerId, JokerDef> = {
  first_letter: { id: 'first_letter', label: 'Première lettre', defaultUses: 3, maxUses: 10, penaltyPoints: 50 },
  extra_time: { id: 'extra_time', label: '+30 secondes', defaultUses: 2, maxUses: 10, penaltyPoints: 0 },
  lone_wolf: { id: 'lone_wolf', label: 'Cavalier seul', defaultUses: 1, maxUses: 10, penaltyPoints: 0 },
}

export const EXTRA_TIME_MS = 30_000

const LEADING_ARTICLE = /^(le|la|les|un|une|des|l|the|a|an)[\s'’]+/i

export function activateJoker(answer: string): string {
  const significant = answer.trim().replace(LEADING_ARTICLE, '')
  return significant.charAt(0).toUpperCase()
}
