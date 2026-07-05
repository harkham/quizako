import { describe, it, expect } from 'vitest'
import { checkNewlyUnlocked } from '../src/achievements.js'

describe('checkNewlyUnlocked', () => {
  it('débloque "first_correct" dès la première bonne réponse', () => {
    const unlocked = checkNewlyUnlocked({ totalCorrect: 1, currentStreak: 1 }, new Set())
    expect(unlocked.map((a) => a.key)).toContain('first_correct')
  })

  it('ne débloque rien avant les seuils', () => {
    const unlocked = checkNewlyUnlocked({ totalCorrect: 0, currentStreak: 0 }, new Set())
    expect(unlocked).toEqual([])
  })

  it('débloque "streak_3" à partir de 3 bonnes réponses d’affilée', () => {
    const unlocked = checkNewlyUnlocked({ totalCorrect: 3, currentStreak: 3 }, new Set(['first_correct']))
    expect(unlocked.map((a) => a.key)).toEqual(['streak_3'])
  })

  it('débloque "total_correct_10" à partir de 10 bonnes réponses cumulées', () => {
    const unlocked = checkNewlyUnlocked(
      { totalCorrect: 10, currentStreak: 1 },
      new Set(['first_correct', 'streak_3'])
    )
    expect(unlocked.map((a) => a.key)).toEqual(['total_correct_10'])
  })

  it('ne re-déclenche pas un haut fait déjà débloqué', () => {
    const unlocked = checkNewlyUnlocked(
      { totalCorrect: 12, currentStreak: 4 },
      new Set(['first_correct', 'streak_3', 'total_correct_10'])
    )
    expect(unlocked).toEqual([])
  })

  it('débloque "fast_correct" pour une bonne réponse en moins de 3 secondes', () => {
    const unlocked = checkNewlyUnlocked(
      { totalCorrect: 1, currentStreak: 1, lastCorrectResponseMs: 2500 },
      new Set(['first_correct'])
    )
    expect(unlocked.map((a) => a.key)).toEqual(['fast_correct'])
  })

  it('ne débloque pas "fast_correct" si la réponse a mis 3 secondes ou plus', () => {
    const unlocked = checkNewlyUnlocked(
      { totalCorrect: 1, currentStreak: 1, lastCorrectResponseMs: 3000 },
      new Set(['first_correct'])
    )
    expect(unlocked.map((a) => a.key)).not.toContain('fast_correct')
  })

  it('débloque "first_win" quand le joueur a gagné la partie', () => {
    const unlocked = checkNewlyUnlocked({ totalCorrect: 1, currentStreak: 1, won: true }, new Set())
    expect(unlocked.map((a) => a.key)).toContain('first_win')
  })

  it('ne débloque pas "first_win" sans victoire', () => {
    const unlocked = checkNewlyUnlocked({ totalCorrect: 1, currentStreak: 1, won: false }, new Set())
    expect(unlocked.map((a) => a.key)).not.toContain('first_win')
  })

  it('débloque "win_streak_3" à partir de 3 victoires d’affilée', () => {
    const unlocked = checkNewlyUnlocked(
      { totalCorrect: 1, currentStreak: 1, won: true, winStreak: 3 },
      new Set(['first_correct', 'first_win'])
    )
    expect(unlocked.map((a) => a.key)).toEqual(['win_streak_3'])
  })

  it('débloque "win_streak_5" à partir de 5 victoires d’affilée', () => {
    const unlocked = checkNewlyUnlocked(
      { totalCorrect: 1, currentStreak: 1, won: true, winStreak: 5 },
      new Set(['first_correct', 'first_win', 'win_streak_3'])
    )
    expect(unlocked.map((a) => a.key)).toEqual(['win_streak_5'])
  })

  it('ne débloque pas "win_streak_3" avant 3 victoires d’affilée', () => {
    const unlocked = checkNewlyUnlocked({ totalCorrect: 1, currentStreak: 1, won: true, winStreak: 2 }, new Set())
    expect(unlocked.map((a) => a.key)).not.toContain('win_streak_3')
  })
})
