// Courbe géométrique : 5000 XP pour passer au niveau 2, puis chaque niveau
// coûte 25 % de plus que le précédent (arrondi à l'entier).
const BASE_XP = 5000
const MULTIPLIER = 1.25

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
