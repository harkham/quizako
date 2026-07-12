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

describe('checkNewlyUnlocked — nouveaux hauts faits', () => {
  const base = { totalCorrect: 1, currentStreak: 1 }
  const keys = (p: Parameters<typeof checkNewlyUnlocked>[0]) => checkNewlyUnlocked(p, new Set()).map((a) => a.key)

  it('gradue les réponses rapides : 1,5 s puis 1 s', () => {
    expect(keys({ ...base, lastCorrectResponseMs: 1200 })).toContain('fast_correct_1500')
    expect(keys({ ...base, lastCorrectResponseMs: 1200 })).not.toContain('fast_correct_1000')
    expect(keys({ ...base, lastCorrectResponseMs: 800 })).toContain('fast_correct_1000')
  })

  it('débloque les paliers de série dans la partie (5 puis 10)', () => {
    expect(keys({ ...base, currentStreak: 5 })).toContain('streak_5')
    expect(keys({ ...base, currentStreak: 9 })).not.toContain('streak_10')
    expect(keys({ ...base, currentStreak: 10 })).toContain('streak_10')
  })

  it('débloque les paliers carrière : parties jouées, victoires, XP', () => {
    expect(keys({ ...base, totalGames: 10 })).toContain('games_10')
    expect(keys({ ...base, totalGames: 9 })).not.toContain('games_10')
    expect(keys({ ...base, totalWins: 5 })).toContain('win_count_5')
    expect(keys({ ...base, totalScore: 2500 })).toContain('total_score_2500')
  })

  it('les victoires de mode exigent la victoire, le bon mode et le palier', () => {
    expect(keys({ ...base, won: true, mode: 'survival', modeWins: 1 })).toContain('survival_win')
    expect(keys({ ...base, won: false, mode: 'survival', modeWins: 1 })).not.toContain('survival_win')
    expect(keys({ ...base, won: true, mode: 'normal', modeWins: 1 })).not.toContain('survival_win')
    expect(keys({ ...base, won: true, mode: 'board', modeWins: 10 })).toContain('board_win_10')
    expect(keys({ ...base, won: true, mode: 'clock', modeWins: 1 })).toContain('clock_win')
  })

  it('débloque les exploits de partie à drapeau', () => {
    expect(keys({ ...base, perfectGame: true })).toContain('perfect_game')
    expect(keys({ ...base, voteValidated: true })).toContain('vote_validated')
    expect(keys({ ...base, jokerUsed: true })).toContain('joker_used')
    expect(keys({ ...base, noJokerWin: true })).toContain('no_joker_win')
    expect(keys({ ...base, rarityWin: true })).toContain('rarity_win')
    expect(keys({ ...base, flawlessWin: true })).toContain('flawless_win')
    expect(keys({ ...base, bankFull: true })).toContain('bank_full')
    expect(keys(base)).not.toContain('perfect_game')
  })

  it('débloque les repêchages du plateau au fil de la même partie', () => {
    expect(keys({ ...base, gameSteals: 1 })).toContain('steal_1')
    expect(keys({ ...base, gameSteals: 1 })).not.toContain('steal_3')
    expect(keys({ ...base, gameSteals: 3 })).toContain('steal_3')
  })

  it('débloque les hauts faits du quiz final (série et volume)', () => {
    expect(keys({ ...base, runStreak: 10 })).toContain('run_streak_10')
    expect(keys({ ...base, runCorrect: 15 })).toContain('run_correct_15')
    expect(keys({ ...base, runStreak: 9, runCorrect: 14 })).not.toContain('run_streak_10')
  })

  it('« Sang froid » exige une victoire chrono avec au moins la moitié de la banque', () => {
    expect(keys({ ...base, won: true, mode: 'clock', clockRemainingRatio: 0.5 })).toContain('clock_win_reserve')
    expect(keys({ ...base, won: true, mode: 'clock', clockRemainingRatio: 0.4 })).not.toContain('clock_win_reserve')
    expect(keys({ ...base, won: false, mode: 'clock', clockRemainingRatio: 0.9 })).not.toContain('clock_win_reserve')
  })

  it('débloque les hauts faits du défi quotidien (volume, sans-faute, série)', () => {
    expect(keys({ ...base, dailyPlayed: 1 })).toContain('daily_first')
    expect(keys({ ...base, dailyPlayed: 10 })).toContain('daily_10')
    expect(keys({ ...base, dailyPlayed: 9 })).not.toContain('daily_10')
    expect(keys({ ...base, dailyPerfect: true })).toContain('daily_perfect')
    expect(keys({ ...base, dailyStreak: 3 })).toContain('daily_streak_3')
    expect(keys({ ...base, dailyStreak: 7 })).toContain('daily_streak_7')
    expect(keys({ ...base, dailyStreak: 6 })).not.toContain('daily_streak_7')
    expect(keys(base)).not.toContain('daily_first')
  })

  it('« Métronome » compte les bonnes réponses de la partie chrono uniquement', () => {
    expect(keys({ ...base, mode: 'clock', gameCorrect: 10 })).toContain('clock_correct_10')
    expect(keys({ ...base, mode: 'board', gameCorrect: 10 })).not.toContain('clock_correct_10')
    expect(keys({ ...base, mode: 'clock', gameCorrect: 9 })).not.toContain('clock_correct_10')
  })
})
