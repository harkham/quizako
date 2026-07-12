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

describe('isMatch avec tolérance orthographique', () => {
  it('reste strict au niveau 0 (défaut)', () => {
    expect(isMatch('Marseile', 'Marseille', [])).toBe(false)
    expect(isMatch('Marseile', 'Marseille', [], 0)).toBe(false)
  })
  it('pardonne une lettre manquante, en trop ou substituée', () => {
    expect(isMatch('Marseile', 'Marseille', [], 1)).toBe(true)
    expect(isMatch('Marseiille', 'Marseille', [], 1)).toBe(true)
    expect(isMatch('Marceille', 'Marseille', [], 1)).toBe(true)
  })
  it('pardonne une inversion de lettres adjacentes', () => {
    expect(isMatch('Marsielle', 'Marseille', [], 1)).toBe(true)
  })
  it('pardonne deux fautes sur un mot long au niveau 1, pas au niveau 0', () => {
    expect(isMatch('Marceill', 'Marseille', [], 1)).toBe(true)
    expect(isMatch('Marceill', 'Marseille', [], 0)).toBe(false)
  })
  it('pardonne une espace fusionnée ou parasite', () => {
    expect(isMatch('newyork', 'New York', [], 1)).toBe(true)
  })
  it('ne pardonne jamais un mot manquant', () => {
    expect(isMatch('York', 'New York', [], 2)).toBe(false)
  })
  it('protège les mots courts distinctifs (chiffres romains)', () => {
    expect(isMatch('Louis XVI', 'Louis XIV', [], 1)).toBe(false)
  })
  it('exige les réponses chiffrées exactes, quel que soit le niveau', () => {
    expect(isMatch('1915', '1815', [], 2)).toBe(false)
  })
  it("applique la tolérance aussi aux variantes acceptées", () => {
    expect(isMatch('Kenedy', 'John Fitzgerald Kennedy', ['JFK', 'Kennedy'], 1)).toBe(true)
  })
  it('le niveau 2 pardonne les mots de 3 lettres, pas le niveau 1', () => {
    expect(isMatch('Bali', 'Bal', [], 1)).toBe(false)
    expect(isMatch('Bali', 'Bal', [], 2)).toBe(true)
  })
})
