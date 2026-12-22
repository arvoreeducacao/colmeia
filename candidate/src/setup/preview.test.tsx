import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { CandidateSetup } from '../api.js'
import { setLocale } from '../i18n.js'
import { installPlan, SetupPreview } from './preview.js'

const setup: CandidateSetup = {
  skills: [
    {
      name: 'planning',
      description: null,
      files: [
        { path: 'SKILL.md', size: 85 },
        { path: 'scripts/run.sh', size: 8 },
      ],
    },
  ],
  claudeMd: 'Olá',
  mcpServers: [
    { name: 'docs', kind: 'npx', detail: 'npx -y docs-mcp' },
    { name: 'notes', kind: 'http', detail: 'mcp.example.com' },
  ],
  bring: { skills: true, claudeMd: true, mcpServers: true },
  remoteMcp: true,
  locked: false,
}

describe('what will be installed', () => {
  afterEach(() => setLocale('pt'))

  it('lists each file with its place and size, and each server', () => {
    const plan = installPlan(setup)
    expect(plan.files).toEqual([
      { path: '~/.claude/skills/planning/SKILL.md', size: 85 },
      { path: '~/.claude/skills/planning/scripts/run.sh', size: 8 },
      { path: '~/.claude/CLAUDE.md', size: 4 },
    ])
    expect(plan.servers.map((server) => server.name)).toEqual(['docs', 'notes'])
    expect(plan.bytes).toBe(97)
  })

  it('leaves out what the team turned off and what will not be installed', () => {
    const plan = installPlan({
      ...setup,
      bring: { skills: false, claudeMd: false, mcpServers: true },
      remoteMcp: false,
    })
    expect(plan.files).toEqual([])
    expect(plan.servers.map((server) => server.name)).toEqual(['docs'])
  })

  it('shows the total against the limit, in the language of the person', () => {
    expect(renderToStaticMarkup(<SetupPreview setup={setup} />)).toContain('3 de 50')
    setLocale('en')
    expect(renderToStaticMarkup(<SetupPreview setup={setup} />)).toContain('3 of 50')
  })

  it('says that nothing was added yet', () => {
    const html = renderToStaticMarkup(
      <SetupPreview setup={{ ...setup, skills: [], claudeMd: null, mcpServers: [] }} />,
    )
    expect(html).toContain('Nada ainda')
    expect(html).not.toContain('playwright')
  })
})
