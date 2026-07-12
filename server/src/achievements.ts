// Mode de jeu vu par les hauts faits : union locale (pas d'import depuis gameManager pour éviter
// le cycle gameManager -> achievements -> gameManager).
export type AchievementMode = 'normal' | 'survival' | 'board' | 'clock'

export type AchievementCondition =
  | { type: 'first_correct' }
  | { type: 'streak'; count: number }
  | { type: 'total_correct'; count: number }
  | { type: 'fast_correct'; maxMs: number }
  | { type: 'win' }
  | { type: 'win_streak'; count: number }
  | { type: 'win_count'; count: number }
  | { type: 'mode_win'; mode: AchievementMode; count: number }
  | { type: 'games_played'; count: number }
  | { type: 'total_score'; count: number }
  | { type: 'game_correct'; count: number; mode?: AchievementMode }
  | { type: 'perfect_game' }
  | { type: 'flawless_win' }
  | { type: 'vote_validated' }
  | { type: 'rarity_win' }
  | { type: 'joker_used' }
  | { type: 'no_joker_win' }
  | { type: 'steal_win'; count: number }
  | { type: 'bank_full' }
  | { type: 'run_streak'; count: number }
  | { type: 'run_correct'; count: number }
  | { type: 'clock_win_reserve'; ratio: number }
  | { type: 'daily_played'; count: number }
  | { type: 'daily_perfect' }
  | { type: 'daily_streak'; count: number }

export type AchievementDef = {
  key: string
  label: string
  emoji: string
  tier: 'bronze' | 'silver' | 'gold'
  description: string
  condition: AchievementCondition
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // --- Réponses -------------------------------------------------------------------------------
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
    key: 'fast_correct_1500',
    label: 'Réflexes affûtés',
    emoji: '⚡',
    tier: 'silver',
    description: 'Donner une bonne réponse en moins d’1,5 seconde.',
    condition: { type: 'fast_correct', maxMs: 1500 },
  },
  {
    key: 'fast_correct_1000',
    label: 'Plus vite que son ombre',
    emoji: '💨',
    tier: 'gold',
    description: 'Donner une bonne réponse en moins d’1 seconde.',
    condition: { type: 'fast_correct', maxMs: 1000 },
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
    key: 'streak_5',
    label: '5 bonnes réponses d’affilée',
    emoji: '🚀',
    tier: 'silver',
    description: '5 bonnes réponses d’affilée dans la même partie.',
    condition: { type: 'streak', count: 5 },
  },
  {
    key: 'streak_10',
    label: '10 bonnes réponses d’affilée',
    emoji: '🌋',
    tier: 'gold',
    description: '10 bonnes réponses d’affilée dans la même partie.',
    condition: { type: 'streak', count: 10 },
  },
  {
    key: 'total_correct_10',
    label: '10 bonnes réponses cumulées',
    emoji: '🧠',
    tier: 'bronze',
    description: '10 bonnes réponses cumulées, toutes parties confondues.',
    condition: { type: 'total_correct', count: 10 },
  },
  {
    key: 'total_correct_50',
    label: '50 bonnes réponses cumulées',
    emoji: '🧠',
    tier: 'silver',
    description: '50 bonnes réponses cumulées, toutes parties confondues.',
    condition: { type: 'total_correct', count: 50 },
  },
  {
    key: 'total_correct_200',
    label: '200 bonnes réponses cumulées',
    emoji: '🎓',
    tier: 'gold',
    description: '200 bonnes réponses cumulées, toutes parties confondues.',
    condition: { type: 'total_correct', count: 200 },
  },
  {
    key: 'total_correct_1000',
    label: 'Puits de science',
    emoji: '🏛️',
    tier: 'gold',
    description: '1 000 bonnes réponses cumulées, toutes parties confondues.',
    condition: { type: 'total_correct', count: 1000 },
  },
  // --- Carrière -------------------------------------------------------------------------------
  {
    key: 'games_10',
    label: 'Habitué',
    emoji: '🕹️',
    tier: 'bronze',
    description: 'Terminer 10 parties.',
    condition: { type: 'games_played', count: 10 },
  },
  {
    key: 'games_50',
    label: 'Pilier du quiz',
    emoji: '🪑',
    tier: 'silver',
    description: 'Terminer 50 parties.',
    condition: { type: 'games_played', count: 50 },
  },
  {
    key: 'games_200',
    label: 'Vétéran',
    emoji: '🦉',
    tier: 'gold',
    description: 'Terminer 200 parties.',
    condition: { type: 'games_played', count: 200 },
  },
  {
    key: 'total_score_2500',
    label: 'Grimpeur d’XP',
    emoji: '📈',
    tier: 'bronze',
    description: 'Atteindre 2 500 points cumulés, toutes parties confondues.',
    condition: { type: 'total_score', count: 2500 },
  },
  {
    key: 'total_score_10000',
    label: 'Collectionneur de points',
    emoji: '💎',
    tier: 'silver',
    description: 'Atteindre 10 000 points cumulés, toutes parties confondues.',
    condition: { type: 'total_score', count: 10_000 },
  },
  {
    key: 'total_score_50000',
    label: 'Étoile du quiz',
    emoji: '🌟',
    tier: 'gold',
    description: 'Atteindre 50 000 points cumulés, toutes parties confondues.',
    condition: { type: 'total_score', count: 50_000 },
  },
  // --- Victoires ------------------------------------------------------------------------------
  {
    key: 'first_win',
    label: 'Première victoire',
    emoji: '🏆',
    tier: 'gold',
    description: 'Terminer une partie à la 1ère place.',
    condition: { type: 'win' },
  },
  {
    key: 'win_count_5',
    label: '5 victoires',
    emoji: '🥇',
    tier: 'silver',
    description: 'Gagner 5 parties, tous modes confondus.',
    condition: { type: 'win_count', count: 5 },
  },
  {
    key: 'win_count_20',
    label: '20 victoires',
    emoji: '🎖️',
    tier: 'gold',
    description: 'Gagner 20 parties, tous modes confondus.',
    condition: { type: 'win_count', count: 20 },
  },
  {
    key: 'win_count_50',
    label: 'Palmarès royal',
    emoji: '🏅',
    tier: 'gold',
    description: 'Gagner 50 parties, tous modes confondus.',
    condition: { type: 'win_count', count: 50 },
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
  {
    key: 'win_streak_10',
    label: 'Intouchable',
    emoji: '🐐',
    tier: 'gold',
    description: 'Gagner 10 parties d’affilée.',
    condition: { type: 'win_streak', count: 10 },
  },
  // --- Exploits de partie ---------------------------------------------------------------------
  {
    key: 'perfect_game',
    label: 'Sans-faute',
    emoji: '💯',
    tier: 'gold',
    description: 'Répondre juste à toutes les questions d’une partie normale.',
    condition: { type: 'perfect_game' },
  },
  {
    key: 'vote_validated',
    label: 'Sauvé par le public',
    emoji: '🗳️',
    tier: 'bronze',
    description: 'Voir sa réponse validée par le vote des autres joueurs.',
    condition: { type: 'vote_validated' },
  },
  {
    key: 'joker_used',
    label: 'Premier joker',
    emoji: '🃏',
    tier: 'bronze',
    description: 'Utiliser un joker pour la première fois.',
    condition: { type: 'joker_used' },
  },
  {
    key: 'no_joker_win',
    label: 'Puriste',
    emoji: '🧘',
    tier: 'silver',
    description: 'Gagner une partie avec jokers activés sans en utiliser un seul.',
    condition: { type: 'no_joker_win' },
  },
  {
    key: 'rarity_win',
    label: 'Loup solitaire',
    emoji: '🐺',
    tier: 'silver',
    description: 'Remporter un pari « Cavalier seul ».',
    condition: { type: 'rarity_win' },
  },
  // --- Mode survie ----------------------------------------------------------------------------
  {
    key: 'survival_win',
    label: 'Survivant',
    emoji: '🛡️',
    tier: 'silver',
    description: 'Gagner une partie en mode survie.',
    condition: { type: 'mode_win', mode: 'survival', count: 1 },
  },
  {
    key: 'survival_win_10',
    label: 'Increvable',
    emoji: '⚔️',
    tier: 'gold',
    description: 'Gagner 10 parties en mode survie.',
    condition: { type: 'mode_win', mode: 'survival', count: 10 },
  },
  {
    key: 'flawless_win',
    label: 'Sans une égratignure',
    emoji: '💖',
    tier: 'gold',
    description: 'Gagner une partie en mode survie sans perdre une seule vie.',
    condition: { type: 'flawless_win' },
  },
  // --- Mode plateau ---------------------------------------------------------------------------
  {
    key: 'board_win',
    label: 'Maître du plateau',
    emoji: '🎲',
    tier: 'silver',
    description: 'Gagner une partie en mode plateau.',
    condition: { type: 'mode_win', mode: 'board', count: 1 },
  },
  {
    key: 'board_win_10',
    label: 'Grand stratège',
    emoji: '🏰',
    tier: 'gold',
    description: 'Gagner 10 parties en mode plateau.',
    condition: { type: 'mode_win', mode: 'board', count: 10 },
  },
  {
    key: 'steal_1',
    label: 'Chapardeur',
    emoji: '🦝',
    tier: 'bronze',
    description: 'Réussir un repêchage : voler du temps sur la question d’un autre joueur.',
    condition: { type: 'steal_win', count: 1 },
  },
  {
    key: 'steal_3',
    label: 'Pickpocket',
    emoji: '🕵️',
    tier: 'silver',
    description: 'Réussir 3 repêchages dans la même partie de plateau.',
    condition: { type: 'steal_win', count: 3 },
  },
  {
    key: 'bank_full',
    label: 'Banque pleine',
    emoji: '⏳',
    tier: 'silver',
    description: 'Atteindre le plafond de sa banque de temps en réussissant une question de case.',
    condition: { type: 'bank_full' },
  },
  {
    key: 'run_streak_10',
    label: 'Marathonien',
    emoji: '🏃',
    tier: 'gold',
    description: 'Enchaîner 10 bonnes réponses d’affilée pendant un quiz final de plateau.',
    condition: { type: 'run_streak', count: 10 },
  },
  {
    key: 'run_correct_15',
    label: 'Sprint final',
    emoji: '🏁',
    tier: 'silver',
    description: 'Donner 15 bonnes réponses dans un même quiz final de plateau.',
    condition: { type: 'run_correct', count: 15 },
  },
  // --- Mode chrono ----------------------------------------------------------------------------
  {
    key: 'clock_win',
    label: 'Maître du temps',
    emoji: '⏱️',
    tier: 'silver',
    description: 'Gagner une partie en mode chrono.',
    condition: { type: 'mode_win', mode: 'clock', count: 1 },
  },
  {
    key: 'clock_win_10',
    label: 'Seigneur des horloges',
    emoji: '⌛',
    tier: 'gold',
    description: 'Gagner 10 parties en mode chrono.',
    condition: { type: 'mode_win', mode: 'clock', count: 10 },
  },
  {
    key: 'clock_win_reserve',
    label: 'Sang froid',
    emoji: '🧊',
    tier: 'gold',
    description: 'Gagner une partie chrono en conservant au moins la moitié de sa banque de départ.',
    condition: { type: 'clock_win_reserve', ratio: 0.5 },
  },
  {
    key: 'clock_correct_10',
    label: 'Métronome',
    emoji: '🎼',
    tier: 'silver',
    description: 'Donner 10 bonnes réponses dans une même partie chrono.',
    condition: { type: 'game_correct', count: 10, mode: 'clock' },
  },
  // --- Défi quotidien ---------------------------------------------------------------------------
  {
    key: 'daily_first',
    label: 'Premier défi',
    emoji: '📅',
    tier: 'bronze',
    description: 'Terminer un défi quotidien.',
    condition: { type: 'daily_played', count: 1 },
  },
  {
    key: 'daily_10',
    label: 'Rendez-vous quotidien',
    emoji: '🗓️',
    tier: 'silver',
    description: 'Terminer 10 défis quotidiens.',
    condition: { type: 'daily_played', count: 10 },
  },
  {
    key: 'daily_50',
    label: 'Rituel sacré',
    emoji: '📆',
    tier: 'gold',
    description: 'Terminer 50 défis quotidiens.',
    condition: { type: 'daily_played', count: 50 },
  },
  {
    key: 'daily_perfect',
    label: 'Journée parfaite',
    emoji: '☀️',
    tier: 'gold',
    description: 'Faire un sans-faute au défi du jour.',
    condition: { type: 'daily_perfect' },
  },
  {
    key: 'daily_streak_3',
    label: 'Trois jours de suite',
    emoji: '🔗',
    tier: 'bronze',
    description: 'Jouer le défi quotidien 3 jours d’affilée.',
    condition: { type: 'daily_streak', count: 3 },
  },
  {
    key: 'daily_streak_7',
    label: 'Assidu',
    emoji: '🧲',
    tier: 'silver',
    description: 'Jouer le défi quotidien 7 jours d’affilée.',
    condition: { type: 'daily_streak', count: 7 },
  },
  {
    key: 'daily_streak_30',
    label: 'Inconditionnel',
    emoji: '🌙',
    tier: 'gold',
    description: 'Jouer le défi quotidien 30 jours d’affilée.',
    condition: { type: 'daily_streak', count: 30 },
  },
]

export type AchievementProgress = {
  totalCorrect: number
  currentStreak: number
  lastCorrectResponseMs?: number
  won?: boolean
  winStreak?: number
  // Mode de la partie en cours : injecté par unlockAchievements, conditionne les hauts faits
  // spécifiques à un mode (mode_win, game_correct scoped, clock_win_reserve…).
  mode?: AchievementMode
  // Compteurs de LA partie en cours (remis à zéro à chaque partie).
  gameCorrect?: number
  gameSteals?: number
  runStreak?: number
  runCorrect?: number
  // Compteurs carrière, relus en base en fin de partie (partie courante incluse).
  totalGames?: number
  totalWins?: number
  modeWins?: number
  totalScore?: number
  // Drapeaux d'événement, posés ponctuellement par le call site concerné.
  perfectGame?: boolean
  flawlessWin?: boolean
  voteValidated?: boolean
  rarityWin?: boolean
  jokerUsed?: boolean
  noJokerWin?: boolean
  bankFull?: boolean
  clockRemainingRatio?: number
  // Défi quotidien (flux REST, hors parties) : défis terminés en carrière, sans-faute du jour,
  // jours consécutifs joués (jour courant inclus).
  dailyPlayed?: number
  dailyPerfect?: boolean
  dailyStreak?: number
}

export function checkNewlyUnlocked(
  progress: AchievementProgress,
  alreadyUnlocked: ReadonlySet<string>
): AchievementDef[] {
  return ACHIEVEMENTS.filter((a) => {
    if (alreadyUnlocked.has(a.key)) return false
    const c = a.condition
    switch (c.type) {
      case 'first_correct':
        return progress.totalCorrect >= 1
      case 'streak':
        return progress.currentStreak >= c.count
      case 'total_correct':
        return progress.totalCorrect >= c.count
      case 'fast_correct':
        return progress.lastCorrectResponseMs !== undefined && progress.lastCorrectResponseMs < c.maxMs
      case 'win':
        return progress.won === true
      case 'win_streak':
        return progress.winStreak !== undefined && progress.winStreak >= c.count
      case 'win_count':
        return (progress.totalWins ?? 0) >= c.count
      case 'mode_win':
        return progress.won === true && progress.mode === c.mode && (progress.modeWins ?? 0) >= c.count
      case 'games_played':
        return (progress.totalGames ?? 0) >= c.count
      case 'total_score':
        return (progress.totalScore ?? 0) >= c.count
      case 'game_correct':
        return (c.mode === undefined || progress.mode === c.mode) && (progress.gameCorrect ?? 0) >= c.count
      case 'perfect_game':
        return progress.perfectGame === true
      case 'flawless_win':
        return progress.flawlessWin === true
      case 'vote_validated':
        return progress.voteValidated === true
      case 'rarity_win':
        return progress.rarityWin === true
      case 'joker_used':
        return progress.jokerUsed === true
      case 'no_joker_win':
        return progress.noJokerWin === true
      case 'steal_win':
        return (progress.gameSteals ?? 0) >= c.count
      case 'bank_full':
        return progress.bankFull === true
      case 'run_streak':
        return (progress.runStreak ?? 0) >= c.count
      case 'run_correct':
        return (progress.runCorrect ?? 0) >= c.count
      case 'clock_win_reserve':
        return (
          progress.won === true &&
          progress.mode === 'clock' &&
          progress.clockRemainingRatio !== undefined &&
          progress.clockRemainingRatio >= c.ratio
        )
      case 'daily_played':
        return (progress.dailyPlayed ?? 0) >= c.count
      case 'daily_perfect':
        return progress.dailyPerfect === true
      case 'daily_streak':
        return (progress.dailyStreak ?? 0) >= c.count
    }
  })
}
