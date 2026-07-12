// Logique pure du mode « Plateau » : génération du plateau, application des effets de case et
// calcul de l'ordre des runs. Aucune dépendance à GameManager/DB/timers ici — tout est appelé et
// orchestré par gameManager.ts (voir le mode 'board' de GameMode), ce qui rend ces fonctions
// triviales à tester unitairement (server/test/board.test.ts).

// Les constantes réglables (BOARD_THEMES, BOARD_PRESETS, montants de banque de temps…) vivent
// dans config.ts ; elles sont ré-exportées ici pour les importeurs historiques. Un BoardTheme est
// la clé normalisée d'un libellé (normalizeText côté gameManager), pas forcément un des presets
// de BOARD_THEMES — la taxonomie n'est PAS fermée, l'hôte peut saisir un thème libre.
import { MIN_TIME_BANK_MS, STEAL_AMOUNT_MS, QUESTION_STEAL_MS } from './config.js'

export {
  BOARD_THEMES,
  BASE_TIME_MS,
  MIN_TIME_BANK_MS,
  STEAL_AMOUNT_MS,
  QUESTION_BONUS_MS,
  QUESTION_STEAL_MS,
  BOARD_PRESETS,
  DEFAULT_BOARD_PRESET,
} from './config.js'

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

// Positions : 0 = Départ, 1..size = cases (tiles[pos - 1]), size + 1 = Arrivée.
export const START_POS = 0
export function boardFinishPos(size: number): number {
  return size + 1
}

// Taille de plateau choisie par l'hôte à la création : clé fermée (pas de nombre de cases libre),
// chaque preset fige explicitement sa distribution (valeurs dans config.ts).
export type BoardPresetKey = 'short' | 'normal' | 'long'
export type BoardPreset = {
  size: number
  questionTileCount: number
  specialTileCounts: Partial<Record<TileType, number>>
  maxTimeBankMs: number
}
// Répartit les cases à question aussi équitablement que possible entre les thèmes choisis (les
// premiers thèmes de la liste absorbent le reste de la division).
export function boardTileCounts(themes: readonly BoardTheme[], preset: BoardPreset): Partial<Record<TileType, number>> {
  // Cases à question d'abord, cases spéciales ensuite : l'ordre d'insertion détermine le sac
  // avant mélange, sur lequel s'appuient les tests à RNG déterministe.
  const counts: Partial<Record<TileType, number>> = {}
  const base = Math.floor(preset.questionTileCount / themes.length)
  const extra = preset.questionTileCount % themes.length
  themes.forEach((t, i) => {
    counts[`quiz_${t}`] = base + (i < extra ? 1 : 0)
  })
  return Object.assign(counts, preset.specialTileCounts)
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

// Plateau de preset.size cases dont la distribution suit boardTileCounts(themes, preset),
// mélangée aléatoirement (un plateau différent par partie). Index 0 = première case après le
// Départ.
export function generateBoard(
  themes: readonly BoardTheme[],
  preset: BoardPreset,
  rng: () => number = Math.random
): TileType[] {
  const bag: TileType[] = []
  for (const [type, count] of Object.entries(boardTileCounts(themes, preset)) as [TileType, number][]) {
    for (let i = 0; i < count; i++) bag.push(type)
  }
  return shuffle(bag, rng)
}

// Écrête une banque de temps au plancher (les pièges/vols ne peuvent jamais la faire descendre
// sous MIN_TIME_BANK_MS) et au plafond du preset (les gains ne dépassent jamais maxMs).
export function clampBank(v: number, maxMs: number): number {
  return Math.min(maxMs, Math.max(MIN_TIME_BANK_MS, v))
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
  maxBankMs: number,
  rng: () => number,
  rocketChained: boolean
): TileEffectResult {
  const theme = tileTheme(type)
  if (theme) {
    return { resolvedType: type as Exclude<TileType, 'mystery'>, deltaMs: 0, timeBanks: banks, questionTheme: theme }
  }
  if (type === 'mystery') {
    const picked = MYSTERY_OPTIONS[Math.floor(rng() * MYSTERY_OPTIONS.length)]
    return applyType(picked, landingPos, userId, banks, tiles, maxBankMs, rng, rocketChained)
  }
  if (type === 'rocket') {
    if (rocketChained) return { resolvedType: 'rocket', deltaMs: 0, timeBanks: banks, noEffect: true }
    const finishPos = boardFinishPos(tiles.length)
    const bounceTo = Math.min(landingPos + 3, finishPos)
    if (bounceTo >= finishPos) return { resolvedType: 'rocket', deltaMs: 0, bounceTo, timeBanks: banks }
    const bounceTile = tiles[bounceTo - 1]
    const inner = applyType(bounceTile, bounceTo, userId, banks, tiles, maxBankMs, rng, true)
    return { ...inner, bounceTo }
  }
  if (type === 'bonus_small' || type === 'bonus_big' || type === 'jackpot') {
    const before = banks[userId] ?? 0
    const after = clampBank(before + TILE_DELTAS[type], maxBankMs)
    banks[userId] = after
    return { resolvedType: type, deltaMs: after - before, timeBanks: banks }
  }
  if (type === 'trap') {
    const before = banks[userId] ?? 0
    const after = clampBank(before + TILE_DELTAS.trap, maxBankMs)
    banks[userId] = after
    return { resolvedType: 'trap', deltaMs: after - before, timeBanks: banks }
  }
  // steal — le transfert est borné des deux côtés : plancher de la victime, plafond du voleur (la
  // victime ne perd jamais plus que ce que le voleur peut réellement encaisser).
  const target = pickStealTarget(userId, banks, rng)
  if (target === undefined) return { resolvedType: 'steal', deltaMs: 0, timeBanks: banks, noEffect: true }
  const before = banks[target] ?? 0
  const selfBefore = banks[userId] ?? 0
  const stolen = Math.min(before - clampBank(before - STEAL_AMOUNT_MS, maxBankMs), Math.max(0, maxBankMs - selfBefore))
  banks[target] = before - stolen
  banks[userId] = selfBefore + stolen
  return { resolvedType: 'steal', deltaMs: stolen, targetUserId: target, timeBanks: banks }
}

// Résout l'effet de la case atterrie (landingPos entre 1 et tiles.length). Fonction pure : ne
// mute jamais `ctx.timeBanks`, retourne une copie mise à jour dans `timeBanks`. L'Arrivée est
// déduite du plateau fourni (tiles.length + 1), le plafond de banque vient du preset de la partie.
export function resolveTileEffect(ctx: {
  tiles: TileType[]
  landingPos: number
  userId: number
  timeBanks: Record<number, number>
  maxBankMs: number
  rng?: () => number
}): TileEffectResult {
  const rng = ctx.rng ?? Math.random
  const tile = ctx.tiles[ctx.landingPos - 1]
  const banks = { ...ctx.timeBanks }
  return applyType(tile, ctx.landingPos, ctx.userId, banks, ctx.tiles, ctx.maxBankMs, rng, false)
}

// Vol du repêchage : le premier autre joueur qui répond juste à la question ratée par le joueur
// actif lui transfère jusqu'à QUESTION_STEAL_MS, écrêté au plancher de la banque du joueur actif
// et au plafond de celle du repêcheur. Fonction pure : retourne une copie.
export function applyQuestionSteal(
  timeBanks: Record<number, number>,
  activeUserId: number,
  thiefUserId: number,
  maxBankMs: number
): { stolenMs: number; timeBanks: Record<number, number> } {
  const banks = { ...timeBanks }
  const before = banks[activeUserId] ?? 0
  const thiefBefore = banks[thiefUserId] ?? 0
  const stolen = Math.min(
    Math.max(0, before - clampBank(before - QUESTION_STEAL_MS, maxBankMs)),
    Math.max(0, maxBankMs - thiefBefore)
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
