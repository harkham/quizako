import { describe, it, expect } from 'vitest'
import { computePoints, loneWolfBonus, streakBonus } from '../src/scoring.js'

describe('computePoints', () => {
  it('donne 150 points au premier (100 de base + 50 de bonus)', () => {
    expect(computePoints(1, 3)).toBe(150)
  })
  it('donne 130 points au deuxième s’il y a au moins 3 bonnes réponses', () => {
    expect(computePoints(2, 3)).toBe(130)
  })
  it('donne 100 points au deuxième s’il n’y a que 2 bonnes réponses', () => {
    expect(computePoints(2, 2)).toBe(100)
  })
  it('donne 100 points aux autres bonnes réponses', () => {
    expect(computePoints(3, 5)).toBe(100)
  })
})

describe('streakBonus', () => {
  it('ne donne aucun bonus pour une bonne réponse isolée', () => {
    expect(streakBonus(0)).toBe(0)
    expect(streakBonus(1)).toBe(0)
  })
  it('ajoute 25 pts par réponse enchaînée à partir de deux d’affilée', () => {
    expect(streakBonus(2)).toBe(25)
    expect(streakBonus(3)).toBe(50)
    expect(streakBonus(4)).toBe(75)
    expect(streakBonus(5)).toBe(100)
  })
  it('plafonne le bonus à +100 (dès 5 d’affilée)', () => {
    expect(streakBonus(6)).toBe(100)
    expect(streakBonus(12)).toBe(100)
  })
})

describe('loneWolfBonus', () => {
  it('donne +100 quand le parieur est le seul à avoir bon', () => {
    expect(loneWolfBonus(1)).toBe(100)
  })
  it('donne +50 quand exactement deux joueurs ont bon', () => {
    expect(loneWolfBonus(2)).toBe(50)
  })
  it('ne donne aucun bonus à partir de trois bonnes réponses', () => {
    expect(loneWolfBonus(3)).toBe(0)
    expect(loneWolfBonus(5)).toBe(0)
  })
})
