import { describe, it, expect } from 'vitest'
import { computePoints } from '../src/scoring.js'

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
