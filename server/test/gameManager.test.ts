import { describe, it, expect, beforeEach, vi } from 'vitest'
import { openDb, type DB } from '../src/db.js'
import { GameManager, type ManagerEvent } from '../src/gameManager.js'
import type { AwardsPlayerData, Award } from '../src/generation.js'

const QUESTIONS = [
  { text: 'Capitale de la France ?', answer: 'Paris', accepted: [] },
  { text: 'Auteur des Misérables ?', answer: 'Victor Hugo', accepted: ['Hugo'] },
]

let db: DB
let manager: GameManager
let events: ManagerEvent[]
let clock: { t: number }
const alice = { id: 0, pseudo: 'alice' }
const bob = { id: 0, pseudo: 'bob' }
const tick = () => new Promise((r) => setTimeout(r, 0))
// Avance à la fois l'horloge injectée (clock.t, lue par this.now()) et les timers simulés de
// vitest : nécessaire dès qu'un calcul serveur dépend de this.now() (armRunTimer, combo…), sinon
// clock.t resterait figé pendant qu'un setTimeout simulé se déclenche « dans le futur ».
async function advance(ms: number) {
  clock.t += ms
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(() => {
  db = openDb(':memory:')
  for (const u of [alice, bob]) {
    const r = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES (?, 'h')").run(u.pseudo)
    u.id = Number(r.lastInsertRowid)
  }
  clock = { t: 1_000_000 }
  events = []
  manager = new GameManager(db, {
    generate: async () => QUESTIONS,
    questionMs: 25_000,
    now: () => clock.t,
  })
  manager.on('event', (e: ManagerEvent) => events.push(e))
})

const last = (event: string) => [...events].reverse().find((e) => e.event === event)

async function readyGame(): Promise<string> {
  const { code } = manager.createGame(alice, 'la France', 2)
  manager.joinGame(bob, code)
  return code
}

// Crée une partie sur un thème, la lance et attend la fin de génération. La génération n'ayant
// lieu qu'au lancement (et non à la création), il faut réellement démarrer la partie pour
// observer les arguments passés au générateur (exclusions, thème…).
async function playThemeGame(m: GameManager, theme: string): Promise<string> {
  const { code } = m.createGame(alice, theme, 1)
  m.joinGame(bob, code)
  m.startGame(alice.id, code)
  await tick()
  return code
}

describe('création et génération', () => {
  it('crée directement un lobby, puis génère au lancement', async () => {
    const { code } = manager.createGame(alice, 'la France', 2)
    expect(manager.getState(code, alice.id).status).toBe('lobby')
    manager.joinGame(bob, code)
    manager.startGame(alice.id, code)
    expect(manager.getState(code, alice.id).status).toBe('generating')
    await tick()
    expect(manager.getState(code, alice.id).status).toBe('question')
    expect((db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c).toBe(2)
  })
  it('passe en failed si la génération échoue au lancement, retry possible', async () => {
    const failing = new GameManager(db, { generate: async () => { throw new Error('boom') }, now: () => clock.t })
    const evts: ManagerEvent[] = []
    failing.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = failing.createGame(alice, 'x', 2)
    failing.joinGame(bob, code)
    failing.startGame(alice.id, code)
    await tick()
    expect(failing.getState(code, alice.id).status).toBe('failed')
    expect(() => failing.retryGeneration(bob.id, code)).toThrow() // pas l'hôte
    failing.retryGeneration(alice.id, code)
    expect(failing.getState(code, alice.id).status).toBe('generating')
  })
  it('un thème vide crée une partie « Culture générale » et génère sans thème', async () => {
    const themes: (string | null)[] = []
    const m = new GameManager(db, {
      generate: async (theme) => {
        themes.push(theme)
        return QUESTIONS
      },
      now: () => clock.t,
    })
    const { code } = m.createGame(alice, '   ', 2)
    expect(m.getState(code, alice.id).theme).toBe('Culture générale')
    expect(m.getState(code, alice.id).status).toBe('lobby')
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    expect(themes).toEqual([null])
  })
  it('diffuse imageUrl dans question:start en mode normal', async () => {
    const m = new GameManager(db, {
      generate: async () => [
        { text: 'Quel est ce monument ?', answer: 'Tour Eiffel', accepted: [], imageUrl: 'https://upload.wikimedia.org/te.jpg' },
      ],
      questionMs: 25_000,
      now: () => clock.t,
    })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'les monuments', 1)
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    const start = [...evts].reverse().find((e) => e.event === 'question:start')
    expect(start?.payload).toMatchObject({ imageUrl: 'https://upload.wikimedia.org/te.jpg' })
  })
  it('conserve imageUrl dans le snapshot getState (refresh/reconnect mi-question)', async () => {
    const m = new GameManager(db, {
      generate: async () => [
        { text: 'Quel est ce monument ?', answer: 'Tour Eiffel', accepted: [], imageUrl: 'https://upload.wikimedia.org/te.jpg' },
      ],
      questionMs: 25_000,
      now: () => clock.t,
    })
    const { code } = m.createGame(alice, 'les monuments', 1)
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    expect(m.getState(code, alice.id).status).toBe('question')
    expect(m.getState(code, alice.id).question?.imageUrl).toBe('https://upload.wikimedia.org/te.jpg')
  })
})

describe('anti-répétition — historique par thème', () => {
  it('exclut les faits et réponses déjà utilisés sur le même thème, même avec accents/casse différents', async () => {
    const calls: { theme: string | null; n: number; exclude: { factKeys: string[]; answers: string[] } }[] = []
    const gen = vi.fn(async (theme: string | null, n: number, exclude: { factKeys: string[]; answers: string[] }) => {
      calls.push({ theme, n, exclude })
      if (calls.length === 1) {
        return [
          { text: 'Qui a réalisé Titanic ?', answer: 'James Cameron', accepted: ['Cameron'], factKey: 'titanic|realisateur|james_cameron' },
        ]
      }
      return [{ text: 'Q ?', answer: 'R', accepted: [], factKey: 'q|r' }]
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    await playThemeGame(m, 'cinéma')
    await playThemeGame(m, 'Cinema') // même thème normalisé (accents/casse différents)
    expect(calls).toHaveLength(2)
    expect(calls[1].exclude.factKeys).toEqual(['titanic|realisateur|james_cameron'])
    expect(calls[1].exclude.answers).toEqual(['james cameron', 'cameron']) // variantes acceptées incluses
  })
  it('exclut un fait déjà posé même sur un autre thème, et sa réponse via la fenêtre globale', async () => {
    const calls: { exclude: { factKeys: string[]; answers: string[] } }[] = []
    const gen = vi.fn(async (_theme: string | null, _n: number, exclude: { factKeys: string[]; answers: string[] }) => {
      calls.push({ exclude })
      return [{ text: 'Q ?', answer: 'R', accepted: [], factKey: 'q|r' }]
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    await playThemeGame(m, 'cinéma')
    await playThemeGame(m, 'sport')
    expect(calls[1].exclude).toEqual({ factKeys: ['q|r'], answers: ['r'] })
  })
  it('décloisonnement standard ↔ plateau : chaque mode exclut les réponses récentes de l’autre', async () => {
    const calls: { theme: string | null; exclude: { factKeys: string[]; answers: string[] } }[] = []
    const gen = vi.fn(async (theme: string | null, n: number, exclude: { factKeys: string[]; answers: string[] }) => {
      calls.push({ theme, exclude })
      if (calls.length === 1) {
        return [
          { text: 'Qui a réalisé Titanic ?', answer: 'James Cameron', accepted: ['Cameron'], factKey: 'titanic|realisateur|james_cameron', domain: 'cinema' },
        ]
      }
      return Array.from({ length: n }, (_, i) => ({
        text: `${theme} Q${i}`,
        answer: `${theme} A${i}`,
        accepted: [],
        factKey: `${theme}|${i}`,
      }))
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    // Standard puis plateau : les pools de thème du plateau excluent la réponse (et ses
    // variantes acceptées) sortie en mode standard, bien que les thèmes soient différents.
    await playThemeGame(m, 'cinéma')
    const { code } = m.createGame(alice, 'x', 0, 'board')
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    const poolCalls = calls.filter((c) => c.theme === 'Histoire')
    expect(poolCalls.length).toBeGreaterThan(0)
    for (const c of poolCalls) {
      expect(c.exclude.answers).toContain('james cameron')
      expect(c.exclude.answers).toContain('cameron')
    }
    // Sens inverse : une partie standard lancée ensuite exclut les réponses persistées par les
    // pools du plateau (thème différent → seule la fenêtre globale peut les porter).
    await playThemeGame(m, 'la peinture')
    const last = calls[calls.length - 1]
    expect(last.theme).toBe('la peinture')
    expect(last.exclude.answers).toContain('histoire a0')
  })
  it('culture générale : exclut les réponses récentes de tous les thèmes, fenêtrées par domaine', async () => {
    const calls: { exclude: { factKeys: string[]; answers: string[] } }[] = []
    const gen = vi.fn(async (_theme: string | null, _n: number, exclude: { factKeys: string[]; answers: string[] }) => {
      calls.push({ exclude })
      return [
        { text: 'Qui a réalisé Titanic ?', answer: 'James Cameron', accepted: [], factKey: 'titanic|realisateur|james_cameron', domain: 'cinema' },
      ]
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    await playThemeGame(m, 'cinéma')
    await playThemeGame(m, '') // culture générale
    expect(calls[1].exclude.factKeys).toEqual(['titanic|realisateur|james_cameron'])
    expect(calls[1].exclude.answers).toEqual(['james cameron'])
  })
  it('exclut aussi les faits et réponses (avec variantes) des défis quotidiens', async () => {
    db.prepare("INSERT INTO daily_challenges (date, theme, status) VALUES ('2020-01-01', 'Culture générale', 'ready')").run()
    db.prepare(
      `INSERT INTO daily_questions (date, idx, text, answer, accepted, fact_key)
       VALUES ('2020-01-01', 0, 'Plus grande île de France métropolitaine ?', 'La Corse', ?, 'france|plus_grande_ile|corse')`
    ).run(JSON.stringify(['Corse']))
    const calls: { exclude: { factKeys: string[]; answers: string[] } }[] = []
    const gen = vi.fn(async (_theme: string | null, _n: number, exclude: { factKeys: string[]; answers: string[] }) => {
      calls.push({ exclude })
      return [{ text: 'Q ?', answer: 'R', accepted: [], factKey: 'q|r' }]
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    await playThemeGame(m, 'géographie')
    expect(calls[0].exclude.factKeys).toContain('france|plus_grande_ile|corse')
    expect(calls[0].exclude.answers).toContain('la corse')
    expect(calls[0].exclude.answers).toContain('corse')
  })
})

describe('mode survie — création', () => {
  it('rejette un nombre de vies hors bornes (1-99)', () => {
    expect(() => manager.createGame(alice, 'x', 0, 'survival', 0)).toThrow(/vies/)
    expect(() => manager.createGame(alice, 'x', 0, 'survival', 100)).toThrow(/vies/)
    expect(() => manager.createGame(alice, 'x', 0, 'survival')).toThrow(/vies/)
  })
  it('accepte un nombre de vies valide, persiste mode et lives', async () => {
    const { code } = manager.createGame(alice, 'x', 0, 'survival', 3)
    expect(manager.getState(code, alice.id).mode).toBe('survival')
    await tick()
    const row = db.prepare('SELECT mode, lives FROM games WHERE code = ?').get(code) as {
      mode: string
      lives: number
    }
    expect(row).toEqual({ mode: 'survival', lives: 3 })
  })
  it('le mode normal reste inchangé (mode par défaut, lives nul)', async () => {
    const { code } = manager.createGame(alice, 'la France', 2)
    expect(manager.getState(code, alice.id).mode).toBe('normal')
    await tick()
    const row = db.prepare('SELECT mode, lives FROM games WHERE code = ?').get(code) as {
      mode: string
      lives: number | null
    }
    expect(row).toEqual({ mode: 'normal', lives: null })
  })
  it('génère un premier lot de 5 questions (et non numQuestions)', async () => {
    const gen = vi.fn(async (_theme: string | null, n: number) => Array.from({ length: n }, (_, i) => ({
      text: `Q${i} ?`,
      answer: `R${i}`,
      accepted: [],
    })))
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', 3)
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    expect(m.getState(code, alice.id).status).toBe('question')
    expect(gen).toHaveBeenCalledWith('x', 5, { factKeys: [], answers: [] })
    expect((db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c).toBe(5)
  })
})

describe('mode survie — génération à la volée', () => {
  let batchesRequested: number[]
  let genImpl: (theme: string | null, n: number) => Promise<{ text: string; answer: string; accepted: string[] }[]>
  let m: GameManager

  beforeEach(() => {
    batchesRequested = []
    let counter = 0
    genImpl = async (_theme, n) => {
      batchesRequested.push(n)
      return Array.from({ length: n }, () => {
        counter += 1
        return { text: `Q${counter} ?`, answer: `R${counter}`, accepted: [] }
      })
    }
    m = new GameManager(db, { generate: (theme, n) => genImpl(theme, n), now: () => clock.t })
  })

  async function readySurvivalGame(lives = 3): Promise<string> {
    const { code } = m.createGame(alice, 'x', 0, 'survival', lives)
    await tick()
    m.joinGame(bob, code)
    return code
  }

  it('déclenche la génération du lot suivant en arrière-plan avant la fin du lot courant', async () => {
    const code = await readySurvivalGame()
    m.startGame(alice.id, code) // lot de 5, questions idx 0..4
    await tick()
    // avancer jusqu'à l'avant-dernière question du lot (idx 3) : le lot suivant doit être demandé
    for (let i = 0; i < 3; i++) {
      m.submitAnswer(alice.id, code, `R${i + 1}`)
      m.submitAnswer(bob.id, code, `R${i + 1}`)
      m.next(alice.id, code)
    }
    await tick()
    expect(batchesRequested).toEqual([5, 5]) // premier lot + lot suivant déjà demandé
  })

  it('affiche un écran d’attente (generating) si le lot suivant n’est pas prêt à temps', async () => {
    let resolveSlowBatch!: () => void
    let slowBatchCalls = 0
    genImpl = async (_theme, n) => {
      slowBatchCalls += 1
      if (slowBatchCalls === 1) return Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))
      await new Promise<void>((resolve) => { resolveSlowBatch = resolve })
      return Array.from({ length: n }, (_, i) => ({ text: `Q2-${i} ?`, answer: `R2-${i}`, accepted: [] }))
    }
    const code = await readySurvivalGame()
    m.startGame(alice.id, code)
    await tick()
    for (let i = 0; i < 5; i++) {
      m.submitAnswer(alice.id, code, `R${i}`)
      m.submitAnswer(bob.id, code, `R${i}`)
      m.next(alice.id, code) // la 5e itération tente de passer à idx 5 : hors du lot 1, lot 2 pas prêt
    }
    expect(m.getState(code, alice.id).status).toBe('generating')
    resolveSlowBatch()
    await tick()
    expect(m.getState(code, alice.id).status).toBe('question')
  })
})

describe('mode survie — vies', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  async function readySurvivalGame(lives = 3): Promise<{ code: string; m: GameManager }> {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', lives)
    await tick()
    m.joinGame(bob, code)
    return { code, m }
  }

  // carol doit exister dans `users` (foreign_keys = ON sur game_players.user_id).
  function addCarol(m: GameManager, code: string) {
    const r = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('carol', 'h')").run()
    const carol = { id: Number(r.lastInsertRowid), pseudo: 'carol' }
    m.joinGame(carol, code)
    return carol
  }

  it('refuse de démarrer à moins de 2 joueurs', async () => {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', 3)
    await tick()
    expect(() => m.startGame(alice.id, code)).toThrow(/2 joueurs/)
  })

  it('initialise les vies de chaque joueur au démarrage et les expose dans l’état', async () => {
    const { code, m } = await readySurvivalGame(3)
    m.startGame(alice.id, code)
    await tick()
    const state = m.getState(code, alice.id)
    expect(state.survivors).toEqual(expect.arrayContaining([alice.id, bob.id]))
    expect(state.livesTotal).toBe(3)
    expect(state.playerLives).toEqual({ [alice.id]: 3, [bob.id]: 3 })
  })

  it('inclut playerLives dans le payload question:start', async () => {
    const { code, m } = await readySurvivalGame(3)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    const start = evts.find((e) => e.event === 'question:start')!.payload as {
      durationMs: number
      playerLives?: Record<number, number>
    }
    expect(start.durationMs).toBe(25_000)
    expect(start.playerLives).toEqual({ [alice.id]: 3, [bob.id]: 3 })
  })

  it('une mauvaise réponse coûte une vie, une bonne réponse n’en coûte pas', async () => {
    const { code, m } = await readySurvivalGame(3)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0') // correct
    m.submitAnswer(bob.id, code, '') // vide -> rejeté
    const state = m.getState(code, alice.id)
    expect(state.playerLives).toEqual({ [alice.id]: 3, [bob.id]: 2 })
    expect(state.survivors).toEqual(expect.arrayContaining([alice.id, bob.id]))
  })

  it('ne pas répondre avant la fin du chrono coûte une vie', async () => {
    const { code, m } = await readySurvivalGame(3)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.endQuestion(code) // simule le timer : bob n'a pas répondu
    expect(m.getState(code, alice.id).playerLives).toEqual({ [alice.id]: 3, [bob.id]: 2 })
  })

  it('expose playerLives et survivors dans question:result', async () => {
    const { code, m } = await readySurvivalGame(2)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, '')
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      playerLives?: Record<number, number>
      survivors?: number[]
      isLast: boolean
    }
    expect(result.playerLives).toEqual({ [alice.id]: 2, [bob.id]: 1 })
    expect(result.survivors).toEqual(expect.arrayContaining([alice.id, bob.id]))
    expect(result.isLast).toBe(false)
  })

  it('élimine le joueur qui perd sa dernière vie et termine la partie quand il ne reste qu’un survivant', async () => {
    const { code, m } = await readySurvivalGame(1)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, '') // vide -> rejet direct, sans vote
    const elim = evts.find((e) => e.event === 'player:eliminated')
    expect(elim?.payload).toMatchObject({ userIds: [bob.id], remaining: 1 })
    const state = m.getState(code, alice.id)
    expect(state.survivors).toEqual([alice.id])
    expect(state.playerLives).toEqual({ [alice.id]: 1, [bob.id]: 0 })
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as { isLast: boolean }
    expect(result.isLast).toBe(true)
    m.next(alice.id, code) // un seul survivant -> fin de partie
    expect([...evts].reverse().find((e) => e.event === 'game:finished')).toBeDefined()
  })

  it('rejette la soumission d’un joueur éliminé à la question suivante', async () => {
    const { code, m } = await readySurvivalGame(1)
    const carol = addCarol(m, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, 'R0')
    m.submitAnswer(carol.id, code, '') // carol perd sa dernière vie -> éliminée
    expect(m.getState(code, alice.id).survivors).toEqual(expect.arrayContaining([alice.id, bob.id]))
    m.next(alice.id, code) // alice et bob encore vivants -> question suivante
    expect(m.getState(code, alice.id).status).toBe('question')
    expect(() => m.submitAnswer(carol.id, code, 'R1')).toThrow(/éliminé/)
  })

  it('la question se termine dès que tous les survivants ont répondu, sans attendre les éliminés', async () => {
    const { code, m } = await readySurvivalGame(1)
    const carol = addCarol(m, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, 'R0')
    m.submitAnswer(carol.id, code, '') // éliminée
    m.next(alice.id, code)
    m.submitAnswer(alice.id, code, 'R1')
    m.submitAnswer(bob.id, code, 'R1') // tous les vivants ont répondu -> reveal sans carol
    expect(m.getState(code, alice.id).status).toBe('reveal')
  })

  it('un vote rejeté coûte une vie à la résolution, un vote accepté non', async () => {
    const { code, m } = await readySurvivalGame(3)
    const carol = addCarol(m, code)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'presque-R0') // ambigu -> vote
    m.submitAnswer(bob.id, code, 'sorte-de-R0') // ambigu -> vote
    m.submitAnswer(carol.id, code, 'R0')
    // à la finalisation, les réponses en attente de vote n'ont encore rien coûté
    expect(m.getState(code, alice.id).playerLives).toEqual({ [alice.id]: 3, [bob.id]: 3, [carol.id]: 3 })
    // vote sur alice : rejeté -> -1 vie
    m.castVote(bob.id, code, alice.id, false)
    m.castVote(carol.id, code, alice.id, false)
    // vote sur bob : accepté -> rien
    m.castVote(alice.id, code, bob.id, true)
    m.castVote(carol.id, code, bob.id, true)
    expect(m.getState(code, alice.id).playerLives).toEqual({ [alice.id]: 2, [bob.id]: 3, [carol.id]: 3 })
    const voteResults = evts.filter((e) => e.event === 'vote:result')
    expect(voteResults[0].payload).toMatchObject({
      authorUserId: alice.id,
      accepted: false,
      playerLives: { [alice.id]: 2, [bob.id]: 3, [carol.id]: 3 },
      isLast: false,
    })
  })

  it('un vote rejeté sur la dernière vie élimine le joueur et peut terminer la partie', async () => {
    const { code, m } = await readySurvivalGame(1)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, 'presque-R0') // ambigu -> vote
    expect(m.getState(code, alice.id).survivors).toEqual(expect.arrayContaining([alice.id, bob.id]))
    m.castVote(alice.id, code, bob.id, false) // seule votante -> rejeté
    expect(evts.find((e) => e.event === 'player:eliminated')?.payload).toMatchObject({ userIds: [bob.id] })
    const voteResult = [...evts].reverse().find((e) => e.event === 'vote:result')!.payload as {
      isLast?: boolean
      survivors?: number[]
    }
    expect(voteResult.survivors).toEqual([alice.id])
    expect(voteResult.isLast).toBe(true)
    m.next(alice.id, code)
    expect([...evts].reverse().find((e) => e.event === 'game:finished')).toBeDefined()
  })
})

describe('mode survie — score et classement final', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  it('le classement de rapidité s’applique aussi en mode survie', async () => {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 0, 'survival', 3)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    clock.t += 5_000
    m.submitAnswer(alice.id, code, 'R0') // répond la première
    m.submitAnswer(bob.id, code, 'R0')
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      results: { userId: number; points: number }[]
    }
    // seulement 2 bonnes réponses -> pas de bonus 2e place (100 + 50 pour la première, 100 pour la seconde)
    expect(result.results.find((r) => r.userId === alice.id)!.points).toBe(150)
    expect(result.results.find((r) => r.userId === bob.id)!.points).toBe(100)
  })

  it('classement : dernier survivant 1er ; éliminés à la même question ex æquo, départagés par score', async () => {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 0, 'survival', 1)
    await tick()
    m.joinGame(bob, code)
    // carol doit exister dans `users` (foreign_keys = ON sur game_players.user_id).
    const carolRow = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('carol', 'h')").run()
    const carol = { id: Number(carolRow.lastInsertRowid), pseudo: 'carol' }
    m.joinGame(carol, code)
    m.startGame(alice.id, code) // tous à 1 vie
    await tick()
    m.submitAnswer(alice.id, code, 'R0') // alice répond juste (le score le plus haut)
    m.submitAnswer(bob.id, code, '')
    m.submitAnswer(carol.id, code, '') // bob et carol perdent leur unique vie ensemble
    expect(m.getState(code, alice.id).status).toBe('reveal') // alice seule vivante -> fin de question
    m.next(alice.id, code) // un seul survivant restant -> fin de partie
    const finished = [...evts].reverse().find((e) => e.event === 'game:finished')!.payload as {
      ranking: { userId: number; rank: number }[]
    }
    expect(finished.ranking[0]).toMatchObject({ userId: alice.id, rank: 1 })
    // bob et carol éliminés à la même question -> vrai ex æquo, départagé seulement par le score cumulé
    expect(finished.ranking.slice(1).map((r) => r.rank)).toEqual([2, 2])
  })

  it('trie le tableau de classement par rang, indépendamment de l’ordre d’arrivée des joueurs', async () => {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    // alice (hôte) rejoint en premier, mais ne doit PAS gagner : ce test vérifie que le
    // tableau est trié par rang, pas par ordre d'arrivée dans la partie.
    const { code } = m.createGame(alice, 'x', 0, 'survival', 1)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(bob.id, code, 'R0') // bob répond juste -> bob survivra
    m.submitAnswer(alice.id, code, '') // alice perd son unique vie -> éliminée, bob seul vivant
    m.next(alice.id, code) // seul l'hôte peut faire avancer la partie, même éliminé
    const finished = [...evts].reverse().find((e) => e.event === 'game:finished')!.payload as {
      ranking: { userId: number; rank: number }[]
    }
    expect(finished.ranking.map((r) => r.rank)).toEqual([1, 2])
    expect(finished.ranking[0]).toMatchObject({ userId: bob.id, rank: 1 })
  })
})

describe('lobby', () => {
  it('les joueurs rejoignent par code, refus après démarrage pour un inconnu', async () => {
    const code = await readyGame()
    expect(manager.getState(code, alice.id).players.map((p) => p.pseudo).sort()).toEqual(['alice', 'bob'])
    manager.startGame(alice.id, code)
    await tick()
    const carol = { id: 999, pseudo: 'carol' }
    expect(() => manager.joinGame(carol, code)).toThrow(/commencé/)
  })
  it('seul l’hôte peut démarrer', async () => {
    const code = await readyGame()
    expect(() => manager.startGame(bob.id, code)).toThrow()
  })
  it('refuse de démarrer à moins de 2 joueurs (mode normal)', async () => {
    const { code } = manager.createGame(alice, 'la France', 2)
    await tick()
    expect(() => manager.startGame(alice.id, code)).toThrow(/2 joueurs/)
  })
})

describe('déroulement d’une question', () => {
  it('valide automatiquement les réponses exactes et score selon la rapidité', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    expect(last('question:start')!.payload).toMatchObject({ index: 0, text: 'Capitale de la France ?' })
    clock.t += 5_000
    manager.submitAnswer(alice.id, code, 'paris')
    clock.t += 5_000
    manager.submitAnswer(bob.id, code, 'Lyon') // faux mais soumis → endQuestion (tous ont répondu)
    // "Lyon" ne matche pas le canonique : la réponse reste en attente de vote, mais ne bloque plus la partie.
    expect(manager.getState(code, alice.id).status).toBe('reveal')
    const result = last('question:result')!.payload as {
      results: { userId: number; correct: boolean | null; points: number }[]
    }
    const aliceRes = result.results.find((r) => r.userId === alice.id)!
    const bobRes = result.results.find((r) => r.userId === bob.id)!
    expect(aliceRes).toMatchObject({ correct: true, points: 150 }) // seule bonne réponse -> 100 + bonus 1re place
    expect(bobRes).toMatchObject({ correct: null, points: 0 })
  })
  it('fin du timer : les non-répondants ont 0, réponse hors délai refusée', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.endQuestion(code) // simule le timer
    expect(manager.getState(code, alice.id).status).toBe('reveal')
    expect(() => manager.submitAnswer(bob.id, code, 'Paris')).toThrow()
  })
  it('une seule réponse par joueur', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    expect(() => manager.submitAnswer(alice.id, code, 'Paris')).toThrow(/répondu/)
  })
  it('expose answeredUserIds pendant la question (survie au refresh)', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    expect(manager.getState(code, bob.id).answeredUserIds).toEqual([])
    manager.submitAnswer(alice.id, code, 'Paris')
    expect(manager.getState(code, bob.id).answeredUserIds).toEqual([alice.id])
  })
  it('désigne le plus rapide parmi les bonnes réponses', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    clock.t += 10_000
    manager.submitAnswer(alice.id, code, 'Paris')
    clock.t += 2_000
    manager.submitAnswer(bob.id, code, 'paris') // correct aussi, mais plus lent
    const result = last('question:result')!.payload as {
      fastest?: { userId: number; pseudo: string; avatar: string; responseMs: number }
    }
    expect(result.fastest).toEqual({ userId: alice.id, pseudo: 'alice', avatar: 'alice', responseMs: 10_000 })
  })
  it('fastest absent quand personne n’a bon', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, '')
    manager.submitAnswer(bob.id, code, '')
    const result = last('question:result')!.payload as { fastest?: unknown }
    expect(result.fastest).toBeUndefined()
  })
})

describe('vote sur réponse ambiguë', () => {
  function addCarol(m: GameManager, code: string) {
    const r = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('carol', 'h')").run()
    const carol = { id: Number(r.lastInsertRowid), pseudo: 'carol' }
    m.joinGame(carol, code)
    return carol
  }

  it('une réponse ambiguë ouvre un vote sur l’écran de résultat et bloque le passage à la question suivante', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, 'Lyon') // ambigu
    const state = manager.getState(code, alice.id)
    expect(state.status).toBe('reveal')
    expect(state.votes).toMatchObject([{ authorUserId: bob.id, pseudo: 'bob', text: 'Lyon', yes: 0, no: 0, voted: false }])
    const result = last('question:result')!.payload as { provisionalRanking: boolean; votes: unknown[] }
    expect(result.provisionalRanking).toBe(true)
    expect(result.votes).toHaveLength(1)
    expect(() => manager.next(alice.id, code)).toThrow(/votes sont encore en cours/)
  })

  it('sans réponse ambiguë, aucun vote ne s’ouvre et le passage est immédiat', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, 'Paris')
    expect(manager.getState(code, alice.id).votes).toBeUndefined()
    manager.next(alice.id, code)
    expect(manager.getState(code, alice.id).status).toBe('question')
  })

  it('une fois le vote résolu, le passage à la question suivante redevient possible', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(bob.id, code, 'parisse') // ambigu
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    manager.castVote(alice.id, code, bob.id, true)
    manager.castVote(carol.id, code, bob.id, true) // tous les votants ont voté → résolution immédiate
    expect(manager.getState(code, alice.id).votes).toBeUndefined()
    manager.next(alice.id, code)
    expect(manager.getState(code, alice.id).status).toBe('question')
  })

  it('deux réponses ambiguës sur la même question sont votées en parallèle et se résolvent indépendamment', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(bob.id, code, 'parisse') // ambigu
    manager.submitAnswer(carol.id, code, 'paname') // ambigu aussi
    manager.submitAnswer(alice.id, code, 'Paris')
    expect(manager.getState(code, alice.id).votes).toHaveLength(2)
    manager.castVote(alice.id, code, bob.id, true)
    manager.castVote(carol.id, code, bob.id, true) // résout uniquement le vote sur la réponse de bob
    const remaining = manager.getState(code, alice.id).votes
    expect(remaining).toMatchObject([{ authorUserId: carol.id }])
    expect(() => manager.next(alice.id, code)).toThrow(/votes sont encore en cours/)
    manager.castVote(alice.id, code, carol.id, true)
    manager.castVote(bob.id, code, carol.id, true)
    expect(manager.getState(code, alice.id).votes).toBeUndefined()
    manager.next(alice.id, code) // les deux votes sont résolus → passage possible
    expect(manager.getState(code, alice.id).status).toBe('question')
  })

  it('majorité pour → réponse validée, aux points de base uniquement (rang déjà figé à la révélation)', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    clock.t += 10_000
    manager.submitAnswer(bob.id, code, 'parisse') // ambigu, répond à 10s
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    manager.castVote(alice.id, code, bob.id, true)
    manager.castVote(carol.id, code, bob.id, true) // 2 pour, 0 contre → résolution immédiate
    const result = last('vote:result')!.payload as {
      authorUserId: number
      accepted: boolean
      yes: number
      no: number
      points: number
    }
    expect(result).toMatchObject({ authorUserId: bob.id, accepted: true, yes: 2, no: 0 })
    expect(result.points).toBe(100) // pas de bonus de rang pour une validation tardive par vote
  })

  it('majorité contre → réponse rejetée, 0 point', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(bob.id, code, 'parisse')
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    manager.castVote(alice.id, code, bob.id, false)
    manager.castVote(carol.id, code, bob.id, false)
    const result = last('vote:result')!.payload as { accepted: boolean; points: number }
    expect(result).toMatchObject({ accepted: false, points: 0 })
  })

  it('égalité des voix → réponse considérée comme fausse', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(bob.id, code, 'parisse')
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    manager.castVote(alice.id, code, bob.id, true)
    manager.castVote(carol.id, code, bob.id, false) // 1 pour, 1 contre
    const result = last('vote:result')!.payload as { accepted: boolean; yes: number; no: number; points: number }
    expect(result).toMatchObject({ accepted: false, yes: 1, no: 1, points: 0 })
  })

  it('délai de vote expiré : seuls les votes exprimés comptent, les abstentions sont ignorées', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick() // génération terminée avant de basculer sur les timers simulés
    vi.useFakeTimers()
    try {
      manager.submitAnswer(bob.id, code, 'parisse')
      manager.submitAnswer(alice.id, code, 'Paris')
      manager.submitAnswer(carol.id, code, 'Paris')
      manager.castVote(alice.id, code, bob.id, true) // carol s'abstient
      await vi.advanceTimersByTimeAsync(15_000) // le vote expire malgré son abstention
      const result = last('vote:result')!.payload as { accepted: boolean; yes: number; no: number }
      expect(result).toMatchObject({ accepted: true, yes: 1, no: 0 })
      expect(manager.getState(code, alice.id).votes).toBeUndefined()
      manager.next(alice.id, code) // n'est plus bloqué
      expect(manager.getState(code, alice.id).status).toBe('question')
    } finally {
      vi.useRealTimers()
    }
  })

  it('l’auteur ne peut pas voter sur sa propre réponse', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(bob.id, code, 'parisse')
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    expect(() => manager.castVote(bob.id, code, bob.id, true)).toThrow(/propre réponse/)
  })

  it('un joueur ne peut pas voter deux fois sur la même réponse', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(bob.id, code, 'parisse')
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    manager.castVote(alice.id, code, bob.id, true)
    expect(() => manager.castVote(alice.id, code, bob.id, false)).toThrow(/déjà voté/)
  })

  it('à la dernière question, la partie ne se termine qu’une fois le vote résolu', async () => {
    const code = await readyGame()
    const carol = addCarol(manager, code)
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, 'Paris')
    manager.submitAnswer(carol.id, code, 'Paris')
    manager.next(alice.id, code)
    manager.submitAnswer(bob.id, code, 'victor hugotte') // ambigu, dernière question
    manager.submitAnswer(alice.id, code, 'Hugo')
    manager.submitAnswer(carol.id, code, 'Hugo')
    expect(() => manager.next(alice.id, code)).toThrow(/votes sont encore en cours/)
    expect(last('game:finished')).toBeUndefined()
    manager.castVote(alice.id, code, bob.id, true)
    manager.castVote(carol.id, code, bob.id, true)
    expect(last('game:finished')).toBeUndefined() // résolu, mais l'hôte doit encore valider
    manager.next(alice.id, code)
    expect(last('game:finished')).toBeDefined()
  })
})

describe('jokers', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `Reponse${i}`, accepted: [] }))

  async function readyJokerGame(numQuestions: number): Promise<{ code: string; m: GameManager; evts: ManagerEvent[] }> {
    const m = new GameManager(db, { generate: genFixed, questionMs: 25_000, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', numQuestions)
    await tick()
    m.joinGame(bob, code)
    return { code, m, evts }
  }

  it('inclut jokerUsesLeft (par joueur) dans l’état de la partie', async () => {
    const { code } = manager.createGame(alice, 'la France', 2)
    expect(manager.getState(code, alice.id).jokerUsesLeft).toEqual({ first_letter: 3, extra_time: 2, lone_wolf: 1 })
  })

  it('révèle la première lettre de la réponse et l’envoie uniquement au demandeur', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.useJoker(alice.id, code, 'first_letter')
    const used = last('joker:used')!
    expect(used.toUserId).toBe(alice.id)
    expect(used.payload).toMatchObject({ jokerId: 'first_letter', hint: 'P', usesLeft: 2 })
  })

  it('aucune pénalité si la réponse est finalement correcte', async () => {
    const { code, m, evts } = await readyJokerGame(1)
    m.startGame(alice.id, code)
    await tick()
    m.useJoker(alice.id, code, 'first_letter')
    m.submitAnswer(alice.id, code, 'Reponse0')
    m.submitAnswer(bob.id, code, 'faux')
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      results: { userId: number; points: number }[]
    }
    expect(result.results.find((r) => r.userId === alice.id)!.points).toBe(150)
  })

  it('applique la pénalité si la réponse est rejetée immédiatement', async () => {
    const { code, m, evts } = await readyJokerGame(1)
    m.startGame(alice.id, code)
    await tick()
    m.useJoker(alice.id, code, 'first_letter')
    m.submitAnswer(alice.id, code, '') // rejet immédiat (texte vide)
    m.submitAnswer(bob.id, code, 'Reponse0')
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      results: { userId: number; points: number }[]
    }
    expect(result.results.find((r) => r.userId === alice.id)!.points).toBe(-50)
  })

  it('applique la pénalité en cas de timeout réel (aucune réponse soumise), visible dans la revue', async () => {
    const { code, m, evts } = await readyJokerGame(1)
    m.startGame(alice.id, code)
    await tick()
    m.useJoker(alice.id, code, 'first_letter')
    m.submitAnswer(bob.id, code, 'Reponse0') // bob répond, alice non -> ne clôt pas la question
    m.endQuestion(code) // simule l'expiration du timer
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      results: { userId: number; points: number }[]
    }
    expect(result.results.find((r) => r.userId === alice.id)!.points).toBe(-50)
    const row = db
      .prepare('SELECT text, status, points FROM answers WHERE user_id = ?')
      .get(alice.id) as { text: string; status: string; points: number }
    expect(row).toMatchObject({ text: '', status: 'rejected', points: -50 })
  })

  it('plafonne les utilisations à 3 par partie', async () => {
    const { code, m } = await readyJokerGame(4)
    m.startGame(alice.id, code)
    await tick()
    for (let i = 0; i < 3; i++) {
      m.useJoker(alice.id, code, 'first_letter')
      m.submitAnswer(alice.id, code, `Reponse${i}`)
      m.submitAnswer(bob.id, code, `Reponse${i}`)
      m.next(alice.id, code)
    }
    expect(() => m.useJoker(alice.id, code, 'first_letter')).toThrow(/utilisations/)
  })

  it('respecte le nombre de bonus configuré à la création', async () => {
    const m = new GameManager(db, { generate: genFixed, questionMs: 25_000, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 3, 'normal', undefined, { first_letter: 1 })
    expect(m.getState(code, alice.id).jokerUsesLeft).toEqual({ first_letter: 1 })
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    m.useJoker(alice.id, code, 'first_letter')
    m.submitAnswer(alice.id, code, 'Reponse0')
    m.submitAnswer(bob.id, code, 'Reponse0')
    m.next(alice.id, code)
    expect(() => m.useJoker(alice.id, code, 'first_letter')).toThrow(/utilisations/)
  })

  it('refuse d’utiliser un bonus désactivé pour la partie', async () => {
    const m = new GameManager(db, { generate: genFixed, questionMs: 25_000, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 2, 'normal', undefined, {})
    expect(m.getState(code, alice.id).jokerUsesLeft).toBeUndefined()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    expect(() => m.useJoker(alice.id, code, 'first_letter')).toThrow(/pas activé/)
  })

  it('rejette un nombre de bonus hors bornes à la création', () => {
    expect(() => manager.createGame(alice, 'x', 2, 'normal', undefined, { first_letter: 11 })).toThrow(/entre 0 et 10/)
    expect(() => manager.createGame(alice, 'x', 2, 'normal', undefined, { first_letter: -1 })).toThrow(/entre 0 et 10/)
  })

  it('refuse le joker si le joueur a déjà répondu', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    expect(() => manager.useJoker(alice.id, code, 'first_letter')).toThrow(/déjà répondu/)
  })

  it('refuse un second joker sur la même question', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.useJoker(alice.id, code, 'first_letter')
    expect(() => manager.useJoker(alice.id, code, 'first_letter')).toThrow(/déjà actif/)
  })

  it('réponse ambiguë résolue par un vote défavorable : la pénalité s’applique', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.useJoker(alice.id, code, 'first_letter')
    manager.submitAnswer(alice.id, code, 'parisse') // ambigu, en attente de vote
    manager.submitAnswer(bob.id, code, 'Paris')
    manager.castVote(bob.id, code, alice.id, false) // seul votant -> résolution immédiate
    const result = last('vote:result')!.payload as { accepted: boolean; points: number }
    expect(result).toMatchObject({ accepted: false, points: -50 })
  })

  it('réponse ambiguë résolue par un vote favorable : aucune pénalité', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.useJoker(alice.id, code, 'first_letter')
    manager.submitAnswer(alice.id, code, 'parisse') // ambigu, en attente de vote
    manager.submitAnswer(bob.id, code, 'Paris')
    manager.castVote(bob.id, code, alice.id, true) // seul votant -> résolution immédiate
    const result = last('vote:result')!.payload as { accepted: boolean; points: number }
    expect(result).toMatchObject({ accepted: true, points: 100 })
  })

  describe('bonus +30 secondes', () => {
    it('étend le timer partagé et diffuse la nouvelle durée à tous les joueurs', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      clock.t += 10_000 // 10s écoulées sur les 25s de la question
      m.useJoker(alice.id, code, 'extra_time')
      const extended = [...evts].reverse().find((e) => e.event === 'question:time_extended')!
      expect(extended.toUserId).toBeUndefined()
      expect(extended.payload).toEqual({ remainingMs: 45_000, totalMs: 55_000 })
      expect(m.getState(code, alice.id).question).toMatchObject({ totalMs: 55_000 })
      const used = [...evts].reverse().find((e) => e.event === 'joker:used')!
      expect(used.toUserId).toBe(alice.id)
      expect(used.payload).toEqual({ jokerId: 'extra_time', usesLeft: 1 })
    })

    it('ne plafonne pas le temps de réponse à la durée initiale après extension', async () => {
      const { code, m } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'extra_time')
      clock.t += 30_000 // au-delà des 25s initiales, dans les 30s supplémentaires
      m.submitAnswer(alice.id, code, 'Reponse0')
      m.submitAnswer(bob.id, code, 'Reponse0')
      const row = db.prepare('SELECT response_ms FROM answers WHERE user_id = ?').get(alice.id) as {
        response_ms: number
      }
      expect(row.response_ms).toBe(30_000)
    })

    it('n’applique aucune pénalité même si le joueur ne répond pas après avoir pris le bonus', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'extra_time')
      m.submitAnswer(bob.id, code, 'Reponse0')
      m.endQuestion(code) // simule l'expiration
      const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
        results: { userId: number; points: number }[]
      }
      expect(result.results.find((r) => r.userId === alice.id)!.points).toBe(0)
    })

    it('plafonne les utilisations du bonus +30 secondes', async () => {
      const { code, m } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'extra_time')
      m.useJoker(alice.id, code, 'extra_time')
      expect(() => m.useJoker(alice.id, code, 'extra_time')).toThrow(/utilisations/)
    })

    it('autorise le bonus +30 secondes en mode survie', async () => {
      const m = new GameManager(db, {
        generate: async (_theme, n) => Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] })),
        now: () => clock.t,
      })
      const evts: ManagerEvent[] = []
      m.on('event', (e: ManagerEvent) => evts.push(e))
      const { code } = m.createGame(alice, 'x', 0, 'survival', 3)
      await tick()
      m.joinGame(bob, code)
      m.startGame(alice.id, code)
      await tick()
      clock.t += 10_000
      m.useJoker(alice.id, code, 'extra_time')
      const extended = [...evts].reverse().find((e) => e.event === 'question:time_extended')!
      expect(extended.payload).toEqual({ remainingMs: 45_000, totalMs: 55_000 })
    })
  })

  describe('mode survie', () => {
    const genSurvival = async (_theme: string | null, n: number) =>
      Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

    it('le départage à l’élimination reflète la pénalité de joker, pas le score capturé avant pénalité', async () => {
      const m = new GameManager(db, { generate: genSurvival, now: () => clock.t })
      const evts: ManagerEvent[] = []
      m.on('event', (e: ManagerEvent) => evts.push(e))
      const { code } = m.createGame(alice, 'x', 0, 'survival', 1)
      await tick()
      m.joinGame(bob, code)
      const carolRow = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('carol', 'h')").run()
      const carol = { id: Number(carolRow.lastInsertRowid), pseudo: 'carol' }
      m.joinGame(carol, code)
      m.startGame(alice.id, code) // tous à 1 vie
      await tick()
      m.submitAnswer(alice.id, code, 'R0') // alice répond juste
      m.useJoker(bob.id, code, 'first_letter') // bob utilise le joker mais ne répond pas
      m.endQuestion(code) // simule le timer : bob et carol perdent leur vie ensemble
      expect(m.getState(code, alice.id).status).toBe('reveal')
      m.next(alice.id, code) // alice seule vivante -> fin de partie
      const finished = [...evts].reverse().find((e) => e.event === 'game:finished')!.payload as {
        ranking: { userId: number; score: number; rank: number }[]
      }
      const bobEntry = finished.ranking.find((r) => r.userId === bob.id)!
      const carolEntry = finished.ranking.find((r) => r.userId === carol.id)!
      expect(bobEntry.score).toBe(-50)
      expect(carolEntry.score).toBe(0)
      // même ordre d'élimination, mais carol (0) devance bob (-50) au départage par score
      expect(carolEntry.rank).toBeLessThan(bobEntry.rank)
    })
  })

  describe('bonus rareté (Cavalier seul)', () => {
    function addCarol(m: GameManager, code: string) {
      const r = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('carol', 'h')").run()
      const carol = { id: Number(r.lastInsertRowid), pseudo: 'carol' }
      m.joinGame(carol, code)
      return carol
    }

    it('seul à avoir bon : +100 de bonus', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'lone_wolf')
      m.submitAnswer(alice.id, code, 'Reponse0') // seule bonne réponse
      m.submitAnswer(bob.id, code, '') // rejetée
      const bonusEvt = [...evts].reverse().find((e) => e.event === 'joker:rarity_bonus')!
      expect(bonusEvt.payload).toMatchObject({ userId: alice.id, bonus: 100, correctCount: 1 })
      const row = db.prepare('SELECT points FROM answers WHERE user_id = ?').get(alice.id) as { points: number }
      expect(row.points).toBe(250) // 150 (base + bonus 1re place) + 100 (cavalier seul)
    })

    it('à deux avoir bon : +50 de bonus', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'lone_wolf')
      m.submitAnswer(alice.id, code, 'Reponse0')
      m.submitAnswer(bob.id, code, 'Reponse0') // 2 bonnes réponses
      const bonusEvt = [...evts].reverse().find((e) => e.event === 'joker:rarity_bonus')!
      expect(bonusEvt.payload).toMatchObject({ userId: alice.id, bonus: 50, correctCount: 2 })
    })

    it('trois bonnes réponses ou plus : aucun bonus', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      const carol = addCarol(m, code)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'lone_wolf')
      m.submitAnswer(alice.id, code, 'Reponse0')
      m.submitAnswer(bob.id, code, 'Reponse0')
      m.submitAnswer(carol.id, code, 'Reponse0') // 3 bonnes réponses
      expect(evts.find((e) => e.event === 'joker:rarity_bonus')).toBeUndefined()
      const row = db.prepare('SELECT points FROM answers WHERE user_id = ?').get(alice.id) as { points: number }
      expect(row.points).toBe(150) // base + bonus 1re place, sans bonus rareté
    })

    it('parieur qui se trompe : aucun bonus ni pénalité', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'lone_wolf')
      m.submitAnswer(alice.id, code, '') // rejetée
      m.submitAnswer(bob.id, code, 'Reponse0')
      expect(evts.find((e) => e.event === 'joker:rarity_bonus')).toBeUndefined()
      const row = db.prepare('SELECT points FROM answers WHERE user_id = ?').get(alice.id) as { points: number }
      expect(row.points).toBe(0)
    })

    it('bonus réglé seulement après résolution du vote (réponse validée par vote)', async () => {
      const { code, m, evts } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'lone_wolf')
      m.submitAnswer(alice.id, code, 'repons0') // ambigu -> vote (proche de Reponse0)
      m.submitAnswer(bob.id, code, '') // rejetée
      expect(evts.find((e) => e.event === 'joker:rarity_bonus')).toBeUndefined() // tant que le vote n'est pas résolu
      m.castVote(bob.id, code, alice.id, true) // seul votant -> résolution immédiate, alice devient correcte
      const bonusEvt = [...evts].reverse().find((e) => e.event === 'joker:rarity_bonus')!
      expect(bonusEvt.payload).toMatchObject({ userId: alice.id, bonus: 100, correctCount: 1 })
    })

    it('cumulable avec « Première lettre » sur la même question', async () => {
      const { code, m } = await readyJokerGame(1)
      m.startGame(alice.id, code)
      await tick()
      m.useJoker(alice.id, code, 'first_letter')
      expect(() => m.useJoker(alice.id, code, 'lone_wolf')).not.toThrow()
    })

    it('refuse le bonus rareté en mode survie', async () => {
      const m = new GameManager(db, {
        generate: async (_theme, n) => Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] })),
        now: () => clock.t,
      })
      const { code } = m.createGame(alice, 'x', 0, 'survival', 3)
      await tick()
      m.joinGame(bob, code)
      m.startGame(alice.id, code)
      await tick()
      expect(() => m.useJoker(alice.id, code, 'lone_wolf')).toThrow(/mode normal/)
    })
  })
})

describe('hauts faits', () => {
  it('émet "first_correct" dès la première bonne réponse', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, 'Lyon')
    const unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'first_correct' }))
    expect(unlocked.some((p: any) => p.userId === bob.id)).toBe(false)
  })

  it('émet "streak_3" après 3 bonnes réponses d’affilée, une seule fois', async () => {
    const qs = [
      { text: 'Q0', answer: 'A0', accepted: [] },
      { text: 'Q1', answer: 'A1', accepted: [] },
      { text: 'Q2', answer: 'A2', accepted: [] },
    ]
    const m = new GameManager(db, { generate: async () => qs, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 3)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    for (let i = 0; i < 3; i++) {
      m.submitAnswer(alice.id, code, `A${i}`)
      m.submitAnswer(bob.id, code, `A${i}`)
      if (i < 2) m.next(alice.id, code)
    }
    const unlocked = evts.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    const streakEvents = unlocked.filter((p) => p.key === 'streak_3' && p.userId === alice.id)
    expect(streakEvents).toHaveLength(1)
  })

  it('une réponse validée par vote compte pour le streak', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'parisse') // ambigu, en attente de vote
    manager.submitAnswer(bob.id, code, 'Paris')
    manager.castVote(bob.id, code, alice.id, true) // seul votant -> résolution immédiate
    const unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'first_correct' }))
  })

  it('ne re-débloque pas un haut fait déjà obtenu dans une partie précédente', async () => {
    const code1 = await readyGame()
    manager.startGame(alice.id, code1)
    await tick()
    manager.submitAnswer(alice.id, code1, 'Paris')
    manager.submitAnswer(bob.id, code1, '')
    manager.next(alice.id, code1)
    manager.submitAnswer(alice.id, code1, 'Hugo')
    manager.submitAnswer(bob.id, code1, '')
    manager.next(alice.id, code1)

    const eventsBeforeGame2 = events.length
    const code2 = await readyGame()
    manager.startGame(alice.id, code2)
    await tick()
    manager.submitAnswer(alice.id, code2, 'Paris')
    manager.submitAnswer(bob.id, code2, '')
    const unlockedInGame2 = events
      .slice(eventsBeforeGame2)
      .filter((e) => e.event === 'achievement:unlocked')
      .map((e) => e.payload as any)
      .filter((p) => p.userId === alice.id && p.key === 'first_correct')
    expect(unlockedInGame2).toHaveLength(0) // déjà débloqué dans code1
  })

  it('émet "fast_correct" pour une bonne réponse en moins de 3 secondes', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris') // clock.t inchangé -> responseMs = 0
    manager.submitAnswer(bob.id, code, 'Lyon')
    const unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'fast_correct' }))
  })

  it('ne débloque pas "fast_correct" si la réponse met 3 secondes ou plus', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    clock.t += 3_000
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, 'Lyon')
    const unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked.some((p) => p.userId === alice.id && p.key === 'fast_correct')).toBe(false)
  })

  it('émet "first_win" pour le joueur classé 1er à la fin de la partie', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code)
    manager.submitAnswer(alice.id, code, 'Hugo')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code) // dernière question -> finishGame
    const unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'first_win' }))
    expect(unlocked.some((p) => p.userId === bob.id && p.key === 'first_win')).toBe(false)
  })
})

describe('anti-triche — sortie de fenêtre', () => {
  it('mode normal : forfait = -200 points, bloque toute réponse ultérieure', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.reportWindowLeft(bob.id, code)
    expect(last('player:forfeited')!.payload).toMatchObject({ userId: bob.id, penalty: 'zero_points' })
    manager.submitAnswer(alice.id, code, 'Paris') // dernier vivant à répondre -> endQuestion
    const result = last('question:result')!.payload as { results: { userId: number; points: number }[] }
    expect(result.results.find((r) => r.userId === bob.id)).toMatchObject({ points: -200 })
    expect(() => manager.submitAnswer(bob.id, code, 'Paris')).toThrow()
  })
  it('ignoré si le joueur a déjà répondu', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.reportWindowLeft(alice.id, code)
    expect(last('player:forfeited')).toBeUndefined()
  })
  it('ignoré hors question active', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, 'Paris') // tous répondent -> validating/reveal
    manager.reportWindowLeft(alice.id, code)
    expect(last('player:forfeited')).toBeUndefined()
  })
})

describe('anti-triche — sortie de fenêtre (mode survie)', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  async function readySurvivalGame(lives: number): Promise<{ code: string; m: GameManager }> {
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'survival', lives)
    await tick()
    m.joinGame(bob, code)
    return { code, m }
  }

  it('coûte -200 points et une vie (réponse annulée), comme une réponse fausse', async () => {
    const { code, m } = await readySurvivalGame(3)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    m.reportWindowLeft(bob.id, code)
    expect(evts.find((e) => e.event === 'player:forfeited')?.payload).toMatchObject({
      userId: bob.id,
      penalty: 'lose_heart',
    })
    m.submitAnswer(alice.id, code, 'R0') // dernier vivant à répondre -> fin de question
    const result = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as {
      results: { userId: number; points: number; forfeited: boolean }[]
      playerLives?: Record<number, number>
    }
    expect(result.results.find((r) => r.userId === bob.id)).toMatchObject({ points: -200, forfeited: true })
    expect(result.playerLives).toEqual({ [alice.id]: 3, [bob.id]: 2 })
    expect(() => m.submitAnswer(bob.id, code, 'R0')).toThrow()
  })
  it('élimine le joueur si c’était sa dernière vie', async () => {
    const { code, m } = await readySurvivalGame(1)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    m.startGame(alice.id, code)
    await tick()
    m.reportWindowLeft(bob.id, code)
    m.submitAnswer(alice.id, code, 'R0')
    expect(evts.find((e) => e.event === 'player:eliminated')?.payload).toMatchObject({ userIds: [bob.id] })
    expect(m.getState(code, alice.id).status).toBe('reveal') // plus qu'alice, vivante -> fin de question
    expect(m.getState(code, alice.id).survivors).toEqual([alice.id])
  })
  it('ignoré si déjà éliminé', async () => {
    // le cas « déjà éliminé, question en cours » demande 3 joueurs
    const { code, m } = await readySurvivalGame(1)
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const carolRow = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('carol', 'h')").run()
    const carol = { id: Number(carolRow.lastInsertRowid), pseudo: 'carol' }
    m.joinGame(carol, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'R0')
    m.submitAnswer(bob.id, code, 'R0')
    m.submitAnswer(carol.id, code, '') // carol éliminée
    m.next(alice.id, code) // question suivante, carol spectatrice
    evts.length = 0
    m.reportWindowLeft(carol.id, code) // déjà éliminée
    expect(evts.find((e) => e.event === 'player:forfeited')).toBeUndefined()
  })
})

describe('fin de partie', () => {
  it('persiste scores et rangs, émet le podium', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code) // question 2
    manager.submitAnswer(alice.id, code, 'Hugo')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code)
    const finished = last('game:finished')!.payload as { ranking: { pseudo: string; rank: number }[] }
    expect(finished.ranking[0]).toMatchObject({ pseudo: 'alice', rank: 1 })
    expect(finished.ranking[1]).toMatchObject({ pseudo: 'bob', rank: 2 })
    const rows = db
      .prepare("SELECT gp.rank FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE g.status = 'finished' ORDER BY gp.rank")
      .all() as { rank: number }[]
    expect(rows.map((r) => r.rank)).toEqual([1, 2])
  })

  it('expose xpBefore/xpAfter cumulés sur plusieurs parties', async () => {
    const code1 = await readyGame()
    manager.startGame(alice.id, code1)
    await tick()
    manager.submitAnswer(alice.id, code1, 'Paris')
    manager.submitAnswer(bob.id, code1, '')
    manager.next(alice.id, code1)
    manager.submitAnswer(alice.id, code1, 'Hugo')
    manager.submitAnswer(bob.id, code1, '')
    manager.next(alice.id, code1)
    const first = last('game:finished')!.payload as {
      ranking: { userId: number; score: number; xpBefore: number; xpAfter: number }[]
    }
    const aliceFirst = first.ranking.find((r) => r.userId === alice.id)!
    expect(aliceFirst.xpBefore).toBe(0)
    expect(aliceFirst.xpAfter).toBe(aliceFirst.score)

    const code2 = await readyGame()
    manager.startGame(alice.id, code2)
    await tick()
    manager.submitAnswer(alice.id, code2, 'Paris')
    manager.submitAnswer(bob.id, code2, '')
    manager.next(alice.id, code2)
    manager.submitAnswer(alice.id, code2, 'Hugo')
    manager.submitAnswer(bob.id, code2, '')
    manager.next(alice.id, code2)
    const second = last('game:finished')!.payload as {
      ranking: { userId: number; score: number; xpBefore: number; xpAfter: number }[]
    }
    const aliceSecond = second.ranking.find((r) => r.userId === alice.id)!
    expect(aliceSecond.xpBefore).toBe(aliceFirst.xpAfter)
    expect(aliceSecond.xpAfter).toBe(aliceFirst.xpAfter + aliceSecond.score)
  })

  it('émet la revue des réponses de chaque joueur pour chaque question', async () => {
    const code = await readyGame()
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(alice.id, code, 'Paris')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code) // question 2
    manager.submitAnswer(alice.id, code, 'Hugo')
    manager.submitAnswer(bob.id, code, '')
    manager.next(alice.id, code)
    const finished = last('game:finished')!.payload as { review: import('../src/gameManager.js').QuestionReview[] }
    expect(finished.review).toHaveLength(2)
    expect(finished.review[0]).toMatchObject({ index: 0, text: 'Capitale de la France ?', answer: 'Paris' })
    const q1Alice = finished.review[0].answers.find((a) => a.userId === alice.id)!
    expect(q1Alice).toMatchObject({ pseudo: 'alice', text: 'Paris', correct: true })
    expect(q1Alice.points).toBeGreaterThan(0)
    const q1Bob = finished.review[0].answers.find((a) => a.userId === bob.id)!
    expect(q1Bob).toMatchObject({ pseudo: 'bob', text: '', correct: false, points: 0 })
    expect(finished.review[1]).toMatchObject({ index: 1, text: 'Auteur des Misérables ?', answer: 'Victor Hugo' })
  })

  const winStreakOf = (userId: number) =>
    (db.prepare('SELECT win_streak AS s FROM users WHERE id = ?').get(userId) as { s: number }).s

  async function playGame(code: string, winner: { id: number }, loser: { id: number }) {
    manager.startGame(alice.id, code)
    await tick()
    manager.submitAnswer(winner.id, code, 'Paris')
    manager.submitAnswer(loser.id, code, '')
    manager.next(alice.id, code)
    manager.submitAnswer(winner.id, code, 'Hugo')
    manager.submitAnswer(loser.id, code, '')
    manager.next(alice.id, code)
  }

  it('incrémente la série de victoires du vainqueur et la remet à zéro pour le perdant', async () => {
    await playGame(await readyGame(), alice, bob)
    expect(winStreakOf(alice.id)).toBe(1)
    expect(winStreakOf(bob.id)).toBe(0)

    await playGame(await readyGame(), alice, bob)
    expect(winStreakOf(alice.id)).toBe(2)

    await playGame(await readyGame(), bob, alice)
    expect(winStreakOf(alice.id)).toBe(0)
    expect(winStreakOf(bob.id)).toBe(1)
  })

  it('émet "win_streak_3" après 3 victoires d’affilée, puis "win_streak_5" après 5', async () => {
    for (let i = 0; i < 2; i++) await playGame(await readyGame(), alice, bob)
    let unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked.some((p) => p.userId === alice.id && p.key === 'win_streak_3')).toBe(false)

    await playGame(await readyGame(), alice, bob) // 3e victoire d’affilée
    unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'win_streak_3' }))
    expect(unlocked.some((p) => p.userId === alice.id && p.key === 'win_streak_5')).toBe(false)

    for (let i = 0; i < 2; i++) await playGame(await readyGame(), alice, bob) // 4e puis 5e victoire d’affilée
    unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'win_streak_5' }))
  })

  it('compteurs carrière : "win_count_5" au vainqueur, "games_10" aussi au perdant', async () => {
    for (let i = 0; i < 4; i++) await playGame(await readyGame(), alice, bob)
    let unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked.some((p) => p.userId === alice.id && p.key === 'win_count_5')).toBe(false)

    await playGame(await readyGame(), alice, bob) // 5e victoire
    unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'win_count_5' }))
    expect(unlocked.some((p) => p.userId === bob.id && p.key === 'win_count_5')).toBe(false)

    for (let i = 0; i < 5; i++) await playGame(await readyGame(), alice, bob) // 10e partie terminée
    unlocked = events.filter((e) => e.event === 'achievement:unlocked').map((e) => e.payload as any)
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: alice.id, key: 'games_10' }))
    expect(unlocked).toContainEqual(expect.objectContaining({ userId: bob.id, key: 'games_10' }))
  })
})

describe('awards de fin de partie', () => {
  function awardsManager(generateAwards: (players: AwardsPlayerData[]) => Promise<Award[]>) {
    const m = new GameManager(db, { generate: async () => QUESTIONS, generateAwards, questionMs: 25_000, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    return { m, evts }
  }

  // Partie complète : alice répond juste aux deux questions, bob ne répond rien.
  async function playFullGame(m: GameManager): Promise<void> {
    const { code } = m.createGame(alice, 'la France', 2)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'Paris')
    m.submitAnswer(bob.id, code, '')
    m.next(alice.id, code)
    m.submitAnswer(alice.id, code, 'Hugo')
    m.submitAnswer(bob.id, code, '')
    m.next(alice.id, code)
    await tick()
  }

  it('émet awards:ready avec un award par joueur, pseudo résolu, du dernier au premier', async () => {
    let received: AwardsPlayerData[] = []
    const { m, evts } = awardsManager(async (players) => {
      received = players
      return players.map((p) => ({ userId: p.userId, title: `Titre ${p.pseudo}`, reason: 'Parce que.' }))
    })
    await playFullGame(m)
    const ready = [...evts].reverse().find((e) => e.event === 'awards:ready')!
    expect(ready).toBeDefined()
    expect(ready.toUserId).toBeUndefined() // diffusé à toute la room
    const payload = ready.payload as { awards: { userId: number; pseudo: string; title: string; reason: string }[] }
    // ordre de cérémonie : bob (dernier) d'abord, alice (première) en dernier
    expect(payload.awards.map((a) => a.pseudo)).toEqual(['bob', 'alice'])
    expect(payload.awards[0]).toMatchObject({ userId: bob.id, title: 'Titre bob', reason: 'Parce que.' })
    // les données transmises au générateur contiennent les vraies réponses
    const aliceData = received.find((p) => p.userId === alice.id)!
    expect(aliceData.rank).toBe(1)
    expect(aliceData.answers.map((a) => a.given)).toEqual(['Paris', 'Hugo'])
    expect(aliceData.answers.every((a) => a.correct)).toBe(true)
    const bobData = received.find((p) => p.userId === bob.id)!
    expect(bobData.answers.map((a) => a.given)).toEqual(['', ''])
    expect(bobData.answers.map((a) => a.canonical)).toEqual(['Paris', 'Victor Hugo'])
    expect(bobData.answers.every((a) => a.correct)).toBe(false)
  })

  it('émet awards:failed si la génération échoue', async () => {
    const { m, evts } = awardsManager(async () => {
      throw new Error('boom')
    })
    await playFullGame(m)
    const failed = [...evts].reverse().find((e) => e.event === 'awards:failed')!
    expect(failed).toBeDefined()
    expect(failed.payload).toEqual({})
    expect(failed.toUserId).toBeUndefined() // diffusé à toute la room
    expect(evts.some((e) => e.event === 'awards:ready')).toBe(false)
  })

  it('ignore les questions persistées mais jamais jouées (pré-chargement survie)', async () => {
    let received: AwardsPlayerData[] = []
    const { m } = awardsManager(async (players) => {
      received = players
      return players.map((p) => ({ userId: p.userId, title: 'T', reason: 'R.' }))
    })
    const { code } = m.createGame(alice, 'la France', 2)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'Paris')
    m.submitAnswer(bob.id, code, '')
    m.next(alice.id, code)
    // Simule un lot pré-chargé jamais joué (comportement du mode survie).
    const gameId = (db.prepare('SELECT id FROM games WHERE code = ?').get(code) as { id: number }).id
    db.prepare("INSERT INTO questions (game_id, idx, text, answer, accepted) VALUES (?, 2, 'Jamais posée ?', 'Jamais', '[]')").run(gameId)
    m.submitAnswer(alice.id, code, 'Hugo')
    m.submitAnswer(bob.id, code, '')
    m.next(alice.id, code)
    await tick()
    expect(received.length).toBe(2)
    for (const p of received) {
      expect(p.answers).toHaveLength(2)
      expect(p.answers.map((a) => a.canonical)).toEqual(['Paris', 'Victor Hugo'])
    }
  })

  it("n'émet rien si aucun générateur d'awards n'est fourni", async () => {
    await playFullGame(manager) // manager global du beforeEach, sans generateAwards
    expect(events.some((e) => e.event === 'awards:ready' || e.event === 'awards:failed')).toBe(false)
  })

  it('lance la génération dès le dernier reveal, une seule fois, et émet au podium', async () => {
    let calls = 0
    const { m, evts } = awardsManager(async (players) => {
      calls++
      return players.map((p) => ({ userId: p.userId, title: `Titre ${p.pseudo}`, reason: 'Parce que.' }))
    })
    const { code } = m.createGame(alice, 'la France', 2)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    m.submitAnswer(alice.id, code, 'Paris')
    m.submitAnswer(bob.id, code, '')
    m.next(alice.id, code)
    m.submitAnswer(alice.id, code, 'Hugo')
    m.submitAnswer(bob.id, code, '')
    // Dernier reveal atteint : la génération est déjà partie, mais rien n'est émis.
    expect(calls).toBe(1)
    expect(evts.some((e) => e.event === 'awards:ready')).toBe(false)
    m.next(alice.id, code)
    await tick()
    expect(calls).toBe(1) // pas de double lancement au finishGame
    const ready = [...evts].reverse().find((e) => e.event === 'awards:ready')!
    expect(ready).toBeDefined()
    const payload = ready.payload as { awards: { pseudo: string }[] }
    expect(payload.awards.map((a) => a.pseudo)).toEqual(['bob', 'alice'])
  })
})

describe('combo — bonus de série', () => {
  const genFixed = async (_theme: string | null, n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Q${i} ?`, answer: `R${i}`, accepted: [] }))

  type ResultEntry = { userId: number; correct: boolean | null; points: number; bonus: number; streak: number }
  const aliceResult = (evts: ManagerEvent[]): ResultEntry => {
    const r = [...evts].reverse().find((e) => e.event === 'question:result')!.payload as { results: ResultEntry[] }
    return r.results.find((x) => x.userId === alice.id)!
  }

  it('ajoute le bonus de combo aux bonnes réponses enchaînées et casse la série à l’erreur', async () => {
    const evts: ManagerEvent[] = []
    const m = new GameManager(db, { generate: genFixed, now: () => clock.t })
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 3)
    await tick()
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()

    // Q0 : alice répond juste et la première (chrono avancé pour bob) -> série 1, +0, 150 pts.
    m.submitAnswer(alice.id, code, 'R0')
    clock.t += 1000
    m.submitAnswer(bob.id, code, 'R0')
    let a = aliceResult(evts)
    expect([a.streak, a.bonus, a.points]).toEqual([1, 0, 150])
    m.next(alice.id, code)

    // Q1 : alice enchaîne -> série 2, +25, 150+25 = 175 pts.
    m.submitAnswer(alice.id, code, 'R1')
    clock.t += 1000
    m.submitAnswer(bob.id, code, 'R1')
    a = aliceResult(evts)
    expect([a.streak, a.bonus, a.points]).toEqual([2, 25, 175])
    m.next(alice.id, code)

    // Q2 : alice ne trouve pas (réponse vide -> rejetée) -> série remise à 0, aucun point.
    m.submitAnswer(alice.id, code, '')
    m.submitAnswer(bob.id, code, 'R2')
    a = aliceResult(evts)
    expect([a.streak, a.bonus, a.points]).toEqual([0, 0, 0])
  })
})

describe('mode plateau', () => {
  // Fait tourner la phase plateau jusqu'à son terme en lançant le dé pour le joueur actif à
  // chaque tour (sans se soucier des cases tirées) : synchrone, rollDice ne dépend d'aucun timer.
  function rollBoardUntilDone(m: GameManager, code: string, anyUserId: number) {
    for (let i = 0; i < 300; i++) {
      const state = m.getState(code, anyUserId)
      if (state.status !== 'board') return
      const b = state.board!
      m.rollBoard(b.turnOrder[b.currentTurnIdx], code)
    }
    throw new Error('Le plateau ne s’est pas terminé après 300 lancers.')
  }

  async function readyBoardGame(m: GameManager): Promise<string> {
    const { code } = m.createGame(alice, 'x', 0, 'board')
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    return code
  }

  // Variante à utiliser quand les timers simulés doivent être actifs dès la création de la partie
  // (le tout premier timer de tour/run, sinon, serait un vrai setTimeout hors de portée de
  // vi.advanceTimersByTimeAsync). vi.useFakeTimers() doit avoir été appelé avant l'appel.
  async function readyBoardGameFake(m: GameManager): Promise<string> {
    const { code } = m.createGame(alice, 'x', 0, 'board')
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await vi.advanceTimersByTimeAsync(0) // laisse la génération (déjà résolue) se propager
    return code
  }

  it('thèmes choisis par l’hôte (presets + libres) : cases à question et pools restreints à ces thèmes', async () => {
    const gen = vi.fn(async () =>
      Array.from({ length: 5 }, (_, i) => ({ text: `Q${i}`, answer: `R${i}`, accepted: [] }))
    )
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    // « sport » (casse libre) est rabattu sur le libellé canonique ; « Univers » est un thème
    // libre dont la clé est le libellé normalisé.
    const { code } = m.createGame(alice, 'x', 0, 'board', undefined, undefined, ['sport', 'Univers'])
    m.joinGame(bob, code)
    // Les thèmes sont visibles dès le lobby, dans l'ordre fourni par l'hôte.
    expect(m.getState(code, alice.id).boardThemes).toEqual([
      { key: 'sport', label: 'Sport' },
      { key: 'univers', label: 'Univers' },
    ])
    m.startGame(alice.id, code)
    await tick()
    const state = m.getState(code, alice.id)
    const quizTiles = state.board!.tiles.filter((t) => t.startsWith('quiz_'))
    expect(quizTiles).toHaveLength(15)
    expect(new Set(quizTiles)).toEqual(new Set(['quiz_sport', 'quiz_univers']))
    // Seuls les pools des thèmes choisis sont générés, avec le libellé comme thème de génération.
    const poolThemes = gen.mock.calls.map((c) => c[0]).filter((t) => t !== 'x')
    expect(poolThemes.length).toBeGreaterThan(0)
    expect(new Set(poolThemes)).toEqual(new Set(['Sport', 'Univers']))
  })

  it('taille de plateau par preset : défaut 24 cases, « long » 48 cases, clé inconnue rejetée', async () => {
    const gen = vi.fn(async () =>
      Array.from({ length: 5 }, (_, i) => ({ text: `Q${i}`, answer: `R${i}`, accepted: [] }))
    )
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    // Défaut (client sans boardSize) : le plateau historique de 24 cases, plafond 90 s.
    const { code } = m.createGame(alice, 'x', 0, 'board')
    expect(m.getState(code, alice.id).boardSize).toBe(24)
    expect(m.getState(code, alice.id).boardMaxBankMs).toBe(90_000)
    // Preset « long » : 48 cases dont 30 questions, plafond de banque relevé, visible dès le lobby.
    const { code: codeLong } = m.createGame(alice, 'x', 0, 'board', undefined, undefined, undefined, 'long')
    const lobby = m.getState(codeLong, alice.id)
    expect(lobby.boardSize).toBe(48)
    expect(lobby.boardMaxBankMs).toBe(150_000)
    m.joinGame(bob, codeLong)
    m.startGame(alice.id, codeLong)
    await tick()
    const state = m.getState(codeLong, alice.id)
    expect(state.board!.tiles).toHaveLength(48)
    expect(state.board!.tiles.filter((t) => t.startsWith('quiz_'))).toHaveLength(30)
    expect(() => m.createGame(alice, 'x', 0, 'board', undefined, undefined, undefined, 'geant')).toThrow(
      /Taille de plateau inconnue/
    )
  })

  it('rejette une sélection de thèmes vide, un thème vide ou plus de 5 thèmes', () => {
    expect(() => manager.createGame(alice, 'x', 0, 'board', undefined, undefined, [])).toThrow(/au moins un thème/)
    expect(() => manager.createGame(alice, 'x', 0, 'board', undefined, undefined, ['  '])).toThrow(/vide/)
    expect(() =>
      manager.createGame(alice, 'x', 0, 'board', undefined, undefined, ['a', 'b', 'c', 'd', 'e', 'f'])
    ).toThrow(/Au plus 5/)
    // Les doublons (même clé normalisée) sont fusionnés silencieusement, pas rejetés.
    const { code } = manager.createGame(alice, 'x', 0, 'board', undefined, undefined, ['Histoire', 'histoire  '])
    expect(manager.getState(code, alice.id).boardThemes).toEqual([{ key: 'histoire', label: 'Histoire' }])
  })

  it('cycle complet lobby → plateau → quiz final simultané → finished, questionnaire commun', async () => {
    const gen = vi.fn(async () =>
      Array.from({ length: 5 }, (_, i) => ({ text: `Q${i}`, answer: `R${i}`, accepted: [] }))
    )
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)

    vi.useFakeTimers()
    try {
      const code = await readyBoardGameFake(m)
      expect(m.getState(code, alice.id).status).toBe('board')
      // Le premier lot de questions (5) est prêt avant même le début du plateau (spec : au moins
      // un lot d'avance dès le lancement).
      expect(gen).toHaveBeenCalledWith('x', 5, { factKeys: [], answers: [] }, true)

      rollBoardUntilDone(m, code, alice.id)
      const phaseEnd = lastOf('board:phase_end')!.payload as { timeBanks: Record<number, number> }
      expect(
        Object.keys(phaseEnd.timeBanks)
          .map(Number)
          .sort((a, b) => a - b)
      ).toEqual([alice.id, bob.id].sort((a, b) => a - b))
      expect(m.getState(code, alice.id).status).toBe('run_intro')
      expect(lastOf('run:intro')).toBeDefined()

      // --- Départ simultané : les DEUX joueurs démarrent sur la même première question ---
      await advance(4_000) // RUN_INTRO_MS
      let stateA = m.getState(code, alice.id)
      let stateB = m.getState(code, bob.id)
      expect(stateA.status).toBe('run')
      expect(stateA.run!.question).toMatchObject({ idx: 0, text: 'Q0' })
      expect(stateB.run!.question).toMatchObject({ idx: 0, text: 'Q0' })
      // Questionnaire commun oblige : les questions sont toujours envoyées en ciblé (toUserId),
      // jamais broadcastées, sinon un joueur verrait les questions qu'il n'a pas encore atteintes.
      const questionEvents = evts.filter((e) => e.event === 'run:question')
      expect(questionEvents.length).toBeGreaterThan(0)
      expect(questionEvents.every((e) => e.toUserId !== undefined)).toBe(true)

      // Le texte de chaque question suit le format Q{i} -> réponse R{i} : on répond toujours en
      // fonction de la question réellement servie au joueur (curseur propre à chacun).
      const answerFor = (text: string) => `R${text.slice(1)}`

      // --- Alice : 3 bonnes réponses -> combo +3 s sur SON chrono ---
      m.submitRunAnswer(alice.id, code, answerFor(stateA.run!.question!.text), false)
      stateA = m.getState(code, alice.id)
      m.submitRunAnswer(alice.id, code, answerFor(stateA.run!.question!.text), false)
      const verdictBeforeCombo = lastOf('run:verdict')!.payload as { streak: number; comboBonusMs?: number }
      expect(verdictBeforeCombo.comboBonusMs).toBeUndefined()
      stateA = m.getState(code, alice.id)
      m.submitRunAnswer(alice.id, code, answerFor(stateA.run!.question!.text), false) // 3e d'affilée -> combo
      const comboVerdict = lastOf('run:verdict')!
      expect(comboVerdict.toUserId).toBe(alice.id) // verdict ciblé (contient la réponse en cas d'échec)
      expect(comboVerdict.payload).toMatchObject({ correctCount: 3, streak: 3, comboBonusMs: 3_000 })
      expect(lastOf('run:tick_sync')).toBeDefined()

      // --- Bob joue en même temps : alice a déjà consommé Q0..Q2 pour elle, bob reste sur Q0 ---
      expect(stateB.run!.question).toMatchObject({ idx: 0, text: 'Q0' })
      m.submitRunAnswer(bob.id, code, answerFor(stateB.run!.question!.text), false)
      const progress = lastOf('run:progress')!
      expect(progress.toUserId).toBeUndefined() // progression broadcastée (sans contenu de question)
      expect(progress.payload).toMatchObject({ userId: bob.id, correctCount: 1 })
      stateB = m.getState(code, bob.id)
      expect(stateB.run!.question).toMatchObject({ idx: 1, text: 'Q1' })

      // --- Fin des deux chronos -> run:end ×2 -> game:finished ---
      stateA = m.getState(code, alice.id)
      const remainingMax = Math.max(stateA.run!.endsAt[alice.id], stateA.run!.endsAt[bob.id]) - clock.t
      await advance(remainingMax)
      const ends = evts.filter((e) => e.event === 'run:end').map((e) => (e.payload as { userId: number }).userId)
      expect(ends.sort((a, b) => a - b)).toEqual([alice.id, bob.id].sort((a, b) => a - b))

      const finished = lastOf('game:finished')!.payload as {
        ranking: { userId: number; rank: number; score: number }[]
        review: unknown[]
      }
      expect(finished.review).toEqual([])
      const rankA = finished.ranking.find((r) => r.userId === alice.id)!
      const rankB = finished.ranking.find((r) => r.userId === bob.id)!
      expect(rankA.rank).toBe(1) // 3 bonnes réponses > 1
      expect(rankA.score).toBe(300) // 3 × 100
      expect(rankB.rank).toBe(2)
      expect(rankB.score).toBe(100) // 1 × 100
      expect(() => m.getState(code, alice.id)).toThrow('Partie introuvable.')

      const gameId = (db.prepare('SELECT id FROM games WHERE code = ?').get(code) as { id: number }).id
      const rows = db
        .prepare('SELECT user_id AS userId, score, rank FROM game_players WHERE game_id = ?')
        .all(gameId) as { userId: number; score: number; rank: number }[]
      expect(rows.find((r) => r.userId === alice.id)).toMatchObject({ score: 300, rank: 1 })
      expect(rows.find((r) => r.userId === bob.id)).toMatchObject({ score: 100, rank: 2 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('anti-AFK : lance automatiquement le dé après 15 s d’inaction', async () => {
    vi.useFakeTimers()
    try {
      const code = await readyBoardGameFake(manager)
      const before = manager.getState(code, alice.id).board!
      const activeUserId = before.turnOrder[before.currentTurnIdx]
      await advance(15_000)
      const rolled = last('board:rolled')!.payload as { userId: number; auto: boolean }
      expect(rolled).toMatchObject({ userId: activeUserId, auto: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('déconnexion pendant son propre tour : lancer automatique immédiat, sans attendre 15 s', async () => {
    const code = await readyBoardGame(manager)
    const before = manager.getState(code, alice.id).board!
    const activeUserId = before.turnOrder[before.currentTurnIdx]
    manager.setConnected(activeUserId, code, false)
    const rolled = last('board:rolled')!.payload as { userId: number; auto: boolean }
    expect(rolled).toMatchObject({ userId: activeUserId, auto: true })
  })

  it('rejette board:roll si ce n’est pas le tour du joueur', async () => {
    const code = await readyBoardGame(manager)
    const state = manager.getState(code, alice.id)
    const inactiveUserId = state.board!.turnOrder[(state.board!.currentTurnIdx + 1) % state.board!.turnOrder.length]
    expect(() => manager.rollBoard(inactiveUserId, code)).toThrow(/tour/)
  })

  it('limite à 8 joueurs maximum', async () => {
    const { code } = manager.createGame(alice, 'x', 0, 'board')
    manager.joinGame(bob, code)
    for (let i = 0; i < 6; i++) {
      const r = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES (?, 'h')").run(`p${i}`)
      manager.joinGame({ id: Number(r.lastInsertRowid), pseudo: `p${i}` }, code)
    }
    expect(manager.getState(code, alice.id).players).toHaveLength(8)
    const extra = db.prepare("INSERT INTO users (pseudo, password_hash) VALUES ('extra', 'h')").run()
    expect(() => manager.joinGame({ id: Number(extra.lastInsertRowid), pseudo: 'extra' }, code)).toThrow(/complète/)
  })

  it('file de questions épuisée en plein quiz final : seul le joueur en tête est mis en pause', async () => {
    let resolveExtra: ((qs: { text: string; answer: string; accepted: string[] }[]) => void) | undefined
    let runCallCount = 0
    // Les remplissages de pools de thème (le lancement les attend) répondent vides ; le premier
    // lot runs répond 2 questions, les réassorts runs suivants restent en attente (resolveExtra).
    const gen = vi.fn(async (theme: string | null) => {
      if (theme !== 'x') return []
      runCallCount += 1
      if (runCallCount === 1) return [{ text: 'Q1', answer: 'R1', accepted: [] }, { text: 'Q2', answer: 'R2', accepted: [] }]
      return new Promise<{ text: string; answer: string; accepted: string[] }[]>((r) => {
        resolveExtra = r
      })
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)

    vi.useFakeTimers()
    try {
      const code = await readyBoardGameFake(m)
      rollBoardUntilDone(m, code, alice.id)
      await advance(4_000)
      m.submitRunAnswer(alice.id, code, 'R1', false) // alice consomme Q1
      m.submitRunAnswer(alice.id, code, 'R2', false) // alice consomme Q2 -> bout de la file -> pause
      let run = m.getState(code, alice.id).run!
      expect(run.pausedUserIds).toEqual([alice.id]) // bob, moins avancé, continue
      expect(lastOf('run:paused')!.toUserId).toBe(alice.id)
      expect(m.getState(code, alice.id).status).toBe('run') // pas un échec, juste en pause

      // Bob n'est pas bloqué par la pause d'alice : son curseur est plus loin du bout de la file.
      m.submitRunAnswer(bob.id, code, 'R1', false)
      expect(() => m.submitRunAnswer(alice.id, code, 'R3', false)).toThrow(/pause/)

      resolveExtra!([{ text: 'Q3', answer: 'R3', accepted: [] }])
      await vi.advanceTimersByTimeAsync(0)
      run = m.getState(code, alice.id).run!
      expect(run.pausedUserIds).toEqual([])
      expect(lastOf('run:resumed')!.toUserId).toBe(alice.id)
      expect(m.getState(code, alice.id).run!.question).toMatchObject({ idx: 2, text: 'Q3' })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('mode plateau — questions de case', () => {
  // Manager déterministe : RNG injectée (file de valeurs, 0 par défaut) pour contrôler plateau,
  // ordre de tour et dés ; générateur qui remplit les pools avec des questions par thème
  // reconnaissables (« {Thème} Q{i} » → réponse « {Thème} A{i} »).
  function themedManager() {
    const rngQueue: number[] = []
    const rng = () => (rngQueue.length ? rngQueue.shift()! : 0)
    const gen = vi.fn(async (theme: string | null) => {
      if (theme === 'x')
        return Array.from({ length: 5 }, (_, i) => ({ text: `RUN${i}`, answer: `RR${i}`, accepted: [], factKey: `run|${i}` }))
      return Array.from({ length: 3 }, (_, i) => ({
        text: `${theme} Q${i}`,
        answer: `${theme} A${i}`,
        accepted: [],
        factKey: `${theme}|${i}`,
      }))
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t, rng })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)
    return { m, evts, rngQueue, lastOf, gen }
  }

  async function readyThemed(m: GameManager): Promise<string> {
    const { code } = m.createGame(alice, 'x', 0, 'board')
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await tick()
    return code
  }

  // Position (1..6) de la première case à thème atteignable depuis le Départ en un lancer.
  function firstQuizPos(m: GameManager, code: string): number {
    const tiles = m.getState(code, alice.id).board!.tiles
    for (let pos = 1; pos <= 6; pos++) {
      if (tiles[pos - 1].startsWith('quiz_')) return pos
    }
    throw new Error('Aucune case à thème dans les 6 premières cases (plateau déterministe attendu).')
  }

  // Prochaine valeur RNG produisant un dé de valeur `die` (die = 1 + floor(rng * 6)).
  const rngForDie = (die: number) => (die - 0.5) / 6

  // Lance le dé du joueur actif vers `pos` et retourne la question émise.
  function rollOntoQuiz(m: GameManager, code: string, rngQueue: number[], lastOf: (e: string) => ManagerEvent | undefined) {
    const state = m.getState(code, alice.id)
    const b = state.board!
    const active = b.turnOrder[b.currentTurnIdx]
    const pos = firstQuizPos(m, code)
    rngQueue.push(rngForDie(pos - (b.positions[active] ?? 0)))
    m.rollBoard(active, code)
    const question = lastOf('board:question')!.payload as { userId: number; theme: string; text: string; deadline: number }
    return { active, question, answerFor: (text: string) => text.replace(' Q', ' A') }
  }

  it('atterrir sur une case à thème sert une question du bon thème, visible de tous, sans effet immédiat', async () => {
    const { m, rngQueue, lastOf } = themedManager()
    const code = await readyThemed(m)
    const { active, question } = rollOntoQuiz(m, code, rngQueue, lastOf)
    expect(question.userId).toBe(active)
    expect(question.text.startsWith(question.theme.charAt(0).toUpperCase())).toBe(true)
    expect(question.deadline).toBe(clock.t + 20_000)
    const state = m.getState(code, alice.id)
    expect(state.board!.phase).toBe('question')
    expect(state.board!.question).toMatchObject({ activeUserId: active, text: question.text, attemptedUserIds: [] })
    expect(state.board!.timeBanks[active]).toBe(20_000) // pas de gain avant la réponse
    // La projection publique ne contient jamais la réponse.
    expect(JSON.stringify(state.board)).not.toContain(' A0')
  })

  it('bonne réponse du joueur actif : +10 s et le tour passe', async () => {
    const { m, rngQueue, lastOf } = themedManager()
    const code = await readyThemed(m)
    const { active, question, answerFor } = rollOntoQuiz(m, code, rngQueue, lastOf)
    const turnIdxBefore = m.getState(code, alice.id).board!.currentTurnIdx
    m.boardAnswer(active, code, answerFor(question.text))
    const result = lastOf('board:question_result')!.payload as {
      activeCorrect: boolean
      deltaMs: number
      winnerUserId?: number
      answer: string
      timeBanks: Record<number, number>
    }
    expect(result).toMatchObject({ activeCorrect: true, deltaMs: 10_000, answer: answerFor(question.text) })
    expect(result.winnerUserId).toBeUndefined()
    expect(result.timeBanks[active]).toBe(30_000)
    const state = m.getState(code, alice.id)
    expect(state.board!.phase).toBe('roll')
    expect(state.board!.currentTurnIdx).not.toBe(turnIdxBefore)
  })

  it('mauvaise réponse : repêchage ouvert, la première bonne réponse vole 5 s au joueur actif', async () => {
    const { m, rngQueue, lastOf } = themedManager()
    const code = await readyThemed(m)
    const { active, question, answerFor } = rollOntoQuiz(m, code, rngQueue, lastOf)
    const other = active === alice.id ? bob.id : alice.id
    m.boardAnswer(active, code, 'réponse fausse')
    const steal = lastOf('board:steal_start')!.payload as { activeUserId: number; deadline: number; eligibleUserIds: number[] }
    expect(steal).toMatchObject({ activeUserId: active, eligibleUserIds: [other] })
    expect(m.getState(code, alice.id).board!.phase).toBe('steal')

    m.boardStealAnswer(other, code, answerFor(question.text))
    const result = lastOf('board:question_result')!.payload as {
      activeCorrect: boolean
      winnerUserId?: number
      stolenMs?: number
      timeBanks: Record<number, number>
    }
    expect(result).toMatchObject({ activeCorrect: false, winnerUserId: other, stolenMs: 5_000 })
    expect(result.timeBanks[active]).toBe(15_000)
    expect(result.timeBanks[other]).toBe(25_000)
    expect(m.getState(code, alice.id).board!.phase).toBe('roll')
  })

  it('tous les repêcheurs ont raté : résolution immédiate sans vainqueur, réponse révélée, banques intactes', async () => {
    const { m, rngQueue, lastOf } = themedManager()
    const code = await readyThemed(m)
    const { active, question, answerFor } = rollOntoQuiz(m, code, rngQueue, lastOf)
    const other = active === alice.id ? bob.id : alice.id
    m.boardAnswer(active, code, 'faux')
    m.boardStealAnswer(other, code, 'faux aussi')
    expect(lastOf('board:steal_attempted')!.payload).toMatchObject({ userId: other })
    const result = lastOf('board:question_result')!.payload as {
      activeCorrect: boolean
      winnerUserId?: number
      answer: string
      timeBanks: Record<number, number>
    }
    expect(result.winnerUserId).toBeUndefined()
    expect(result.answer).toBe(answerFor(question.text))
    expect(result.timeBanks[active]).toBe(20_000)
    expect(result.timeBanks[other]).toBe(20_000)
    expect(m.getState(code, alice.id).board!.phase).toBe('roll')
  })

  it('rejette : lancer pendant une question, réponse d’un non-actif, vol par le joueur actif, double tentative', async () => {
    const { m, rngQueue, lastOf } = themedManager()
    const code = await readyThemed(m)
    const { active } = rollOntoQuiz(m, code, rngQueue, lastOf)
    const other = active === alice.id ? bob.id : alice.id
    expect(() => m.rollBoard(active, code)).toThrow(/question/)
    expect(() => m.boardAnswer(other, code, 'x')).toThrow(/votre question/)
    expect(() => m.boardStealAnswer(other, code, 'x')).toThrow(/repêchage/) // pas encore en phase steal
    m.boardAnswer(active, code, 'faux')
    expect(() => m.boardAnswer(active, code, 'encore')).toThrow(/question/) // plus de phase question
    expect(() => m.boardStealAnswer(active, code, 'x')).toThrow(/votre chance/)
    m.boardStealAnswer(other, code, 'faux')
    expect(() => m.boardStealAnswer(other, code, 'refaux')).toThrow(/repêchage|tenté/)
  })

  it('timeout du joueur actif puis timeout du repêchage : résolution sans vainqueur', async () => {
    vi.useFakeTimers()
    try {
      const { m, rngQueue, lastOf } = themedManager()
      const { code } = m.createGame(alice, 'x', 0, 'board')
      m.joinGame(bob, code)
      m.startGame(alice.id, code)
      await vi.advanceTimersByTimeAsync(0)
      rollOntoQuiz(m, code, rngQueue, lastOf)
      await advance(20_000)
      expect(lastOf('board:steal_start')).toBeDefined()
      expect(m.getState(code, alice.id).board!.phase).toBe('steal')
      await advance(10_000)
      const result = lastOf('board:question_result')!.payload as { activeCorrect: boolean; winnerUserId?: number }
      expect(result).toMatchObject({ activeCorrect: false })
      expect(result.winnerUserId).toBeUndefined()
      expect(m.getState(code, alice.id).board!.phase).toBe('roll')
    } finally {
      vi.useRealTimers()
    }
  })

  it('pool de thème vide : la question est sautée et le tour passe', async () => {
    // Le générateur par défaut renvoie les mêmes réponses pour chaque lot : le lot runs remplit
    // les faits/réponses vus, les pools sont dédoublonnés à vide → toute case à thème est sautée.
    const code = await (async () => {
      const { code } = manager.createGame(alice, 'x', 0, 'board')
      manager.joinGame(bob, code)
      manager.startGame(alice.id, code)
      await tick()
      return code
    })()
    for (let i = 0; i < 300; i++) {
      const state = manager.getState(code, alice.id)
      if (state.status !== 'board') break
      expect(state.board!.phase).toBe('roll')
      manager.rollBoard(state.board!.turnOrder[state.board!.currentTurnIdx], code)
    }
    const skipped = events.filter((e) => e.event === 'board:question_skipped')
    expect(skipped.length).toBeGreaterThan(0)
    expect(events.some((e) => e.event === 'board:question')).toBe(false)
  })

})

describe('purge des parties abandonnées', () => {
  it('supprime un lobby jamais lancé après une heure sans action', () => {
    const { code } = manager.createGame(alice, 'x', 2)
    clock.t += 61 * 60_000
    manager.purgeIdleGames()
    expect(() => manager.getState(code, alice.id)).toThrow('Partie introuvable.')
  })

  it('conserve une partie tant qu’une action joueur la rafraîchit', () => {
    const { code } = manager.createGame(alice, 'x', 2)
    clock.t += 50 * 60_000
    manager.joinGame(bob, code) // action -> lastActivityAt rafraîchi
    clock.t += 50 * 60_000
    manager.purgeIdleGames()
    expect(manager.getState(code, alice.id).status).toBe('lobby')
    clock.t += 61 * 60_000
    manager.purgeIdleGames()
    expect(() => manager.getState(code, alice.id)).toThrow('Partie introuvable.')
  })

  it('supprime une génération échouée restée sans retry', async () => {
    const failing = new GameManager(db, { generate: async () => { throw new Error('boom') }, now: () => clock.t })
    const { code } = failing.createGame(alice, 'x', 2)
    failing.joinGame(bob, code)
    failing.startGame(alice.id, code)
    await tick()
    expect(failing.getState(code, alice.id).status).toBe('failed')
    clock.t += 61 * 60_000
    failing.purgeIdleGames()
    expect(() => failing.getState(code, alice.id)).toThrow('Partie introuvable.')
  })

  it('ignore le résultat d’une génération résolue après la purge (pas de partie fantôme)', async () => {
    let resolveGen!: (qs: typeof QUESTIONS) => void
    const m = new GameManager(db, {
      generate: () => new Promise((r) => { resolveGen = r }),
      now: () => clock.t,
    })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const { code } = m.createGame(alice, 'x', 2)
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    clock.t += 61 * 60_000
    m.purgeIdleGames()
    resolveGen(QUESTIONS)
    await tick()
    // La partie purgée ne redémarre pas : aucun question:start émis, partie toujours introuvable.
    expect(evts.some((e) => e.event === 'question:start')).toBe(false)
    expect(() => m.getState(code, alice.id)).toThrow('Partie introuvable.')
  })
})

describe('mode chrono', () => {
  // Générateur par lots de 5 (Q0..Q4, Q5..Q9, …) : la file commune est consommée séquentiellement.
  function genBatches() {
    let batch = 0
    return vi.fn(async () => {
      const b = batch++
      return Array.from({ length: 5 }, (_, i) => ({ text: `Q${b * 5 + i}`, answer: `R${b * 5 + i}`, accepted: [] }))
    })
  }

  // vi.useFakeTimers() doit être actif avant l'appel : le timer d'élimination du premier tour
  // est armé dès la fin de la génération initiale.
  async function readyClockGame(m: GameManager, preset?: string): Promise<string> {
    const { code } = m.createGame(alice, 'x', 0, 'clock', undefined, undefined, undefined, undefined, preset)
    m.joinGame(bob, code)
    m.startGame(alice.id, code)
    await vi.advanceTimersByTimeAsync(0)
    return code
  }

  it('création : preset normal par défaut (120 s), preset explicite, clé inconnue rejetée, préchauffage dès le lobby', () => {
    const gen = genBatches()
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const { code } = m.createGame(alice, 'x', 0, 'clock')
    expect(m.getState(code, alice.id).clockInitialMs).toBe(120_000)
    expect(m.getState(code, alice.id).status).toBe('lobby')
    // Le premier lot de la file commune part dès la création du lobby, en génération rapide
    // (réponses courtes non ambiguës : pas de vote de repêchage dans ce mode).
    expect(gen).toHaveBeenCalledWith('x', 5, expect.anything(), true)
    const { code: c2 } = m.createGame(alice, 'x', 0, 'clock', undefined, undefined, undefined, undefined, 'short')
    expect(m.getState(c2, alice.id).clockInitialMs).toBe(60_000)
    expect(() =>
      m.createGame(alice, 'x', 0, 'clock', undefined, undefined, undefined, undefined, 'geant')
    ).toThrow(/Durée de chrono inconnue/)
  })

  it('cycle complet : pendule (bonne réponse fige le temps et passe la main), mauvaise réponse = nouvelle question, timeout = élimination et podium', async () => {
    const gen = genBatches()
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)

    vi.useFakeTimers()
    try {
      const code = await readyClockGame(m, 'short')
      const state = m.getState(code, alice.id)
      expect(state.status).toBe('clock')
      const [first, second] = state.clock!.turnOrder
      expect(state.clock!.activeUserId).toBe(first)
      expect(state.clock!.remainingMs[first]).toBe(60_000)
      expect(state.clock!.remainingMs[second]).toBe(60_000)
      // La question du joueur actif est broadcastée : les autres suivent en direct.
      const q0 = lastOf('clock:question')!
      expect(q0.toUserId).toBeUndefined()
      expect(q0.payload).toMatchObject({ userId: first, idx: 0, text: 'Q0' })

      // Mauvaise réponse à 10 s : question brûlée (réponse révélée à tous), nouvelle question au
      // même joueur, son chrono continue de filer.
      await advance(10_000)
      m.clockAnswer(first, code, 'faux', false)
      expect((lastOf('clock:verdict')!.payload as { correct: boolean; answer?: string }).answer).toBe('R0')
      expect(lastOf('clock:question')!.payload).toMatchObject({ userId: first, idx: 1, text: 'Q1' })

      // Bonne réponse à 25 s de jeu : le temps restant est figé (60 − 25 = 35 s), la main passe.
      await advance(15_000)
      m.clockAnswer(first, code, 'R1', false)
      const turn = lastOf('clock:turn')!.payload as { userId: number; remainingMs: Record<number, number> }
      expect(turn.userId).toBe(second)
      expect(turn.remainingMs[first]).toBe(35_000)
      expect(turn.remainingMs[second]).toBe(60_000)
      expect(lastOf('clock:question')!.payload).toMatchObject({ userId: second, idx: 2, text: 'Q2' })
      // Hors de son tour, impossible de répondre.
      expect(() => m.clockAnswer(first, code, 'R2', false)).toThrow(/pas votre tour/)

      // Le second laisse filer toute sa banque : élimination (réponse de sa question révélée),
      // dernier survivant → podium immédiat.
      await advance(60_000)
      expect((lastOf('player:eliminated')!.payload as { userIds: number[] }).userIds).toEqual([second])
      expect((lastOf('clock:eliminated')!.payload as { answer?: string }).answer).toBe('R2')
      const finished = lastOf('game:finished')!.payload as {
        ranking: { userId: number; rank: number }[]
        review: { index: number }[]
      }
      const rankOf = (id: number) => finished.ranking.find((r) => r.userId === id)!.rank
      expect(rankOf(first)).toBe(1)
      expect(rankOf(second)).toBe(2)
      // La revue ne contient que les questions réellement servies, pas la file générée d'avance.
      expect(finished.review.map((r) => r.index)).toEqual([0, 1, 2])
    } finally {
      vi.useRealTimers()
    }
  })

  it('« passer » brûle la question (réponse révélée) et en sert une nouvelle sans figer le chrono', async () => {
    const gen = genBatches()
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)
    vi.useFakeTimers()
    try {
      const code = await readyClockGame(m, 'short')
      const first = m.getState(code, alice.id).clock!.activeUserId
      // Skip : le texte est ignoré (même juste), compté faux.
      m.clockAnswer(first, code, 'R0', true)
      const verdict = lastOf('clock:verdict')!.payload as { correct: boolean; skip: boolean; answer?: string }
      expect(verdict).toMatchObject({ correct: false, skip: true, answer: 'R0' })
      // Nouvelle question servie au même joueur, toujours actif.
      expect(lastOf('clock:question')!.payload).toMatchObject({ userId: first, idx: 1 })
      expect(m.getState(code, alice.id).clock!.activeUserId).toBe(first)
    } finally {
      vi.useRealTimers()
    }
  })

  it('file épuisée : chrono du joueur actif gelé pendant la génération, reprise sur le même tour', async () => {
    let resolveSecond!: (qs: { text: string; answer: string; accepted: string[] }[]) => void
    let calls = 0
    const gen = vi.fn((): Promise<{ text: string; answer: string; accepted: string[] }[]> => {
      calls += 1
      if (calls === 1) return Promise.resolve([{ text: 'Q0', answer: 'R0', accepted: [] }])
      return new Promise((r) => {
        resolveSecond = r
      })
    })
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)
    vi.useFakeTimers()
    try {
      const code = await readyClockGame(m, 'short')
      const first = m.getState(code, alice.id).clock!.activeUserId
      // Une seule question en stock : la rater épuise la file → pause, chrono gelé à 50 s.
      await advance(10_000)
      m.clockAnswer(first, code, 'faux', false)
      expect(lastOf('clock:paused')).toBeDefined()
      const paused = m.getState(code, alice.id)
      expect(paused.clock!.paused).toBe(true)
      expect(paused.clock!.remainingMs[first]).toBe(50_000)
      // Le temps qui passe en pause ne compte pas : personne n'est éliminé.
      await advance(120_000)
      expect(m.getState(code, alice.id).clock!.remainingMs[first]).toBe(50_000)
      expect(lastOf('player:eliminated')).toBeUndefined()
      // Lot suivant prêt : reprise du même tour, chrono reparti de 50 s, nouvelle question.
      resolveSecond(Array.from({ length: 5 }, (_, i) => ({ text: `Q${1 + i}`, answer: `R${1 + i}`, accepted: [] })))
      await advance(0)
      const turn = lastOf('clock:turn')!.payload as { userId: number; remainingMs: Record<number, number> }
      expect(turn.userId).toBe(first)
      expect(turn.remainingMs[first]).toBe(50_000)
      expect(lastOf('clock:question')!.payload).toMatchObject({ idx: 1, text: 'Q1' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('anti-triche : quitter la fenêtre pendant sa question la brûle (spectateurs ignorés)', async () => {
    const gen = genBatches()
    const m = new GameManager(db, { generate: gen, now: () => clock.t })
    const evts: ManagerEvent[] = []
    m.on('event', (e: ManagerEvent) => evts.push(e))
    const lastOf = (event: string) => [...evts].reverse().find((e) => e.event === event)
    vi.useFakeTimers()
    try {
      const code = await readyClockGame(m, 'short')
      const [first, second] = m.getState(code, alice.id).clock!.turnOrder
      // Un spectateur (pas son tour) qui quitte la fenêtre : rien ne se passe.
      m.reportWindowLeft(second, code)
      expect(lastOf('player:forfeited')).toBeUndefined()
      // Le joueur actif, lui, brûle sa question : verdict faux + nouvelle question.
      m.reportWindowLeft(first, code)
      expect((lastOf('player:forfeited')!.payload as { userId: number }).userId).toBe(first)
      expect((lastOf('clock:verdict')!.payload as { correct: boolean }).correct).toBe(false)
      expect(lastOf('clock:question')!.payload).toMatchObject({ userId: first, idx: 1 })
    } finally {
      vi.useRealTimers()
    }
  })
})
