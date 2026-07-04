import { describe, it, expect } from 'vitest'
import { computePoints } from '../src/scoring.js'

describe('computePoints', () => {
  it('donne 1000 points pour une réponse instantanée', () => {
    expect(computePoints(0, 25000)).toBe(1000)
  })
  it('donne 500 points pour une réponse à la dernière milliseconde', () => {
    expect(computePoints(25000, 25000)).toBe(500)
  })
  it('donne 750 points à mi-temps', () => {
    expect(computePoints(12500, 25000)).toBe(750)
  })
  it('borne à 500 si le temps de réponse dépasse le total', () => {
    expect(computePoints(30000, 25000)).toBe(500)
  })
})
