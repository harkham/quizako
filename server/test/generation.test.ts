import { describe, it, expect } from 'vitest'
import {
  buildPrompt,
  parseGenerationOutput,
  filterUnseenQuestions,
  normalizeText,
  buildAwardsPrompt,
  parseAwardsOutput,
  splitIntoChunks,
  DOMAINS,
  type AwardsPlayerData,
} from '../src/generation.js'

const questions = [
  { text: 'Capitale de la France ?', answer: 'Paris', accepted: [], factKey: 'france|capitale|paris', domain: 'geographie' },
  { text: 'Auteur des Misérables ?', answer: 'Victor Hugo', accepted: ['Hugo'], factKey: 'miserables|auteur|victor_hugo', domain: 'litterature' },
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
  it('sans historique à exclure, ne mentionne aucune interdiction', () => {
    const p = buildPrompt('le sport', 5)
    expect(p).not.toContain('DÉJÀ POSÉS')
  })
  it('avec un historique à exclure, interdit les faits et réponses déjà utilisés', () => {
    const p = buildPrompt('cinéma', 5, { factKeys: ['titanic|realisateur|james_cameron'], answers: ['johnny depp'] })
    expect(p).toContain('DÉJÀ POSÉS')
    expect(p).toContain('titanic|realisateur|james_cameron')
    expect(p).toContain('johnny depp')
  })
  it('demande toujours un factKey dans le format de sortie attendu', () => {
    const p = buildPrompt('le sport', 5)
    expect(p).toContain('factKey')
  })
  it('demande un domaine issu de la taxonomie fermée', () => {
    const p = buildPrompt('le sport', 5)
    expect(p).toContain('"domain"')
    for (const d of DOMAINS) expect(p).toContain(d)
  })
  it('mode aléatoire : signale les domaines surreprésentés à éviter', () => {
    const p = buildPrompt(null, 5, { factKeys: [], answers: [], overusedDomains: ['histoire', 'sport'] })
    expect(p).toContain('histoire, sport')
    expect(p).toContain('privilégie les autres domaines')
  })
  it('mode thème imposé : ignore les domaines surreprésentés', () => {
    const p = buildPrompt('cinéma', 5, { factKeys: [], answers: [], overusedDomains: ['histoire'] })
    expect(p).not.toContain('privilégie les autres domaines')
  })
})

describe('buildPrompt — mode visuel', () => {
  it('ajoute la consigne de questions-image quand visual=true', () => {
    const p = buildPrompt('les monuments', 8, { factKeys: [], answers: [] }, false, true)
    expect(p).toContain('imageQuery')
    expect(p.toLowerCase()).toContain('wikip') // renvoie à Wikipédia
  })
  it('n’ajoute pas la consigne visuelle par défaut (visual=false)', () => {
    const p = buildPrompt('les monuments', 8)
    expect(p).not.toContain('imageQuery')
  })
})

describe('parseGenerationOutput — imageQuery', () => {
  it('conserve imageQuery quand présent, absent sinon', () => {
    const out = cliEnvelope(
      JSON.stringify({
        questions: [
          { text: 'Quel est ce monument ?', answer: 'Tour Eiffel', accepted: [], factKey: 'paris|monument|tour_eiffel', domain: 'geographie', imageQuery: 'Tour Eiffel' },
          { text: 'Capitale de la France ?', answer: 'Paris', accepted: [], factKey: 'france|capitale|paris', domain: 'geographie' },
        ],
      })
    )
    const parsed = parseGenerationOutput(out, 2)
    expect(parsed[0].imageQuery).toBe('Tour Eiffel')
    expect(parsed[1].imageQuery).toBeUndefined()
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
    const noAccepted = { questions: [{ text: 'Q ?', answer: 'R', factKey: 'x|y|r' }] }
    expect(parseGenerationOutput(cliEnvelope(JSON.stringify(noAccepted)), 1)).toEqual([
      { text: 'Q ?', answer: 'R', accepted: [], factKey: 'x|y|r', domain: 'autre' },
    ])
  })
  it('rejette une question sans factKey', () => {
    const bad = { questions: [{ text: 'Q ?', answer: 'R', accepted: [] }] }
    expect(() => parseGenerationOutput(cliEnvelope(JSON.stringify(bad)), 1)).toThrow(/factKey/)
  })
  it('normalise le domaine (accents/casse) et rabat sur "autre" un domaine hors taxonomie', () => {
    const raw = {
      questions: [
        { text: 'Q1 ?', answer: 'R1', factKey: 'a|b|r1', domain: 'Géographie' },
        { text: 'Q2 ?', answer: 'R2', factKey: 'c|d|r2', domain: 'philatélie' },
      ],
    }
    const parsed = parseGenerationOutput(cliEnvelope(JSON.stringify(raw)), 2)
    expect(parsed[0].domain).toBe('geographie')
    expect(parsed[1].domain).toBe('autre')
  })
})

describe('filterUnseenQuestions', () => {
  it('écarte un candidat dont le factKey a déjà été utilisé', () => {
    const kept = filterUnseenQuestions(questions, { factKeys: ['france|capitale|paris'], answers: [] })
    expect(kept).toEqual([questions[1]])
  })
  it('écarte un candidat dont la réponse normalisée a déjà été utilisée', () => {
    const kept = filterUnseenQuestions(questions, { factKeys: [], answers: ['victor hugo'] })
    expect(kept).toEqual([questions[0]])
  })
  it('écarte les doublons internes au même lot', () => {
    const dup = { text: 'Qui a écrit Les Misérables, en 1862 ?', answer: 'Victor Hugo', accepted: [], factKey: 'miserables|auteur|victor_hugo' }
    const kept = filterUnseenQuestions([...questions, dup], { factKeys: [], answers: [] })
    expect(kept).toEqual(questions)
  })
  it('ignore accents/casse lors de la comparaison', () => {
    const kept = filterUnseenQuestions(questions, { factKeys: [], answers: ['VICTOR HUGO'] })
    expect(kept).toEqual([questions[0]])
  })
  it('écarte un candidat dont une variante acceptée correspond à une réponse déjà utilisée', () => {
    const kept = filterUnseenQuestions(questions, { factKeys: [], answers: ['hugo'] })
    expect(kept).toEqual([questions[0]])
  })
  it('écarte un candidat dont la réponse correspond à une variante acceptée d’un candidat gardé', () => {
    const dup = { text: 'Nom de famille de l’auteur des Misérables ?', answer: 'Hugo', accepted: [], factKey: 'miserables|nom_auteur|hugo' }
    const kept = filterUnseenQuestions([...questions, dup], { factKeys: [], answers: [] })
    expect(kept).toEqual(questions)
  })
})

describe('splitIntoChunks', () => {
  it('ne dépasse jamais la taille de lot pour un total qui la dépasse', () => {
    expect(splitIntoChunks(30, 10)).toEqual([10, 10, 10])
  })
  it('répartit le reste le plus équitablement possible', () => {
    expect(splitIntoChunks(22, 10)).toEqual([8, 7, 7])
  })
  it('retourne un seul lot si le total tient dedans', () => {
    expect(splitIntoChunks(8, 10)).toEqual([8])
  })
  it('la somme des lots est toujours égale au total', () => {
    for (const total of [1, 5, 10, 11, 15, 22, 30, 45]) {
      expect(splitIntoChunks(total, 10).reduce((a, b) => a + b, 0)).toBe(total)
    }
  })
})

describe('normalizeText', () => {
  it('retire accents, casse et espaces superflus', () => {
    expect(normalizeText('  Cinéma Français  ')).toBe('cinema francais')
  })
  it('préserve la ponctuation interne (factKey)', () => {
    expect(normalizeText('Titanic|Réalisateur|James_Cameron')).toBe('titanic|realisateur|james_cameron')
  })
})

const playersData: AwardsPlayerData[] = [
  {
    userId: 1,
    pseudo: 'alice',
    score: 950,
    rank: 1,
    answers: [
      { question: 'Capitale de la France ?', canonical: 'Paris', given: 'Paris', correct: true, responseMs: 3200 },
    ],
  },
  {
    userId: 2,
    pseudo: 'bob',
    score: 0,
    rank: 2,
    answers: [
      { question: 'Capitale de la France ?', canonical: 'Paris', given: 'Napoléon', correct: false, responseMs: 21000 },
    ],
  },
]
const awards = [
  { userId: 1, title: 'Le sans-faute', reason: 'A tout bon, même pas drôle.' },
  { userId: 2, title: 'Le roi du hors-sujet', reason: 'A répondu « Napoléon » à une question de géographie.' },
]

describe('buildAwardsPrompt', () => {
  it('contient les consignes de ton et les données des joueurs', () => {
    const p = buildAwardsPrompt(playersData)
    expect(p).toContain('moqueur')
    expect(p).toContain('award')
    expect(p).toContain('alice')
    expect(p).toContain('Napoléon') // les vraies réponses sont dans le prompt
    expect(p).toContain('"awards"') // format de sortie attendu
  })
  it('calibre le ton : moquerie pour les ratés, éloge pour les réussites', () => {
    const p = buildAwardsPrompt(playersData)
    expect(p).toContain('charrie sans pitié')
    expect(p).toContain('élogieux')
    expect(p).toMatch(/JAMAIS une bonne réponse/)
  })
})

describe('parseAwardsOutput', () => {
  it('parse une sortie CLI valide', () => {
    const stdout = cliEnvelope(JSON.stringify({ awards }))
    expect(parseAwardsOutput(stdout, [1, 2])).toEqual(awards)
  })
  it('extrait le JSON même entouré de texte', () => {
    const stdout = cliEnvelope('Roulement de tambour…\n' + JSON.stringify({ awards }) + '\nBravo à tous !')
    expect(parseAwardsOutput(stdout, [1, 2])).toEqual(awards)
  })
  it('rejette un award manquant (joueur oublié)', () => {
    const stdout = cliEnvelope(JSON.stringify({ awards: [awards[0]] }))
    expect(() => parseAwardsOutput(stdout, [1, 2])).toThrow(/award par joueur/)
  })
  it('rejette un userId inconnu', () => {
    const stdout = cliEnvelope(JSON.stringify({ awards: [awards[0], { ...awards[1], userId: 99 }] }))
    expect(() => parseAwardsOutput(stdout, [1, 2])).toThrow(/award par joueur/)
  })
  it('rejette un doublon de joueur', () => {
    const stdout = cliEnvelope(JSON.stringify({ awards: [awards[0], { ...awards[1], userId: 1 }] }))
    expect(() => parseAwardsOutput(stdout, [1, 2])).toThrow(/award par joueur/)
  })
  it('rejette un titre vide', () => {
    const stdout = cliEnvelope(JSON.stringify({ awards: [awards[0], { ...awards[1], title: '  ' }] }))
    expect(() => parseAwardsOutput(stdout, [1, 2])).toThrow(/titre/i)
  })
  it('rejette une justification vide', () => {
    const stdout = cliEnvelope(JSON.stringify({ awards: [awards[0], { ...awards[1], reason: '' }] }))
    expect(() => parseAwardsOutput(stdout, [1, 2])).toThrow(/justification/i)
  })
  it('rejette une sortie non-JSON', () => {
    expect(() => parseAwardsOutput('pas du json', [1])).toThrow()
  })
})
