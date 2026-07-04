import { describe, it, expect } from 'vitest'
import { normalize, isMatch } from '../src/matching.js'

describe('normalize', () => {
  it('met en minuscules et retire les accents', () => {
    expect(normalize('Éléphant')).toBe('elephant')
  })
  it('retire la ponctuation et normalise les espaces', () => {
    expect(normalize('  Jean -  Paul  Sartre! ')).toBe('jean paul sartre')
  })
  it("retire l'article initial", () => {
    expect(normalize('Le Louvre')).toBe('louvre')
    expect(normalize("L'Italie")).toBe('italie')
    expect(normalize('The Beatles')).toBe('beatles')
  })
  it("ne retire pas un article au milieu", () => {
    expect(normalize('guerre des étoiles')).toBe('guerre des etoiles')
  })
})

describe('isMatch', () => {
  it('valide la réponse canonique exacte modulo normalisation', () => {
    expect(isMatch('  la TOUR eiffel ', 'La Tour Eiffel', [])).toBe(true)
  })
  it('valide une variante acceptée', () => {
    expect(isMatch('JFK', 'John Fitzgerald Kennedy', ['JFK', 'Kennedy'])).toBe(true)
  })
  it('refuse une réponse différente', () => {
    expect(isMatch('Tour Montparnasse', 'La Tour Eiffel', [])).toBe(false)
  })
  it('refuse une réponse vide ou uniquement ponctuation', () => {
    expect(isMatch('', 'Paris', [])).toBe(false)
    expect(isMatch('???', 'Paris', [])).toBe(false)
  })
})
