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

export function isMatch(input: string, canonical: string, accepted: string[]): boolean {
  const n = normalize(input)
  if (!n) return false
  return [canonical, ...accepted].some((a) => normalize(a) === n)
}
