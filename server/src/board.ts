// Logique pure du mode « Plateau » : génération du plateau, application des effets de case et
// calcul de l'ordre des runs. Aucune dépendance à GameManager/DB/timers ici — tout est appelé et
// orchestré par gameManager.ts (voir le mode 'board' de GameMode), ce qui rend ces fonctions
// triviales à tester unitairement (server/test/board.test.ts).

// Thèmes prédéfinis des cases à question, proposés par défaut. La taxonomie n'est PAS fermée :
// l'hôte peut remplacer un preset par un thème libre (« Univers »…). Un BoardTheme est alors la
// clé normalisée du libellé (normalizeText côté gameManager), pas forcément un de ces presets.
export const BOARD_THEMES: readonly string[] = ['sciences', 'geographie', 'histoire', 'sport', 'musique']
export type BoardTheme = string
export type ThemeTileType = `quiz_${string}`

export type TileType =
  | ThemeTileType
  | 'bonus_small'
  | 'bonus_big'
  | 'jackpot'
  | 'trap'
  | 'steal'
  | 'rocket'
  | 'mystery'

// Thème d'une case à question, undefined pour les cases à effet.
export function tileTheme(tile: TileType): BoardTheme | undefined {
  return tile.startsWith('quiz_') ? (tile.slice('quiz_'.length) as BoardTheme) : undefined
}

export const BOARD_SIZE = 24
// Positions : 0 = Départ, 1..BOARD_SIZE = cases (tiles[pos - 1]), FINISH_POS = Arrivée.
export const START_POS = 0
export const FINISH_POS = BOARD_SIZE + 1

export const BASE_TIME_MS = 20_000
export const MIN_TIME_BANK_MS = 10_000
// Plafond de la banque : sans lui, les gains (questions, bonus, arrivée) dépassent structurellement
// les pertes (trap/steal, écrêtés au plancher) et un joueur chanceux au plateau arrive en course
// avec un chrono qui décide seul du classement. Tout gain est écrêté à ce plafond.
export const MAX_TIME_BANK_MS = 90_000
export const STEAL_AMOUNT_MS = 5_000
// Case à question : gain du joueur actif s'il répond juste ; montant volé au joueur actif par le
// premier repêcheur qui répond juste (écrêté au plancher de la banque du joueur actif).
export const QUESTION_BONUS_MS = 10_000
export const QUESTION_STEAL_MS = 5_000

// Distribution des 24 cases (hors Départ/Arrivée, qui n'ont pas d'effet) : majorité de cases à
// question (QUESTION_TILE_COUNT réparties sur les thèmes choisis par l'hôte), le reste en cases
// spéciales. Les bonus de temps passifs ont disparu du plateau (le temps se gagne en répondant),
// mais restent des issues possibles du mystère.
export const QUESTION_TILE_COUNT = 15
export const SPECIAL_TILE_COUNTS: Partial<Record<TileType, number>> = {
  trap: 3,
  steal: 3,
  rocket: 2,
  mystery: 1,
}

// Répartit les cases à question aussi équitablement que possible entre les thèmes choisis (les
// premiers thèmes de la liste absorbent le reste de la division).
export function boardTileCounts(themes: readonly BoardTheme[]): Partial<Record<TileType, number>> {
  // Cases à question d'abord, cases spéciales ensuite : l'ordre d'insertion détermine le sac
  // avant mélange, sur lequel s'appuient les tests à RNG déterministe.
  const counts: Partial<Record<TileType, number>> = {}
  const base = Math.floor(QUESTION_TILE_COUNT / themes.length)
  const extra = QUESTION_TILE_COUNT % themes.length
  themes.forEach((t, i) => {
    counts[`quiz_${t}`] = base + (i < extra ? 1 : 0)
  })
  return Object.assign(counts, SPECIAL_TILE_COUNTS)
}

export const TILE_DELTAS: Record<'bonus_small' | 'bonus_big' | 'jackpot' | 'trap', number> = {
  bonus_small: 5_000,
  bonus_big: 10_000,
  jackpot: 15_000,
  trap: -5_000,
}

// Fisher-Yates avec RNG injectable : Math.random en prod, RNG déterministe dans les tests.
export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Plateau de 24 cases dont la distribution suit boardTileCounts(themes), mélangée aléatoirement
// (un plateau différent par partie). Index 0 = première case après le Départ.
export function generateBoard(themes: readonly BoardTheme[] = BOARD_THEMES, rng: () => number = Math.random): TileType[] {
  const bag: TileType[] = []
  for (const [type, count] of Object.entries(boardTileCounts(themes)) as [TileType, number][]) {
    for (let i = 0; i < count; i++) bag.push(type)
  }
  return shuffle(bag, rng)
}

// Écrête une banque de temps au plancher (les pièges/vols ne peuvent jamais la faire descendre
// sous MIN_TIME_BANK_MS) et au plafond (les gains ne dépassent jamais MAX_TIME_BANK_MS).
export function clampBank(v: number): number {
  return Math.min(MAX_TIME_BANK_MS, Math.max(MIN_TIME_BANK_MS, v))
}

export type TileEffectResult = {
  // Effet réellement appliqué (toujours un type non-mystère, y compris quand la case d'origine
  // est 'mystery' : le mystère est déjà résolu ici).
  resolvedType: Exclude<TileType, 'mystery'>
  // Delta net appliqué à la banque du joueur actif (peut être négatif, déjà écrêté au plancher).
  deltaMs: number
  targetUserId?: number // victime d'un vol
  bounceTo?: number // position finale si une fusée a fait avancer le pion de 3 cases de plus
  timeBanks: Record<number, number> // banques mises à jour (copie, ne mute pas l'entrée)
  noEffect?: boolean // vol sans victime (voleur seul en tête) ou fusée chaînée (rebond bloqué)
  // Case à question (y compris atteinte par rebond de fusée) : aucun delta immédiat, le manager
  // doit déclencher une question de ce thème avant de passer au tour suivant.
  questionTheme?: BoardTheme
}

// Cible d'un vol : le joueur (autre que soi) ayant la plus grosse banque. Égalité entre plusieurs
// « autres » joueurs → tirage au hasard parmi les ex æquo. Si le voleur est déjà seul en tête
// (strictement au-dessus de tous les autres), le vol n'a pas de sens : pas de cible.
function pickStealTarget(userId: number, banks: Record<number, number>, rng: () => number): number | undefined {
  const otherIds = Object.keys(banks)
    .map(Number)
    .filter((id) => id !== userId)
  if (otherIds.length === 0) return undefined
  const selfBank = banks[userId] ?? 0
  const maxOther = Math.max(...otherIds.map((id) => banks[id] ?? 0))
  if (selfBank > maxOther) return undefined
  const candidates = otherIds.filter((id) => (banks[id] ?? 0) === maxOther)
  if (candidates.length === 1) return candidates[0]
  return candidates[Math.floor(rng() * candidates.length)]
}

const MYSTERY_OPTIONS: Exclude<TileType, 'mystery'>[] = [
  'bonus_small',
  'bonus_big',
  'jackpot',
  'trap',
  'steal',
  'rocket',
]

// Applique l'effet du type `type` pour le joueur `userId` atterri en `landingPos`, en mutant la
// copie locale `banks`. `rocketChained` vaut true quand cet appel résout l'atterrissage d'un rebond
// de fusée (empêche un second rebond si la case cible est elle-même une fusée).
function applyType(
  type: TileType,
  landingPos: number,
  userId: number,
  banks: Record<number, number>,
  tiles: TileType[],
  rng: () => number,
  rocketChained: boolean
): TileEffectResult {
  const theme = tileTheme(type)
  if (theme) {
    return { resolvedType: type as Exclude<TileType, 'mystery'>, deltaMs: 0, timeBanks: banks, questionTheme: theme }
  }
  if (type === 'mystery') {
    const picked = MYSTERY_OPTIONS[Math.floor(rng() * MYSTERY_OPTIONS.length)]
    return applyType(picked, landingPos, userId, banks, tiles, rng, rocketChained)
  }
  if (type === 'rocket') {
    if (rocketChained) return { resolvedType: 'rocket', deltaMs: 0, timeBanks: banks, noEffect: true }
    const bounceTo = Math.min(landingPos + 3, FINISH_POS)
    if (bounceTo >= FINISH_POS) return { resolvedType: 'rocket', deltaMs: 0, bounceTo, timeBanks: banks }
    const bounceTile = tiles[bounceTo - 1]
    const inner = applyType(bounceTile, bounceTo, userId, banks, tiles, rng, true)
    return { ...inner, bounceTo }
  }
  if (type === 'bonus_small' || type === 'bonus_big' || type === 'jackpot') {
    const before = banks[userId] ?? 0
    const after = clampBank(before + TILE_DELTAS[type])
    banks[userId] = after
    return { resolvedType: type, deltaMs: after - before, timeBanks: banks }
  }
  if (type === 'trap') {
    const before = banks[userId] ?? 0
    const after = clampBank(before + TILE_DELTAS.trap)
    banks[userId] = after
    return { resolvedType: 'trap', deltaMs: after - before, timeBanks: banks }
  }
  // steal — le transfert est borné des deux côtés : plancher de la victime, plafond du voleur (la
  // victime ne perd jamais plus que ce que le voleur peut réellement encaisser).
  const target = pickStealTarget(userId, banks, rng)
  if (target === undefined) return { resolvedType: 'steal', deltaMs: 0, timeBanks: banks, noEffect: true }
  const before = banks[target] ?? 0
  const selfBefore = banks[userId] ?? 0
  const stolen = Math.min(before - clampBank(before - STEAL_AMOUNT_MS), Math.max(0, MAX_TIME_BANK_MS - selfBefore))
  banks[target] = before - stolen
  banks[userId] = selfBefore + stolen
  return { resolvedType: 'steal', deltaMs: stolen, targetUserId: target, timeBanks: banks }
}

// Résout l'effet de la case atterrie (landingPos entre 1 et BOARD_SIZE). Fonction pure : ne mute
// jamais `ctx.timeBanks`, retourne une copie mise à jour dans `timeBanks`.
export function resolveTileEffect(ctx: {
  tiles: TileType[]
  landingPos: number
  userId: number
  timeBanks: Record<number, number>
  rng?: () => number
}): TileEffectResult {
  const rng = ctx.rng ?? Math.random
  const tile = ctx.tiles[ctx.landingPos - 1]
  const banks = { ...ctx.timeBanks }
  return applyType(tile, ctx.landingPos, ctx.userId, banks, ctx.tiles, rng, false)
}

// Vol du repêchage : le premier autre joueur qui répond juste à la question ratée par le joueur
// actif lui transfère jusqu'à QUESTION_STEAL_MS, écrêté au plancher de la banque du joueur actif
// et au plafond de celle du repêcheur. Fonction pure : retourne une copie.
export function applyQuestionSteal(
  timeBanks: Record<number, number>,
  activeUserId: number,
  thiefUserId: number
): { stolenMs: number; timeBanks: Record<number, number> } {
  const banks = { ...timeBanks }
  const before = banks[activeUserId] ?? 0
  const thiefBefore = banks[thiefUserId] ?? 0
  const stolen = Math.min(
    Math.max(0, before - clampBank(before - QUESTION_STEAL_MS)),
    Math.max(0, MAX_TIME_BANK_MS - thiefBefore)
  )
  banks[activeUserId] = before - stolen
  banks[thiefUserId] = thiefBefore + stolen
  return { stolenMs: stolen, timeBanks: banks }
}

// Bonus d'arrivée : +10 s pour le 1er, +5 s pour le 2e, rien ensuite. `rankIndex` est 0-based
// (0 = premier arrivé).
export function finishBonus(rankIndex: number): number {
  if (rankIndex === 0) return 10_000
  if (rankIndex === 1) return 5_000
  return 0
}

// Classement final : nombre de bonnes réponses décroissant, égalité départagée par la plus longue
// série (bestStreak) ; ex æquo au-delà (même rang, comme survivalRanking pour les éliminations
// simultanées).
export function rankBoardPlayers(
  players: { userId: number; correctCount: number; bestStreak: number }[]
): { userId: number; rank: number }[] {
  const better = (a: (typeof players)[number], b: (typeof players)[number]) =>
    a.correctCount !== b.correctCount ? a.correctCount > b.correctCount : a.bestStreak > b.bestStreak
  return players.map((p) => ({
    userId: p.userId,
    rank: players.filter((x) => better(x, p)).length + 1,
  }))
}
