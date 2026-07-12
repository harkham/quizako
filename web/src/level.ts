// Courbe géométrique (valeurs dans config.ts) : LEVEL_BASE_XP pour passer au niveau 2, puis
// chaque niveau coûte LEVEL_MULTIPLIER fois plus que le précédent (arrondi à l'entier).
import { LEVEL_BASE_XP as BASE_XP, LEVEL_MULTIPLIER as MULTIPLIER } from './config'

export type LevelInfo = {
  level: number
  xpIntoLevel: number
  xpForNextLevel: number
  progress: number
}

export function levelFromXp(totalXp: number): LevelInfo {
  let xp = Math.max(0, totalXp)
  let level = 1
  let cost = BASE_XP
  while (xp >= cost) {
    xp -= cost
    level++
    cost = Math.round(cost * MULTIPLIER)
  }
  return {
    level,
    xpIntoLevel: xp,
    xpForNextLevel: cost,
    progress: xp / cost,
  }
}
