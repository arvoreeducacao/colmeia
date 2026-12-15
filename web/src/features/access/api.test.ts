import { afterEach, describe, expect, it, vi } from 'vitest'
import { savePackage, saveSystem } from './api.js'

afterEach(() => vi.unstubAllGlobals())

function stubFetch(status = 200) {
  const fetchMock = vi.fn(async () => new Response('{}', { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('access api writes', () => {
  it('saves a system with PUT on its id', async () => {
    const fetchMock = stubFetch()
    await saveSystem({ id: 'figma', name: 'Figma', icon: 'figma-logo' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/access/systems/figma',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ name: 'Figma', icon: 'figma-logo' }) }),
    )
  })

  it('saves a package with PUT on the position and fails on an error status', async () => {
    const fetchMock = stubFetch()
    await savePackage('position-1', [{ systemId: 'google', scope: null }])
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/access/packages/position-1',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ items: [{ systemId: 'google', scope: null }] }),
      }),
    )
    stubFetch(422)
    await expect(savePackage('position-1', [])).rejects.toThrow('422')
  })
})
