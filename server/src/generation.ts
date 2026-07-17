import { spawn } from 'node:child_process'
import { resolveWikimediaImage } from './images.js'

export type GeneratedQuestion = {
  text: string
  answer: string
  accepted: string[]
  factKey?: string
  domain?: string
  imageQuery?: string
  imageUrl?: string
}
export type ExcludeHistory = { factKeys: string[]; answers: string[]; overusedDomains?: string[] }

// Constantes de génération (taxonomie des domaines, timeouts, tailles de lots, modèle CLI…)
// déplacées dans config.ts ; DOMAINS et FALLBACK_DOMAIN sont ré-exportés pour les importeurs
// historiques.
import {
  DOMAINS,
  FALLBACK_DOMAIN,
  GENERATION_TIMEOUT_MS as TIMEOUT_MS,
  OVERSAMPLE_FACTOR,
  MIN_CANDIDATES,
  MIN_RETRY_CANDIDATES,
  MAX_PROMPT_EXCLUDE,
  FALLBACK_RECENT_ANSWERS,
  CHUNK_SIZE,
  MAX_CONCURRENT_CLAUDE,
  CLAUDE_MODEL,
  VISUAL_QUESTION_FRACTION,
} from './config.js'

export { DOMAINS, FALLBACK_DOMAIN }

// Normalise pour comparaison (accents/casse/espaces), sans toucher à la ponctuation
// interne (ex. les "|" et "_" d'un factKey restent intacts).
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

// Questions de référence fournies par l'utilisateur : elles définissent LE niveau de
// difficulté et LE style attendus (indépendamment du thème demandé).
const CALIBRATION_EXAMPLES = `- « Quelle ville est la plus peuplée du royaume du Maroc ? Elle compte 4,2 millions d’habitants. » → Casablanca
- « Quel groupe mené par Gaëtan Roussel a eu plusieurs succès dont les titres "Léa", "Ton invitation" et surtout "J’t’emmène au vent" ? » → Louise Attaque
- « Combien de bits sont contenus dans un octet ? » → 8
- « Quel commissaire de fiction a été créé par l’écrivain belge Georges Simenon en 1929 ? Le premier roman de la saga le mettant en scène est Pietr le Letton. » → Maigret
- « Quelle est la seule planète du système solaire à ne pas tenir son nom d’une divinité de la mythologie ? » → La Terre
- « Quelle grotte fut découverte par hasard en 1940 par Robot, le chien égaré du jeune Marcel Ravidat ? » → Lascaux
- « Quelle capitale asiatique abrite le quartier d’affaires de Shinjuku ? » → Tokyo
- « Quel félin du genre panthera est souvent reconnaissable grâce à sa fourrure rousse rayée de noire ? Il possède des espèces dites du Bengale et de Sibérie. » → Le tigre
- « Quel nom porte le héros du manga One Piece, reconnaissable à son chapeau de paille ? » → Luffy
- « Quel golfeur étasunien né en 1975, vainqueur des Masters en 1997, moins d’un an après être devenu professionnel, possède l’un des plus grands palmarès de l’histoire de son sport ? En 2019, à l’âge de 43 ans, il remporte de nouveau les Masters, onze ans après son dernier titre majeur. » → Tiger Woods
- « Sous quel nom, sous forme d’abréviation de 4 lettres, est connue la société japonaise de développement et d’édition de jeux vidéo, à l’origine de la création du personnage de Sonic notamment ? » → Sega
- « Quel nom porte le shérif, ayant Pride pour nom de famille, et héros de la saga Toy Story ? » → Woody
- « De quel pays le roi Léopold Ier fut-il le premier souverain, de 1831 à 1865 ? Il a eu pour épouse Louise d’Orléans, fille du roi des Français Louis-Philippe Ier. » → La Belgique
- « Quel est le nom de l’étoile la plus proche de la planète Terre ? » → Le Soleil
- « Quelle île est la plus grande appartenant à la France métropolitaine ? » → La Corse
- « Selon le titre communément donné à la Bagatelle en la mineur, WoO 59, à qui était destinée la "lettre" composée par Ludwig Van Beethoven ? » → Élise (Für Elise)
- « Quel nom de cinq lettres au singulier sert communément à désigner le chamois dans la chaîne des Pyrénées ? » → Isard
- « Quel nom issu du latin signifiant "grand" désigne une bouteille en verre contenant 1,5 litre de liquide ? » → Magnum`

// Mode plateau (« runs ») : les questions s'enchaînent en continu sans vote d'ambiguïté possible
// (server/src/board.ts), donc réponse automatiquement validée ou comptée fausse — le style doit
// donc privilégier la vitesse et l'absence totale d'ambiguïté plutôt que la richesse de l'énoncé.
const FAST_MODE_RULES = `
CONTRAINTE SUPPLÉMENTAIRE — MODE « PLATEAU » (règles impératives, en plus des précédentes) :
- Énoncé COURT (une phrase, va droit au but, sans indice secondaire superflu) : le joueur doit lire et répondre en quelques secondes.
- Réponse en 1 ou 2 mots maximum, totalement non ambiguë : aucune reformulation possible, un seul mot juste évident.
- Il n'y a AUCUN repêchage humain : une réponse non reconnue automatiquement est comptée fausse. Bannis toute question dont la réponse pourrait s'écrire de plusieurs façons très différentes.`

// Mode normal, 1re passe uniquement : demande au modèle des questions « visuelles » dont la
// réponse est une entité illustrable. Le serveur résout ensuite une image Wikimedia (images.ts)
// et ÉCARTE la question si aucune image n'est trouvée.
const VISUAL_RULES = `
CONTRAINTE SUPPLÉMENTAIRE — QUESTIONS VISUELLES (en plus des précédentes) :
- Environ ${Math.round(VISUAL_QUESTION_FRACTION * 100)} % des questions doivent être VISUELLES, à condition que la réponse soit une entité concrète et facilement illustrable : monument, lieu célèbre, personnalité, animal, drapeau, œuvre (tableau, film, logo), objet emblématique.
- Pour une question visuelle : énoncé COURT du type « Quel est ce monument ? », « Qui est cette personnalité ? », « Quel est cet animal ? » — SANS le moindre indice qui donnerait la réponse (pas de date, de nom, de périphrase révélatrice) : c'est l'image qui sert d'indice.
- Ajoute alors le champ "imageQuery" = le TITRE EXACT de l'article Wikipédia francophone de la réponse (ex. "Tour Eiffel", "Léonard de Vinci", "Tigre").
- Pour toutes les AUTRES questions (réponse abstraite, chiffre, concept, ou non illustrable), N'AJOUTE PAS de champ "imageQuery" et garde le style textuel habituel avec indice intégré.`

export function buildPrompt(
  theme: string | null,
  n: number,
  exclude: ExcludeHistory = { factKeys: [], answers: [] },
  fast = false,
  visual = false
): string {
  const balanceHint =
    theme === null && exclude.overusedDomains?.length
      ? `\nDomaines déjà très présents dans les dernières parties : ${exclude.overusedDomains.join(', ')} — privilégie les autres domaines.`
      : ''
  const intro =
    theme === null
      ? `Tu génères des questions de quiz de culture générale variée en français, sans thème imposé : mélange les domaines (histoire, géographie, sciences, sport, cinéma, musique, littérature, gastronomie…) et évite d'enchaîner deux questions du même domaine.${balanceHint}`
      : `Tu génères des questions de quiz en français sur le thème suivant : « ${theme} ».`
  const examplesLabel =
    theme === null
      ? `EXEMPLES DU NIVEAU ET DU STYLE ATTENDUS (à imiter) :`
      : `EXEMPLES DU NIVEAU ET DU STYLE ATTENDUS (à imiter, mais tes questions doivent porter uniquement sur le thème demandé) :`
  const exclusionBlock =
    exclude.factKeys.length === 0 && exclude.answers.length === 0
      ? ''
      : `
QUESTIONS ET FAITS DÉJÀ POSÉS RÉCEMMENT SUR CE THÈME (interdits : ne les réutilise pas, ne les reformule pas) :
${exclude.factKeys.length ? `- Faits déjà traités (factKey) : ${exclude.factKeys.join(', ')}\n` : ''}${exclude.answers.length ? `- Réponses déjà utilisées récemment : ${exclude.answers.join(', ')}\n` : ''}Ne génère aucune question qui porte sur l'un de ces faits ou aboutit à l'une de ces réponses, même reformulée différemment.
`
  return `${intro}
Génère exactement ${n} questions. Pas de QCM : les joueurs répondent en champ libre.

NIVEAU DE DIFFICULTÉ ET STYLE (règles impératives) :
- Culture générale grand public à la française : ni trivial, ni pointu. Une fois la réponse révélée, tout le monde doit se dire « ah oui, je le savais ! ».
- Chaque question est autoportante et enrichie d'un indice intégré (date, chiffre, précision, exemple, périphrase) qui permet de retrouver la réponse en réfléchissant.
- La réponse est courte (1 à 4 mots), factuelle, non ambiguë, connue du grand public.
- Interdit : questions à tiroirs, calculs, réponses obscures ou discutables, références à l'actualité récente ou datée (« hier soir », « cette année »...).
${fast ? FAST_MODE_RULES : ''}${visual ? VISUAL_RULES : ''}

${examplesLabel}
${CALIBRATION_EXAMPLES}
${exclusionBlock}
Le champ "accepted" liste les variantes courantes de la réponse (nom de famille seul, abréviation, orthographe alternative, avec/sans article) ; tableau vide si aucune.
Le champ "factKey" est un identifiant court et stable du fait interrogé, en minuscules sans accents, sous la forme "sujet|angle|reponse" (ex. "titanic|realisateur|james_cameron") : deux questions portant sur le même fait, même reformulées différemment, doivent avoir le même factKey.
Le champ "domain" classe la question dans exactement un de ces domaines (en minuscules sans accents) : ${DOMAINS.join(', ')} — ou "${FALLBACK_DOMAIN}" en dernier recours si aucun ne convient.
${visual ? `Le champ "imageQuery" est OPTIONNEL : présent uniquement pour les questions visuelles (voir contrainte), il vaut le titre exact de l'article Wikipédia FR de la réponse.\n` : ''}Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte autour, au format exact :
{"questions":[{"text":"énoncé","answer":"réponse canonique","accepted":["variante"],"factKey":"sujet|angle|reponse","domain":"histoire"}]}`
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
    const item = q as { text?: unknown; answer?: unknown; accepted?: unknown; factKey?: unknown; domain?: unknown; imageQuery?: unknown }
    if (typeof item.text !== 'string' || !item.text.trim()) throw new Error(`Question ${i + 1} : énoncé manquant.`)
    if (typeof item.answer !== 'string' || !item.answer.trim()) throw new Error(`Question ${i + 1} : réponse manquante.`)
    if (typeof item.factKey !== 'string' || !item.factKey.trim()) throw new Error(`Question ${i + 1} : factKey manquant.`)
    const accepted = Array.isArray(item.accepted) ? item.accepted.filter((a): a is string => typeof a === 'string') : []
    // Tag tolérant : un domaine absent ou hors taxonomie ne fait pas échouer le lot.
    const rawDomain = typeof item.domain === 'string' ? normalizeText(item.domain) : ''
    const domain = (DOMAINS as readonly string[]).includes(rawDomain) ? rawDomain : FALLBACK_DOMAIN
    const imageQuery =
      typeof item.imageQuery === 'string' && item.imageQuery.trim() ? item.imageQuery.trim() : undefined
    return { text: item.text.trim(), answer: item.answer.trim(), accepted, factKey: item.factKey.trim(), domain, ...(imageQuery && { imageQuery }) }
  })
}

// Écarte les candidats qui portent sur un fait/une réponse déjà vus (historique ou même lot).
export function filterUnseenQuestions(candidates: GeneratedQuestion[], exclude: ExcludeHistory): GeneratedQuestion[] {
  const excludeFactKeys = new Set(exclude.factKeys.map(normalizeText))
  const excludeAnswers = new Set(exclude.answers.map(normalizeText))
  const seenFactKeys = new Set<string>()
  const seenAnswers = new Set<string>()
  const kept: GeneratedQuestion[] = []
  for (const q of candidates) {
    const factKey = normalizeText(q.factKey ?? '')
    // La réponse canonique ET ses variantes acceptées comptent dans la comparaison :
    // « Corse » est un doublon de « La Corse » (accepted: ["Corse"]).
    const variants = [q.answer, ...q.accepted].map(normalizeText).filter(Boolean)
    if (excludeFactKeys.has(factKey) || variants.some((v) => excludeAnswers.has(v))) continue
    if (seenFactKeys.has(factKey) || variants.some((v) => seenAnswers.has(v))) continue
    seenFactKeys.add(factKey)
    for (const v of variants) seenAnswers.add(v)
    kept.push(q)
  }
  return kept
}

let activeClaudeCalls = 0
const claudeWaiters: (() => void)[] = []

async function withClaudeConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
  if (activeClaudeCalls >= MAX_CONCURRENT_CLAUDE) {
    await new Promise<void>((resolve) => claudeWaiters.push(resolve))
  }
  activeClaudeCalls++
  try {
    return await fn()
  } finally {
    activeClaudeCalls--
    claudeWaiters.shift()?.()
  }
}

function runClaude(prompt: string): Promise<string> {
  return withClaudeConcurrencyLimit(() => spawnClaude(prompt))
}

function spawnClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'claude',
      ['-p', prompt, '--model', CLAUDE_MODEL, '--output-format', 'json', '--safe-mode', '--tools', '', '--no-session-persistence'],
      {
        shell: false,
        timeout: TIMEOUT_MS,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    )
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

// Répartit `total` en plusieurs appels d'au plus CHUNK_SIZE questions, de taille aussi égale
// que possible (ex. 30 → [10, 10, 10], 22 → [8, 7, 7]).
export function splitIntoChunks(total: number, chunkSize: number): number[] {
  const chunkCount = Math.max(1, Math.ceil(total / chunkSize))
  const base = Math.floor(total / chunkCount)
  const extra = total % chunkCount
  return Array.from({ length: chunkCount }, (_, i) => base + (i < extra ? 1 : 0))
}

// Génère `total` questions en parallèle par lots d'au plus CHUNK_SIZE (au lieu d'un unique gros
// appel), pour rester rapide et sous le timeout même pour de grosses parties. Un lot qui échoue
// (timeout, JSON invalide…) ne fait pas échouer les autres : il contribue simplement 0 candidat,
// et le manque éventuel est comblé par la passe de retry de `generateRound`.
async function generateChunked(
  theme: string | null,
  total: number,
  exclude: ExcludeHistory,
  fast = false,
  visual = false
): Promise<GeneratedQuestion[]> {
  const sizes = splitIntoChunks(total, CHUNK_SIZE)
  const results = await Promise.allSettled(
    sizes.map((size) => runClaude(buildPrompt(theme, size, exclude, fast, visual)).then((out) => parseGenerationOutput(out, size)))
  )
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

// Résout l'URL d'image des candidats porteurs d'un imageQuery ; écarte ceux dont l'image
// n'est pas trouvée (un énoncé « Quel est ce X ? » sans image serait insoluble). Les candidats
// sans imageQuery (questions texte) traversent inchangés.
async function resolveImages(candidates: GeneratedQuestion[]): Promise<GeneratedQuestion[]> {
  const out = await Promise.all(
    candidates.map(async (q) => {
      if (!q.imageQuery) return q
      const url = await resolveWikimediaImage(q.imageQuery)
      return url ? { ...q, imageUrl: url } : null
    })
  )
  return out.filter((q): q is GeneratedQuestion => q !== null)
}

async function generateRound(
  theme: string | null,
  n: number,
  exclude: ExcludeHistory,
  fast = false,
  visual = false
): Promise<GeneratedQuestion[]> {
  const cappedExclude = {
    factKeys: exclude.factKeys.slice(0, MAX_PROMPT_EXCLUDE),
    answers: exclude.answers.slice(0, MAX_PROMPT_EXCLUDE),
    overusedDomains: exclude.overusedDomains,
  }
  const m = Math.max(n, Math.ceil(n * OVERSAMPLE_FACTOR), MIN_CANDIDATES)
  const candidates = await resolveImages(await generateChunked(theme, m, cappedExclude, fast, visual))
  let kept = filterUnseenQuestions(candidates, exclude)
  let allCandidates = candidates
  if (kept.length < n) {
    const missing = Math.max(n - kept.length, MIN_RETRY_CANDIDATES)
    const retryExclude = {
      factKeys: [...exclude.factKeys, ...kept.map((q) => q.factKey ?? '')],
      answers: [...exclude.answers, ...kept.flatMap((q) => [q.answer, ...q.accepted])],
      overusedDomains: exclude.overusedDomains,
    }
    const cappedRetryExclude = {
      factKeys: retryExclude.factKeys.slice(0, MAX_PROMPT_EXCLUDE),
      answers: retryExclude.answers.slice(0, MAX_PROMPT_EXCLUDE),
      overusedDomains: exclude.overusedDomains,
    }
    // retry : toujours du texte, jamais de questions visuelles (bornage anti-boucle)
    const retryCandidates = await resolveImages(await generateChunked(theme, missing, cappedRetryExclude, fast, false))
    allCandidates = [...candidates, ...retryCandidates]
    kept = [...kept, ...filterUnseenQuestions(retryCandidates, retryExclude)]
  }
  if (kept.length < n) {
    // Dernier recours avant l'échec : on relâche l'exclusion par réponse pour l'historique
    // lointain (une même réponse peut légitimement servir des faits différents), mais on garde
    // les réponses les plus récentes et jamais celle par factKey (vraie répétition).
    kept = filterUnseenQuestions(allCandidates, {
      factKeys: exclude.factKeys,
      answers: exclude.answers.slice(0, FALLBACK_RECENT_ANSWERS),
    })
  }
  if (kept.length < n) {
    throw new Error(
      `Impossible de générer ${n} questions inédites sur ce thème (seulement ${kept.length} après filtrage anti-répétition). Essaie un thème plus large.`
    )
  }
  return kept.slice(0, n)
}

export function generateQuestions(
  theme: string | null,
  n: number,
  exclude: ExcludeHistory = { factKeys: [], answers: [] },
  fast = false,
  visual = false
): Promise<GeneratedQuestion[]> {
  return generateRound(theme, n, exclude, fast, visual)
}

export type AwardsPlayerData = {
  userId: number
  pseudo: string
  avatar: string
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
Si tu évoques un temps de réponse, reste cohérent avec sa valeur réelle : sous 2000ms c'est rapide/instantané (ne le décris pas comme une longue réflexion, une hésitation ou du temps perdu), au-delà de 8000ms c'est lent/hésitant. En cas de doute sur ce que dit le chiffre, ne le mentionne pas.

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
  return runClaude(buildAwardsPrompt(players)).then((out) => parseAwardsOutput(out, ids))
}
