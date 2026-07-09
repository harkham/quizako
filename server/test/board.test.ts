import { describe, it, expect } from 'vitest'
import {
  BOARD_SIZE,
  BOARD_THEMES,
  FINISH_POS,
  MIN_TIME_BANK_MS,
  QUESTION_STEAL_MS,
  TILE_COUNTS,
  applyQuestionSteal,
  clampBank,
  computeRunOrder,
  finishBonus,
  generateBoard,
  rankBoardPlayers,
  resolveTileEffect,
  shuffle,
  tileTheme,
  type TileType,
} from '../src/board.js'

// RNG déterministe : renvoie toujours la même séquence de valeurs (bouclée), pour piloter shuffle
// et les tirages aléatoires (mystère, égalité de vol) de façon prévisible dans les tests.
function sequenceRng(values: number[]): () => number {
  let i = 0
  return () => values[i++ % values.length]
}

describe('shuffle', () => {
  it('conserve tous les éléments (permutation), rng=0 identité', () => {
    const a = [1, 2, 3, 4, 5]
    const s = shuffle(a, () => 0)
    expect([...s].sort()).toEqual(a)
  })
})

describe('generateBoard', () => {
  it('génère 24 cases respectant exactement la distribution', () => {
    const board = generateBoard(() => 0.5)
    expect(board).toHaveLength(BOARD_SIZE)
    const counts: Record<string, number> = {}
    for (const t of board) counts[t] = (counts[t] ?? 0) + 1
    expect(counts).toEqual(TILE_COUNTS)
  })
  it('mélange réellement (deux rng différents donnent des ordres différents)', () => {
    const a = generateBoard(sequenceRng([0.1, 0.9, 0.3, 0.7, 0.05, 0.55]))
    const b = generateBoard(sequenceRng([0.9, 0.1, 0.7, 0.3, 0.55, 0.05]))
    expect(a).not.toEqual(b)
    expect([...a].sort()).toEqual([...b].sort())
  })
})

describe('clampBank', () => {
  it('écrête au plancher de 10 s', () => {
    expect(clampBank(7_000)).toBe(MIN_TIME_BANK_MS)
    expect(clampBank(10_000)).toBe(10_000)
    expect(clampBank(-5_000)).toBe(MIN_TIME_BANK_MS)
  })
  it('ne plafonne jamais un gain', () => {
    expect(clampBank(1_000_000)).toBe(1_000_000)
  })
})

describe('tileTheme', () => {
  it('reconnaît les 5 cases à thème et renvoie undefined pour les cases à effet', () => {
    for (const theme of BOARD_THEMES) {
      expect(tileTheme(`quiz_${theme}` as TileType)).toBe(theme)
    }
    for (const t of ['bonus_small', 'trap', 'steal', 'rocket', 'mystery'] as TileType[]) {
      expect(tileTheme(t)).toBeUndefined()
    }
  })
})

describe('resolveTileEffect — cases à thème', () => {
  const tilesOf = (type: TileType): TileType[] => Array.from({ length: BOARD_SIZE }, () => type)

  it('signale la question à déclencher, sans delta immédiat ni mutation de banque', () => {
    const banks = { 1: 20_000, 2: 25_000 }
    const r = resolveTileEffect({ tiles: tilesOf('quiz_histoire'), landingPos: 1, userId: 1, timeBanks: banks })
    expect(r).toMatchObject({ resolvedType: 'quiz_histoire', deltaMs: 0, questionTheme: 'histoire' })
    expect(r.timeBanks).toEqual(banks)
  })
  it('rebond de fusée sur une case à thème : la question se déclenche à la position finale', () => {
    const tiles: TileType[] = Array.from({ length: BOARD_SIZE }, () => 'bonus_small')
    tiles[0] = 'rocket' // position 1
    tiles[3] = 'quiz_sport' // position 4 = 1 + 3
    const r = resolveTileEffect({ tiles, landingPos: 1, userId: 1, timeBanks: { 1: 20_000 } })
    expect(r).toMatchObject({ resolvedType: 'quiz_sport', deltaMs: 0, bounceTo: 4, questionTheme: 'sport' })
    expect(r.timeBanks[1]).toBe(20_000)
  })
})

describe('applyQuestionSteal', () => {
  it('transfère 5000 ms du joueur actif au repêcheur', () => {
    const r = applyQuestionSteal({ 1: 20_000, 2: 15_000 }, 1, 2)
    expect(r.stolenMs).toBe(QUESTION_STEAL_MS)
    expect(r.timeBanks).toEqual({ 1: 15_000, 2: 20_000 })
  })
  it('écrête au plancher du joueur actif, ne transfère que le delta réel', () => {
    const r = applyQuestionSteal({ 1: 12_000, 2: 15_000 }, 1, 2)
    expect(r.stolenMs).toBe(2_000)
    expect(r.timeBanks).toEqual({ 1: MIN_TIME_BANK_MS, 2: 17_000 })
  })
  it('joueur actif déjà au plancher → rien à voler', () => {
    const banks = { 1: MIN_TIME_BANK_MS, 2: 15_000 }
    const r = applyQuestionSteal(banks, 1, 2)
    expect(r.stolenMs).toBe(0)
    expect(r.timeBanks).toEqual(banks)
  })
})

describe('resolveTileEffect — bonus/jackpot/trap', () => {
  const tilesOf = (type: TileType): TileType[] => Array.from({ length: BOARD_SIZE }, () => type)

  it('bonus_small ajoute 5000 ms', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('bonus_small'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 20_000, 2: 20_000 },
    })
    expect(r).toMatchObject({ resolvedType: 'bonus_small', deltaMs: 5_000 })
    expect(r.timeBanks[1]).toBe(25_000)
  })
  it('bonus_big ajoute 10000 ms, jackpot 15000 ms', () => {
    const big = resolveTileEffect({ tiles: tilesOf('bonus_big'), landingPos: 1, userId: 1, timeBanks: { 1: 20_000 } })
    expect(big.deltaMs).toBe(10_000)
    const jp = resolveTileEffect({ tiles: tilesOf('jackpot'), landingPos: 1, userId: 1, timeBanks: { 1: 20_000 } })
    expect(jp.deltaMs).toBe(15_000)
  })
  it('trap retire 5000 ms sans franchir le plancher', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('trap'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 20_000 },
    })
    expect(r).toMatchObject({ resolvedType: 'trap', deltaMs: -5_000 })
    expect(r.timeBanks[1]).toBe(15_000)
  })
  it('trap écrête au plancher (banque proche de 10 s)', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('trap'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 12_000 },
    })
    expect(r.timeBanks[1]).toBe(MIN_TIME_BANK_MS)
    expect(r.deltaMs).toBe(-2_000) // delta réellement appliqué, pas -5000
  })
})

describe('resolveTileEffect — steal', () => {
  const tilesOf = (type: TileType): TileType[] => Array.from({ length: BOARD_SIZE }, () => type)

  it('vole 5000 ms au joueur le mieux loti (autre que soi)', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 10_000, 2: 30_000, 3: 15_000 },
    })
    expect(r).toMatchObject({ resolvedType: 'steal', targetUserId: 2, deltaMs: 5_000 })
    expect(r.timeBanks).toEqual({ 1: 15_000, 2: 25_000, 3: 15_000 })
  })
  it('écrête le vol au plancher de la victime, ne vole que le delta réel', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 10_000, 2: 12_000 },
    })
    expect(r.targetUserId).toBe(2)
    expect(r.timeBanks[2]).toBe(MIN_TIME_BANK_MS)
    expect(r.deltaMs).toBe(2_000)
    expect(r.timeBanks[1]).toBe(12_000)
  })
  it('égalité entre plusieurs victimes potentielles → tirage au hasard parmi les ex æquo', () => {
    const rngPickFirst = sequenceRng([0]) // Math.floor(0 * 2) = 0 -> premier candidat
    const rngPickSecond = sequenceRng([0.99]) // Math.floor(0.99 * 2) = 1 -> second candidat
    const banks = { 1: 10_000, 2: 20_000, 3: 20_000 }
    const first = resolveTileEffect({ tiles: tilesOf('steal'), landingPos: 1, userId: 1, timeBanks: banks, rng: rngPickFirst })
    const second = resolveTileEffect({ tiles: tilesOf('steal'), landingPos: 1, userId: 1, timeBanks: banks, rng: rngPickSecond })
    expect(first.targetUserId).toBe(2)
    expect(second.targetUserId).toBe(3)
  })
  it('voleur seul en tête → aucun effet (message moqueur côté client)', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 30_000, 2: 20_000, 3: 15_000 },
    })
    expect(r).toMatchObject({ resolvedType: 'steal', deltaMs: 0, noEffect: true })
    expect(r.targetUserId).toBeUndefined()
    expect(r.timeBanks).toEqual({ 1: 30_000, 2: 20_000, 3: 15_000 })
  })
  it("pas d'effet si le voleur est à égalité avec l'autre le mieux loti (pas seul en tête)", () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 30_000, 2: 30_000 },
    })
    expect(r.noEffect).toBeUndefined()
    expect(r.targetUserId).toBe(2)
  })
})

describe('resolveTileEffect — rocket', () => {
  it('avance de 3 cases supplémentaires et applique la case cible', () => {
    const tiles: TileType[] = Array.from({ length: BOARD_SIZE }, () => 'bonus_small')
    tiles[0] = 'rocket' // position 1
    tiles[3] = 'jackpot' // position 4 = 1 + 3
    const r = resolveTileEffect({ tiles, landingPos: 1, userId: 1, timeBanks: { 1: 20_000 } })
    expect(r).toMatchObject({ resolvedType: 'jackpot', deltaMs: 15_000, bounceTo: 4 })
    expect(r.timeBanks[1]).toBe(35_000)
  })
  it('une fusée qui atterrit sur une fusée ne rebondit pas une seconde fois', () => {
    const tiles: TileType[] = Array.from({ length: BOARD_SIZE }, () => 'bonus_small')
    tiles[0] = 'rocket' // position 1
    tiles[3] = 'rocket' // position 4 = 1 + 3 : seconde fusée, chaînage bloqué
    const r = resolveTileEffect({ tiles, landingPos: 1, userId: 1, timeBanks: { 1: 20_000 } })
    expect(r).toMatchObject({ resolvedType: 'rocket', deltaMs: 0, bounceTo: 4, noEffect: true })
    expect(r.timeBanks[1]).toBe(20_000) // banque inchangée
  })
  it('rebond qui atteint ou dépasse l’arrivée : pas de case cible, pas d’effet', () => {
    const tiles: TileType[] = Array.from({ length: BOARD_SIZE }, () => 'jackpot')
    tiles[BOARD_SIZE - 1] = 'rocket' // dernière case (position 24)
    const r = resolveTileEffect({ tiles, landingPos: BOARD_SIZE, userId: 1, timeBanks: { 1: 20_000 } })
    expect(r).toMatchObject({ resolvedType: 'rocket', deltaMs: 0, bounceTo: FINISH_POS })
    expect(r.timeBanks[1]).toBe(20_000)
  })
})

describe('resolveTileEffect — mystery', () => {
  it('résout un effet parmi les 6 autres types, jamais mystery elle-même', () => {
    const tiles: TileType[] = Array.from({ length: BOARD_SIZE }, () => 'bonus_small')
    tiles[0] = 'mystery'
    for (let i = 0; i < 6; i++) {
      const r = resolveTileEffect({
        tiles,
        landingPos: 1,
        userId: 1,
        timeBanks: { 1: 20_000, 2: 20_000 },
        rng: sequenceRng([i / 6]),
      })
      expect(r.resolvedType).not.toBe('mystery')
    }
  })
})

describe('computeRunOrder', () => {
  it('trie par banque croissante', () => {
    const order = computeRunOrder({ 1: 30_000, 2: 10_000, 3: 20_000 }, [1, 2, 3])
    expect(order).toEqual([2, 3, 1])
  })
  it('égalité de banque → ordre de la phase plateau (turnOrder)', () => {
    const order = computeRunOrder({ 1: 20_000, 2: 20_000, 3: 10_000 }, [2, 1, 3])
    expect(order).toEqual([3, 2, 1]) // 3 (10s) d'abord, puis 2 avant 1 car turnOrder = [2,1,3]
  })
})

describe('finishBonus', () => {
  it('10s pour le premier, 5s pour le second, rien ensuite', () => {
    expect(finishBonus(0)).toBe(10_000)
    expect(finishBonus(1)).toBe(5_000)
    expect(finishBonus(2)).toBe(0)
    expect(finishBonus(5)).toBe(0)
  })
})

describe('rankBoardPlayers', () => {
  it('classe par nombre de bonnes réponses décroissant', () => {
    const ranks = rankBoardPlayers([
      { userId: 1, correctCount: 5, bestStreak: 2 },
      { userId: 2, correctCount: 8, bestStreak: 1 },
      { userId: 3, correctCount: 3, bestStreak: 3 },
    ])
    expect(ranks.find((r) => r.userId === 2)!.rank).toBe(1)
    expect(ranks.find((r) => r.userId === 1)!.rank).toBe(2)
    expect(ranks.find((r) => r.userId === 3)!.rank).toBe(3)
  })
  it('égalité de bonnes réponses départagée par la meilleure série, puis ex æquo', () => {
    const ranks = rankBoardPlayers([
      { userId: 1, correctCount: 5, bestStreak: 3 },
      { userId: 2, correctCount: 5, bestStreak: 1 },
      { userId: 3, correctCount: 5, bestStreak: 3 },
    ])
    expect(ranks.find((r) => r.userId === 1)!.rank).toBe(1)
    expect(ranks.find((r) => r.userId === 3)!.rank).toBe(1) // ex æquo avec 1
    expect(ranks.find((r) => r.userId === 2)!.rank).toBe(3)
  })
})
