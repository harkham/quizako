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
})
