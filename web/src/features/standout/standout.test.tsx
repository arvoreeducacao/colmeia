import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../../../../src/standout/model.js'
import { type Standout, standoutSchema } from './api.js'
import { exampleSettings, exampleStandout } from './example.js'
import { StandoutCard, unnoticedFacts } from './section.js'
import { StandoutSettingsForm, sameDraft, withCriteria } from './settings-page.js'

const card = (standout: Standout) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <StandoutCard standout={standoutSchema.parse(standout)} today="2026-12-22" onAnswer={() => undefined} />
    </MemoryRouter>,
  )

describe('the standout signal on the person page', () => {
  it('gives each reason with a link to its evidence and asks for an answer', () => {
    const html = card(exampleStandout)
    expect(html).toContain('Entrega acima do cargo e ensina quem chega.')
    expect(html).toContain('href="/reviews/cycles/cycle-example"')
    expect(html).toContain('Experiência, 90 dias')
    expect(html).toContain('href="https://git.example.com/reports/pull/12"')
    expect(html).toContain('41 dias sem conversa com a liderança')
    expect(html).toContain('no mesmo cargo')
    expect(html).toContain('Faz sentido')
    expect(html).toContain('href="/settings/standout"')
  })

  it('shows nothing without a signal and only one line once refused', () => {
    const none = { enabled: true, tooFewRecords: false, signal: null, answer: null }
    expect(card(none)).toBe('')
    expect(card({ ...none, tooFewRecords: true })).toContain('Ainda não há registros suficientes')
    const html = card({
      ...exampleStandout,
      answer: { value: 'does_not_hold', by: 'Marta', at: '2026-12-22T12:00:00.000Z' },
    })
    expect(html).toContain('não procede, segundo Marta')
    expect(html).toContain('Desfazer')
    expect(html).not.toContain('Entrega acima')
  })

  it('counts the criteria when the summary was dropped', () => {
    const { signal } = exampleStandout
    if (!signal) throw new Error('the example has a signal')
    expect(card({ ...exampleStandout, signal: { ...signal, summary: null } })).toContain(
      'Mostra 3 dos 4 critérios de destaque',
    )
  })

  it('says only what is worth a look', () => {
    const none = { samePositionSince: null, leaderSince: null, daysWithoutConversation: null }
    expect(unnoticedFacts(none, '2026-12-22')).toEqual([])
    expect(unnoticedFacts({ ...none, samePositionSince: '2026-05-01' }, '2026-12-22')).toEqual([])
    expect(unnoticedFacts({ ...none, leaderSince: '2026-10-01' }, '2026-12-22')).toHaveLength(1)
    expect(unnoticedFacts({ ...none, leaderSince: '2026-01-01' }, '2026-12-22')).toEqual([])
  })
})

describe('the standout criteria', () => {
  const render = (enabled: boolean) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <StandoutSettingsForm settings={{ ...exampleSettings, enabled }} save={async () => exampleSettings} />
      </MemoryRouter>,
    )

  it('starts off, with the suggested criteria ready to edit', () => {
    const html = render(false)
    expect(html).toContain('Entrega acima do combinado')
    expect(html).toContain('Começar a usar')
    expect(html).toContain('Desligado. A IA ainda não lê ninguém.')
    expect(render(true)).toContain('Parar de usar')
  })

  it('keeps the minimum inside the number of criteria', () => {
    const less = withCriteria(defaultSettings, defaultSettings.criteria.slice(0, 2))
    expect(less.minimum).toBe(2)
    expect(sameDraft(defaultSettings, less)).toBe(false)
    expect(sameDraft(defaultSettings, { ...defaultSettings })).toBe(true)
  })
})
