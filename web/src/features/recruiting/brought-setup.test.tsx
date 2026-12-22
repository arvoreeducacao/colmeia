import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { exampleBroughtSetup } from './api/example-live.js'
import { BroughtDetails, BroughtSetupButton, broughtSummary } from './brought-setup.js'

const installed = {
  at: '2026-12-22T10:00:00.000Z',
  skills: ['revisar-mudanca'],
  claudeMd: true,
  mcpServers: ['context7'],
  failed: false,
}
const client = { getBroughtSetup: vi.fn(async () => exampleBroughtSetup) }

describe('what the candidate brought', () => {
  it('sums up the setup and shows nothing when there is none', () => {
    expect(broughtSummary(installed)).toBe('1 skill, CLAUDE.md e 1 servidor MCP')
    expect(broughtSummary({ ...installed, skills: ['a', 'b'], claudeMd: false, mcpServers: [] })).toBe(
      '2 skills',
    )
    const render = (setup: typeof installed | null) =>
      renderToStaticMarkup(<BroughtSetupButton installed={setup} sessionId="s" client={client} />)
    expect(render(installed)).toContain('Trouxe 1 skill, CLAUDE.md e 1 servidor MCP')
    expect(render(null)).toBe('')
    expect(client.getBroughtSetup).not.toHaveBeenCalled()
  })

  it('tells what was left out and when the install failed', () => {
    const html = renderToStaticMarkup(
      <BroughtDetails setup={exampleBroughtSetup} installed={{ ...installed, failed: true }} />,
    )
    expect(html).toContain('Como eu gosto de ler um diff · 2 arquivos')
    expect(html).toContain('1 arquivo · não foi instalada')
    expect(html).toContain('Mostre o plano antes')
    expect(html).toContain('A instalação falhou')
    expect(html).toContain('npx -y @upstash/context7-mcp')
    expect(html).not.toContain('context7-mcp · não foi instalado')
  })
})
