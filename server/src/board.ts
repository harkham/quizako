// Logique pure du mode « Plateau » : génération du plateau, application des effets de case et
// calcul de l'ordre des runs. Aucune dépendance à GameManager/DB/timers ici — tout est appelé et
// orchestré par gameManager.ts (voir le mode 'board' de GameMode), ce qui rend ces fonctions
// triviales à tester unitairement (server/test/board.test.ts).

export type TileType = 'bonus_small' | 'bonus_big' | 'jackpot' | 'trap' | 'steal' | 'rocket' | 'mystery'

export const BOARD_SIZE = 24
// Positions : 0 = Départ, 1..BOARD_SIZE = cases (tiles[pos - 1]), FINISH_POS = Arrivée.
export const START_POS = 0
export const FINISH_POS = BOARD_SIZE + 1

export const BASE_TIME_MS = 20_000
export const MIN_TIME_BANK_MS = 10_000
export const STEAL_AMOUNT_MS = 5_000

// Distribution des 24 cases (hors Départ/Arrivée, qui n'ont pas d'effet), cf. spec.
export const TILE_COUNTS: Record<TileType, number> = {
  bonus_small: 9,
  bonus_big: 5,
  jackpot: 2,
  trap: 3,
  steal: 2,
  rocket: 2,
  mystery: 1,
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

// Plateau de 24 cases dont la distribution suit TILE_COUNTS, mélangée aléatoirement (un plateau
// différent par partie). Index 0 = première case après le Départ.
export function generateBoard(rng: () => number = Math.random): TileType[] {
  const bag: TileType[] = []
  for (const [type, count] of Object.entries(TILE_COUNTS) as [TileType, number][]) {
    for (let i = 0; i < count; i++) bag.push(type)
  }
  return shuffle(bag, rng)
}

// Écrête une banque de temps au plancher (les pièges/vols ne peuvent jamais la faire descendre
// sous MIN_TIME_BANK_MS) ; pas de plafond pour les gains.
export function clampBank(v: number): number {
  return Math.max(MIN_TIME_BANK_MS, v)
}

export type TileEffectResult = {
  // Effet réellement appliqué (toujours l'un des 6 types non-mystère, y compris quand la case
  // d'origine est 'mystery' : le mystère est déjà résolu ici).
  resolvedType: Exclude<TileType, 'mystery'>
  // Delta net appliqué à la banque du joueur actif (peut être négatif, déjà écrêté au plancher).
  deltaMs: number
  targetUserId?: number // victime d'un vol
  bounceTo?: number // position finale si une fusée a fait avancer le pion de 3 cases de plus
  timeBanks: Record<number, number> // banques mises à jour (copie, ne mute pas l'entrée)
  noEffect?: boolean // vol sans victime (voleur seul en tête) ou fusée chaînée (rebond bloqué)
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
    const delta = TILE_DELTAS[type]
    banks[userId] = (banks[userId] ?? 0) + delta
    return { resolvedType: type, deltaMs: delta, timeBanks: banks }
  }
  if (type === 'trap') {
    const before = banks[userId] ?? 0
    const after = clampBank(before + TILE_DELTAS.trap)
    banks[userId] = after
    return { resolvedType: 'trap', deltaMs: after - before, timeBanks: banks }
  }
  // steal
  const target = pickStealTarget(userId, banks, rng)
  if (target === undefined) return { resolvedType: 'steal', deltaMs: 0, timeBanks: banks, noEffect: true }
  const before = banks[target] ?? 0
  const after = clampBank(before - STEAL_AMOUNT_MS)
  const stolen = before - after
  banks[target] = after
  banks[userId] = (banks[userId] ?? 0) + stolen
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

// Bonus d'arrivée : +10 s pour le 1er, +5 s pour le 2e, rien ensuite. `rankIndex` est 0-based
// (0 = premier arrivé).
export function finishBonus(rankIndex: number): number {
  if (rankIndex === 0) return 10_000
  if (rankIndex === 1) return 5_000
  return 0
}

// Ordre de passage des runs : banque de temps croissante (le moins bien loti passe en premier).
// Égalité → ordre de la phase plateau (position dans turnOrder).
export function computeRunOrder(timeBanks: Record<number, number>, turnOrder: number[]): number[] {
  const posInTurnOrder = new Map(turnOrder.map((id, i) => [id, i]))
  return [...turnOrder].sort((a, b) => {
    const diff = (timeBanks[a] ?? 0) - (timeBanks[b] ?? 0)
    if (diff !== 0) return diff
    return (posInTurnOrder.get(a) ?? 0) - (posInTurnOrder.get(b) ?? 0)
  })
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
