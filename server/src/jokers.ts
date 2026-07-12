export type JokerId = 'first_letter' | 'extra_time' | 'lone_wolf'

export type JokerDef = {
  id: JokerId
  label: string
  defaultUses: number
  maxUses: number
  penaltyPoints: number
}

// Définitions déplacées dans config.ts ; ré-exportées ici pour les importeurs historiques.
export { JOKERS, EXTRA_TIME_MS } from './config.js'

const LEADING_ARTICLE = /^(le|la|les|un|une|des|l|the|a|an)[\s'’]+/i

export function activateJoker(answer: string): string {
  const significant = answer.trim().replace(LEADING_ARTICLE, '')
  return significant.charAt(0).toUpperCase()
}
