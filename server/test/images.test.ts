import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { resolveWikimediaImage } from '../src/images.js'

const summary = (body: unknown, ok = true) =>
  ({ ok, json: async () => body }) as unknown as Response

beforeEach(() => {
  vi.restoreAllMocks()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('resolveWikimediaImage', () => {
  it('retourne la source de la vignette FR', async () => {
    const fetchMock = vi.fn(async () =>
      summary({ thumbnail: { source: 'https://upload.wikimedia.org/thumb/tour_eiffel.jpg' } })
    )
    vi.stubGlobal('fetch', fetchMock)
    const url = await resolveWikimediaImage('Tour Eiffel')
    expect(url).toBe('https://upload.wikimedia.org/thumb/tour_eiffel.jpg')
    expect(fetchMock.mock.calls[0][0]).toContain('fr.wikipedia.org')
    expect(fetchMock.mock.calls[0][0]).toContain('Tour%20Eiffel')
  })

  it('bascule sur en.wikipedia si FR échoue (404)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(summary({}, false))
      .mockResolvedValueOnce(summary({ thumbnail: { source: 'https://upload.wikimedia.org/en.jpg' } }))
    vi.stubGlobal('fetch', fetchMock)
    const url = await resolveWikimediaImage('Some Title')
    expect(url).toBe('https://upload.wikimedia.org/en.jpg')
    expect(fetchMock.mock.calls[1][0]).toContain('en.wikipedia.org')
  })

  it('retourne null si aucune vignette (thumbnail absent) sur FR et EN', async () => {
    const fetchMock = vi.fn(async () => summary({ title: 'Sans image' }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await resolveWikimediaImage('Für Elise')).toBeNull()
  })

  it('retourne null et n’explose pas si fetch rejette', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network') }))
    expect(await resolveWikimediaImage('X')).toBeNull()
  })

  it('rejette une source dont l’hôte n’est pas upload.wikimedia.org', async () => {
    const fetchMock = vi.fn(async () => summary({ thumbnail: { source: 'https://evil.example/x.jpg' } }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await resolveWikimediaImage('Hôte suspect')).toBeNull()
  })

  it('met en cache : deux appels identiques = un seul fetch', async () => {
    const fetchMock = vi.fn(async () =>
      summary({ thumbnail: { source: 'https://upload.wikimedia.org/cache.jpg' } })
    )
    vi.stubGlobal('fetch', fetchMock)
    await resolveWikimediaImage('Cache Me')
    await resolveWikimediaImage('Cache Me')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
