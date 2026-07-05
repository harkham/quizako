export const BASE_POINTS = 100
export const FIRST_BONUS = 50
export const SECOND_BONUS = 30
export const FORFEIT_PENALTY = -200

/** rank = position (1-based) parmi les réponses auto-validées, triées par temps de réponse. */
export function computePoints(rank: number, correctCount: number): number {
  if (rank === 1) return BASE_POINTS + FIRST_BONUS
  if (rank === 2 && correctCount >= 3) return BASE_POINTS + SECOND_BONUS
  return BASE_POINTS
}
