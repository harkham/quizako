// 1000 points cumulés = 1 niveau. Seuil fixe pour l'instant ; pourra devenir
// non linéaire plus tard en changeant uniquement cette fonction.
const XP_PER_LEVEL = 1000

export type LevelInfo = {
  level: number
  xpIntoLevel: number
  xpForNextLevel: number
  progress: number
}

export function levelFromXp(totalXp: number): LevelInfo {
  const xp = Math.max(0, totalXp)
  const xpIntoLevel = xp % XP_PER_LEVEL
  return {
    level: Math.floor(xp / XP_PER_LEVEL) + 1,
    xpIntoLevel,
    xpForNextLevel: XP_PER_LEVEL,
    progress: xpIntoLevel / XP_PER_LEVEL,
  }
}
