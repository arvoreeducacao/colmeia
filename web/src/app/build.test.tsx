import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { NewVersionBar } from '../shell/shell.js'
import { buildOf, isStale, noteServerBuild } from './build.js'

describe('new version of the app', () => {
  it('reads the build from the script that loaded the app', () => {
    expect(buildOf('https://colmeia.example/assets/index-DNGQk5MA.js')).toBe('DNGQk5MA')
    expect(buildOf('/src/main.tsx')).toBe(null)
  })

  it('only calls the tab stale when the server runs another build', () => {
    noteServerBuild(null, 'aaa')
    noteServerBuild('aaa', 'aaa')
    noteServerBuild('bbb', null)
    expect(isStale()).toBe(false)
    noteServerBuild('bbb', 'aaa')
    expect(isStale()).toBe(true)
  })

  it('calls the tab stale when a file loaded on demand is gone', async () => {
    vi.resetModules()
    const fresh = await import('./build.js')
    const page = new EventTarget()
    fresh.watchAssetFailures(page as unknown as Window)
    expect(fresh.isStale()).toBe(false)
    page.dispatchEvent(new Event('vite:preloadError'))
    expect(fresh.isStale()).toBe(true)
  })

  it('asks the person to reload instead of leaving the page blank', () => {
    const html = renderToStaticMarkup(<NewVersionBar />)
    expect(html).toContain('Saiu uma versão nova da Colmeia')
    expect(html).toContain('Recarregar')
    expect(html).toContain('role="status"')
  })
})
