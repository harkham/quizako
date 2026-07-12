// Valeurs déplacées dans config.ts ; ré-exportées ici pour les importeurs historiques.
import {
  BASE_POINTS,
  FIRST_BONUS,
  SECOND_BONUS,
  LONE_WOLF_SOLO_BONUS,
  LONE_WOLF_DUO_BONUS,
  STREAK_BONUS_STEP,
  MAX_STREAK_BONUS,
} from './config.js'

export {
  BASE_POINTS,
  FIRST_BONUS,
  SECOND_BONUS,
  LONE_WOLF_SOLO_BONUS,
  LONE_WOLF_DUO_BONUS,
  STREAK_BONUS_STEP,
  MAX_STREAK_BONUS,
}
export { FORFEIT_PENALTY } from './config.js'

/** rank = position (1-based) parmi les réponses auto-validées, triées par temps de réponse. */
export function computePoints(rank: number, correctCount: number): number {
  if (rank === 1) return BASE_POINTS + FIRST_BONUS
  if (rank === 2 && correctCount >= 3) return BASE_POINTS + SECOND_BONUS
  return BASE_POINTS
}

/**
 * Bonus de série (« combo ») : récompense les bonnes réponses enchaînées. `streak` est le nombre
 * de bonnes réponses consécutives d'un joueur dans la partie, celle en cours incluse. Une seule ne
 * rapporte rien ; chaque réponse supplémentaire enchaînée ajoute 25 pts fixes, plafonné à +100
 * (dès 5 d'affilée). Ajouté (et non multiplié) aux points d'une bonne réponse, donc indépendant du
 * bonus de rapidité — un combo pèse peu face au classement.
 * NB : la même courbe est dupliquée côté client (StreakBadge) pour l'affichage — garder synchro.
 */
export function streakBonus(streak: number): number {
  return Math.min(Math.max(streak - 1, 0), MAX_STREAK_BONUS / STREAK_BONUS_STEP) * STREAK_BONUS_STEP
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
