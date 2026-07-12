import { describe, it, expect } from 'vitest'
import {
  BOARD_PRESETS,
  BOARD_THEMES,
  MIN_TIME_BANK_MS,
  QUESTION_STEAL_MS,
  applyQuestionSteal,
  boardFinishPos,
  boardTileCounts,
  clampBank,
  finishBonus,
  generateBoard,
  rankBoardPlayers,
  resolveTileEffect,
  shuffle,
  tileTheme,
  type TileType,
} from '../src/board.js'

// La plupart des tests utilisent le preset historique de 24 cases ; les presets plus grands sont
// couverts par les tests dédiés de distribution.
const P = BOARD_PRESETS.short
const MAX = P.maxTimeBankMs
const FINISH = boardFinishPos(P.size)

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
  it('génère 24 cases respectant exactement la distribution (5 thèmes par défaut : 3 chacun)', () => {
    const board = generateBoard(BOARD_THEMES, P, () => 0.5)
    expect(board).toHaveLength(P.size)
    const counts: Record<string, number> = {}
    for (const t of board) counts[t] = (counts[t] ?? 0) + 1
    expect(counts).toEqual({
      quiz_sciences: 3,
      quiz_geographie: 3,
      quiz_histoire: 3,
      quiz_sport: 3,
      quiz_musique: 3,
      trap: 3,
      steal: 3,
      rocket: 2,
      mystery: 1,
    })
    expect(counts).toEqual(boardTileCounts(BOARD_THEMES, P))
  })
  it('sous-ensemble de thèmes : les 15 cases à question sont réparties au plus juste', () => {
    expect(boardTileCounts(['histoire', 'sport'], P)).toMatchObject({ quiz_histoire: 8, quiz_sport: 7 })
    expect(boardTileCounts(['musique'], P)).toMatchObject({ quiz_musique: 15 })
    const board = generateBoard(['histoire', 'sport'], P, () => 0.5)
    expect(board).toHaveLength(P.size)
    expect(board.filter((t) => t === 'quiz_histoire')).toHaveLength(8)
    expect(board.filter((t) => t === 'quiz_sport')).toHaveLength(7)
    expect(board.some((t) => t.startsWith('quiz_') && t !== 'quiz_histoire' && t !== 'quiz_sport')).toBe(false)
  })
  it('mélange réellement (deux rng différents donnent des ordres différents)', () => {
    const a = generateBoard(BOARD_THEMES, P, sequenceRng([0.1, 0.9, 0.3, 0.7, 0.05, 0.55]))
    const b = generateBoard(BOARD_THEMES, P, sequenceRng([0.9, 0.1, 0.7, 0.3, 0.55, 0.05]))
    expect(a).not.toEqual(b)
    expect([...a].sort()).toEqual([...b].sort())
  })
})

describe('BOARD_PRESETS', () => {
  it('chaque preset est cohérent : questions + spéciales = taille, plafond > plancher', () => {
    for (const preset of Object.values(BOARD_PRESETS)) {
      const specials = Object.values(preset.specialTileCounts).reduce((a, b) => a + (b ?? 0), 0)
      expect(preset.questionTileCount + specials).toBe(preset.size)
      expect(preset.maxTimeBankMs).toBeGreaterThan(MIN_TIME_BANK_MS)
      const board = generateBoard(BOARD_THEMES, preset, () => 0.5)
      expect(board).toHaveLength(preset.size)
      expect(board.filter((t) => t.startsWith('quiz_'))).toHaveLength(preset.questionTileCount)
    }
  })
  it('les presets grandissent ensemble : plus de cases = plafond de banque plus haut', () => {
    expect(BOARD_PRESETS.short.size).toBeLessThan(BOARD_PRESETS.normal.size)
    expect(BOARD_PRESETS.normal.size).toBeLessThan(BOARD_PRESETS.long.size)
    expect(BOARD_PRESETS.short.maxTimeBankMs).toBeLessThan(BOARD_PRESETS.normal.maxTimeBankMs)
    expect(BOARD_PRESETS.normal.maxTimeBankMs).toBeLessThan(BOARD_PRESETS.long.maxTimeBankMs)
  })
})

describe('clampBank', () => {
  it('écrête au plancher de 10 s', () => {
    expect(clampBank(7_000, MAX)).toBe(MIN_TIME_BANK_MS)
    expect(clampBank(10_000, MAX)).toBe(10_000)
    expect(clampBank(-5_000, MAX)).toBe(MIN_TIME_BANK_MS)
  })
  it('écrête au plafond du preset', () => {
    expect(clampBank(1_000_000, MAX)).toBe(MAX)
    expect(clampBank(MAX, MAX)).toBe(MAX)
    expect(clampBank(MAX - 1, MAX)).toBe(MAX - 1)
    // Un preset plus grand relève le plafond : la même banque n'est plus écrêtée.
    expect(clampBank(100_000, BOARD_PRESETS.normal.maxTimeBankMs)).toBe(100_000)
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
  const tilesOf = (type: TileType): TileType[] => Array.from({ length: P.size }, () => type)

  it('signale la question à déclencher, sans delta immédiat ni mutation de banque', () => {
    const banks = { 1: 20_000, 2: 25_000 }
    const r = resolveTileEffect({
      tiles: tilesOf('quiz_histoire'),
      landingPos: 1,
      userId: 1,
      timeBanks: banks,
      maxBankMs: MAX,
    })
    expect(r).toMatchObject({ resolvedType: 'quiz_histoire', deltaMs: 0, questionTheme: 'histoire' })
    expect(r.timeBanks).toEqual(banks)
  })
  it('rebond de fusée sur une case à thème : la question se déclenche à la position finale', () => {
    const tiles: TileType[] = Array.from({ length: P.size }, () => 'bonus_small')
    tiles[0] = 'rocket' // position 1
    tiles[3] = 'quiz_sport' // position 4 = 1 + 3
    const r = resolveTileEffect({ tiles, landingPos: 1, userId: 1, timeBanks: { 1: 20_000 }, maxBankMs: MAX })
    expect(r).toMatchObject({ resolvedType: 'quiz_sport', deltaMs: 0, bounceTo: 4, questionTheme: 'sport' })
    expect(r.timeBanks[1]).toBe(20_000)
  })
})

describe('applyQuestionSteal', () => {
  it('transfère 5000 ms du joueur actif au repêcheur', () => {
    const r = applyQuestionSteal({ 1: 20_000, 2: 15_000 }, 1, 2, MAX)
    expect(r.stolenMs).toBe(QUESTION_STEAL_MS)
    expect(r.timeBanks).toEqual({ 1: 15_000, 2: 20_000 })
  })
  it('écrête au plancher du joueur actif, ne transfère que le delta réel', () => {
    const r = applyQuestionSteal({ 1: 12_000, 2: 15_000 }, 1, 2, MAX)
    expect(r.stolenMs).toBe(2_000)
    expect(r.timeBanks).toEqual({ 1: MIN_TIME_BANK_MS, 2: 17_000 })
  })
  it('joueur actif déjà au plancher → rien à voler', () => {
    const banks = { 1: MIN_TIME_BANK_MS, 2: 15_000 }
    const r = applyQuestionSteal(banks, 1, 2, MAX)
    expect(r.stolenMs).toBe(0)
    expect(r.timeBanks).toEqual(banks)
  })
  it('repêcheur proche du plafond : ne vole que ce qu’il peut encaisser', () => {
    const r = applyQuestionSteal({ 1: 30_000, 2: MAX - 1_000 }, 1, 2, MAX)
    expect(r.stolenMs).toBe(1_000)
    expect(r.timeBanks).toEqual({ 1: 29_000, 2: MAX })
  })
})

describe('resolveTileEffect — bonus/jackpot/trap', () => {
  const tilesOf = (type: TileType): TileType[] => Array.from({ length: P.size }, () => type)

  it('bonus_small ajoute 5000 ms', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('bonus_small'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 20_000, 2: 20_000 },
      maxBankMs: MAX,
    })
    expect(r).toMatchObject({ resolvedType: 'bonus_small', deltaMs: 5_000 })
    expect(r.timeBanks[1]).toBe(25_000)
  })
  it('bonus_big ajoute 10000 ms, jackpot 15000 ms', () => {
    const big = resolveTileEffect({
      tiles: tilesOf('bonus_big'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 20_000 },
      maxBankMs: MAX,
    })
    expect(big.deltaMs).toBe(10_000)
    const jp = resolveTileEffect({
      tiles: tilesOf('jackpot'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 20_000 },
      maxBankMs: MAX,
    })
    expect(jp.deltaMs).toBe(15_000)
  })
  it('trap retire 5000 ms sans franchir le plancher', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('trap'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 20_000 },
      maxBankMs: MAX,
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
      maxBankMs: MAX,
    })
    expect(r.timeBanks[1]).toBe(MIN_TIME_BANK_MS)
    expect(r.deltaMs).toBe(-2_000) // delta réellement appliqué, pas -5000
  })
  it('bonus écrêté au plafond (banque proche du max du preset)', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('jackpot'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: MAX - 2_000 },
      maxBankMs: MAX,
    })
    expect(r.timeBanks[1]).toBe(MAX)
    expect(r.deltaMs).toBe(2_000) // delta réellement appliqué, pas +15000
  })
})

describe('resolveTileEffect — steal', () => {
  const tilesOf = (type: TileType): TileType[] => Array.from({ length: P.size }, () => type)

  it('vole 5000 ms au joueur le mieux loti (autre que soi)', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 10_000, 2: 30_000, 3: 15_000 },
      maxBankMs: MAX,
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
      maxBankMs: MAX,
    })
    expect(r.targetUserId).toBe(2)
    expect(r.timeBanks[2]).toBe(MIN_TIME_BANK_MS)
    expect(r.deltaMs).toBe(2_000)
    expect(r.timeBanks[1]).toBe(12_000)
  })
  it('voleur proche du plafond : le transfert est borné par ce qu’il peut encaisser', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: MAX - 2_000, 2: MAX },
      maxBankMs: MAX,
    })
    expect(r.targetUserId).toBe(2)
    expect(r.deltaMs).toBe(2_000) // pas 5000 : la victime ne perd que ce que le voleur encaisse
    expect(r.timeBanks).toEqual({ 1: MAX, 2: MAX - 2_000 })
  })
  it('égalité entre plusieurs victimes potentielles → tirage au hasard parmi les ex æquo', () => {
    const rngPickFirst = sequenceRng([0]) // Math.floor(0 * 2) = 0 -> premier candidat
    const rngPickSecond = sequenceRng([0.99]) // Math.floor(0.99 * 2) = 1 -> second candidat
    const banks = { 1: 10_000, 2: 20_000, 3: 20_000 }
    const first = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: banks,
      maxBankMs: MAX,
      rng: rngPickFirst,
    })
    const second = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: banks,
      maxBankMs: MAX,
      rng: rngPickSecond,
    })
    expect(first.targetUserId).toBe(2)
    expect(second.targetUserId).toBe(3)
  })
  it('voleur seul en tête → aucun effet (message moqueur côté client)', () => {
    const r = resolveTileEffect({
      tiles: tilesOf('steal'),
      landingPos: 1,
      userId: 1,
      timeBanks: { 1: 30_000, 2: 20_000, 3: 15_000 },
      maxBankMs: MAX,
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
      maxBankMs: MAX,
    })
    expect(r.noEffect).toBeUndefined()
    expect(r.targetUserId).toBe(2)
  })
})

describe('resolveTileEffect — rocket', () => {
  it('avance de 3 cases supplémentaires et applique la case cible', () => {
    const tiles: TileType[] = Array.from({ length: P.size }, () => 'bonus_small')
    tiles[0] = 'rocket' // position 1
    tiles[3] = 'jackpot' // position 4 = 1 + 3
    const r = resolveTileEffect({ tiles, landingPos: 1, userId: 1, timeBanks: { 1: 20_000 }, maxBankMs: MAX })
    expect(r).toMatchObject({ resolvedType: 'jackpot', deltaMs: 15_000, bounceTo: 4 })
    expect(r.timeBanks[1]).toBe(35_000)
  })
  it('une fusée qui atterrit sur une fusée ne rebondit pas une seconde fois', () => {
    const tiles: TileType[] = Array.from({ length: P.size }, () => 'bonus_small')
    tiles[0] = 'rocket' // position 1
    tiles[3] = 'rocket' // position 4 = 1 + 3 : seconde fusée, chaînage bloqué
    const r = resolveTileEffect({ tiles, landingPos: 1, userId: 1, timeBanks: { 1: 20_000 }, maxBankMs: MAX })
    expect(r).toMatchObject({ resolvedType: 'rocket', deltaMs: 0, bounceTo: 4, noEffect: true })
    expect(r.timeBanks[1]).toBe(20_000) // banque inchangée
  })
  it('rebond qui atteint ou dépasse l’arrivée : pas de case cible, pas d’effet', () => {
    const tiles: TileType[] = Array.from({ length: P.size }, () => 'jackpot')
    tiles[P.size - 1] = 'rocket' // dernière case
    const r = resolveTileEffect({ tiles, landingPos: P.size, userId: 1, timeBanks: { 1: 20_000 }, maxBankMs: MAX })
    expect(r).toMatchObject({ resolvedType: 'rocket', deltaMs: 0, bounceTo: FINISH })
    expect(r.timeBanks[1]).toBe(20_000)
  })
  it('l’arrivée du rebond est déduite de la taille du plateau fourni (grand preset)', () => {
    const big = BOARD_PRESETS.long
    const tiles: TileType[] = Array.from({ length: big.size }, () => 'jackpot')
    tiles[big.size - 1] = 'rocket' // dernière case du plateau de 48
    const r = resolveTileEffect({
      tiles,
      landingPos: big.size,
      userId: 1,
      timeBanks: { 1: 20_000 },
      maxBankMs: big.maxTimeBankMs,
    })
    expect(r).toMatchObject({ resolvedType: 'rocket', deltaMs: 0, bounceTo: boardFinishPos(big.size) })
  })
})

describe('resolveTileEffect — mystery', () => {
  it('résout un effet parmi les 6 autres types, jamais mystery elle-même', () => {
    const tiles: TileType[] = Array.from({ length: P.size }, () => 'bonus_small')
    tiles[0] = 'mystery'
    for (let i = 0; i < 6; i++) {
      const r = resolveTileEffect({
        tiles,
        landingPos: 1,
        userId: 1,
        timeBanks: { 1: 20_000, 2: 20_000 },
        maxBankMs: MAX,
        rng: sequenceRng([i / 6]),
      })
      expect(r.resolvedType).not.toBe('mystery')
    }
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
