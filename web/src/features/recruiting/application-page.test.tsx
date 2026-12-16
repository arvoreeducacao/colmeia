import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { Application } from './api/schemas.js'
import {
  ApplicationActions,
  ApplicationView,
  type Confirming,
  type EvidenceTab,
  evidenceTabLabel,
  evidenceTabs,
  httpsOnly,
  messageAuthor,
  type Outcome,
} from './application-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const marina = data.applications[0] as Application
const igor = data.applications[1] as Application

const render = (
  application: Application = marina,
  options: { initialEvidence?: EvidenceTab; failed?: boolean; outcome?: Outcome } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ApplicationView
        application={application}
        now={now}
        failed={options.failed}
        outcome={options.outcome}
        initialEvidence={options.initialEvidence}
        onApprove={() => {}}
        onReject={() => {}}
        onAsk={async () => {}}
      />
    </MemoryRouter>,
  )

const renderActions = (confirming: Confirming, outcome: Outcome | null = null) =>
  renderToStaticMarkup(
    <ApplicationActions
      name="Marina Duarte"
      allowed={['approve_for_offer', 'reject_with_feedback']}
      busy={false}
      confirming={confirming}
      outcome={outcome}
      onConfirming={() => {}}
      onApprove={() => {}}
      onReject={() => {}}
    />,
  )

describe('application page', () => {
  it('shows the path back to the opening and who the candidate is', () => {
    const html = render()
    expect(html).toMatch(/<a class="rc-crumb-link" href="\/openings"[^>]*>Vagas<\/a>/)
    expect(html).toMatch(
      new RegExp(`<a class="rc-crumb-link" href="/openings/${exampleIds.sdrOpening}"[^>]*>SDR Júnior</a>`),
    )
    expect(html).toContain('<span aria-current="page">Marina Duarte</span>')
    expect(html).toContain('<h1 class="e-h1">Marina Duarte</h1>')
    expect(html).toContain('SDR Júnior · SDR numa escola de idiomas, 2 anos · Niterói')
  })

  it('lists every step with its result and marks the current one', () => {
    const html = render()
    expect(html.match(/class="rc-progress-item /g)).toHaveLength(6)
    expect(html).toContain('<b>Indeed</b><small> · 2/dez</small>')
    expect(html).toContain('<b>9,1</b><small> · 14 min</small>')
    expect(html).toMatch(/class="rc-progress-item current" aria-current="step"/)
    expect(html).toContain('Conversa com líder<span class="e-visually-hidden">, etapa atual</span>')
    expect(html).toContain('Triagem<span class="e-visually-hidden">, concluída</span>')
  })

  it('offers approve and reject only when the application allows them', () => {
    expect(render()).toContain('Reprovar com devolutiva')
    expect(render()).toContain('Aprovar para proposta')
    const closed = render({ ...marina, allowedActions: [] })
    expect(closed).not.toContain('Aprovar para proposta')
    expect(closed).not.toContain('Reprovar com devolutiva')
  })

  it('asks for confirmation before approving or rejecting and then shows the outcome', () => {
    const approve = renderActions('approve')
    expect(approve).toContain('<legend class="rc-confirm-text">Aprovar Marina para a proposta?</legend>')
    expect(approve).toContain('Confirmar')
    expect(approve).toContain('Cancelar')
    expect(approve).not.toContain('Aprovar para proposta')
    expect(renderActions('reject')).toContain('Reprovar Marina e mandar a devolutiva?')
    expect(renderActions(null, 'approved')).toContain(
      '<p class="rc-outcome" role="status">Aprovação registrada.</p>',
    )
    expect(renderActions(null, 'rejected')).toContain('Reprovação registrada, com devolutiva.')
  })

  it('shows the brief for the next conversation with facts and questions', () => {
    const html = render()
    expect(html).toContain('Para a conversa de quarta com o Pedro')
    expect(html).toContain(
      '<p class="rc-brief-headline">Boa de telefone e contorna preço sem desconto. Falta ver se pergunta quem decide.</p>',
    )
    expect(html).toContain('<dt>Pede</dt><dd>R$ 2.000 + comissão no 1º mês</dd>')
    expect(html.match(/class="rc-question"/g)).toHaveLength(3)
    expect(html).toContain(
      '<span>Numa venda grande, como você descobre quem assina?</span><small>na ligação ela não perguntou</small>',
    )
    expect(html).toContain('placeholder="Peça algo sobre Marina…"')
  })

  it('says when there is no brief or evidence yet', () => {
    const html = render(igor)
    expect(html).toContain('A IA ainda não preparou o resumo para a próxima conversa.')
    expect(html).toContain('As provas aparecem aqui conforme a pessoa passa pelas etapas.')
    expect(html).toContain('placeholder="Peça algo sobre Igor…"')
    expect(html).not.toContain('e-tabs')
  })

  it('opens the calls first, with score, checks and criteria', () => {
    const html = render()
    expect(html).toContain('aria-pressed="true">Ligação</button>')
    expect(html).toContain('Diretora que pede desconto')
    expect(html).toContain('<span class="e-visually-hidden">nota </span>8,6')
    expect(html).toContain('6:40')
    expect(html).toContain(
      `href="/openings/${marina.opening.id}/applications/${marina.id}/calls/${marina.evidence.calls[0]?.id}"`,
    )
    expect(html).toContain('aria-label="Ouvir e ler as ligações: Diretora que pede desconto"')
    expect(html).toContain('>Ouvir e ler as ligações</a>')
    expect(html).toContain('<span class="e-visually-hidden">faltou: </span>Não perguntou quem decide')
    expect(html).toContain('<span class="e-visually-hidden">fez: </span>Marcou o próximo passo')
    expect(html).toContain('<dt>Foi direto ao ponto</dt><dd class="e-num">9</dd>')
  })

  it('links a recording only when it is served over https', () => {
    const withRecording = (url: string): Application => ({
      ...marina,
      evidence: {
        ...marina.evidence,
        calls: marina.evidence.calls.map((call) => ({ ...call, recordingUrl: url })),
      },
    })
    expect(render(withRecording('https://files.example.com/call.mp3'))).toContain(
      'href="https://files.example.com/call.mp3" target="_blank" rel="noreferrer" aria-label="Ouvir a gravação: Diretora que pede desconto"',
    )
    expect(render(withRecording('http://files.example.com/call.mp3'))).not.toContain('href="http://')
    expect(httpsOnly('javascript:alert(1)')).toBeNull()
    expect(httpsOnly('not a url')).toBeNull()
    expect(httpsOnly(null)).toBeNull()
  })

  it('shows the AI test with the final answer and the conversation with the AI', () => {
    const html = render(marina, { initialEvidence: 'assessment' })
    expect(html).toContain('aria-pressed="true">Prova de IA</button>')
    expect(html).toContain('Mensagem para escola que sumiu')
    expect(html).toContain('Resposta final')
    expect(html).toContain('Oi, Sônia! Sei que o orçamento de 2027 ainda está fechando.')
    expect(html.match(/class="rc-bubble ours"/g)).toHaveLength(2)
  })

  it('shows the conversation with who wrote each message and when', () => {
    const html = render(marina, { initialEvidence: 'messages' })
    expect(html).toContain('aria-pressed="true">WhatsApp</button>')
    expect(html).toContain('IA, por Joana · <time')
    expect(html).toContain('Marina · <time')
    expect(html).toContain('>50 min</time>')
    expect(html).toContain('Funciona sim, aí fecha a conta.')
  })

  it('shows the group session outcome and notes', () => {
    const html = render(marina, { initialEvidence: 'group' })
    expect(html).toContain('Joana aprovou')
    expect(html).toContain('Puxou a conversa do grupo sem atropelar.')
  })

  it('tells the person when an action fails', () => {
    expect(render(marina, { failed: true })).toContain('role="alert">Não deu certo. Tente de novo.</p>')
  })
})

describe('evidence tabs', () => {
  it('lists only the evidence there is, in stage order', () => {
    expect(evidenceTabs(marina.evidence)).toEqual(['calls', 'assessment', 'messages', 'group'])
    expect(evidenceTabs(igor.evidence)).toEqual([])
    expect(evidenceTabs({ ...igor.evidence, messages: marina.evidence.messages })).toEqual(['messages'])
  })

  it('names the conversation after its channel', () => {
    expect(evidenceTabLabel('messages', marina.evidence)).toBe('WhatsApp')
    const mixed = {
      ...marina.evidence,
      messages: [
        ...marina.evidence.messages,
        {
          ...(marina.evidence.messages[0] as Application['evidence']['messages'][number]),
          id: '00000000-0000-4000-8000-000000000799',
          channel: 'email' as const,
        },
      ],
    }
    expect(evidenceTabLabel('messages', mixed)).toBe('Mensagens')
    expect(evidenceTabLabel('group', marina.evidence)).toBe('Dinâmica')
  })

  it('names who wrote each message', () => {
    const [first, second] = marina.evidence.messages as [
      Application['evidence']['messages'][number],
      Application['evidence']['messages'][number],
    ]
    expect(messageAuthor(first, 'Marina Duarte')).toBe('IA, por Joana')
    expect(messageAuthor(second, 'Marina Duarte')).toBe('Marina')
    expect(messageAuthor({ ...first, onBehalfOf: null }, 'Marina Duarte')).toBe('IA')
    expect(messageAuthor({ ...first, from: 'person', onBehalfOf: null }, 'Marina Duarte')).toBe('Gente')
  })
})
