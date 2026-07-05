export type AchievementCondition =
  | { type: 'first_correct' }
  | { type: 'streak'; count: number }
  | { type: 'total_correct'; count: number }
  | { type: 'fast_correct'; maxMs: number }
  | { type: 'win' }
  | { type: 'win_streak'; count: number }

export type AchievementDef = {
  key: string
  label: string
  emoji: string
  tier: 'bronze' | 'silver' | 'gold'
  description: string
  condition: AchievementCondition
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    key: 'first_correct',
    label: 'Première bonne réponse',
    emoji: '🎯',
    tier: 'bronze',
    description: 'Donner une bonne réponse.',
    condition: { type: 'first_correct' },
  },
  {
    key: 'fast_correct',
    label: 'Réponse en moins de 3 secondes',
    emoji: '⚡',
    tier: 'bronze',
    description: 'Donner une bonne réponse en moins de 3 secondes.',
    condition: { type: 'fast_correct', maxMs: 3000 },
  },
  {
    key: 'streak_3',
    label: '3 bonnes réponses d’affilée',
    emoji: '🔥',
    tier: 'silver',
    description: '3 bonnes réponses d’affilée dans la même partie.',
    condition: { type: 'streak', count: 3 },
  },
  {
    key: 'total_correct_10',
    label: '10 bonnes réponses cumulées',
    emoji: '🧠',
    tier: 'gold',
    description: '10 bonnes réponses cumulées, toutes parties confondues.',
    condition: { type: 'total_correct', count: 10 },
  },
  {
    key: 'first_win',
    label: 'Première victoire',
    emoji: '🏆',
    tier: 'gold',
    description: 'Terminer une partie à la 1ère place.',
    condition: { type: 'win' },
  },
  {
    key: 'win_streak_3',
    label: '3 victoires d’affilée',
    emoji: '🔥',
    tier: 'silver',
    description: 'Gagner 3 parties d’affilée.',
    condition: { type: 'win_streak', count: 3 },
  },
  {
    key: 'win_streak_5',
    label: '5 victoires d’affilée',
    emoji: '👑',
    tier: 'gold',
    description: 'Gagner 5 parties d’affilée.',
    condition: { type: 'win_streak', count: 5 },
  },
]

export type AchievementProgress = {
  totalCorrect: number
  currentStreak: number
  lastCorrectResponseMs?: number
  won?: boolean
  winStreak?: number
}

export function checkNewlyUnlocked(
  progress: AchievementProgress,
  alreadyUnlocked: ReadonlySet<string>
): AchievementDef[] {
  return ACHIEVEMENTS.filter((a) => {
    if (alreadyUnlocked.has(a.key)) return false
    switch (a.condition.type) {
      case 'first_correct':
        return progress.totalCorrect >= 1
      case 'streak':
        return progress.currentStreak >= a.condition.count
      case 'total_correct':
        return progress.totalCorrect >= a.condition.count
      case 'fast_correct':
        return progress.lastCorrectResponseMs !== undefined && progress.lastCorrectResponseMs < a.condition.maxMs
      case 'win':
        return progress.won === true
      case 'win_streak':
        return progress.winStreak !== undefined && progress.winStreak >= a.condition.count
    }
  })
}
