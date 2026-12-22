import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { StepView } from '../admission/api.js'
import { leaveTalkOut, saveTalk, type TalkPage } from './api.js'
import { exitStepRoute } from './exit-journey.js'
import { ExitTalkView, readersText, talkDraftOf, talkProblems, talkSummary } from './talk-page.js'

const leaver = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e61'
const helena = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e62'
const bruna = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e63'

const pageOf = (patch: Partial<TalkPage> = {}): TalkPage => ({
  person: { id: leaver, name: 'Lucas Andrade' },
  today: '2027-01-21',
  voluntary: true,
  canRecord: true,
  canLeaveOut: true,
  leadersRead: [],
  planned: { date: '2027-01-20', heldBy: bruna },
  hosts: [
    { id: helena, name: 'Helena Prado' },
    { id: bruna, name: 'Bruna Lopes' },
  ],
  reasons: ['Outra proposta', 'Mudança de cidade'],
  asked: { reason: 'Outra proposta', comment: 'Recebi um convite.' },
  talk: null,
  ...patch,
})

const recorded: NonNullable<TalkPage['talk']> = {
  happenedOn: '2027-01-20',
  heldBy: { id: bruna, name: 'Bruna Lopes' },
  recordedAt: '2027-01-21T15:00:00Z',
  recordedByName: 'Helena Prado',
  reason: 'Mudança de cidade',
  notes: 'Vai morar perto da família.',
}

const render = (page: TalkPage, initialEditing = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ExitTalkView
        requestId="r1"
        page={page}
        viewerId={helena}
        initialEditing={initialEditing}
        save={async () => undefined}
        leaveOut={async () => undefined}
      />
    </MemoryRouter>,
  )

describe('the first draft of the record', () => {
  it('starts from the planned day, the planned host and the reason of the ask', () => {
    expect(talkDraftOf(pageOf(), helena)).toEqual({
      happenedOn: '2027-01-20',
      heldBy: bruna,
      reason: 'Outra proposta',
      notes: '',
    })
  })

  it('falls back to today and to the viewer', () => {
    const page = pageOf({ planned: { date: '2027-01-25', heldBy: leaver }, asked: null })
    expect(talkDraftOf(page, helena)).toMatchObject({
      happenedOn: '2027-01-21',
      heldBy: helena,
      reason: null,
    })
    expect(talkDraftOf(pageOf({ planned: null }), leaver)).toMatchObject({ heldBy: null })
  })

  it('keeps what was recorded', () => {
    expect(talkDraftOf(pageOf({ talk: recorded }), helena)).toEqual({
      happenedOn: '2027-01-20',
      heldBy: bruna,
      reason: 'Mudança de cidade',
      notes: 'Vai morar perto da família.',
    })
  })

  it('asks for every field', () => {
    expect(
      Object.keys(talkProblems({ happenedOn: null, heldBy: null, reason: null, notes: '  ' })).sort(),
    ).toEqual(['happenedOn', 'heldBy', 'notes', 'reason'])
    expect(talkProblems(talkDraftOf(pageOf({ talk: recorded }), helena))).toEqual({})
  })
})

describe('the page of the talk', () => {
  it('opens the form with what the person wrote in the ask', () => {
    const html = render(pageOf())
    expect(html).toContain('O que Lucas contou')
    expect(html).toContain('Salvar o registro')
    expect(html).toContain('Não houve conversa')
    expect(html).toContain('Recebi um convite.')
    expect(html).toContain('A liderança vê só que a conversa aconteceu.')
  })

  it('shows the record and lets the people team change it', () => {
    const html = render(pageOf({ talk: recorded, canLeaveOut: false }))
    expect(html).toContain('Vai morar perto da família.')
    expect(html).toContain('Mudar')
    expect(html).not.toContain('Salvar o registro')
    const editing = render(pageOf({ talk: recorded, canLeaveOut: false }), true)
    expect(editing).toContain('Salvar o registro')
    expect(editing).toContain('Cancelar')
    expect(editing).not.toContain('Não houve conversa')
  })

  it('only reads for whoever does not record', () => {
    const html = render(pageOf({ talk: recorded, canRecord: false, canLeaveOut: false }))
    expect(html).toContain('Bruna Lopes')
    expect(html).not.toContain('Mudar</')
    expect(render(pageOf({ canRecord: false, canLeaveOut: false }))).not.toContain('Salvar o registro')
  })

  it('has no record when the company decided', () => {
    const html = render(pageOf({ voluntary: false, canRecord: false, canLeaveOut: false }))
    expect(html).toContain('O registro é só para quem pediu para sair.')
    expect(html).toContain('/offboardings/r1')
    expect(html).not.toContain('Quem lê')
  })

  it('says where the talk stands', () => {
    expect(talkSummary(pageOf({ talk: recorded }))).toContain('Registrada por Helena Prado')
    expect(talkSummary(pageOf({ talk: { ...recorded, recordedByName: null } }))).toContain('Registrada em')
    expect(talkSummary(pageOf({ planned: { date: '2027-01-22', heldBy: bruna } }))).toContain('Marcada para')
    expect(talkSummary(pageOf())).toBe('Ainda sem registro.')
    expect(talkSummary(pageOf({ planned: null, canRecord: false }))).toContain('último dia for aprovado')
  })

  it('tells what leaders read from the setting', () => {
    expect(readersText([])).toContain('só que a conversa aconteceu')
    expect(readersText(['reason'])).toContain('o motivo')
    expect(readersText(['reason', 'notes'])).toContain('o que foi dito')
  })
})

describe('where a waiting step opens', () => {
  const step = (action: string) => ({ key: 'exit_talk', definition: { action } }) as unknown as StepView

  it('sends the record to the page of the talk', () => {
    expect(exitStepRoute('r1', step('record_exit_talk'))).toBe('/offboardings/r1/talk')
    expect(exitStepRoute('r1', step('return_equipment'))).toBe('/offboardings/r1')
    expect(exitStepRoute('r1', null)).toBe('/offboardings/r1')
  })
})

describe('saving the record', () => {
  const input = {
    happenedOn: '2027-01-20',
    heldBy: bruna,
    reason: 'Outra proposta',
    notes: 'Contou o motivo.',
  }

  it('puts the record and leaves the step out by the flow', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch
    await saveTalk('r1', input, fetcher)
    await leaveTalkOut('r1', 'exit_talk', 'A conversa de saída não aconteceu.', fetcher)
    const calls = vi.mocked(fetcher).mock.calls.map(([url, init]) => [url, init?.method, init?.body])
    expect(calls).toEqual([
      ['/api/offboarding/r1/talk', 'PUT', JSON.stringify(input)],
      [
        '/api/flows/requests/r1/steps/exit_talk/skip',
        'POST',
        JSON.stringify({ reason: 'A conversa de saída não aconteceu.' }),
      ],
    ])
  })

  it('fails when the server refuses', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 422 })) as unknown as typeof fetch
    await expect(saveTalk('r1', input, fetcher)).rejects.toThrow()
  })
})
