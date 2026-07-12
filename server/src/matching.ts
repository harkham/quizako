const ARTICLES = /^(le|la|les|un|une|des|l|the|a|an) /

export function normalize(s: string): string {
  let t = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  t = t.replace(/[^\p{L}\p{N}\s]/gu, ' ')
  t = t.replace(/\s+/g, ' ').trim()
  t = t.replace(ARTICLES, '')
  return t
}

// Distance de Damerau-Levenshtein (variante OSA : substitution, insertion, omission,
// transposition de lettres adjacentes), avec sortie anticipée dès que `max` est dépassé
// (retourne alors max + 1).
function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const m = a.length
  const n = b.length
  if (m === 0 || n === 0) return Math.max(m, n)
  let prev2: number[] | null = null
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i]
    let rowMin = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, prev2[j - 2] + 1)
      }
      cur[j] = d
      if (d < rowMin) rowMin = d
    }
    if (rowMin > max) return max + 1
    prev2 = prev
    prev = cur
  }
  return prev[n]
}

// Niveaux de tolérance orthographique, réglables depuis le panneau d'admin.
export type Tolerance = 0 | 1 | 2 // 0 = stricte, 1 = équilibrée, 2 = large

// Fautes tolérées sur UN mot selon la longueur du mot attendu. Les seuils croissent avec la
// longueur pour que les mots courts distinctifs restent exacts (« XIV » ≠ « XVI », « Nice »
// ne devient pas une passoire).
function maxEdits(len: number, tolerance: Tolerance): number {
  if (tolerance <= 0) return 0
  if (tolerance === 1) return len >= 9 ? 2 : len >= 4 ? 1 : 0
  return len >= 12 ? 3 : len >= 8 ? 2 : len >= 3 ? 1 : 0
}

const HAS_DIGIT = /\d/

// Comparaison tolérante de deux chaînes déjà normalisées.
function fuzzyEquals(input: string, target: string, tolerance: Tolerance): boolean {
  if (input === target) return true
  if (tolerance <= 0) return false
  // Les réponses chiffrées (dates, quantités) ne tolèrent aucune faute : « 1815 » ≠ « 1915 ».
  if (HAS_DIGIT.test(input) || HAS_DIGIT.test(target)) return false
  const inWords = input.split(' ')
  const tgWords = target.split(' ')
  if (inWords.length === tgWords.length) {
    // Mot à mot, budget calé sur le mot attendu : « Louis XIV » refuse « Louis XVI » (XIV trop
    // court pour tolérer une faute) mais accepte « Louis quatorze » via les variantes accepted.
    return inWords.every((w, i) => {
      const budget = maxEdits(tgWords[i].length, tolerance)
      return editDistance(w, tgWords[i], budget) <= budget
    })
  }
  // Nombre de mots différent : seule une espace fusionnée ou parasite est pardonnée
  // (« newyork » → « new york »), jamais un mot manquant.
  return editDistance(input, target, 1) <= 1
}

export function isMatch(input: string, canonical: string, accepted: string[], tolerance: Tolerance = 0): boolean {
  const n = normalize(input)
  if (!n) return false
  return [canonical, ...accepted].some((a) => fuzzyEquals(n, normalize(a), tolerance))
}
