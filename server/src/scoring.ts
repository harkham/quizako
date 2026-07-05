export const BASE_POINTS = 100
export const FIRST_BONUS = 50
export const SECOND_BONUS = 30
export const FORFEIT_PENALTY = -200
export const LONE_WOLF_SOLO_BONUS = 100
export const LONE_WOLF_DUO_BONUS = 50

/** rank = position (1-based) parmi les réponses auto-validées, triées par temps de réponse. */
export function computePoints(rank: number, correctCount: number): number {
  if (rank === 1) return BASE_POINTS + FIRST_BONUS
  if (rank === 2 && correctCount >= 3) return BASE_POINTS + SECOND_BONUS
  return BASE_POINTS
}

/**
 * Bonus « Cavalier seul » (joker lone_wolf) : récompense la connaissance rare selon le nombre
 * TOTAL de bonnes réponses à la question (seul = +100, à deux = +50, trois ou plus = rien).
 * N'a de sens que si le parieur a lui-même bien répondu (vérifié par l'appelant).
 */
export function loneWolfBonus(correctCount: number): number {
  if (correctCount <= 1) return LONE_WOLF_SOLO_BONUS
  if (correctCount === 2) return LONE_WOLF_DUO_BONUS
  return 0
}
