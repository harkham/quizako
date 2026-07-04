import { spawn } from 'node:child_process'

export type GeneratedQuestion = { text: string; answer: string; accepted: string[] }

const TIMEOUT_MS = 90_000

export function buildPrompt(theme: string, n: number): string {
  return `Tu génères des questions de quiz en français sur le thème suivant : « ${theme} ».
Génère exactement ${n} questions de difficulté variée (facile à difficile).
Chaque réponse doit être courte (1 à 4 mots), factuelle et non ambiguë. Pas de QCM.
Le champ "accepted" liste les variantes courantes de la réponse (nom de famille seul, abréviation, orthographe alternative) ; tableau vide si aucune.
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

export function generateQuestions(theme: string, n: number): Promise<GeneratedQuestion[]> {
  const task = queue.then(
    () => runClaude(buildPrompt(theme, n)).then((out) => parseGenerationOutput(out, n)),
    () => runClaude(buildPrompt(theme, n)).then((out) => parseGenerationOutput(out, n))
  )
  queue = task.catch(() => {})
  return task
}
