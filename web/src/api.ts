export async function api<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...(opts.body != null && { headers: { 'Content-Type': 'application/json' } }),
    credentials: 'same-origin',
    ...opts,
  })
  if (res.status === 204) return undefined as T
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Erreur ${res.status}`)
  return body as T
}
