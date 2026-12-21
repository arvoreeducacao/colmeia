import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ExecutorStatus } from './api.js'
import { executorExample } from './example-data.js'
import { abilityOf, ExecutorPanel, readAtLabel, resultLabel } from './executor-panel.js'

const render = (status: ExecutorStatus) => renderToStaticMarkup(<ExecutorPanel status={status} />)

describe('executor panel', () => {
  it('lists what the service says about each system and says nothing is ordered yet', () => {
    const html = render(executorExample)
    expect(html).toContain('Só leitura')
    expect(html).toContain('Metabase')
    expect(html).toContain('libera e remove')
    expect(html).toContain('só remove')
    expect(html).toContain('desligado no serviço')
  })

  it('offers the test form only to whom the server lets check', () => {
    expect(render(executorExample)).toContain('Testar com uma conta descartável')
    expect(render({ ...executorExample, canCheck: false })).not.toContain('Testar com uma conta descartável')
  })

  it('shows the last failure of the read instead of the time', () => {
    const html = render({
      ...executorExample,
      error: 'O serviço de acessos recusou a identidade da Colmeia.',
    })
    expect(html).toContain('role="alert"')
    expect(html).toContain('recusou a identidade')
  })

  it('says when there is nothing listed yet', () => {
    expect(render({ ...executorExample, systems: [], readAt: null })).toContain('Ainda não lido.')
  })
})

describe('executor labels', () => {
  it('names each ability', () => {
    expect(abilityOf({ id: 'a', name: 'A', grant: true, revoke: false })).toBe('só libera')
  })

  it('reads the time of today and the date of another day', () => {
    const now = new Date('2026-12-15T18:00:00.000Z')
    expect(readAtLabel('2026-12-15T14:00:00.000Z', now)).toMatch(/^Lido às \d{2}:\d{2}\.$/)
    expect(readAtLabel('2026-12-10T14:00:00.000Z', now)).toMatch(/^Lido em \d{2}\/\d{2}\.$/)
  })

  it('turns each answer into a sentence', () => {
    expect(resultLabel({ ok: true, outcome: 'done', detail: null })).toBe('Feito.')
    expect(resultLabel({ ok: true, outcome: 'needs_person', detail: 'Falta o time.' })).toBe(
      'O serviço precisa de uma pessoa para terminar. Falta o time.',
    )
    expect(resultLabel({ ok: false, error: 'belongs_to_a_person', detail: null })).toContain(
      'pessoa cadastrada',
    )
    expect(resultLabel({ ok: false, error: 'not_enabled', detail: 'O Metabase está desligado.' })).toBe(
      'O Metabase está desligado.',
    )
    expect(resultLabel({ ok: false, error: 'weird', detail: null })).toBe('Não deu certo. Tente de novo.')
  })
})
