import { spawn } from 'node:child_process'

export type GeneratedQuestion = { text: string; answer: string; accepted: string[] }

const TIMEOUT_MS = 90_000

// Questions de référence fournies par l'utilisateur : elles définissent LE niveau de
// difficulté et LE style attendus (indépendamment du thème demandé).
const CALIBRATION_EXAMPLES = `- « Quelle ville est la plus peuplée du royaume du Maroc ? Elle compte 4,2 millions d’habitants. » → Casablanca
- « Quel groupe mené par Gaëtan Roussel a eu plusieurs succès dont les titres "Léa", "Ton invitation" et surtout "J’t’emmène au vent" ? » → Louise Attaque
- « Combien de bits sont contenus dans un octet ? » → 8
- « Quel commissaire de fiction a été créé par l’écrivain belge Georges Simenon en 1929 ? Le premier roman de la saga le mettant en scène est Pietr le Letton. » → Maigret
- « Quelle est la seule planète du système solaire à ne pas tenir son nom d’une divinité de la mythologie ? » → La Terre
- « Quelle grotte fut découverte par hasard en 1940 par Robot, le chien égaré du jeune Marcel Ravidat ? » → Lascaux
- « Quelle capitale asiatique abrite le quartier d’affaires de Shinjuku ? » → Tokyo
- « Quel félin du genre panthera est souvent reconnaissable grâce à sa fourrure rousse rayée de noire ? Il possède des espèces dites du Bengale et de Sibérie. » → Le tigre`

export function buildPrompt(theme: string | null, n: number): string {
  const intro =
    theme === null
      ? `Tu génères des questions de quiz de culture générale variée en français, sans thème imposé : mélange les domaines (histoire, géographie, sciences, sport, cinéma, musique, littérature, gastronomie…) et évite d'enchaîner deux questions du même domaine.`
      : `Tu génères des questions de quiz en français sur le thème suivant : « ${theme} ».`
  const examplesLabel =
    theme === null
      ? `EXEMPLES DU NIVEAU ET DU STYLE ATTENDUS (à imiter) :`
      : `EXEMPLES DU NIVEAU ET DU STYLE ATTENDUS (à imiter, mais tes questions doivent porter uniquement sur le thème demandé) :`
  return `${intro}
Génère exactement ${n} questions. Pas de QCM : les joueurs répondent en champ libre.

NIVEAU DE DIFFICULTÉ ET STYLE (règles impératives) :
- Culture générale grand public à la française : ni trivial, ni pointu. Une fois la réponse révélée, tout le monde doit se dire « ah oui, je le savais ! ».
- Chaque question est autoportante et enrichie d'un indice intégré (date, chiffre, précision, exemple, périphrase) qui permet de retrouver la réponse en réfléchissant.
- La réponse est courte (1 à 4 mots), factuelle, non ambiguë, connue du grand public.
- Interdit : questions à tiroirs, calculs, réponses obscures ou discutables, références à l'actualité récente ou datée (« hier soir », « cette année »...).

${examplesLabel}
${CALIBRATION_EXAMPLES}

Le champ "accepted" liste les variantes courantes de la réponse (nom de famille seul, abréviation, orthographe alternative, avec/sans article) ; tableau vide si aucune.
Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte autour, au format exact :
{"questions":[{"text":"énoncé","answer":"réponse canonique","accepted":["variante"]}]}`
}

export function parseGenerationOutput(stdout: string, n: number): GeneratedQuestion[] {
  let envelope: { result?: unknown }
  try {
    envelope = JSON.parse(stdout)
  } catch {
    throw new Error('Sortie de la CLI claude illisible (JSON attendu).')
  }
  const result = typeof envelope.result === 'string' ? envelope.result : ''
  const start = result.indexOf('{')
  const end = result.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('Aucun JSON trouvé dans la réponse du modèle.')
  let data: { questions?: unknown }
  try {
    data = JSON.parse(result.slice(start, end + 1))
  } catch {
    throw new Error('JSON des questions invalide.')
  }
  if (!Array.isArray(data.questions) || data.questions.length !== n) {
    throw new Error(`Le modèle devait produire ${n} questions.`)
  }
  return data.questions.map((q, i) => {
    const item = q as { text?: unknown; answer?: unknown; accepted?: unknown }
    if (typeof item.text !== 'string' || !item.text.trim()) throw new Error(`Question ${i + 1} : énoncé manquant.`)
    if (typeof item.answer !== 'string' || !item.answer.trim()) throw new Error(`Question ${i + 1} : réponse manquante.`)
    const accepted = Array.isArray(item.accepted) ? item.accepted.filter((a): a is string => typeof a === 'string') : []
    return { text: item.text.trim(), answer: item.answer.trim(), accepted }
  })
}

function runClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', ['-p', prompt, '--output-format', 'json'], {
      shell: false,
      timeout: TIMEOUT_MS,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (err) => reject(new Error(`Impossible de lancer la CLI claude : ${err.message}`)))
    child.on('close', (code, signal) => {
      if (signal) return reject(new Error('Génération interrompue (timeout de 90 s dépassé).'))
      if (code !== 0) {
        const detail = [stderr.trim(), stdout.trim()].filter(Boolean).join(' | ')
        return reject(new Error(`La CLI claude a échoué (code ${code}) : ${detail.slice(0, 500)}`))
      }
      resolve(stdout)
    })
  })
}

let queue: Promise<unknown> = Promise.resolve()

export function generateQuestions(theme: string | null, n: number): Promise<GeneratedQuestion[]> {
  const task = queue.then(
    () => runClaude(buildPrompt(theme, n)).then((out) => parseGenerationOutput(out, n)),
    () => runClaude(buildPrompt(theme, n)).then((out) => parseGenerationOutput(out, n))
  )
  queue = task.catch(() => {})
  return task
}

export type AwardsPlayerData = {
  userId: number
  pseudo: string
  score: number
  rank: number
  answers: { question: string; canonical: string; given: string; correct: boolean; responseMs: number | null }[]
}

export type Award = { userId: number; title: string; reason: string }

export function buildAwardsPrompt(players: AwardsPlayerData[]): string {
  return `Tu es le jury moqueur d'un quiz entre amis qui vient de se terminer.
Décerne à CHAQUE joueur un award personnalisé en français :
- "title" : un titre court et percutant (2 à 6 mots), tous différents ;
- "reason" : une phrase de justification drôle qui cite si possible une vraie réponse du joueur.
Ton : bon enfant, entre amis — on n'humilie pas (pas d'insultes, pas d'attaques hors du jeu).
IMPORTANT — calibre le ton sur la performance réelle du joueur :
- performance ratée (réponses fausses, hors-sujet, absences de réponse, défaite cuisante) → charrie sans pitié ;
- performance réussie (bonnes réponses, victoire, sans-faute, rapidité) → titre élogieux et célébration sincère, façon commentateur sportif épaté. Ne transforme JAMAIS une bonne réponse en reproche. INTERDIT pour un joueur qui a réussi : moquer son temps de réponse, parler de suspense ou d'hésitation, minimiser ses bonnes réponses, tourner sa victoire en dérision.
Appuie-toi sur les faits marquants : pires réponses, hors-sujet, absence de réponse, exploit, sans-faute, éclair de rapidité…
Dans les données : "given" est la réponse écrite par le joueur ("" = pas de réponse), "canonical" la bonne réponse, "correct" indique si elle a été acceptée, "responseMs" le temps de réponse en millisecondes.

DONNÉES DE LA PARTIE (un objet par joueur, avec toutes ses réponses) :
${JSON.stringify(players)}

Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte autour, au format exact :
{"awards":[{"userId":1,"title":"titre court","reason":"phrase moqueuse"}]}`
}

export function parseAwardsOutput(stdout: string, userIds: number[]): Award[] {
  let envelope: { result?: unknown }
  try {
    envelope = JSON.parse(stdout)
  } catch {
    throw new Error('Sortie de la CLI claude illisible (JSON attendu).')
  }
  const result = typeof envelope.result === 'string' ? envelope.result : ''
  const start = result.indexOf('{')
  const end = result.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('Aucun JSON trouvé dans la réponse du modèle.')
  let data: { awards?: unknown }
  try {
    data = JSON.parse(result.slice(start, end + 1))
  } catch {
    throw new Error('JSON des awards invalide.')
  }
  if (!Array.isArray(data.awards)) throw new Error('Tableau "awards" manquant.')
  const awards = data.awards.map((a, i) => {
    const item = a as { userId?: unknown; title?: unknown; reason?: unknown }
    if (typeof item.userId !== 'number') throw new Error(`Award ${i + 1} : userId manquant.`)
    if (typeof item.title !== 'string' || !item.title.trim()) throw new Error(`Award ${i + 1} : titre manquant.`)
    if (typeof item.reason !== 'string' || !item.reason.trim()) throw new Error(`Award ${i + 1} : justification manquante.`)
    return { userId: item.userId, title: item.title.trim(), reason: item.reason.trim() }
  })
  const got = [...awards.map((a) => a.userId)].sort((x, y) => x - y)
  const expected = [...userIds].sort((x, y) => x - y)
  if (got.length !== expected.length || got.some((id, i) => id !== expected[i])) {
    throw new Error('Le modèle devait produire exactement un award par joueur.')
  }
  return awards
}

export function generateAwards(players: AwardsPlayerData[]): Promise<Award[]> {
  const ids = players.map((p) => p.userId)
  const run = () => runClaude(buildAwardsPrompt(players)).then((out) => parseAwardsOutput(out, ids))
  const task = queue.then(run, run)
  queue = task.catch(() => {})
  return task
}
