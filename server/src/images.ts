import { IMAGE_THUMB_SIZE, IMAGE_RESOLVE_TIMEOUT_MS } from './config.js'

type Summary = { thumbnail?: { source?: string }; originalimage?: { source?: string } }

// Cache mémoire par requête : une même entité peut apparaître dans plusieurs lots.
// On mémorise aussi les null (entité sans image) pour ne pas refetcher inutilement.
const cache = new Map<string, string | null>()

async function fetchSummary(lang: string, title: string): Promise<string | null> {
  const url =
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/` +
    encodeURIComponent(title) +
    `?thumbnailSize=${IMAGE_THUMB_SIZE}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), IMAGE_RESOLVE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } })
    if (!res.ok) return null
    const data = (await res.json()) as Summary
    const source = data.thumbnail?.source ?? data.originalimage?.source ?? null
    // Défense en profondeur : on ne rend que des URLs hébergées par Wikimedia (l'URL est
    // rendue telle quelle en <img src> côté client), tout autre hôte est traité comme absent.
    return source && source.startsWith('https://upload.wikimedia.org/') ? source : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Résout l'URL d'une vignette Wikimedia pour l'entité `query` (titre d'article Wikipédia),
// FR d'abord puis EN en secours. Retourne null si aucune image exploitable — l'appelant écarte
// alors la question.
export async function resolveWikimediaImage(query: string): Promise<string | null> {
  const key = query.trim()
  if (!key) return null
  if (cache.has(key)) return cache.get(key)!
  const url = (await fetchSummary('fr', key)) ?? (await fetchSummary('en', key))
  cache.set(key, url)
  return url
}
