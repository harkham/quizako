import { EventEmitter } from 'node:events'
import { randomInt } from 'node:crypto'
import {
  SURVIVAL_MIN_LIVES,
  SURVIVAL_MAX_LIVES,
  SURVIVAL_BATCH_SIZE,
  FACT_EXCLUDE_WINDOW,
  ANSWER_THEME_WINDOW,
  ANSWER_SCAN_WINDOW,
  ANSWERS_PER_DOMAIN,
  DAILY_ANSWER_WINDOW,
  OVERUSED_DOMAIN_SAMPLE,
  OVERUSED_DOMAIN_THRESHOLD,
  IDLE_GAME_TTL_MS,
  PURGE_INTERVAL_MS,
  BOARD_MAX_PLAYERS,
  BOARD_ROLL_TIMEOUT_MS,
  BOARD_QUESTION_MS,
  BOARD_STEAL_MS,
  BOARD_THEME_POOL_INITIAL,
  BOARD_THEME_POOL_LOW,
  BOARD_THEME_POOL_REFILL,
  BOARD_THEME_LABELS,
  BOARD_MAX_THEMES,
  BOARD_THEME_LABEL_MAX,
  BOARD_BATCHES_AHEAD,
  RUN_INTRO_MS,
  COMBO_STREAK_STEP,
  COMBO_BONUS_MS,
  CLOCK_PRESETS,
  DEFAULT_CLOCK_PRESET,
  DEFAULT_QUESTION_MS,
  DEFAULT_VOTE_MS,
  PERFECT_GAME_MIN_QUESTIONS,
} from './config.js'
import type { DB } from './db.js'
import { isMatch } from './matching.js'
import { getAnswerTolerance } from './settings.js'
import { BASE_POINTS, computePoints, FORFEIT_PENALTY, loneWolfBonus, streakBonus } from './scoring.js'
import { checkNewlyUnlocked, type AchievementProgress } from './achievements.js'
import { JOKERS, activateJoker, EXTRA_TIME_MS, type JokerId } from './jokers.js'
import type { Award, AwardsPlayerData, ExcludeHistory, GeneratedQuestion } from './generation.js'
import { normalizeText } from './generation.js'
import {
  BASE_TIME_MS,
  BOARD_PRESETS,
  BOARD_THEMES,
  DEFAULT_BOARD_PRESET,
  QUESTION_BONUS_MS,
  START_POS,
  applyQuestionSteal,
  boardFinishPos,
  clampBank,
  finishBonus,
  generateBoard,
  rankBoardPlayers,
  resolveTileEffect,
  shuffle,
  type BoardPreset,
  type BoardPresetKey,
  type BoardTheme,
  type TileType,
} from './board.js'

export type ManagerEvent = { code: string; event: string; payload: unknown; toUserId?: number }
export type GameMode = 'normal' | 'survival' | 'board' | 'clock'
export type GameStatus = 'generating' | 'lobby' | 'question' | 'reveal' | 'finished' | 'failed' | 'board' | 'run_intro' | 'run' | 'clock'
export type PlayerView = {
  userId: number
  pseudo: string
  avatar: string
  score: number
  connected: boolean
  winStreak: number
  totalScore: number
  // Série de bonnes réponses consécutives dans CETTE partie (combo). Pilote le multiplicateur de
  // points (cf. streakMultiplier) ; remis à 0 à la moindre erreur ou non-réponse. À distinguer de
  // winStreak, qui compte les victoires de partie sur la carrière.
  streak: number
}
export type VoteView = {
  authorUserId: number
  pseudo: string
  avatar: string
  text: string
  yes: number
  no: number
  voted: boolean
}
// Projection publique de l'état du plateau (game:state) : mêmes données que LiveGame.board, sans
// le timer, avec un deadline absolu (comme endsAt) pour la resynchronisation d'un client qui
// rejoint en cours de partie.
export type BoardView = {
  tiles: TileType[]
  positions: Record<number, number>
  timeBanks: Record<number, number>
  turnOrder: number[]
  currentTurnIdx: number
  finishedOrder: number[]
  // Sous-phase du tour : 'roll' (attente de dé), 'question' (le joueur actif répond à la question
  // de sa case), 'steal' (repêchage : les autres joueurs peuvent tenter). Le deadline absolu
  // correspond à la sous-phase en cours (lancer, réponse ou repêchage).
  phase: 'roll' | 'question' | 'steal'
  deadline?: number
  // Question de case en cours (jamais la réponse : elle n'est révélée qu'à la résolution).
  question?: { theme: BoardTheme; text: string; activeUserId: number; attemptedUserIds: number[] }
}
// Projection publique du quiz final (simultané). `question` est la question du joueur qui demande
// l'état, jamais celles des autres : le questionnaire est commun à tous (équité), diffuser une
// question la révélerait aux joueurs qui n'y sont pas encore.
export type RunView = {
  endsAt: Record<number, number>
  pausedUserIds: number[]
  finishedUserIds: number[]
  question?: { idx: number; text: string }
  correctCount: Record<number, number>
  bestStreak: Record<number, number>
  currentStreak: Record<number, number>
}
// Projection publique de l'état du mode chrono (pendule) : le chrono du joueur actif est exposé
// en deadline absolu (endsAt, comme les runs) pour la resynchronisation, les banques des autres
// joueurs sont figées. La question en cours est broadcastée (un seul joueur répond, tout le monde
// regarde) : elle peut donc figurer ici sans fuite.
export type ClockView = {
  turnOrder: number[]
  activeUserId: number
  remainingMs: Record<number, number>
  endsAt?: number
  eliminatedUserIds: number[]
  question?: { idx: number; text: string }
  paused: boolean
}
export type GameState = {
  code: string
  theme: string
  status: GameStatus
  hostUserId: number
  mode: GameMode
  numQuestions: number
  currentIndex: number
  players: PlayerView[]
  question?: { index: number; total: number; text: string; remainingMs: number; totalMs: number; imageUrl?: string }
  answeredUserIds?: number[]
  votes?: VoteView[]
  error?: string
  survivors?: number[]
  livesTotal?: number
  playerLives?: Record<number, number>
  jokerUsesLeft?: Partial<Record<JokerId, number>>
  // Mode 'board' : thèmes des cases à question choisis par l'hôte (affichés dès le lobby).
  boardThemes?: BoardThemeDef[]
  // Mode 'board' : taille du plateau (nombre de cases) et plafond de la banque de temps du preset
  // choisi par l'hôte — exposés dès le lobby (affichage) et utilisés par les jauges côté client.
  boardSize?: number
  boardMaxBankMs?: number
  board?: BoardView
  run?: RunView
  // Mode 'clock' : banque de temps de départ (preset choisi par l'hôte) — exposée dès le lobby.
  clockInitialMs?: number
  clock?: ClockView
}

// Thème de case du mode plateau : `key` est la clé normalisée (normalizeText du libellé) qui
// identifie le thème dans les tiles (`quiz_${key}`), les pools et les événements ; `label` est le
// libellé affiché et passé au générateur. Les presets (BOARD_THEMES) et les thèmes libres de
// l'hôte passent par le même format.
export type BoardThemeDef = { key: BoardTheme; label: string }

type LiveAnswer = {
  text: string
  responseMs: number
  status: 'pending' | 'auto_validated' | 'vote_validated' | 'rejected'
  points: number
}

type ActiveVote = {
  questionId: number
  authorUserId: number
  pseudo: string
  avatar: string
  text: string
  responseMs: number
  ballots: Map<number, boolean>
  timer: ReturnType<typeof setTimeout>
}

export type QuestionReview = {
  index: number
  text: string
  answer: string
  answers: { userId: number; pseudo: string; avatar: string; text: string; correct: boolean; points: number }[]
}

type LiveGame = {
  id: number
  code: string
  theme: string
  themeNormalized: string
  randomTheme: boolean
  hostUserId: number
  status: GameStatus
  mode: GameMode
  numQuestions: number
  livesTotal: number
  questions: { id: number; text: string; answer: string; accepted: string[]; imageUrl?: string }[]
  players: Map<number, PlayerView>
  currentIndex: number
  questionStartedAt: number
  answers: Map<number, LiveAnswer>
  forfeited: Set<number>
  error?: string
  timer?: ReturnType<typeof setTimeout>
  extraTimeMs: number
  lives: Map<number, number>
  eliminated: Map<number, { order: number; scoreAtElimination: number }>
  pendingBatch?: Promise<void>
  awardsPromise?: Promise<{ userId: number; pseudo: string; avatar: string; title: string; reason: string }[]>
  activeVotes: Map<number, ActiveVote>
  // totalCorrect suit la carrière (init depuis la table answers) ; gameCorrect/gameWrong/gameSteals
  // ne comptent que CETTE partie (sans-faute, repêchages, Métronome…).
  achievementState: Map<
    number,
    {
      totalCorrect: number
      currentStreak: number
      gameCorrect: number
      gameWrong: number
      gameSteals: number
      unlocked: Set<string>
    }
  >
  pendingJokers: Map<number, JokerId>
  // Joueurs ayant activé le joker « Cavalier seul » sur la question en cours. Suivi à part de
  // pendingJokers car son bonus se règle après résolution de tous les votes (settleRarityBonuses),
  // alors que pendingJokers est consommé dès la finalisation ; et il peut se cumuler avec un autre joker.
  rarityBets: Set<number>
  jokerUses: Map<number, Partial<Record<JokerId, number>>>
  jokerConfig: Partial<Record<JokerId, number>>
  // Horodatage de la dernière action joueur (création, réponse, vote, next…), rafraîchi par
  // mustGet. Sert à la purge des parties abandonnées (cf. purgeIdleGames).
  lastActivityAt: number
  // Mode 'board' uniquement : état de la phase plateau, puis état des runs (voir startBoardPhase /
  // endBoardPhase). Absents dans les autres modes.
  board?: {
    tiles: TileType[]
    positions: Map<number, number>
    timeBanks: Map<number, number>
    turnOrder: number[]
    currentTurnIdx: number
    finishedOrder: number[]
    rollTimer?: ReturnType<typeof setTimeout>
    rollDeadline?: number
    // Sous-machine du tour (question de case / repêchage). phaseSeq est incrémenté à chaque
    // transition : les timers capturent sa valeur et s'ignorent s'ils se réveillent après coup.
    phase: 'roll' | 'question' | 'steal'
    phaseSeq: number
    phaseTimer?: ReturnType<typeof setTimeout>
    phaseDeadline?: number
    question?: {
      theme: BoardTheme
      q: { id: number; text: string; answer: string; accepted: string[] }
      activeUserId: number
      attempted: Set<number> // repêcheurs ayant déjà utilisé leur unique tentative
    }
  }
  // Mode 'board' : thèmes des cases à question, choisis par l'hôte à la création (1 à 5 thèmes,
  // presets et/ou libres, jamais vide).
  boardThemes?: BoardThemeDef[]
  // Mode 'board' : preset de taille du plateau (nombre de cases, distribution, plafond de banque),
  // choisi par l'hôte à la création. Source unique : toute la logique plateau le lit ici.
  boardPreset?: BoardPreset
  // Mode 'board' : pools de questions par thème de case, séparés de la file `questions` des runs.
  // Remplis pendant le statut 'generating' initial puis réapprovisionnés en tâche de fond.
  boardThemePools?: Map<BoardTheme, { id: number; text: string; answer: string; accepted: string[] }[]>
  boardThemePending?: Map<BoardTheme, Promise<void>>
  // Dédoublonnage des générations parallèles (pools + file runs) : faits et réponses déjà
  // présents dans CETTE partie, toutes files confondues.
  boardSeenFacts?: Set<string>
  boardSeenAnswers?: Set<string>
  // Prochain idx de question persistée (les pools et la file runs partagent la même séquence).
  nextQuestionIdx: number
  // Mode 'clock' uniquement : pendule d'échecs. Le chrono du joueur actif court en absolu
  // (endsAt + timer d'élimination) ; celui des autres est figé dans remainingMs. Un même tour
  // peut consommer plusieurs questions (chaque mauvaise réponse en sert une nouvelle) : le timer
  // n'est jamais réarmé en cours de tour, seule une bonne réponse (qui fige le temps restant),
  // une pause de génération ou l'élimination l'arrêtent. `cursor` est le curseur de consommation
  // de la file commune game.questions (une question servie ne ressert jamais).
  clock?: {
    turnOrder: number[]
    currentTurnIdx: number
    remainingMs: Map<number, number>
    endsAt?: number
    timer?: ReturnType<typeof setTimeout>
    cursor: number
    question?: { idx: number; q: { id: number; text: string; answer: string; accepted: string[] } }
    paused: boolean
  }
  // Mode 'clock' : banque de temps initiale de chaque joueur (preset choisi par l'hôte).
  clockInitialMs?: number
  // Quiz final SIMULTANÉ : tous les joueurs jouent en même temps, chacun avec son propre chrono
  // (= sa banque de temps du plateau), sur un questionnaire COMMUN — la même liste game.questions
  // remontée depuis l'index 0 par chaque joueur (curseur par joueur). C'est ce qui rend le quiz
  // final équitable : mêmes questions, dans le même ordre, pour tout le monde. Corollaire :
  // questions et verdicts sont envoyés en ciblé (toUserId), jamais broadcastés.
  run?: {
    cursor: Map<number, number>
    endsAt: Map<number, number>
    timers: Map<number, ReturnType<typeof setTimeout>>
    introTimer?: ReturnType<typeof setTimeout>
    paused: Set<number>
    pausedRemainingMs: Map<number, number>
    currentQuestion: Map<number, { idx: number; text: string }>
    correctCount: Map<number, number>
    bestStreak: Map<number, number>
    currentStreak: Map<number, number>
    finished: Set<number>
  }
}

// Alphabet des codes d'invitation : sans lettres/chiffres ambigus (I/1, O/0).
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

// Constantes de comportement (survie, anti-répétition, purge, plateau, chrono…) : voir config.ts.
export { CLOCK_PRESETS, DEFAULT_CLOCK_PRESET } from './config.js'

export type ManagerOptions = {
  generate: (theme: string | null, n: number, exclude: ExcludeHistory, fast?: boolean, visual?: boolean) => Promise<GeneratedQuestion[]>
  generateAwards?: (players: AwardsPlayerData[]) => Promise<Award[]>
  questionMs?: number
  voteMs?: number
  now?: () => number
  // RNG injectable pour les tests (plateau, dés, mystère…). Absent en prod : Math.random pour le
  // plateau/mystère et crypto.randomInt pour les dés.
  rng?: () => number
}

export class GameManager extends EventEmitter {
  private games = new Map<string, LiveGame>()
  private questionMs: number
  private voteMs: number
  private now: () => number
  private rng?: () => number

  constructor(private db: DB, private opts: ManagerOptions) {
    super()
    this.questionMs = opts.questionMs ?? DEFAULT_QUESTION_MS
    this.voteMs = opts.voteMs ?? DEFAULT_VOTE_MS
    this.now = opts.now ?? Date.now
    this.rng = opts.rng
    const purge = setInterval(() => this.purgeIdleGames(), PURGE_INTERVAL_MS)
    purge.unref?.()
  }

  // Retire de la mémoire les parties sans action joueur depuis IDLE_GAME_TTL_MS. Le statut
  // SQLite est laissé tel quel, comme lors d'un redémarrage du serveur (limite documentée
  // dans le README) : l'historique ne montre que les parties « finished ».
  purgeIdleGames() {
    const cutoff = this.now() - IDLE_GAME_TTL_MS
    for (const game of this.games.values()) {
      if (game.lastActivityAt > cutoff) continue
      this.destroyGame(game)
    }
  }

  // Arrête tous les timers d'une partie et la retire de la mémoire. Les générations en cours
  // se résoudront plus tard mais ne relanceront rien (elles gardent isLive()). Ne touche pas au
  // statut SQLite, comme la purge idle (l'historique ne montre que les parties « finished »).
  private destroyGame(game: LiveGame) {
    clearTimeout(game.timer)
    clearTimeout(game.board?.rollTimer)
    clearTimeout(game.board?.phaseTimer)
    clearTimeout(game.clock?.timer)
    clearTimeout(game.run?.introTimer)
    for (const t of game.run?.timers.values() ?? []) clearTimeout(t)
    for (const vote of game.activeVotes.values()) clearTimeout(vote.timer)
    this.games.delete(game.code)
  }

  // Départ volontaire d'un joueur (navigation hors de la page de jeu). Seul le départ de l'hôte
  // pendant une partie en cours la ferme : on tue tous les timers et on renvoie les invités au
  // menu (game:closed). Une partie déjà terminée est laissée en place (les invités regardent
  // encore le podium) et purgeIdleGames la nettoiera. Un invité qui part garde le comportement
  // existant (aucune action : sa reconnexion reste possible, la partie continue).
  leaveGame(userId: number, code: string) {
    const game = this.games.get(code)
    if (!game || game.hostUserId !== userId || game.status === 'finished') return
    this.send(game.code, 'game:closed', {})
    this.destroyGame(game)
  }

  // Une génération peut se résoudre après la purge de sa partie : elle ne doit alors rien
  // relancer (un timer de question sur une partie fantôme ferait planter endQuestion).
  private isLive(game: LiveGame): boolean {
    return this.games.get(game.code) === game
  }

  private send(code: string, event: string, payload: unknown, toUserId?: number) {
    const e: ManagerEvent = toUserId === undefined ? { code, event, payload } : { code, event, payload, toUserId }
    this.emit('event', e)
  }

  private mustGet(code: string): LiveGame {
    const game = this.games.get(code)
    if (!game) throw new Error('Partie introuvable.')
    game.lastActivityAt = this.now()
    return game
  }

  private mustBeHost(game: LiveGame, userId: number) {
    if (game.hostUserId !== userId) throw new Error("Seul l'hôte peut faire ça.")
  }

  private livingIds(game: LiveGame): number[] {
    return [...game.players.keys()].filter((id) => !game.eliminated.has(id))
  }

  // Vies restantes de chaque joueur. Avant startGame (lobby), la map est vide : tout le monde
  // est réputé au maximum.
  private playerLivesView(game: LiveGame): Record<number, number> {
    return Object.fromEntries([...game.players.keys()].map((id) => [id, game.lives.get(id) ?? game.livesTotal]))
  }

  private livingCount(game: LiveGame): number {
    return game.mode === 'survival' ? this.livingIds(game).length : game.players.size
  }

  private allLivingAnswered(game: LiveGame): boolean {
    return this.livingIds(game).every((id) => game.answers.has(id))
  }

  private updateDbStatus(game: LiveGame, status: string) {
    this.db.prepare('UPDATE games SET status = ? WHERE id = ?').run(status, game.id)
  }

  private newCode(): string {
    for (;;) {
      let code = ''
      for (let i = 0; i < 4; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)]
      if (!this.games.has(code) && !this.db.prepare('SELECT 1 FROM games WHERE code = ?').get(code)) return code
    }
  }

  // Total de points cumulés sur les parties déjà terminées (base du niveau du joueur, cf. level.ts
  // côté client). Figé au moment où le joueur rejoint cette partie : le niveau affiché en lobby/en jeu
  // ne bouge pas pendant la partie en cours, il se met à jour au podium suivant.
  private totalScoreOf(userId: number): number {
    return (
      this.db
        .prepare(
          `SELECT COALESCE(SUM(gp.score), 0) AS total FROM game_players gp
           JOIN games g ON g.id = gp.game_id
           WHERE gp.user_id = ? AND g.status = 'finished'`
        )
        .get(userId) as { total: number }
    ).total
  }

  private addPlayer(game: LiveGame, user: { id: number; pseudo: string; avatar?: string }) {
    this.db
      .prepare('INSERT OR IGNORE INTO game_players (game_id, user_id) VALUES (?, ?)')
      .run(game.id, user.id)
    if (!game.players.has(user.id)) {
      const streakRow = this.db.prepare('SELECT win_streak AS winStreak FROM users WHERE id = ?').get(user.id) as
        | { winStreak: number }
        | undefined
      game.players.set(user.id, {
        userId: user.id,
        pseudo: user.pseudo,
        avatar: user.avatar ?? user.pseudo,
        score: 0,
        connected: true,
        winStreak: streakRow?.winStreak ?? 0,
        totalScore: this.totalScoreOf(user.id),
        streak: 0,
      })
      const totalCorrect = (
        this.db
          .prepare(
            `SELECT COUNT(*) AS c FROM answers WHERE user_id = ? AND status IN ('auto_validated', 'vote_validated')`
          )
          .get(user.id) as { c: number }
      ).c
      const unlockedRows = this.db
        .prepare('SELECT achievement_key FROM player_achievements WHERE user_id = ?')
        .all(user.id) as { achievement_key: string }[]
      game.achievementState.set(user.id, {
        totalCorrect,
        currentStreak: 0,
        gameCorrect: 0,
        gameWrong: 0,
        gameSteals: 0,
        unlocked: new Set(unlockedRows.map((r) => r.achievement_key)),
      })
    }
    this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
  }

  // Compteurs de série/total cumulés par joueur (carrière, cf. player_achievements) : mis à jour
  // ici plutôt que dans finalizeQuestion/resolveVote directement, car une réponse ambiguë n'est
  // tranchée correct/incorrect qu'à la résolution du vote (voir resolveVote).
  private applyAchievementResult(
    game: LiveGame,
    userId: number,
    correct: boolean,
    responseMs?: number,
    extra?: Partial<AchievementProgress>
  ) {
    const state = game.achievementState.get(userId)
    if (!state) return
    state.currentStreak = correct ? state.currentStreak + 1 : 0
    if (correct) {
      state.totalCorrect += 1
      state.gameCorrect += 1
    } else {
      state.gameWrong += 1
    }
    this.unlockAchievements(game, userId, {
      ...state,
      lastCorrectResponseMs: correct ? responseMs : undefined,
      ...extra,
    })
  }

  // Déblocage hors réponse (joker utilisé, pari gagné…) : mêmes compteurs, plus les drapeaux fournis.
  private applyAchievementFlags(game: LiveGame, userId: number, extra: Partial<AchievementProgress>) {
    const state = game.achievementState.get(userId)
    if (!state) return
    this.unlockAchievements(game, userId, { ...state, ...extra })
  }

  // Hauts faits de fin de partie : victoire, série de victoires et compteurs carrière (parties
  // terminées, victoires, victoires du mode, XP) relus en base APRÈS la persistance des ranks et
  // du statut 'finished', pour que la partie qui vient de se terminer compte. Appelé pour TOUS les
  // joueurs classés (les hauts faits de volume concernent aussi les perdants).
  private applyGameEndAchievements(
    game: LiveGame,
    r: { userId: number; rank: number; score: number; winStreak: number; totalScore: number },
    soloGame: boolean
  ) {
    const state = game.achievementState.get(r.userId)
    if (!state) return
    const won = r.rank === 1
    const career = this.db
      .prepare(
        `SELECT COUNT(*) AS games,
                COALESCE(SUM(CASE WHEN gp.rank = 1 THEN 1 ELSE 0 END), 0) AS wins,
                COALESCE(SUM(CASE WHEN gp.rank = 1 AND g.mode = ? THEN 1 ELSE 0 END), 0) AS modeWins
         FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.status = 'finished'`
      )
      .get(game.mode, r.userId) as { games: number; wins: number; modeWins: number }
    // Les parties plateau/chrono gardent le jokerConfig par défaut alors que les jokers n'y sont
    // pas jouables (useJoker exige le statut 'question') : « Puriste » n'y aurait aucun mérite.
    const jokersAvailable =
      (game.mode === 'normal' || game.mode === 'survival') &&
      Object.values(game.jokerConfig).some((n) => (n ?? 0) > 0)
    const usedAnyJoker = Object.values(game.jokerUses.get(r.userId) ?? {}).some((n) => (n ?? 0) > 0)
    this.unlockAchievements(game, r.userId, {
      ...state,
      won,
      winStreak: won && !soloGame ? r.winStreak : undefined,
      totalGames: career.games,
      totalWins: career.wins,
      modeWins: career.modeWins,
      totalScore: r.totalScore + r.score,
      perfectGame:
        game.mode === 'normal' &&
        state.gameWrong === 0 &&
        state.gameCorrect >= game.questions.length &&
        game.questions.length >= PERFECT_GAME_MIN_QUESTIONS,
      flawlessWin: won && game.mode === 'survival' && (game.lives.get(r.userId) ?? 0) >= game.livesTotal,
      noJokerWin: won && jokersAvailable && !usedAnyJoker,
      clockRemainingRatio:
        won && game.mode === 'clock' && game.clockInitialMs
          ? (game.clock?.remainingMs.get(r.userId) ?? 0) / game.clockInitialMs
          : undefined,
    })
  }

  private unlockAchievements(game: LiveGame, userId: number, progress: AchievementProgress) {
    const state = game.achievementState.get(userId)
    const player = game.players.get(userId)
    if (!state || !player) return
    const unlocked = checkNewlyUnlocked({ mode: game.mode, ...progress }, state.unlocked)
    if (unlocked.length === 0) return
    const insert = this.db.prepare(
      'INSERT INTO player_achievements (user_id, achievement_key, game_id) VALUES (?, ?, ?)'
    )
    for (const a of unlocked) {
      state.unlocked.add(a.key)
      insert.run(userId, a.key, game.id)
      this.send(game.code, 'achievement:unlocked', {
        userId,
        pseudo: player.pseudo,
        avatar: player.avatar,
        key: a.key,
        label: a.label,
        emoji: a.emoji,
        tier: a.tier,
      })
    }
  }

  createGame(
    user: { id: number; pseudo: string; avatar?: string },
    theme: string,
    numQuestions: number,
    mode: GameMode = 'normal',
    lives?: number,
    jokerConfig?: Partial<Record<JokerId, number>>,
    boardThemes?: string[],
    boardSize?: string,
    clockPreset?: string
  ): { code: string } {
    const t = theme.trim()
    const randomTheme = !t
    const displayTheme = randomTheme ? 'Culture générale' : t
    const themeNormalized = normalizeText(displayTheme)
    let n = 0
    let survivalLives = 0
    let chosenBoardThemes: BoardThemeDef[] = []
    let boardPreset: BoardPreset | undefined
    let clockInitialMs: number | undefined
    if (mode === 'survival') {
      if (!Number.isFinite(lives) || lives! < SURVIVAL_MIN_LIVES || lives! > SURVIVAL_MAX_LIVES) {
        throw new Error(`Nombre de vies entre ${SURVIVAL_MIN_LIVES} et ${SURVIVAL_MAX_LIVES}.`)
      }
      survivalLives = Math.floor(lives!)
    } else if (mode === 'board') {
      // Ni numQuestions ni lives ne s'appliquent au mode plateau. Configurables : la taille du
      // plateau (clé de preset fermée — cf. BOARD_PRESETS — qui fixe le nombre de cases, leur
      // distribution et le plafond de banque) et les thèmes des cases à question : 1 à
      // BOARD_MAX_THEMES libellés libres (les presets de BOARD_THEMES par défaut), dédoublonnés
      // par clé normalisée, dans l'ordre fourni par l'hôte.
      const presetKey = boardSize === undefined ? DEFAULT_BOARD_PRESET : (boardSize as BoardPresetKey)
      boardPreset = BOARD_PRESETS[presetKey]
      if (!boardPreset) throw new Error('Taille de plateau inconnue.')
      const labels = boardThemes === undefined ? BOARD_THEMES.map((k) => BOARD_THEME_LABELS[k]) : boardThemes
      for (const raw of labels) {
        const label = String(raw).trim()
        const key = normalizeText(label)
        if (!key) throw new Error('Thème de plateau vide.')
        if (label.length > BOARD_THEME_LABEL_MAX)
          throw new Error(`Thème de plateau trop long (${BOARD_THEME_LABEL_MAX} caractères max).`)
        if (chosenBoardThemes.some((d) => d.key === key)) continue
        chosenBoardThemes.push({ key, label: BOARD_THEME_LABELS[key] ?? label })
      }
      if (chosenBoardThemes.length === 0) throw new Error('Choisissez au moins un thème de plateau.')
      if (chosenBoardThemes.length > BOARD_MAX_THEMES)
        throw new Error(`Au plus ${BOARD_MAX_THEMES} thèmes de plateau.`)
    } else if (mode === 'clock') {
      // Ni numQuestions ni lives : seul se configure la banque de temps de départ, par preset
      // fermé (comme la taille du plateau).
      const key = clockPreset === undefined ? DEFAULT_CLOCK_PRESET : clockPreset
      clockInitialMs = CLOCK_PRESETS[key]
      if (!clockInitialMs) throw new Error('Durée de chrono inconnue.')
    } else {
      n = Math.floor(numQuestions)
      if (!Number.isFinite(n) || n < 1 || n > 20) throw new Error('Nombre de questions entre 1 et 20.')
    }
    const jokerSource =
      jokerConfig ?? Object.fromEntries((Object.keys(JOKERS) as JokerId[]).map((id) => [id, JOKERS[id].defaultUses]))
    const config: Partial<Record<JokerId, number>> = {}
    for (const [id, count] of Object.entries(jokerSource) as [JokerId, number][]) {
      const def = JOKERS[id]
      if (!def) throw new Error('Bonus inconnu.')
      const c = Math.floor(count)
      if (!Number.isFinite(c) || c < 0 || c > def.maxUses)
        throw new Error(`Nombre de bonus « ${def.label} » entre 0 et ${def.maxUses}.`)
      if (c > 0) config[id] = c
    }
    const code = this.newCode()
    const res = this.db
      .prepare(
        "INSERT INTO games (code, theme, theme_normalized, host_user_id, status, num_questions, mode, initial_ms, lives, jokers_config) VALUES (?, ?, ?, ?, 'lobby', ?, ?, ?, ?, ?)"
      )
      .run(code, displayTheme, themeNormalized, user.id, n, mode, clockInitialMs ?? null, survivalLives || null, JSON.stringify(config))
    const game: LiveGame = {
      id: Number(res.lastInsertRowid),
      code,
      theme: displayTheme,
      themeNormalized,
      randomTheme,
      hostUserId: user.id,
      status: 'lobby',
      mode,
      numQuestions: n,
      livesTotal: survivalLives,
      questions: [],
      players: new Map(),
      currentIndex: -1,
      questionStartedAt: 0,
      answers: new Map(),
      forfeited: new Set(),
      extraTimeMs: 0,
      lives: new Map(),
      eliminated: new Map(),
      activeVotes: new Map(),
      achievementState: new Map(),
      pendingJokers: new Map(),
      rarityBets: new Set(),
      jokerUses: new Map(),
      jokerConfig: config,
      lastActivityAt: this.now(),
      nextQuestionIdx: 0,
    }
    if (mode === 'board') {
      game.boardThemes = chosenBoardThemes
      game.boardPreset = boardPreset
      game.boardThemePools = new Map(chosenBoardThemes.map((d) => [d.key, []]))
      game.boardThemePending = new Map()
      game.boardSeenFacts = new Set()
      game.boardSeenAnswers = new Set()
    }
    if (mode === 'clock') game.clockInitialMs = clockInitialMs
    this.games.set(code, game)
    this.addPlayer(game, user)
    // La génération n'est PAS déclenchée ici (le lobby s'affiche immédiatement, l'écran
    // d'attente de startGame est partagé par tous les joueurs)… sauf en mode plateau, où les
    // pools de thème sont préchauffés en arrière-plan dès le lobby : le temps que les joueurs
    // rejoignent couvre tout ou partie de la génération, et le lancement n'attend que le
    // reliquat. Best-effort : un échec ici est retenté par runGeneration au lancement.
    if (mode === 'board') {
      this.ensureNextBatch(game).catch(() => {})
      for (const p of this.fillBoardPools(game)) p.catch(() => {})
    }
    // Même préchauffage pour le mode chrono : le premier lot de la file commune se génère
    // pendant la phase lobby.
    if (mode === 'clock') this.ensureNextBatch(game).catch(() => {})
    return { code }
  }

  private recentExclusions(game: { themeNormalized: string; randomTheme: boolean }): ExcludeHistory {
    const factRows = this.db
      .prepare(`SELECT fact_key AS factKey FROM questions WHERE fact_key != '' ORDER BY id DESC LIMIT ?`)
      .all(FACT_EXCLUDE_WINDOW) as { factKey: string }[]
    // Décloisonnement : les faits et réponses des défis quotidiens comptent aussi comme déjà
    // posés, sinon une partie peut resservir une question du défi du jour.
    const dailyFactRows = this.db
      .prepare(`SELECT fact_key AS factKey FROM daily_questions WHERE fact_key != '' ORDER BY id DESC LIMIT ?`)
      .all(FACT_EXCLUDE_WINDOW) as { factKey: string }[]
    const factKeys = [...new Set([...factRows, ...dailyFactRows].map((r) => r.factKey))]
    const dailyAnswers = (
      this.db
        .prepare(`SELECT answer, accepted FROM daily_questions ORDER BY id DESC LIMIT ?`)
        .all(DAILY_ANSWER_WINDOW) as { answer: string; accepted: string }[]
    ).flatMap((r) => [r.answer, ...(JSON.parse(r.accepted) as string[])].map(normalizeText))
    // Fenêtre GLOBALE de réponses, tous modes confondus (normal, survie, plateau — pools de
    // thème inclus) : une réponse sortie récemment dans n'importe quel mode ne doit ressortir
    // dans aucun autre. Fenêtrée par domaine (un domaine très joué ne doit pas monopoliser le
    // budget d'exclusion), avec détection des domaines surreprésentés pour demander au modèle
    // d'équilibrer en « Culture générale ».
    const rows = this.db
      .prepare(
        `SELECT answer_normalized AS answer, accepted, domain FROM questions
         WHERE answer_normalized != '' ORDER BY id DESC LIMIT ?`
      )
      .all(ANSWER_SCAN_WINDOW) as { answer: string; accepted: string; domain: string }[]
    // La fenêtre par domaine compte des questions (réponse canonique + variantes acceptées).
    // La liste produite reste triée de la plus récente à la plus ancienne tous domaines
    // confondus : son début sert de zone « récente » intouchable au fallback de generateRound
    // et de tête de liste pour le prompt (capé à MAX_PROMPT_EXCLUDE).
    const perDomainCount = new Map<string, number>()
    const globalAnswers: string[] = []
    for (const r of rows) {
      const count = perDomainCount.get(r.domain) ?? 0
      if (count >= ANSWERS_PER_DOMAIN) continue
      perDomainCount.set(r.domain, count + 1)
      globalAnswers.push(r.answer, ...(JSON.parse(r.accepted) as string[]).map(normalizeText))
    }
    if (!game.randomTheme) {
      // Thème imposé : fenêtre par thème plus profonde en tête (les collisions y sont les plus
      // probables, elle reste prioritaire dans le prompt et la zone « récente » du fallback),
      // puis la fenêtre globale ci-dessus pour le décloisonnement entre modes.
      const themeRows = this.db
        .prepare(
          `SELECT q.answer_normalized AS answer, q.accepted AS accepted
           FROM questions q JOIN games g ON g.id = q.game_id
           WHERE g.theme_normalized = ? AND q.answer_normalized != ''
           ORDER BY q.id DESC LIMIT ?`
        )
        .all(game.themeNormalized, ANSWER_THEME_WINDOW) as { answer: string; accepted: string }[]
      // Réponse canonique + variantes acceptées : « Corse » compte comme doublon de « La Corse ».
      const themeAnswers = themeRows.flatMap((r) => [
        r.answer,
        ...(JSON.parse(r.accepted) as string[]).map(normalizeText),
      ])
      return { factKeys, answers: [...new Set([...themeAnswers, ...dailyAnswers, ...globalAnswers])] }
    }
    const answers = [...new Set([...globalAnswers, ...dailyAnswers])]
    const domainCounts = new Map<string, number>()
    for (const r of rows.filter((x) => x.domain).slice(0, OVERUSED_DOMAIN_SAMPLE)) {
      domainCounts.set(r.domain, (domainCounts.get(r.domain) ?? 0) + 1)
    }
    const overusedDomains = [...domainCounts.entries()]
      .filter(([, count]) => count >= OVERUSED_DOMAIN_THRESHOLD)
      .map(([domain]) => domain)
    return overusedDomains.length ? { factKeys, answers, overusedDomains } : { factKeys, answers }
  }

  private runGeneration(game: LiveGame) {
    game.status = 'generating'
    game.error = undefined
    this.updateDbStatus(game, 'generating')
    this.send(game.code, 'generation:status', { status: 'generating' })
    const fail = (err: unknown) => {
      if (!this.isLive(game)) return
      game.status = 'failed'
      game.error = err instanceof Error ? err.message : String(err)
      this.updateDbStatus(game, 'failed')
      this.send(game.code, 'generation:status', { status: 'failed', error: game.error })
    }
    if (game.mode === 'board') {
      // Les pools de thème sont indispensables dès les premiers tours : le lancement attend leur
      // remplissage initial (un pool en échec = questions de ce thème sautées, réassort retenté
      // en cours de partie). Grâce au préchauffage lancé à la création du lobby (createGame),
      // fillBoardPools ne relance que les pools encore vides ou en cours — souvent rien à
      // attendre. Le premier lot de runs n'est consommé qu'en fin de partie : généré en
      // parallèle sans bloquer (la pause de run couvre une file encore vide).
      this.ensureNextBatch(game).catch(() => {})
      Promise.allSettled(this.fillBoardPools(game)).then(
        (results) => {
          if (!this.isLive(game)) return
          if (results.every((r) => r.status === 'rejected')) {
            fail((results[0] as PromiseRejectedResult).reason)
            return
          }
          this.beginQuestions(game)
        }
      )
      return
    }
    if (game.mode === 'clock') {
      // File commune préchauffée dès le lobby (createGame) : si le premier lot est déjà arrivé,
      // la partie démarre sans attendre ; sinon on attend la génération en cours — ou on la
      // relance si le préchauffage a échoué (ensureNextBatch dédoublonne via pendingBatch).
      const ready = game.questions.length > 0 ? Promise.resolve() : this.ensureNextBatch(game)
      ready
        .then(() => {
          if (!this.isLive(game)) return
          this.beginQuestions(game)
        })
        .catch(fail)
      return
    }
    const n = game.mode === 'survival' ? SURVIVAL_BATCH_SIZE : game.numQuestions
    const exclude = this.recentExclusions(game)
    this.opts
      .generate(game.randomTheme ? null : game.theme, n, exclude, ...(game.mode === 'normal' ? [false, true] : []))
      .then((qs) => {
        if (!this.isLive(game)) return
        this.appendQuestions(game, qs)
        this.beginQuestions(game)
      })
      .catch(fail)
  }

  // Génération initiale terminée : passe la partie en jeu (question 0). Séparé de runGeneration
  // pour rester le point d'entrée commun à startGame (lancement depuis le lobby) et à
  // retryGeneration (relance directe après un échec de génération).
  private beginQuestions(game: LiveGame) {
    this.updateDbStatus(game, 'playing')
    if (game.mode === 'survival') {
      for (const p of game.players.values()) game.lives.set(p.userId, game.livesTotal)
    }
    if (game.mode === 'board') {
      this.startBoardPhase(game)
      return
    }
    if (game.mode === 'clock') {
      this.startClockPhase(game)
      return
    }
    this.startQuestion(game, 0)
  }

  private appendQuestions(game: LiveGame, qs: GeneratedQuestion[]) {
    if (game.mode === 'normal') {
      this.db.prepare('DELETE FROM questions WHERE game_id = ?').run(game.id)
      game.nextQuestionIdx = 0
    }
    game.questions.push(...this.persistQuestions(game, qs, false))
  }

  // Persiste des questions générées (idx séquentiel partagé entre la file runs et les pools de
  // thème du mode plateau) et retourne les entrées prêtes à l'emploi. En mode plateau, les
  // générations parallèles (pools + lot runs) peuvent produire les mêmes faits/réponses : les
  // remplissages de pools passent dedupe=true et écartent ce que la partie a déjà persisté. La
  // file des runs, elle, ne déduplique JAMAIS (dedupe=false) : un lot filtré à vide affamerait la
  // boucle pause/reprise des runs (pauseRun compte sur la croissance de la file pour reprendre) —
  // elle se contente d'enregistrer ses faits/réponses pour que les pools suivants les évitent.
  private persistQuestions(game: LiveGame, qs: GeneratedQuestion[], dedupe: boolean) {
    const insert = this.db.prepare(
      'INSERT INTO questions (game_id, idx, text, answer, accepted, fact_key, answer_normalized, domain, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    const added: { id: number; text: string; answer: string; accepted: string[] }[] = []
    for (const q of qs) {
      const fact = normalizeText(q.factKey ?? '')
      if (game.mode === 'board') {
        const variants = [q.answer, ...q.accepted].map(normalizeText).filter(Boolean)
        if (dedupe && ((fact && game.boardSeenFacts!.has(fact)) || variants.some((v) => game.boardSeenAnswers!.has(v)))) {
          continue
        }
        if (fact) game.boardSeenFacts!.add(fact)
        for (const v of variants) game.boardSeenAnswers!.add(v)
      }
      const r = insert.run(
        game.id,
        game.nextQuestionIdx,
        q.text,
        q.answer,
        JSON.stringify(q.accepted),
        fact,
        normalizeText(q.answer),
        q.domain ?? '',
        q.imageUrl ?? ''
      )
      game.nextQuestionIdx += 1
      added.push({ id: Number(r.lastInsertRowid), ...q })
    }
    return added
  }

  // Remplissage initial des pools de thème, appelé à la création du lobby (préchauffage) puis au
  // lancement : un pool déjà au niveau n'est pas régénéré, un pool en cours de remplissage est
  // attendu (refillThemePool dédoublonne via boardThemePending), un pool vide est (re)lancé.
  private fillBoardPools(game: LiveGame): Promise<void>[] {
    const themes = game.boardThemes!
    // Moins de thèmes = plus d'atterrissages par pool : taille initiale proportionnelle au nombre
    // de cases servies par chaque pool, bornée pour garder le préchauffage raisonnable.
    const initial = Math.min(
      8,
      Math.max(BOARD_THEME_POOL_INITIAL, Math.ceil(game.boardPreset!.questionTileCount / themes.length))
    )
    return themes.map((d) =>
      game.boardThemePools!.get(d.key)!.length >= initial ? Promise.resolve() : this.refillThemePool(game, d.key, initial)
    )
  }

  // Réassort (ou remplissage initial) du pool de questions d'un thème de case, dédoublonné par
  // thème via boardThemePending. Les appels de fond sont best-effort (catch chez l'appelant).
  private refillThemePool(game: LiveGame, theme: BoardTheme, n: number): Promise<void> {
    const pending = game.boardThemePending!
    const existing = pending.get(theme)
    if (existing) return existing
    // La clé du thème EST le libellé normalisé : la fenêtre anti-répétition par thème
    // (ANSWER_THEME_WINDOW) fonctionne donc aussi pour les thèmes libres.
    const label = game.boardThemes!.find((d) => d.key === theme)!.label
    const exclude = this.recentExclusions({ themeNormalized: theme, randomTheme: false })
    const promise = this.opts
      .generate(label, n, exclude, true)
      .then((qs) => {
        if (!this.isLive(game)) return
        game.boardThemePools!.get(theme)!.push(...this.persistQuestions(game, qs, true))
      })
      .finally(() => {
        pending.delete(theme)
      })
    pending.set(theme, promise)
    return promise
  }

  private ensureNextBatch(game: LiveGame): Promise<void> {
    if (game.pendingBatch) return game.pendingBatch
    const exclude = this.recentExclusions(game)
    // Modes plateau et chrono : génération « rapide » (énoncés courts, réponses en 1-2 mots non
    // ambiguës) — il n'y a pas de vote de repêchage dans ces modes, seul isMatch tranche.
    const promise = this.opts
      .generate(game.randomTheme ? null : game.theme, SURVIVAL_BATCH_SIZE, exclude, ...(game.mode === 'board' || game.mode === 'clock' ? [true] : []))
      .then((qs) => {
        this.appendQuestions(game, qs)
      })
      .catch((err: unknown) => {
        game.error = err instanceof Error ? err.message : String(err)
        throw err
      })
      .finally(() => {
        game.pendingBatch = undefined
      })
    game.pendingBatch = promise
    return promise
  }

  private awaitNextBatch(game: LiveGame, idx: number) {
    game.status = 'generating'
    this.updateDbStatus(game, 'generating')
    this.send(game.code, 'generation:status', { status: 'generating' })
    this.ensureNextBatch(game)
      .then(() => {
        if (!this.isLive(game)) return
        this.startQuestion(game, idx)
      })
      .catch((err: unknown) => {
        if (!this.isLive(game)) return
        game.status = 'failed'
        game.error = err instanceof Error ? err.message : String(err)
        this.updateDbStatus(game, 'failed')
        this.send(game.code, 'generation:status', { status: 'failed', error: game.error })
      })
  }

  retryGeneration(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'failed') throw new Error('La génération n’a pas échoué.')
    if (game.mode === 'board' && game.run) {
      game.error = undefined
      this.waitForRunBatch(game)
      return
    }
    // Échec de réassort en pleine partie chrono (file épuisée + génération plantée) : relance la
    // génération, la reprise (resumeClock) remettra la partie en jeu.
    if (game.mode === 'clock' && game.clock) {
      game.error = undefined
      this.waitForClockBatch(game)
      return
    }
    if (game.mode === 'survival' && game.currentIndex >= 0) {
      this.awaitNextBatch(game, game.currentIndex + 1)
      return
    }
    this.runGeneration(game)
  }

  joinGame(user: { id: number; pseudo: string; avatar?: string }, code: string) {
    const game = this.mustGet(code)
    if (game.players.has(user.id)) {
      const p = game.players.get(user.id)!
      p.connected = true
      this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
      return
    }
    if (game.status !== 'lobby' && game.status !== 'generating') {
      throw new Error('La partie a déjà commencé.')
    }
    if (game.mode === 'board' && game.players.size >= BOARD_MAX_PLAYERS) {
      throw new Error(`Cette partie est complète (${BOARD_MAX_PLAYERS} joueurs max).`)
    }
    this.addPlayer(game, user)
  }

  startGame(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'lobby') throw new Error('La partie ne peut pas démarrer.')
    if (game.players.size < 2) {
      throw new Error('Il faut au moins 2 joueurs pour lancer la partie.')
    }
    // Le lancement déclenche la génération : tout le monde voit l'écran d'attente, puis la
    // partie démarre automatiquement (beginQuestions) une fois les questions prêtes.
    this.runGeneration(game)
  }

  private startQuestion(game: LiveGame, idx: number) {
    if (game.mode === 'survival' && idx >= game.questions.length) {
      this.awaitNextBatch(game, idx)
      return
    }
    game.currentIndex = idx
    game.status = 'question'
    game.answers = new Map()
    game.forfeited = new Set()
    game.pendingJokers = new Map()
    game.rarityBets = new Set()
    game.extraTimeMs = 0
    game.questionStartedAt = this.now()
    const q = game.questions[idx]
    this.send(game.code, 'question:start', {
      index: idx,
      total: game.questions.length,
      text: q.text,
      durationMs: this.questionMs,
      ...(q.imageUrl && { imageUrl: q.imageUrl }),
      ...(game.mode === 'survival' && { playerLives: this.playerLivesView(game) }),
    })
    clearTimeout(game.timer)
    game.timer = setTimeout(() => this.endQuestion(game.code), this.questionMs)
    game.timer.unref?.()
    if (game.mode === 'survival' && idx >= game.questions.length - 2) {
      this.ensureNextBatch(game).catch(() => {})
    }
  }

  submitAnswer(userId: number, code: string, text: string) {
    const game = this.mustGet(code)
    if (game.status !== 'question') throw new Error('Pas de question en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    if (game.answers.has(userId)) throw new Error('Vous avez déjà répondu.')
    if (game.mode === 'survival' && game.eliminated.has(userId)) throw new Error('Vous avez été éliminé.')
    const cap = this.questionMs + game.extraTimeMs
    const responseMs = Math.min(Math.max(0, this.now() - game.questionStartedAt), cap)
    game.answers.set(userId, { text: text.trim(), responseMs, status: 'pending', points: 0 })
    this.send(code, 'answer:received', { userId, answeredCount: game.answers.size, playerCount: this.livingCount(game) })
    if (game.mode === 'survival') {
      if (this.allLivingAnswered(game)) this.endQuestion(code)
    } else if (game.answers.size >= game.players.size) {
      this.endQuestion(code)
    }
  }

  useJoker(userId: number, code: string, jokerId: JokerId) {
    const game = this.mustGet(code)
    if (game.status !== 'question') throw new Error('Pas de question en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    if (game.mode === 'survival' && game.eliminated.has(userId)) throw new Error('Vous avez été éliminé.')
    if (game.answers.has(userId)) throw new Error('Vous avez déjà répondu.')
    const def = JOKERS[jokerId]
    if (!def) throw new Error('Joker inconnu.')
    const maxUses = game.jokerConfig[jokerId] ?? 0
    if (maxUses <= 0) throw new Error('Ce bonus n’est pas activé pour cette partie.')
    const uses = game.jokerUses.get(userId) ?? {}
    const used = uses[jokerId] ?? 0
    if (used >= maxUses) throw new Error('Plus d’utilisations disponibles pour ce joker.')
    if (jokerId === 'extra_time') {
      uses[jokerId] = used + 1
      game.jokerUses.set(userId, uses)
      this.applyAchievementFlags(game, userId, { jokerUsed: true })
      game.extraTimeMs += EXTRA_TIME_MS
      clearTimeout(game.timer)
      const remainingMs = Math.max(0, this.questionMs + game.extraTimeMs - (this.now() - game.questionStartedAt))
      game.timer = setTimeout(() => this.endQuestion(game.code), remainingMs)
      game.timer.unref?.()
      this.send(game.code, 'question:time_extended', { remainingMs, totalMs: this.questionMs + game.extraTimeMs })
      this.send(game.code, 'joker:used', { jokerId, usesLeft: maxUses - uses[jokerId] }, userId)
      return
    }
    if (jokerId === 'lone_wolf') {
      if (game.mode !== 'normal') throw new Error('Ce bonus n’est disponible qu’en mode normal.')
      uses[jokerId] = used + 1
      game.jokerUses.set(userId, uses)
      this.applyAchievementFlags(game, userId, { jokerUsed: true })
      // Pari indépendant des jokers « pending » : réglé après résolution des votes (settleRarityBonuses),
      // et cumulable avec « Première lettre ». Aucun indice révélé, donc aucune pénalité.
      game.rarityBets.add(userId)
      this.send(game.code, 'joker:used', { jokerId, usesLeft: maxUses - uses[jokerId] }, userId)
      return
    }
    if (game.pendingJokers.has(userId)) throw new Error('Un joker est déjà actif sur cette question.')
    uses[jokerId] = used + 1
    game.jokerUses.set(userId, uses)
    this.applyAchievementFlags(game, userId, { jokerUsed: true })
    game.pendingJokers.set(userId, jokerId)
    const q = game.questions[game.currentIndex]
    const hint = activateJoker(q.answer)
    this.send(game.code, 'joker:used', { jokerId, hint, usesLeft: maxUses - uses[jokerId] }, userId)
  }

  private eliminatePlayers(game: LiveGame, userIds: number[]) {
    const order = game.eliminated.size + 1
    for (const userId of userIds) {
      const player = game.players.get(userId)!
      game.eliminated.set(userId, { order, scoreAtElimination: player.score })
    }
    this.send(game.code, 'player:eliminated', { userIds, remaining: this.livingIds(game).length })
  }

  // Retire une vie au joueur (jamais sous zéro) et renvoie le nombre de vies restantes.
  private loseLife(game: LiveGame, userId: number): number {
    const left = Math.max(0, (game.lives.get(userId) ?? game.livesTotal) - 1)
    game.lives.set(userId, left)
    return left
  }

  // Signalé par le client quand l'onglet/fenêtre passe en arrière-plan pendant
  // une question active et non répondue : pas de garantie contre un client modifié,
  // le but est la dissuasion et la visibilité sociale (party-game), pas l'inviolabilité.
  // On retombe sur le pipeline existant plutôt que d'inventer une pénalité à part :
  // forfait = réponse vide, donc -200 points, et en mode survie un cœur perdu à la
  // finalisation de la question comme pour toute réponse fausse.
  reportWindowLeft(userId: number, code: string) {
    const game = this.mustGet(code)
    if (game.mode === 'board') {
      if (game.status !== 'run') return
      const r = game.run!
      const cq = r.currentQuestion.get(userId)
      if (!cq || r.paused.has(userId) || r.finished.has(userId)) return
      const player = game.players.get(userId)
      if (!player) return
      this.send(code, 'player:forfeited', { userId, pseudo: player.pseudo, avatar: player.avatar, penalty: 'zero_points' })
      const q = game.questions[cq.idx]
      this.recordRunAnswer(game, userId, q, '', false)
      return
    }
    // Mode chrono : seul le joueur actif a quelque chose à perdre — sa question en cours est
    // traitée comme ratée (brûlée, nouvelle question servie), son chrono continue de filer.
    if (game.mode === 'clock') {
      if (game.status !== 'clock') return
      const c = game.clock!
      if (c.paused || !c.question || this.activeClockPlayer(game) !== userId) return
      const player = game.players.get(userId)
      if (!player) return
      this.send(code, 'player:forfeited', { userId, pseudo: player.pseudo, avatar: player.avatar, penalty: 'zero_points' })
      this.recordClockAnswer(game, userId, '', false, false)
      return
    }
    if (game.status !== 'question') return
    const player = game.players.get(userId)
    if (!player) return
    if (game.answers.has(userId)) return
    if (game.mode === 'survival' && game.eliminated.has(userId)) return
    game.forfeited.add(userId)
    this.send(code, 'player:forfeited', {
      userId,
      pseudo: player.pseudo,
      avatar: player.avatar,
      penalty: game.mode === 'survival' ? 'lose_heart' : 'zero_points',
    })
    this.submitAnswer(userId, code, '')
  }

  endQuestion(code: string) {
    const game = this.mustGet(code)
    if (game.status !== 'question') return
    clearTimeout(game.timer)
    const q = game.questions[game.currentIndex]
    for (const a of game.answers.values()) {
      if (!a.text) a.status = 'rejected'
      else if (isMatch(a.text, q.answer, q.accepted, getAnswerTolerance(this.db))) a.status = 'auto_validated'
    }
    this.finalizeQuestion(game)
  }

  private finalizeQuestion(game: LiveGame) {
    const q = game.questions[game.currentIndex]
    const insert = this.db.prepare(
      'INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const results: {
      userId: number
      pseudo: string
      avatar: string
      text: string
      correct: boolean | null
      points: number
      forfeited: boolean
      responseMs: number | null
      bonus: number
      streak: number
    }[] = []
    let fastest: { userId: number; pseudo: string; avatar: string; responseMs: number } | undefined
    const toVote: { userId: number; pseudo: string; avatar: string; text: string; responseMs: number }[] = []
    const correctOrder = [...game.answers.entries()]
      .filter(([, a]) => a.status === 'auto_validated')
      .sort((a, b) => a[1].responseMs - b[1].responseMs)
      .map(([userId]) => userId)
    for (const [userId, p] of game.players) {
      const a = game.answers.get(userId)
      if (a) {
        // Seul en partie : personne pour voter, on rejette directement plutôt que
        // d'ouvrir un vote qui ne se résoudra qu'au bout de this.voteMs.
        if (a.status === 'pending' && game.players.size === 1) a.status = 'rejected'
        const correct = a.status === 'pending' ? null : a.status === 'auto_validated'
        // Combo : une bonne réponse prolonge la série et ajoute un bonus de combo ; une mauvaise la
        // brise (remise à 0). Une réponse ambiguë (correct === null) laisse la série intacte : elle
        // sera prolongée ou brisée à la résolution du vote (resolveVote).
        let bonus = 0
        if (correct === true) {
          p.streak += 1
          bonus = streakBonus(p.streak)
          a.points = computePoints(correctOrder.indexOf(userId) + 1, correctOrder.length) + bonus
        } else if (correct === false) {
          p.streak = 0
          a.points = game.forfeited.has(userId) ? FORFEIT_PENALTY : 0
        } else {
          a.points = 0
        }
        if (correct !== null) {
          const jokerId = game.pendingJokers.get(userId)
          if (jokerId) {
            game.pendingJokers.delete(userId)
            if (!correct) a.points -= JOKERS[jokerId].penaltyPoints
          }
        }
        p.score += a.points
        insert.run(q.id, userId, a.text, a.status, a.responseMs, a.points)
        results.push({
          userId,
          pseudo: p.pseudo,
          avatar: p.avatar,
          text: a.text,
          correct,
          points: a.points,
          forfeited: game.forfeited.has(userId),
          responseMs: a.responseMs,
          bonus,
          streak: p.streak,
        })
        if (a.status === 'pending')
          toVote.push({ userId, pseudo: p.pseudo, avatar: p.avatar, text: a.text, responseMs: a.responseMs })
        if (correct !== null) this.applyAchievementResult(game, userId, correct, a.responseMs)
        // Réponse fausse : un cœur en moins. Une réponse ambiguë (correct === null) ne coûte
        // rien ici : elle sera tranchée à la résolution du vote (resolveVote).
        if (game.mode === 'survival' && correct === false && !game.eliminated.has(userId)) {
          this.loseLife(game, userId)
        }
        if (correct && (fastest === undefined || a.responseMs < fastest.responseMs)) {
          fastest = { userId, pseudo: p.pseudo, avatar: p.avatar, responseMs: a.responseMs }
        }
      } else {
        // Aucune réponse envoyée avant la fin du chrono : la série de combo est brisée.
        p.streak = 0
        let points = 0
        const jokerId = game.pendingJokers.get(userId)
        if (jokerId) {
          game.pendingJokers.delete(userId)
          points = -JOKERS[jokerId].penaltyPoints
          p.score += points
          insert.run(q.id, userId, '', 'rejected', 0, points)
          const elim = game.eliminated.get(userId)
          if (elim) elim.scoreAtElimination = p.score
        }
        results.push({
          userId,
          pseudo: p.pseudo,
          avatar: p.avatar,
          text: '',
          correct: false,
          points,
          forfeited: game.forfeited.has(userId),
          responseMs: null,
          bonus: 0,
          streak: 0,
        })
        this.applyAchievementResult(game, userId, false)
        // Pas de réponse avant la fin du chrono = un cœur en moins (les joueurs déjà
        // éliminés, sans réponse eux aussi, ne perdent évidemment plus rien).
        if (game.mode === 'survival' && !game.eliminated.has(userId)) {
          this.loseLife(game, userId)
        }
      }
    }
    if (game.mode === 'survival') {
      const dead = this.livingIds(game).filter((id) => (game.lives.get(id) ?? 0) <= 0)
      if (dead.length > 0) this.eliminatePlayers(game, dead)
    }
    game.status = 'reveal'
    const votes: VoteView[] = toVote.map((v) => {
      this.openVote(game, q.id, v.userId, v.pseudo, v.avatar, v.text, v.responseMs)
      return { authorUserId: v.userId, pseudo: v.pseudo, avatar: v.avatar, text: v.text, yes: 0, no: 0, voted: false }
    })
    this.send(game.code, 'question:result', {
      index: game.currentIndex,
      answer: q.answer,
      results,
      ranking: this.ranking(game),
      provisionalRanking: votes.length > 0,
      votes,
      isLast:
        game.mode === 'survival'
          ? this.livingIds(game).length <= 1
          : game.currentIndex === game.questions.length - 1,
      fastest,
      ...(game.mode === 'survival' && {
        playerLives: this.playerLivesView(game),
        survivors: this.livingIds(game),
      }),
    })
    // Sans vote ambigu, la question est déjà totalement résolue : on règle les paris « Cavalier
    // seul » ici. Sinon, ce sera fait à la clôture du dernier vote (resolveVote).
    if (game.activeVotes.size === 0) this.settleRarityBonuses(game, q.id)
    if (game.mode === 'normal' && game.currentIndex === game.questions.length - 1 && game.activeVotes.size === 0) {
      this.startAwards(game)
    }
  }

  // Règle les bonus « Cavalier seul » une fois la question TOTALEMENT résolue (plus aucun vote en
  // cours) : le nombre de bonnes réponses n'est définitif qu'à ce moment (une réponse ambiguë peut
  // devenir vote_validated). Lit le compte définitif en base (source de vérité après finalisation),
  // applique le bonus aux parieurs ayant eux-mêmes bien répondu, et émet un event par bonus.
  private settleRarityBonuses(game: LiveGame, questionId: number) {
    if (game.rarityBets.size === 0) return
    const correctCount = (
      this.db
        .prepare(
          `SELECT COUNT(*) AS c FROM answers WHERE question_id = ? AND status IN ('auto_validated', 'vote_validated')`
        )
        .get(questionId) as { c: number }
    ).c
    const bonus = loneWolfBonus(correctCount)
    for (const userId of game.rarityBets) {
      const row = this.db
        .prepare('SELECT status, points FROM answers WHERE question_id = ? AND user_id = ?')
        .get(questionId, userId) as { status: string; points: number } | undefined
      const correct = row?.status === 'auto_validated' || row?.status === 'vote_validated'
      if (!correct || bonus === 0) continue
      this.db
        .prepare('UPDATE answers SET points = ? WHERE question_id = ? AND user_id = ?')
        .run(row!.points + bonus, questionId, userId)
      const player = game.players.get(userId)
      if (player) player.score += bonus
      this.applyAchievementFlags(game, userId, { rarityWin: true })
      this.send(game.code, 'joker:rarity_bonus', {
        userId,
        pseudo: player?.pseudo,
        avatar: player?.avatar,
        bonus,
        correctCount,
        ranking: this.ranking(game),
      })
    }
    game.rarityBets = new Set()
  }

  // Réponse ambiguë : vote de tous les joueurs (hors l'auteur), en parallèle des
  // éventuels autres votes de la même question. Majorité des votes exprimés ;
  // égalité (y compris 0 vote) = réponse refusée. Bloque le passage à la question
  // suivante tant qu'il reste un vote actif (voir next()).
  private openVote(
    game: LiveGame,
    questionId: number,
    authorUserId: number,
    pseudo: string,
    avatar: string,
    text: string,
    responseMs: number
  ) {
    const timer = setTimeout(() => this.resolveVote(game, authorUserId), this.voteMs)
    timer.unref?.()
    game.activeVotes.set(authorUserId, {
      questionId,
      authorUserId,
      pseudo,
      avatar,
      text,
      responseMs,
      ballots: new Map(),
      timer,
    })
  }

  castVote(userId: number, code: string, authorUserId: number, accept: boolean) {
    const game = this.mustGet(code)
    const current = game.activeVotes.get(authorUserId)
    if (!current) throw new Error('Aucun vote en cours.')
    if (!game.players.has(userId)) throw new Error('Vous ne participez pas à cette partie.')
    if (userId === authorUserId) throw new Error('Vous ne pouvez pas voter sur votre propre réponse.')
    if (current.ballots.has(userId)) throw new Error('Vous avez déjà voté.')
    current.ballots.set(userId, accept)
    const yes = [...current.ballots.values()].filter(Boolean).length
    const no = current.ballots.size - yes
    this.send(code, 'vote:tally', { authorUserId, yes, no })
    const eligible = [...game.players.keys()].filter((id) => id !== authorUserId)
    if (eligible.every((id) => current.ballots.has(id))) this.resolveVote(game, authorUserId)
  }

  private resolveVote(game: LiveGame, authorUserId: number) {
    const current = game.activeVotes.get(authorUserId)
    if (!current) return
    clearTimeout(current.timer)
    game.activeVotes.delete(authorUserId)
    const yes = [...current.ballots.values()].filter(Boolean).length
    const no = current.ballots.size - yes
    const accepted = yes > no
    const player = game.players.get(authorUserId)
    // Combo : une réponse ambiguë finalement acceptée prolonge la série (et ajoute son bonus) ;
    // refusée, elle la brise. Réglé ici car l'issue n'était pas connue à la finalisation.
    let bonus = 0
    let points = 0
    if (accepted) {
      if (player) {
        player.streak += 1
        bonus = streakBonus(player.streak)
      }
      points = BASE_POINTS + bonus
    } else if (player) {
      player.streak = 0
    }
    const jokerId = game.pendingJokers.get(authorUserId)
    if (jokerId) {
      game.pendingJokers.delete(authorUserId)
      if (!accepted) points -= JOKERS[jokerId].penaltyPoints
    }
    this.db
      .prepare('UPDATE answers SET status = ?, points = ? WHERE question_id = ? AND user_id = ?')
      .run(accepted ? 'vote_validated' : 'rejected', points, current.questionId, authorUserId)
    if (player) player.score += points
    this.applyAchievementResult(game, authorUserId, accepted, current.responseMs, accepted ? { voteValidated: true } : undefined)
    // Réponse ambiguë finalement refusée : le cœur épargné à la finalisation saute maintenant.
    if (game.mode === 'survival' && !accepted && !game.eliminated.has(authorUserId)) {
      if (this.loseLife(game, authorUserId) <= 0) this.eliminatePlayers(game, [authorUserId])
    }
    this.send(game.code, 'vote:result', {
      authorUserId,
      pseudo: current.pseudo,
      avatar: current.avatar,
      accepted,
      yes,
      no,
      points,
      bonus,
      streak: player?.streak ?? 0,
      ranking: this.ranking(game),
      ...(game.mode === 'survival' && {
        playerLives: this.playerLivesView(game),
        survivors: this.livingIds(game),
        isLast: this.livingIds(game).length <= 1,
      }),
    })
    // Dernier vote de la question résolu : le compte des bonnes réponses est désormais définitif,
    // on peut régler les paris « Cavalier seul » (avant les awards pour que le podium les intègre).
    if (game.status === 'reveal' && game.activeVotes.size === 0) {
      this.settleRarityBonuses(game, current.questionId)
    }
    if (
      game.mode === 'normal' &&
      game.status === 'reveal' &&
      game.currentIndex === game.questions.length - 1 &&
      game.activeVotes.size === 0
    ) {
      this.startAwards(game)
    }
  }

  next(userId: number, code: string) {
    const game = this.mustGet(code)
    this.mustBeHost(game, userId)
    if (game.status !== 'reveal') throw new Error('La question n’est pas terminée.')
    if (game.activeVotes.size > 0) throw new Error('Des votes sont encore en cours sur cette question.')
    const isOver = game.mode === 'survival' ? this.livingIds(game).length <= 1 : game.currentIndex >= game.questions.length - 1
    if (isOver) this.finishGame(game)
    else this.startQuestion(game, game.currentIndex + 1)
  }

  // Reconstruit, question par question, la réponse de chaque joueur (depuis SQLite,
  // déjà persistées par finalizeQuestion) pour la revue de fin de partie.
  private reviewOf(game: LiveGame): QuestionReview[] {
    const rows = this.db
      .prepare(
        `SELECT q.idx, q.text, q.answer, a.user_id, a.text AS given, a.status, a.points
         FROM questions q LEFT JOIN answers a ON a.question_id = q.id
         WHERE q.game_id = ? ORDER BY q.idx`
      )
      .all(game.id) as {
      idx: number
      text: string
      answer: string
      user_id: number | null
      given: string | null
      status: string | null
      points: number | null
    }[]
    const questions = [...new Map(rows.map((r) => [r.idx, { text: r.text, answer: r.answer }]))].sort(
      (a, b) => a[0] - b[0]
    )
    return questions.map(([idx, q]) => ({
      index: idx,
      text: q.text,
      answer: q.answer,
      answers: [...game.players.values()].map((p) => {
        const row = rows.find((r) => r.idx === idx && r.user_id === p.userId)
        return {
          userId: p.userId,
          pseudo: p.pseudo,
          avatar: p.avatar,
          text: row?.given ?? '',
          correct: row?.status === 'auto_validated' || row?.status === 'vote_validated',
          points: row?.points ?? 0,
        }
      }),
    }))
  }

  private finishGame(game: LiveGame) {
    game.status = 'finished'
    const ranking = this.ranking(game)
    // Mode plateau : reviewOf() relirait aussi les questions générées d'avance mais jamais
    // servies (file commune, génération 3 lots en avance) — review vide, awards IA hors scope V1.
    // Mode chrono : même file générée d'avance, mais chaque question servie a bien été jouée
    // (par un seul joueur) — la revue est tronquée au curseur de consommation.
    const review =
      game.mode === 'board'
        ? []
        : game.mode === 'clock'
          ? this.reviewOf(game).filter((r) => r.index < game.clock!.cursor)
          : this.reviewOf(game)
    const upd = this.db.prepare('UPDATE game_players SET score = ?, rank = ? WHERE game_id = ? AND user_id = ?')
    // Série de victoires consécutives : +1 pour le(s) gagnant(s) (y compris ex-aequo),
    // remise à 0 pour les autres. Une partie solo (aucun adversaire) ne modifie rien.
    const updStreak = this.db.prepare('UPDATE users SET win_streak = ? WHERE id = ?')
    const soloGame = game.players.size === 1
    for (const r of ranking) {
      upd.run(r.score, r.rank, game.id, r.userId)
      if (!soloGame) {
        r.winStreak = r.rank === 1 ? r.winStreak + 1 : 0
        updStreak.run(r.winStreak, r.userId)
      }
    }
    this.updateDbStatus(game, 'finished')
    // Après la persistance des ranks et du statut : les compteurs carrière relus en base par
    // applyGameEndAchievements incluent la partie qui vient de se terminer.
    for (const r of ranking) this.applyGameEndAchievements(game, r, soloGame)
    // r.totalScore a été figé à l'arrivée du joueur dans cette partie (avant qu'elle ne soit
    // "finished"), c'est donc bien le total d'avant-partie recherché pour l'animation du podium.
    const rankingWithXp = ranking.map(({ totalScore, ...r }) => ({ ...r, xpBefore: totalScore, xpAfter: totalScore + r.score }))
    this.send(game.code, 'game:finished', { ranking: rankingWithXp, review })
    // Pas d'awards IA en mode plateau ni chrono : chaque joueur n'a répondu qu'à SES questions,
    // les données par joueur (startAwards balaie toutes les questions) seraient trompeuses.
    if (game.mode !== 'board' && game.mode !== 'clock') this.runAwards(game)
    this.games.delete(game.code)
  }

  // Lance la génération des awards (idempotent). Appelé dès le dernier reveal
  // pour masquer la latence (~7 s) pendant que les joueurs lisent les résultats ;
  // finishGame sert de filet si ce démarrage anticipé n'a pas eu lieu (mode survie).
  // Les réponses sont relues depuis SQLite (déjà persistées par finalizeQuestion) ;
  // rien n'est stocké côté awards, ils sont éphémères (émis puis oubliés).
  private startAwards(game: LiveGame) {
    const generateAwards = this.opts.generateAwards
    if (!generateAwards || game.awardsPromise) return
    const ranking = this.ranking(game)
    const rows = this.db
      .prepare(
        `SELECT q.idx, q.text, q.answer, a.user_id, a.text AS given, a.status, a.response_ms
         FROM questions q LEFT JOIN answers a ON a.question_id = q.id
         WHERE q.game_id = ? AND q.idx <= ? ORDER BY q.idx`
      )
      .all(game.id, game.currentIndex) as {
      idx: number
      text: string
      answer: string
      user_id: number | null
      given: string | null
      status: string | null
      response_ms: number | null
    }[]
    const questions = [...new Map(rows.map((r) => [r.idx, { text: r.text, answer: r.answer }]))].sort((a, b) => a[0] - b[0])
    // Ordre de cérémonie : du dernier du classement au premier.
    const players: AwardsPlayerData[] = [...ranking]
      .sort((a, b) => b.rank - a.rank)
      .map((r) => ({
        ...r,
        answers: questions.map(([idx, q]) => {
          const row = rows.find((x) => x.idx === idx && x.user_id === r.userId)
          return {
            question: q.text,
            canonical: q.answer,
            given: row?.given ?? '',
            correct: row?.status === 'auto_validated' || row?.status === 'vote_validated',
            responseMs: row?.response_ms ?? null,
          }
        }),
      }))
    const pseudoById = new Map(players.map((p) => [p.userId, p.pseudo]))
    const avatarById = new Map(players.map((p) => [p.userId, p.avatar]))
    const orderById = new Map(players.map((p, i) => [p.userId, i]))
    game.awardsPromise = generateAwards(players).then((awards) =>
      [...awards]
        .sort((a, b) => orderById.get(a.userId)! - orderById.get(b.userId)!)
        .map((a) => ({ ...a, pseudo: pseudoById.get(a.userId)!, avatar: avatarById.get(a.userId)! }))
    )
    // Marque la promesse comme gérée : si la partie n'atteint jamais finishGame,
    // un rejet ne doit pas provoquer d'unhandledRejection.
    game.awardsPromise.catch(() => {})
  }

  // Émission à la fin de partie : awards prêts (ou en cours) → awards:ready / awards:failed.
  private runAwards(game: LiveGame) {
    if (!this.opts.generateAwards) return
    this.startAwards(game)
    const code = game.code
    game.awardsPromise!
      .then((awards) => this.send(code, 'awards:ready', { awards }))
      .catch(() => this.send(code, 'awards:failed', {}))
  }

  private ranking(game: LiveGame) {
    // Mode chrono : même classement que la survie — ordre d'élimination inversé (le dernier
    // survivant gagne), score au moment de l'élimination en départage.
    if (game.mode === 'survival' || game.mode === 'clock') return this.survivalRanking(game)
    if (game.mode === 'board') return this.boardRanking(game)
    const players = [...game.players.values()]
    return players
      .slice()
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        userId: p.userId,
        pseudo: p.pseudo,
        avatar: p.avatar,
        score: p.score,
        rank: players.filter((x) => x.score > p.score).length + 1,
        winStreak: p.winStreak,
        totalScore: p.totalScore,
        streak: p.streak,
      }))
  }

  private survivalRanking(game: LiveGame) {
    const players = [...game.players.values()]
    const key = (userId: number): [number, number] => {
      const e = game.eliminated.get(userId)
      return e ? [e.order, e.scoreAtElimination] : [Infinity, Infinity]
    }
    const better = (a: number, b: number) => {
      const [oa, sa] = key(a)
      const [ob, sb] = key(b)
      return oa > ob || (oa === ob && sa > sb)
    }
    return players
      .map((p) => ({
        userId: p.userId,
        pseudo: p.pseudo,
        avatar: p.avatar,
        score: p.score,
        rank: players.filter((x) => better(x.userId, p.userId)).length + 1,
        winStreak: p.winStreak,
        totalScore: p.totalScore,
        streak: p.streak,
      }))
      .sort((a, b) => a.rank - b.rank)
  }

  setConnected(userId: number, code: string, connected: boolean) {
    const game = this.games.get(code)
    const p = game?.players.get(userId)
    if (!game || !p) return
    p.connected = connected
    this.send(game.code, 'lobby:update', { players: [...game.players.values()] })
    // Déconnexion pendant son propre tour de plateau : lancer automatiquement, immédiatement
    // (pas d'attente des 15 s d'anti-AFK), pour ne jamais bloquer la table.
    if (!connected && game.status === 'board' && game.board!.phase === 'roll' && this.activeBoardPlayer(game) === userId) {
      this.rollDice(game, userId, true)
    }
  }

  // --- Mode plateau -----------------------------------------------------------------------

  private startBoardPhase(game: LiveGame) {
    const tiles = generateBoard(game.boardThemes!.map((d) => d.key), game.boardPreset!, this.rng)
    const turnOrder = shuffle([...game.players.keys()], this.rng)
    game.board = {
      tiles,
      positions: new Map(turnOrder.map((id) => [id, START_POS])),
      timeBanks: new Map(turnOrder.map((id) => [id, BASE_TIME_MS])),
      turnOrder,
      currentTurnIdx: 0,
      finishedOrder: [],
      phase: 'roll',
      phaseSeq: 0,
    }
    game.status = 'board'
    // Génération à la volée pendant que les joueurs lancent le dé : temps masqué, gratuit.
    this.ensureBoardAhead(game, BOARD_BATCHES_AHEAD)
    this.armTurn(game)
  }

  // Chaîne batchesAhead générations successives en tâche de fond (ensureNextBatch dédoublonne
  // déjà les appels concurrents via pendingBatch). Best-effort : un échec ici n'interrompt rien,
  // la vraie gestion d'erreur a lieu à la consommation (waitForRunBatch, cf. file vide en run).
  private ensureBoardAhead(game: LiveGame, batchesAhead: number) {
    if (batchesAhead <= 0) return
    this.ensureNextBatch(game)
      .then(() => {
        if (!this.isLive(game)) return
        this.ensureBoardAhead(game, batchesAhead - 1)
      })
      .catch(() => {})
  }

  private activeBoardPlayer(game: LiveGame): number {
    const b = game.board!
    return b.turnOrder[b.currentTurnIdx]
  }

  // Passe au prochain joueur non encore arrivé (les tours des joueurs arrivés sont sautés).
  private advanceBoardTurn(game: LiveGame) {
    const b = game.board!
    const n = b.turnOrder.length
    for (let i = 0; i < n; i++) {
      b.currentTurnIdx = (b.currentTurnIdx + 1) % n
      if (!b.finishedOrder.includes(b.turnOrder[b.currentTurnIdx])) return
    }
  }

  private armTurn(game: LiveGame) {
    const b = game.board!
    clearTimeout(b.rollTimer)
    const userId = this.activeBoardPlayer(game)
    const player = game.players.get(userId)!
    b.rollDeadline = this.now() + BOARD_ROLL_TIMEOUT_MS
    this.send(game.code, 'board:turn', { userId, deadline: b.rollDeadline })
    // Joueur déconnecté : lancer automatique immédiat, pas d'attente des 15 s.
    if (!player.connected) {
      this.rollDice(game, userId, true)
      return
    }
    b.rollTimer = setTimeout(() => this.rollDice(game, userId, true), BOARD_ROLL_TIMEOUT_MS)
    b.rollTimer.unref?.()
  }

  rollBoard(userId: number, code: string) {
    const game = this.mustGet(code)
    if (game.status !== 'board') throw new Error('Ce n’est pas la phase plateau.')
    if (game.board!.phase !== 'roll') throw new Error('Une question est en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    if (this.activeBoardPlayer(game) !== userId) throw new Error('Ce n’est pas votre tour.')
    this.rollDice(game, userId, false)
  }

  private rollDice(game: LiveGame, userId: number, auto: boolean) {
    const b = game.board!
    clearTimeout(b.rollTimer)
    const die = 1 + (this.rng ? Math.floor(this.rng() * 6) : randomInt(6))
    const finishPos = boardFinishPos(b.tiles.length)
    const from = b.positions.get(userId) ?? START_POS
    const to = Math.min(from + die, finishPos)
    let tile: TileType | undefined
    let effect:
      | { type: TileType; deltaMs: number; targetUserId?: number; bounceTo?: number; questionTheme?: BoardTheme }
      | undefined
    let finalPos = to
    let questionTheme: BoardTheme | undefined
    if (to < finishPos) {
      tile = b.tiles[to - 1]
      const result = resolveTileEffect({
        tiles: b.tiles,
        landingPos: to,
        userId,
        timeBanks: Object.fromEntries(b.timeBanks),
        maxBankMs: game.boardPreset!.maxTimeBankMs,
        rng: this.rng,
      })
      for (const [id, ms] of Object.entries(result.timeBanks)) b.timeBanks.set(Number(id), ms)
      finalPos = result.bounceTo !== undefined ? Math.min(result.bounceTo, finishPos) : to
      questionTheme = result.questionTheme
      effect = {
        type: result.resolvedType,
        deltaMs: result.deltaMs,
        targetUserId: result.targetUserId,
        bounceTo: result.bounceTo,
        questionTheme: result.questionTheme,
      }
    }
    b.positions.set(userId, finalPos)
    this.send(game.code, 'board:rolled', {
      userId,
      die,
      from,
      to,
      tile,
      effect,
      timeBanks: Object.fromEntries(b.timeBanks),
      auto,
    })
    if (finalPos >= finishPos) {
      b.finishedOrder.push(userId)
      const rank = b.finishedOrder.length - 1
      // Bonus d'arrivée écrêté au plafond de la banque : on annonce le gain réellement appliqué.
      const before = b.timeBanks.get(userId) ?? 0
      const bonusMs = clampBank(before + finishBonus(rank), game.boardPreset!.maxTimeBankMs) - before
      if (bonusMs > 0) b.timeBanks.set(userId, before + bonusMs)
      this.send(game.code, 'board:finished_player', { userId, rank: rank + 1, bonusMs })
    }
    if (b.finishedOrder.length === b.turnOrder.length) {
      this.endBoardPhase(game)
      return
    }
    if (questionTheme !== undefined && finalPos < finishPos) {
      this.openBoardQuestion(game, userId, questionTheme)
      return
    }
    this.advanceBoardTurn(game)
    this.armTurn(game)
  }

  // --- Questions de case (sous-phases question/repêchage) ---------------------------------

  // Timer de sous-phase gardé par phaseSeq : un timer armé pour une phase déjà résolue (réponse
  // arrivée juste avant le timeout) se réveille et s'ignore.
  private armBoardPhaseTimer(game: LiveGame, ms: number, fn: (game: LiveGame) => void) {
    const b = game.board!
    clearTimeout(b.phaseTimer)
    const seq = b.phaseSeq
    b.phaseTimer = setTimeout(() => {
      if (!this.isLive(game)) return
      if (game.status !== 'board' || game.board?.phaseSeq !== seq) return
      fn(game)
    }, ms)
    b.phaseTimer.unref?.()
  }

  // Persiste une réponse résolue immédiatement, sans vote ni points par question : questions de
  // case du plateau, repêchages et réponses du mode chrono.
  private persistInstantAnswer(questionId: number, userId: number, text: string, correct: boolean, points = 0) {
    this.db
      .prepare('INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, ?, ?, ?, 0, ?)')
      .run(questionId, userId, text, correct ? 'auto_validated' : 'rejected', points)
  }

  // Atterrissage sur une case à thème : sert une question du pool. Pool vide (génération en
  // retard ou en échec) : la question est sautée, le tour passe, réassort relancé.
  private openBoardQuestion(game: LiveGame, userId: number, theme: BoardTheme) {
    const b = game.board!
    const pool = game.boardThemePools!.get(theme)!
    const q = pool.shift()
    if (pool.length <= BOARD_THEME_POOL_LOW) this.refillThemePool(game, theme, BOARD_THEME_POOL_REFILL).catch(() => {})
    if (!q) {
      this.send(game.code, 'board:question_skipped', { userId, theme })
      this.advanceBoardTurn(game)
      this.armTurn(game)
      return
    }
    b.phase = 'question'
    b.phaseSeq += 1
    b.question = { theme, q, activeUserId: userId, attempted: new Set() }
    b.phaseDeadline = this.now() + BOARD_QUESTION_MS
    this.send(game.code, 'board:question', { userId, theme, text: q.text, deadline: b.phaseDeadline })
    // Joueur actif déconnecté : pas de fenêtre morte de 20 s, repêchage immédiat.
    if (!game.players.get(userId)!.connected) {
      this.failActiveBoardAnswer(game, '')
      return
    }
    this.armBoardPhaseTimer(game, BOARD_QUESTION_MS, (g) => this.failActiveBoardAnswer(g, ''))
  }

  boardAnswer(userId: number, code: string, text: string) {
    const game = this.mustGet(code)
    if (game.status !== 'board' || game.board!.phase !== 'question') throw new Error('Pas de question en cours.')
    const bq = game.board!.question!
    if (bq.activeUserId !== userId) throw new Error('Ce n’est pas votre question.')
    const correct = isMatch(text, bq.q.answer, bq.q.accepted, getAnswerTolerance(this.db))
    this.persistInstantAnswer(bq.q.id, userId, text, correct)
    if (!correct) {
      this.applyAchievementResult(game, userId, false)
      this.failActiveBoardAnswer(game, text)
      return
    }
    const b = game.board!
    // Gain écrêté au plafond de la banque : deltaMs annonce le gain réellement appliqué.
    const before = b.timeBanks.get(userId) ?? 0
    const after = clampBank(before + QUESTION_BONUS_MS, game.boardPreset!.maxTimeBankMs)
    b.timeBanks.set(userId, after)
    this.applyAchievementResult(
      game,
      userId,
      true,
      undefined,
      after >= game.boardPreset!.maxTimeBankMs ? { bankFull: true } : undefined
    )
    this.resolveBoardQuestion(game, { activeCorrect: true, deltaMs: after - before })
  }

  // Mauvaise réponse (ou timeout, text vide) du joueur actif : ouvre le repêchage si au moins un
  // autre joueur est connecté pour tenter, sinon résout directement (réponse révélée).
  private failActiveBoardAnswer(game: LiveGame, text: string) {
    const b = game.board!
    const bq = b.question!
    const eligible = b.turnOrder.filter((id) => id !== bq.activeUserId)
    const anyConnected = eligible.some((id) => game.players.get(id)!.connected)
    if (!anyConnected) {
      this.resolveBoardQuestion(game, { activeCorrect: false })
      return
    }
    b.phase = 'steal'
    b.phaseSeq += 1
    b.phaseDeadline = this.now() + BOARD_STEAL_MS
    this.send(game.code, 'board:steal_start', {
      activeUserId: bq.activeUserId,
      activeText: text,
      theme: bq.theme,
      deadline: b.phaseDeadline,
      eligibleUserIds: eligible,
    })
    this.armBoardPhaseTimer(game, BOARD_STEAL_MS, (g) => this.resolveBoardQuestion(g, { activeCorrect: false }))
  }

  boardStealAnswer(userId: number, code: string, text: string) {
    const game = this.mustGet(code)
    if (game.status !== 'board' || game.board!.phase !== 'steal') throw new Error('Pas de repêchage en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    const b = game.board!
    const bq = b.question!
    if (userId === bq.activeUserId) throw new Error('Vous avez déjà eu votre chance.')
    if (bq.attempted.has(userId)) throw new Error('Vous avez déjà tenté votre chance.')
    bq.attempted.add(userId)
    const correct = isMatch(text, bq.q.answer, bq.q.accepted, getAnswerTolerance(this.db))
    this.persistInstantAnswer(bq.q.id, userId, text, correct)
    if (correct) {
      // Première bonne réponse : vole du temps au joueur actif et ferme la fenêtre. La course est
      // résolue par l'exécution séquentielle des handlers : le premier arrivé change la phase.
      const { stolenMs, timeBanks } = applyQuestionSteal(
        Object.fromEntries(b.timeBanks),
        bq.activeUserId,
        userId,
        game.boardPreset!.maxTimeBankMs
      )
      for (const [id, ms] of Object.entries(timeBanks)) b.timeBanks.set(Number(id), ms)
      const state = game.achievementState.get(userId)
      if (state) state.gameSteals += 1
      this.applyAchievementResult(
        game,
        userId,
        true,
        undefined,
        (b.timeBanks.get(userId) ?? 0) >= game.boardPreset!.maxTimeBankMs ? { bankFull: true } : undefined
      )
      this.resolveBoardQuestion(game, { activeCorrect: false, winnerUserId: userId, stolenMs })
      return
    }
    this.applyAchievementResult(game, userId, false)
    this.send(game.code, 'board:steal_attempted', { userId })
    const eligible = b.turnOrder.filter((id) => id !== bq.activeUserId)
    if (eligible.every((id) => bq.attempted.has(id))) {
      // Tous les repêcheurs ont épuisé leur tentative : inutile d'attendre la fin de la fenêtre.
      this.resolveBoardQuestion(game, { activeCorrect: false })
    }
  }

  // Fin de vie d'une question de case (réussite, vol ou échec général) : révèle la réponse,
  // diffuse les banques autoritaires et rend la main au tour suivant.
  private resolveBoardQuestion(
    game: LiveGame,
    outcome: { activeCorrect: boolean; deltaMs?: number; winnerUserId?: number; stolenMs?: number }
  ) {
    const b = game.board!
    const bq = b.question!
    clearTimeout(b.phaseTimer)
    b.phase = 'roll'
    b.phaseSeq += 1
    b.question = undefined
    b.phaseDeadline = undefined
    this.send(game.code, 'board:question_result', {
      theme: bq.theme,
      activeUserId: bq.activeUserId,
      activeCorrect: outcome.activeCorrect,
      winnerUserId: outcome.winnerUserId,
      deltaMs: outcome.deltaMs ?? 0,
      stolenMs: outcome.stolenMs,
      answer: bq.q.answer,
      timeBanks: Object.fromEntries(b.timeBanks),
    })
    this.advanceBoardTurn(game)
    this.armTurn(game)
  }

  private endBoardPhase(game: LiveGame) {
    const b = game.board!
    clearTimeout(b.rollTimer)
    clearTimeout(b.phaseTimer)
    const timeBanks = Object.fromEntries(b.timeBanks)
    this.send(game.code, 'board:phase_end', { timeBanks })
    const ids = b.turnOrder
    game.run = {
      cursor: new Map(ids.map((id) => [id, 0])),
      endsAt: new Map(),
      timers: new Map(),
      paused: new Set(),
      pausedRemainingMs: new Map(),
      currentQuestion: new Map(),
      correctCount: new Map(ids.map((id) => [id, 0])),
      bestStreak: new Map(ids.map((id) => [id, 0])),
      currentStreak: new Map(ids.map((id) => [id, 0])),
      finished: new Set(),
    }
    game.status = 'run_intro'
    this.send(game.code, 'run:intro', { timeBanks })
    game.run.introTimer = setTimeout(() => {
      if (!this.isLive(game)) return
      this.beginRuns(game)
    }, RUN_INTRO_MS)
    game.run.introTimer.unref?.()
  }

  // Départ simultané : chaque joueur reçoit son deadline (banque de temps du plateau) et sa
  // première question — la même pour tous, c'est le début du questionnaire commun.
  private beginRuns(game: LiveGame) {
    const r = game.run!
    game.status = 'run'
    for (const userId of game.board!.turnOrder) {
      const endsAt = this.now() + (game.board!.timeBanks.get(userId) ?? BASE_TIME_MS)
      r.endsAt.set(userId, endsAt)
      this.send(game.code, 'run:tick_sync', { endsAt }, userId)
      this.armRunTimer(game, userId)
      this.serveNextQuestion(game, userId)
    }
  }

  private armRunTimer(game: LiveGame, userId: number) {
    const r = game.run!
    clearTimeout(r.timers.get(userId))
    const remaining = Math.max(0, (r.endsAt.get(userId) ?? 0) - this.now())
    const timer = setTimeout(() => {
      if (!this.isLive(game)) return
      this.endRun(game, userId)
    }, remaining)
    timer.unref?.()
    r.timers.set(userId, timer)
  }

  // Questionnaire commun : chaque joueur remonte la MÊME liste game.questions depuis l'index 0,
  // avec son propre curseur. Une question générée sert donc à tous les joueurs (jamais deux fois
  // au même) ; seul le joueur le plus avancé déclenche le réassort de la file.
  private serveNextQuestion(game: LiveGame, userId: number) {
    const r = game.run!
    if (r.paused.has(userId) || r.finished.has(userId)) return
    const cursor = r.cursor.get(userId) ?? 0
    if (cursor >= game.questions.length) {
      this.pauseRun(game, userId)
      return
    }
    r.cursor.set(userId, cursor + 1)
    const q = game.questions[cursor]
    r.currentQuestion.set(userId, { idx: cursor, text: q.text })
    this.send(game.code, 'run:question', { idx: cursor, text: q.text }, userId)
    if (game.questions.length - (cursor + 1) < SURVIVAL_BATCH_SIZE) {
      this.ensureNextBatch(game).catch(() => {})
    }
  }

  // Cas dégradé (ne doit presque jamais arriver) : le joueur le plus avancé a épuisé la file de
  // questions. SON chrono est mis en pause (timer arrêté, temps restant mémorisé) le temps de
  // générer un lot ; les autres joueurs continuent, ils sont plus loin du bout de la file.
  private pauseRun(game: LiveGame, userId: number) {
    const r = game.run!
    if (r.paused.has(userId)) return
    clearTimeout(r.timers.get(userId))
    r.paused.add(userId)
    r.pausedRemainingMs.set(userId, Math.max(0, (r.endsAt.get(userId) ?? 0) - this.now()))
    this.send(game.code, 'run:paused', {}, userId)
    this.waitForRunBatch(game)
  }

  private waitForRunBatch(game: LiveGame) {
    this.ensureNextBatch(game)
      .then(() => {
        if (!this.isLive(game)) return
        this.resumePausedRuns(game)
      })
      .catch((err: unknown) => {
        if (!this.isLive(game)) return
        game.status = 'failed'
        game.error = err instanceof Error ? err.message : String(err)
        this.updateDbStatus(game, 'failed')
        this.send(game.code, 'generation:status', { status: 'failed', error: game.error })
      })
  }

  // Reprise de tous les joueurs en pause (plusieurs peuvent avoir atteint le bout de la file
  // pendant la même génération). Idempotent : un second réveil sur le même lot ne fait rien.
  private resumePausedRuns(game: LiveGame) {
    const r = game.run!
    for (const userId of [...r.paused]) {
      r.paused.delete(userId)
      const endsAt = this.now() + (r.pausedRemainingMs.get(userId) ?? 0)
      r.pausedRemainingMs.delete(userId)
      r.endsAt.set(userId, endsAt)
      this.send(game.code, 'run:resumed', { endsAt }, userId)
      this.armRunTimer(game, userId)
      this.serveNextQuestion(game, userId)
    }
  }

  submitRunAnswer(userId: number, code: string, text: string, skip: boolean) {
    const game = this.mustGet(code)
    if (game.status !== 'run') throw new Error('Pas de quiz final en cours.')
    const r = game.run!
    if (!r.cursor.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    if (r.finished.has(userId)) throw new Error('Votre chrono est écoulé.')
    if (r.paused.has(userId)) throw new Error('Votre quiz est en pause (génération en cours).')
    const cq = r.currentQuestion.get(userId)
    if (!cq) throw new Error('Pas de question en cours.')
    const q = game.questions[cq.idx]
    const correct = !skip && isMatch(text, q.answer, q.accepted, getAnswerTolerance(this.db))
    this.recordRunAnswer(game, userId, q, text, correct)
  }

  private recordRunAnswer(
    game: LiveGame,
    userId: number,
    q: { id: number; text: string; answer: string; accepted: string[] },
    text: string,
    correct: boolean
  ) {
    const r = game.run!
    this.db
      .prepare('INSERT INTO answers (question_id, user_id, text, status, response_ms, points) VALUES (?, ?, ?, ?, 0, ?)')
      .run(q.id, userId, text, correct ? 'auto_validated' : 'rejected', correct ? BASE_POINTS : 0)
    const player = game.players.get(userId)!
    let comboBonusMs: number | undefined
    let streak = 0
    if (correct) {
      player.score += BASE_POINTS
      r.correctCount.set(userId, (r.correctCount.get(userId) ?? 0) + 1)
      streak = (r.currentStreak.get(userId) ?? 0) + 1
      if (streak > (r.bestStreak.get(userId) ?? 0)) r.bestStreak.set(userId, streak)
      if (streak % COMBO_STREAK_STEP === 0) {
        comboBonusMs = COMBO_BONUS_MS
        r.endsAt.set(userId, (r.endsAt.get(userId) ?? this.now()) + COMBO_BONUS_MS)
        this.armRunTimer(game, userId)
      }
    }
    r.currentStreak.set(userId, streak)
    // Pas de responseMs pertinent (chrono continu, pas de mesure par question) : fast_correct ne
    // se déclenchera jamais ici, mais les hauts faits de série/volume fonctionnent normalement.
    this.applyAchievementResult(
      game,
      userId,
      correct,
      undefined,
      correct ? { runStreak: streak, runCorrect: r.correctCount.get(userId) ?? 0 } : undefined
    )
    // Verdict ciblé : il contient le texte de la question du joueur et la réponse correcte en cas
    // d'échec — le broadcast les révélerait aux joueurs pas encore arrivés à cette question.
    this.send(
      game.code,
      'run:verdict',
      {
        userId,
        text,
        correct,
        correctAnswer: correct ? undefined : q.answer,
        correctCount: r.correctCount.get(userId) ?? 0,
        streak,
        comboBonusMs,
      },
      userId
    )
    if (comboBonusMs) this.send(game.code, 'run:tick_sync', { endsAt: r.endsAt.get(userId) }, userId)
    // Progression diffusée à tous, sans contenu de question : alimente les jauges des adversaires.
    this.send(game.code, 'run:progress', { userId, correctCount: r.correctCount.get(userId) ?? 0, streak })
    this.serveNextQuestion(game, userId)
  }

  private endRun(game: LiveGame, userId: number) {
    const r = game.run!
    if (r.finished.has(userId)) return
    clearTimeout(r.timers.get(userId))
    r.timers.delete(userId)
    r.finished.add(userId)
    r.currentQuestion.delete(userId)
    this.send(game.code, 'run:end', {
      userId,
      correctCount: r.correctCount.get(userId) ?? 0,
      bestStreak: r.bestStreak.get(userId) ?? 0,
    })
    if (r.finished.size === game.board!.turnOrder.length) this.finishGame(game)
  }

  private boardRanking(game: LiveGame) {
    const r = game.run!
    const players = [...game.players.values()].map((p) => ({
      userId: p.userId,
      correctCount: r.correctCount.get(p.userId) ?? 0,
      bestStreak: r.bestStreak.get(p.userId) ?? 0,
    }))
    const rankByUser = new Map(rankBoardPlayers(players).map((x) => [x.userId, x.rank]))
    // correctCount remonté au front : le podium plateau affiche les bonnes réponses (le critère
    // de classement), pas les points — les pts (BASE_POINTS × bonnes réponses) ne servent qu'à l'XP.
    return [...game.players.values()].map((p) => ({
      userId: p.userId,
      pseudo: p.pseudo,
      avatar: p.avatar,
      score: p.score,
      correctCount: r.correctCount.get(p.userId) ?? 0,
      rank: rankByUser.get(p.userId)!,
      winStreak: p.winStreak,
      totalScore: p.totalScore,
      streak: p.streak,
    }))
  }

  // --- Mode chrono (pendule d'échecs) -------------------------------------------------------
  // À tour de rôle, le joueur actif répond pendant que SA banque de temps s'épuise : bonne
  // réponse → son temps restant est figé, la main passe ; mauvaise réponse ou passe → nouvelle
  // question au même joueur, chrono toujours en marche ; banque à zéro → éliminé. Le dernier
  // survivant gagne. Questions servies depuis la file commune (une question ne sert qu'une
  // fois, mais tout le monde la voit : un seul joueur peut y répondre).

  private startClockPhase(game: LiveGame) {
    const turnOrder = shuffle([...game.players.keys()], this.rng)
    game.clock = {
      turnOrder,
      currentTurnIdx: 0,
      remainingMs: new Map(turnOrder.map((id) => [id, game.clockInitialMs!])),
      cursor: 0,
      paused: false,
    }
    game.status = 'clock'
    this.startClockTurn(game)
  }

  private activeClockPlayer(game: LiveGame): number {
    const c = game.clock!
    return c.turnOrder[c.currentTurnIdx]
  }

  // Passe au prochain joueur encore en vie (les éliminés sont sautés, comme les arrivés du plateau).
  private advanceClockTurn(game: LiveGame) {
    const c = game.clock!
    const n = c.turnOrder.length
    for (let i = 0; i < n; i++) {
      c.currentTurnIdx = (c.currentTurnIdx + 1) % n
      if (!game.eliminated.has(c.turnOrder[c.currentTurnIdx])) return
    }
  }

  // Banques affichables : figées pour les joueurs inactifs (et pendant une pause), recalculées
  // depuis le deadline absolu pour le joueur actif.
  private clockBanksView(game: LiveGame): Record<number, number> {
    const c = game.clock!
    const active = this.activeClockPlayer(game)
    const banks: Record<number, number> = {}
    for (const [id, ms] of c.remainingMs) {
      banks[id] = id === active && !c.paused && c.endsAt !== undefined ? Math.max(0, c.endsAt - this.now()) : ms
    }
    return banks
  }

  // Début (ou reprise) du tour du joueur actif : son chrono repart de son temps restant et une
  // question lui est servie. Le timer d'élimination couvre TOUT le tour (plusieurs questions
  // ratées possibles) : il n'est jamais réarmé entre deux questions.
  private startClockTurn(game: LiveGame) {
    const c = game.clock!
    const userId = this.activeClockPlayer(game)
    c.endsAt = this.now() + (c.remainingMs.get(userId) ?? 0)
    this.armClockTimer(game, userId)
    this.send(game.code, 'clock:turn', { userId, endsAt: c.endsAt, remainingMs: this.clockBanksView(game) })
    this.serveClockQuestion(game)
  }

  private armClockTimer(game: LiveGame, userId: number) {
    const c = game.clock!
    clearTimeout(c.timer)
    const remaining = Math.max(0, (c.endsAt ?? 0) - this.now())
    c.timer = setTimeout(() => {
      if (!this.isLive(game)) return
      if (game.status !== 'clock' || game.clock!.paused || this.activeClockPlayer(game) !== userId) return
      this.timeoutClockPlayer(game, userId)
    }, remaining)
    c.timer.unref?.()
  }

  // Sert la prochaine question de la file commune au joueur actif (broadcast : tout le monde
  // suit). File épuisée : le chrono du joueur actif est gelé le temps de générer un lot (même
  // filet que pauseRun pour les runs du plateau).
  private serveClockQuestion(game: LiveGame) {
    const c = game.clock!
    if (c.cursor >= game.questions.length) {
      this.pauseClock(game)
      return
    }
    const idx = c.cursor
    c.cursor += 1
    const q = game.questions[idx]
    c.question = { idx, q }
    this.send(game.code, 'clock:question', { userId: this.activeClockPlayer(game), idx, text: q.text })
    if (game.questions.length - c.cursor < SURVIVAL_BATCH_SIZE) {
      this.ensureNextBatch(game).catch(() => {})
    }
  }

  private pauseClock(game: LiveGame) {
    const c = game.clock!
    if (c.paused) return
    clearTimeout(c.timer)
    c.paused = true
    const userId = this.activeClockPlayer(game)
    c.remainingMs.set(userId, Math.max(0, (c.endsAt ?? 0) - this.now()))
    c.endsAt = undefined
    this.send(game.code, 'clock:paused', { userId })
    this.waitForClockBatch(game)
  }

  private waitForClockBatch(game: LiveGame) {
    this.ensureNextBatch(game)
      .then(() => {
        if (!this.isLive(game)) return
        this.resumeClock(game)
      })
      .catch((err: unknown) => {
        if (!this.isLive(game)) return
        game.status = 'failed'
        game.error = err instanceof Error ? err.message : String(err)
        this.updateDbStatus(game, 'failed')
        this.send(game.code, 'generation:status', { status: 'failed', error: game.error })
      })
  }

  private resumeClock(game: LiveGame) {
    const c = game.clock!
    if (!c.paused) return
    c.paused = false
    // Reprise après un retry de génération réussi : la partie était passée en 'failed'.
    if (game.status === 'failed') {
      game.status = 'clock'
      this.updateDbStatus(game, 'playing')
    }
    this.startClockTurn(game)
  }

  clockAnswer(userId: number, code: string, text: string, skip: boolean) {
    const game = this.mustGet(code)
    if (game.status !== 'clock') throw new Error('Pas de partie chrono en cours.')
    if (!game.players.has(userId)) throw new Error('Vous n’êtes pas dans cette partie.')
    const c = game.clock!
    if (c.paused) throw new Error('Le chrono est en pause (génération en cours).')
    if (this.activeClockPlayer(game) !== userId) throw new Error('Ce n’est pas votre tour.')
    if (!c.question) throw new Error('Pas de question en cours.')
    const q = c.question.q
    const correct = !skip && isMatch(text, q.answer, q.accepted, getAnswerTolerance(this.db))
    this.recordClockAnswer(game, userId, skip ? '' : text.trim(), correct, skip)
  }

  // Résout la réponse du joueur actif (soumission, passe ou forfait anti-triche). Bonne réponse :
  // temps restant figé, main au suivant. Sinon la question est brûlée (réponse révélée à tous,
  // elle ne ressert jamais) et une nouvelle est servie au même joueur, chrono toujours en marche.
  private recordClockAnswer(game: LiveGame, userId: number, text: string, correct: boolean, skip: boolean) {
    const c = game.clock!
    const q = c.question!.q
    c.question = undefined
    this.persistInstantAnswer(q.id, userId, text, correct, correct ? BASE_POINTS : 0)
    this.applyAchievementResult(game, userId, correct)
    const player = game.players.get(userId)!
    if (correct) player.score += BASE_POINTS
    this.send(game.code, 'clock:verdict', {
      userId,
      text,
      correct,
      skip,
      answer: correct ? undefined : q.answer,
      remainingMs: this.clockBanksView(game),
    })
    if (!correct) {
      this.serveClockQuestion(game)
      return
    }
    c.remainingMs.set(userId, Math.max(0, (c.endsAt ?? 0) - this.now()))
    clearTimeout(c.timer)
    this.advanceClockTurn(game)
    this.startClockTurn(game)
  }

  // Chrono épuisé : le joueur actif est éliminé, sa question en cours est brûlée (réponse
  // révélée). Dernier survivant → podium ; sinon la main passe.
  private timeoutClockPlayer(game: LiveGame, userId: number) {
    const c = game.clock!
    clearTimeout(c.timer)
    c.remainingMs.set(userId, 0)
    c.endsAt = undefined
    const cq = c.question
    c.question = undefined
    if (cq) {
      this.persistInstantAnswer(cq.q.id, userId, '', false)
      this.applyAchievementResult(game, userId, false)
    }
    this.eliminatePlayers(game, [userId])
    this.send(game.code, 'clock:eliminated', {
      userId,
      answer: cq?.q.answer,
      remainingMs: this.clockBanksView(game),
    })
    if (this.livingIds(game).length <= 1) {
      this.finishGame(game)
      return
    }
    this.advanceClockTurn(game)
    this.startClockTurn(game)
  }

  getState(code: string, userId: number): GameState {
    const game = this.mustGet(code)
    return this.stateOf(game, userId)
  }

  private stateOf(game: LiveGame, userId?: number): GameState {
    const state: GameState = {
      code: game.code,
      theme: game.theme,
      status: game.status,
      hostUserId: game.hostUserId,
      mode: game.mode,
      numQuestions: game.numQuestions,
      currentIndex: game.currentIndex,
      players: [...game.players.values()],
      error: game.error,
    }
    if (game.status === 'question') {
      const q = game.questions[game.currentIndex]
      const totalMs = this.questionMs + game.extraTimeMs
      state.question = {
        index: game.currentIndex,
        total: game.questions.length,
        text: q.text,
        remainingMs: Math.max(0, totalMs - (this.now() - game.questionStartedAt)),
        totalMs,
        ...(q.imageUrl && { imageUrl: q.imageUrl }),
      }
      state.answeredUserIds = [...game.answers.keys()]
    }
    if (game.status === 'reveal' && game.activeVotes.size > 0) {
      state.votes = [...game.activeVotes.values()].map((v) => {
        const yes = [...v.ballots.values()].filter(Boolean).length
        const no = v.ballots.size - yes
        return {
          authorUserId: v.authorUserId,
          pseudo: v.pseudo,
          avatar: v.avatar,
          text: v.text,
          yes,
          no,
          voted: userId !== undefined && v.ballots.has(userId),
        }
      })
    }
    if (game.mode === 'survival') {
      state.survivors = this.livingIds(game)
      state.livesTotal = game.livesTotal
      state.playerLives = this.playerLivesView(game)
    }
    if (game.mode === 'board') {
      state.boardThemes = game.boardThemes
      state.boardSize = game.boardPreset!.size
      state.boardMaxBankMs = game.boardPreset!.maxTimeBankMs
    }
    if (game.mode === 'clock') {
      state.clockInitialMs = game.clockInitialMs
      if (game.clock) {
        const c = game.clock
        state.clock = {
          turnOrder: c.turnOrder,
          activeUserId: this.activeClockPlayer(game),
          remainingMs: this.clockBanksView(game),
          endsAt: c.paused ? undefined : c.endsAt,
          eliminatedUserIds: [...game.eliminated.keys()],
          question: c.question ? { idx: c.question.idx, text: c.question.q.text } : undefined,
          paused: c.paused,
        }
      }
    }
    if (game.board) {
      const b = game.board
      state.board = {
        tiles: b.tiles,
        positions: Object.fromEntries(b.positions),
        timeBanks: Object.fromEntries(b.timeBanks),
        turnOrder: b.turnOrder,
        currentTurnIdx: b.currentTurnIdx,
        finishedOrder: b.finishedOrder,
        phase: b.phase,
        deadline: b.phase === 'roll' ? b.rollDeadline : b.phaseDeadline,
        question: b.question
          ? {
              theme: b.question.theme,
              text: b.question.q.text,
              activeUserId: b.question.activeUserId,
              attemptedUserIds: [...b.question.attempted],
            }
          : undefined,
      }
    }
    if (game.run) {
      const r = game.run
      const endsAt: Record<number, number> = {}
      for (const [id, v] of r.endsAt) {
        endsAt[id] = r.paused.has(id) ? this.now() + (r.pausedRemainingMs.get(id) ?? 0) : v
      }
      state.run = {
        endsAt,
        pausedUserIds: [...r.paused],
        finishedUserIds: [...r.finished],
        question: userId !== undefined ? r.currentQuestion.get(userId) : undefined,
        correctCount: Object.fromEntries(r.correctCount),
        bestStreak: Object.fromEntries(r.bestStreak),
        currentStreak: Object.fromEntries(r.currentStreak),
      }
    }
    if (userId !== undefined) {
      const uses = game.jokerUses.get(userId) ?? {}
      const active = (Object.keys(game.jokerConfig) as JokerId[]).filter((id) => (game.jokerConfig[id] ?? 0) > 0)
      if (active.length > 0) {
        state.jokerUsesLeft = Object.fromEntries(
          active.map((id) => [id, (game.jokerConfig[id] ?? 0) - (uses[id] ?? 0)])
        )
      }
    }
    return state
  }
}
