export function computePoints(responseMs: number, totalMs: number): number {
  const remaining = Math.max(0, totalMs - responseMs)
  return 500 + Math.round((500 * remaining) / totalMs)
}
