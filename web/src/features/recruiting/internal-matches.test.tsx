import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleInternalMatches, exampleTalentPool } from './api/example-internal.js'
import { createMockRecruitingClient } from './api/mock.js'
import { internalMatchesSchema, talentPoolSchema } from './api/schemas.js'
import { doneLine, InternalMatchesView, personLine, shownEvidence } from './internal-matches.js'
import { filterPool, keptLine, TalentPoolView } from './talent-pool-page.js'

const now = new Date(2026, 11, 16, 15, 0)
const data = exampleInternalMatches(now)
const noop = () => {}

const renderMatches = (props: Partial<Parameters<typeof InternalMatchesView>[0]> = {}) =>
  renderToStaticMarkup(
    <InternalMatchesView
      data={data}
      checking={false}
      failed={false}
      held={null}
      onInvite={noop}
      onSkip={noop}
      onUndo={noop}
      onSave={noop}
      onCheck={noop}
      {...props}
    />,
  )

describe('internal matches', () => {
  it('shows only review and plan evidence, without the label repeated or wrapping quotes', () => {
    const match = exampleInternalMatches(new Date()).matches[0]
    if (!match) throw new Error('missing example')
    const shown = shownEvidence({
      ...match,
      evidence: [
        { kind: 'team', text: 'Time "Vendas"' },
        { kind: 'position', text: '"Analista"' },
        { kind: 'review', text: 'Avaliação "acima do esperado"' },
        { kind: 'development', text: '"Conduzir conversas"' },
      ],
    })
    expect(shown.map((item) => item.text)).toEqual(['acima do esperado', 'Conduzir conversas'])
  })

  it('lists the people as full-width rows on hairlines, not cards', () => {
    const css = readFileSync(new URL('./recruiting.css', import.meta.url), 'utf8')
    const section = css.slice(css.indexOf('.rc-internal {'), css.indexOf('.rc-int-lead {'))
    expect(section).not.toContain('max-width')
    const list = css.slice(css.indexOf('.rc-int-list {'), css.indexOf('.rc-int-item {'))
    expect(list).toContain('flex-direction: column')
    const item = css.slice(css.indexOf('.rc-int-item {'), css.indexOf('.rc-int-head {'))
    expect(item).toContain('border-top: 1px solid var(--line)')
    expect(item).not.toContain('border-radius')
  })

  it('writes the AI drafts on the card background, with the AI only in the small label', () => {
    const html = renderMatches()
    expect(html).not.toContain('rc-int-text e-ai-wash')
    const css = readFileSync(new URL('./recruiting.css', import.meta.url), 'utf8')
    const field = css.slice(
      css.indexOf('.rc-int-text {'),
      css.indexOf('.rc-int-draft.is-owned .rc-int-text {'),
    )
    expect(field).toContain('background: var(--card)')
    const note = css.slice(css.indexOf('.rc-req-ai {'))
    expect(note.slice(0, note.indexOf('}'))).not.toMatch(/ai-wash|var\(--ai\)/)
  })

  it('keeps the example data inside the contract', () => {
    expect(internalMatchesSchema.parse(data).matches).toHaveLength(2)
    expect(talentPoolSchema.shape.entries.parse(exampleTalentPool(now))).toHaveLength(4)
  })

  it('shows each name with the reasons and the evidence, and leaves the primary action to the decision', () => {
    const html = renderMatches()
    expect(html).toContain('Gente da casa')
    expect(html).toContain('Marina Teles')
    expect(html).toContain('Analista de Atendimento · Sucesso do Cliente · 26 meses de casa')
    expect(html).toContain('Meta do PDI: conduzir a primeira conversa com escolas novas')
    expect(html).not.toContain('e-btn-primary')
    expect(html.match(/Aprovar e mandar/g)).toHaveLength(2)
    expect(html).toContain('Mensagem para Marina')
    expect(html).not.toContain('Mensagem para Rafael')
    expect(html).toContain('Ver mensagem')
    expect(html).not.toContain('Tempo de casa')
    expect(html).toContain('menos de 12 meses de casa')
  })

  it('hides a name while its invitation waits for the undo window', () => {
    const match = data.matches[0]
    if (!match) throw new Error('no match')
    const html = renderMatches({ held: { kind: 'invite', match, timer: null } })
    expect(html).toContain('Mandando o convite para Marina')
    expect(html).toContain('Desfazer')
    expect(html).not.toContain('Analista de Atendimento')
  })

  it('says how the invitation went', () => {
    const match = data.matches[0]
    if (!match?.person) throw new Error('no match')
    expect(personLine({ ...match.person, tenureMonths: 1 })).toContain('1 mês de casa')
    expect(doneLine({ ...match, status: 'invited', sentVia: 'slack', leaderTold: true })).toBe(
      'Recado para Renato e convite para Marina mandados no Slack',
    )
    expect(doneLine({ ...match, status: 'invited', sentVia: 'by_hand' })).toContain('Mande você a mensagem')
  })

  it('says when the agent found nobody', () => {
    expect(renderMatches({ data: { ...data, matches: [] } })).toContain('não achou ninguém')
  })

  it('records the people team decision in the example client', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const openingId = (await client.listOpenings('open')).openings[0]?.id as string
    const loaded = await client.listInternalMatches(openingId)
    const first = loaded.matches[0]
    if (!first) throw new Error('no match')
    const edited = await client.editInternalMatch(first.id, { message: 'Outro texto' })
    expect(edited.matches[0]?.aiWritten.message).toBe(false)
    const invited = await client.inviteInternalMatch(first.id, { message: 'Outro texto', leaderNote: null })
    expect(invited.matches[0]).toMatchObject({ status: 'invited', leaderTold: false, sentVia: 'slack' })
    const second = invited.matches[1]
    if (!second) throw new Error('no second match')
    expect((await client.dismissInternalMatch(second.id)).matches).toHaveLength(1)
    expect((await client.restoreInternalMatch(second.id)).matches).toHaveLength(2)
  })
})

describe('talent pool', () => {
  const entries = exampleTalentPool(now)
  const pool = {
    windowMonths: 24,
    minScore: 7,
    canPropose: true,
    openings: [{ id: 'b5000000-0000-4000-8000-000000000001', title: 'SDR Pleno' }],
    entries,
    total: entries.length,
  }

  it('searches without accents and explains why each person is kept', () => {
    expect(filterPool(entries, 'livia').map((entry) => entry.name)).toEqual(['Lívia Campos'])
    expect(filterPool(entries, 'implantação').map((entry) => entry.name)).toEqual(['Tomás Ribeiro'])
    expect(keptLine(entries[0] as never)).toBe('Foi até a etapa Entrevista com a liderança')
    expect(keptLine(entries[2] as never)).toBe('Nota 8,0 na triagem')
  })

  it('lists the pool with the rule and a way to propose each person', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TalentPoolView pool={pool} now={now} onPropose={async () => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Ninguém recebe mensagem sem o seu ok.')
    expect(html).toContain('Gustavo Amaral')
    expect(html.match(/Propor para…/g)).toHaveLength(4)
    expect(html).not.toContain('<select')
  })

  it('keeps the page open and offers to clear a search that finds nobody', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TalentPoolView pool={pool} now={now} initialQuery="zzzz" onPropose={async () => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Ninguém com essa busca.')
    expect(html).toContain('Limpar busca')
  })

  it('says nobody agreed yet when the pool is empty', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TalentPoolView pool={{ ...pool, entries: [], total: 0 }} now={now} onPropose={async () => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Ninguém aceitou ainda ser chamado para outras vagas.')
  })

  it('turns a proposal into a prospect that waits for approval', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const openingId = (await client.listOpenings('open')).openings[0]?.id as string
    const loaded = await client.getTalentPool('lívia')
    const entry = loaded.entries[0]
    if (!entry) throw new Error('no entry')
    await client.proposeFromPool(entry.applicationId, openingId)
    const prospect = (await client.listProspects(openingId)).find((item) => item.name === 'Lívia Campos')
    expect(prospect).toMatchObject({ foundVia: 'past_candidate', status: 'found' })
    await expect(client.proposeFromPool(entry.applicationId, openingId)).rejects.toThrow()
  })
})
