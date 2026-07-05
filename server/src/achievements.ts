export type AchievementCondition =
  | { type: 'first_correct' }
  | { type: 'streak'; count: number }
  | { type: 'total_correct'; count: number }

export type AchievementDef = {
  key: string
  label: string
  emoji: string
  tier: 'bronze' | 'silver' | 'gold'
  condition: AchievementCondition
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: 'first_correct', label: 'Premier sang', emoji: '🥉', tier: 'bronze', condition: { type: 'first_correct' } },
  { key: 'streak_3', label: 'Sur sa lancée', emoji: '🥈', tier: 'silver', condition: { type: 'streak', count: 3 } },
  {
    key: 'total_correct_10',
    label: 'Vétéran',
    emoji: '🥇',
    tier: 'gold',
    condition: { type: 'total_correct', count: 10 },
  },
]

export type AchievementProgress = { totalCorrect: number; currentStreak: number }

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
    }
  })
}
