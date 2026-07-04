import { describe, it, expect } from 'vitest'
import { buildPrompt, parseGenerationOutput } from '../src/generation.js'

const questions = [
  { text: 'Capitale de la France ?', answer: 'Paris', accepted: [] },
  { text: 'Auteur des Misérables ?', answer: 'Victor Hugo', accepted: ['Hugo'] },
]
const cliEnvelope = (result: string) => JSON.stringify({ type: 'result', subtype: 'success', result })

describe('buildPrompt', () => {
  it('contient le thème et le nombre de questions', () => {
    const p = buildPrompt('cinéma des années 90', 10)
    expect(p).toContain('cinéma des années 90')
    expect(p).toContain('10')
  })
  it('contient le calibrage de difficulté avec les questions de référence', () => {
    const p = buildPrompt('le sport', 5)
    expect(p).toContain('quartier d’affaires de Shinjuku') // exemple few-shot
    expect(p).toContain('indice')
    expect(p).toMatch(/actualité/)
  })
  it('mode aléatoire (theme null) : consigne culture générale variée sans thème imposé', () => {
    const p = buildPrompt(null, 8)
    expect(p).toContain('culture générale variée')
    expect(p).toContain('mélange les domaines')
    expect(p).not.toContain('thème suivant')
    expect(p).not.toContain('thème demandé')
    expect(p).toContain('8')
    expect(p).toContain('quartier d’affaires de Shinjuku') // calibrage few-shot conservé
  })
})

describe('parseGenerationOutput', () => {
  it('parse une sortie CLI valide', () => {
    const stdout = cliEnvelope(JSON.stringify({ questions }))
    expect(parseGenerationOutput(stdout, 2)).toEqual(questions)
  })
  it('extrait le JSON même entouré de texte', () => {
    const stdout = cliEnvelope('Voici les questions :\n' + JSON.stringify({ questions }) + '\nBon quiz !')
    expect(parseGenerationOutput(stdout, 2)).toEqual(questions)
  })
  it('rejette un nombre de questions incorrect', () => {
    const stdout = cliEnvelope(JSON.stringify({ questions }))
    expect(() => parseGenerationOutput(stdout, 5)).toThrow(/questions/)
  })
  it('rejette une question sans réponse', () => {
    const bad = { questions: [{ text: 'Q ?', answer: '', accepted: [] }] }
    expect(() => parseGenerationOutput(cliEnvelope(JSON.stringify(bad)), 1)).toThrow()
  })
  it('rejette une sortie non-JSON', () => {
    expect(() => parseGenerationOutput('boom', 2)).toThrow()
  })
  it('normalise accepted manquant en tableau vide', () => {
    const noAccepted = { questions: [{ text: 'Q ?', answer: 'R' }] }
    expect(parseGenerationOutput(cliEnvelope(JSON.stringify(noAccepted)), 1)).toEqual([
      { text: 'Q ?', answer: 'R', accepted: [] },
    ])
  })
})
