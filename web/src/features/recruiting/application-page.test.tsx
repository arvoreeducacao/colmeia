import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { Application } from './api/schemas.js'
import {
  ApplicationActions,
  ApplicationLoading,
  ApplicationView,
  type Confirming,
  type ConversationControls,
  closureFeedback,
  closureTitle,
  type EvidenceTab,
  evidenceTabs,
  flushOnLeave,
  httpsOnly,
  interviewStatus,
  lineAt,
  type Outcome,
  Reopened,
  TeamQuestions,
  writeFailure,
} from './application-page.js'
import { isAtEnd, messageAuthor, nextUnseen, type Talk, whoTalks } from './conversation-panel.js'
import { messages } from './messages.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const marina = data.applications[0] as Application
const igor = data.applications[1] as Application

const agentTalks: ConversationControls = {
  talk: { by: 'agent' },
  canHold: true,
  onTakeOver: () => {},
  onHandBack: () => {},
  onWrite: async () => null,
}

const render = (
  application: Application = marina,
  options: {
    initialEvidence?: EvidenceTab
    failed?: boolean
    outcome?: Outcome
    conversation?: Partial<ConversationControls>
  } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ApplicationView
        application={application}
        now={now}
        failed={options.failed}
        outcome={options.outcome}
        initialEvidence={options.initialEvidence}
        conversation={{ ...agentTalks, ...options.conversation }}
        onApprove={() => {}}
        onReject={() => {}}
        onAsk={async () => {}}
        onBringBack={async () => {}}
        onAnswerTeamQuestion={async () => {}}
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

  it('shows the resume PDF, LinkedIn and the answers to the questions of the opening', () => {
    const html = render()
    expect(html).toContain('Na candidatura')
    expect(html).toContain('href="/api/recruiting/applications/example/resume"')
    expect(html).toContain('Abrir currículo (PDF)')
    expect(html).toContain('href="https://www.linkedin.com/in/marina-duarte-exemplo"')
    expect(html).toContain('<dt>Você já vendeu para escolas?</dt><dd>Sim</dd>')
    expect(html).toContain('<dt>Como soube da vaga</dt><dd>Indicação de alguém</dd>')
    expect(html).toContain('<dt>Quem indicou</dt><dd>Joana Ribeiro</dd>')
    expect(render(igor)).not.toContain('Na candidatura')
    const unsafe = render({
      ...marina,
      form: {
        linkedinUrl: 'javascript:alert(1)',
        resumeUrl: '//evil.example/x',
        heardFrom: null,
        referredBy: null,
        answers: [],
      },
    })
    expect(unsafe).not.toContain('Na candidatura')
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
    expect(html).toMatch(/aria-checked="true"[^>]*>Ligação<\/button>/)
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
    expect(html).toMatch(/aria-checked="true"[^>]*>Prova de IA<\/button>/)
    expect(html).toContain('Mensagem para escola que sumiu')
    expect(html).toContain('Resposta final')
    expect(html).toContain('Oi, Sônia! Sei que o orçamento de 2027 ainda está fechando.')
    const evidence = html.slice(html.indexOf('class="rc-evidence'))
    expect(evidence.match(/class="rc-bubble ours"/g)).toHaveLength(2)
  })

  it('shows the conversation beside the composer, before the evidence, with who wrote each message and when', () => {
    const html = render(marina)
    expect(html).not.toMatch(/>WhatsApp<\/button>/)
    expect(html).toContain('aria-label="Conversa com Marina"')
    expect(html.indexOf('rc-talk-thread')).toBeGreaterThan(html.indexOf('rc-talk-head'))
    expect(html.indexOf('rc-talk-thread')).toBeLessThan(html.indexOf('rc-evidence'))
    expect(html).toContain('<span class="rc-group-author">IA, em nome de Joana</span><time')
    expect(html).toContain('<span class="rc-group-author">Marina</span><time')
    expect(html).toContain('>50 min</time>')
    expect(html).toContain('Funciona sim, aí fecha a conta.')
  })

  it('lets the conversation scroll from the keyboard and read new messages aloud', () => {
    const html = render(marina)
    expect(html).toMatch(/<ol class="rc-talk-thread" role="log" aria-live="polite"[^>]*tabindex="0"/)
    expect(html).not.toContain('rc-talk-new')
  })

  it('shows a message someone wrote after taking over with their name only and no AI wash', () => {
    const written = {
      ...marina,
      evidence: {
        ...marina.evidence,
        messages: [
          ...marina.evidence.messages,
          {
            id: '00000000-0000-4000-8000-0000000000ff',
            channel: 'whatsapp' as const,
            from: 'person' as const,
            onBehalfOf: 'Joana Ribeiro',
            text: 'Aqui é a Joana, do time de Gente.',
            at: new Date().toISOString(),
          },
        ],
      },
    }
    const thread = render(written).split('rc-talk-thread')[1] ?? ''
    expect(thread).toMatch(
      /<li class="rc-group person">.*<span class="rc-group-author">Joana<\/span><time[^<]*<\/time><span>por WhatsApp<\/span><\/span><div class="rc-msg-bubble">.*Aqui é a Joana, do time de Gente\./,
    )
    expect(thread).not.toMatch(/rc-group person">[\s\S]*IA, em nome/)
    expect(thread).toContain('<li class="rc-group agent">')
  })

  it('follows new messages only while the reader is at the end of the conversation', () => {
    expect(isAtEnd({ scrollHeight: 1000, scrollTop: 580, clientHeight: 420 })).toBe(true)
    expect(isAtEnd({ scrollHeight: 1000, scrollTop: 300, clientHeight: 420 })).toBe(false)
    expect(nextUnseen(true, 2, 1)).toBe(0)
    expect(nextUnseen(false, 0, 1)).toBe(1)
    expect(nextUnseen(false, 1, 2)).toBe(3)
    expect(nextUnseen(false, 1, 0)).toBe(1)
  })

  it('says when nobody has talked to the candidate yet', () => {
    const html = render(igor)
    expect(html).not.toContain('rc-talk-thread')
    expect(html).toContain(`Nenhuma mensagem com ${igor.candidate.name.split(' ')[0]} ainda.`)
  })

  it('says who closed the application and why, and offers to bring back what the AI closed', () => {
    const closure: NonNullable<Application['closure']> = {
      status: 'rejected',
      stage: 'Prova de IA',
      at: '2026-12-17T15:00:00.000Z',
      cause: 'score',
      score: 6,
      minScore: 7,
      reason: 'Nota 6 na prova, abaixo do mínimo de 7. Não propôs próximo passo.',
      byAgent: true,
      feedback: 'pending',
      feedbackAt: null,
      undoId: '00000000-0000-4000-8000-000000000777',
    }
    const closed: Application = { ...marina, allowedActions: [], closure }
    const html = render(closed, { conversation: { talk: { by: 'agent' } } })
    expect(html).toMatch(
      /<h2 id="[^"]+" class="rc-closure-title"><span class="e-dot risk" aria-hidden="true"><\/span><svg[^>]*e-ai-mark[\s\S]*?A IA encerrou a candidatura em Prova de IA, em 17\/dez: nota 6,0 na prova, abaixo de 7,0\.<\/h2>/,
    )
    expect(html).not.toContain('Não propôs próximo passo.')
    expect(html).toContain('A devolutiva ainda não saiu. Dá para trazer a candidatura de volta.')
    expect(html).toContain('>Trazer de volta</button>')
    expect(html).toContain('A candidatura foi encerrada, e a IA não escreve mais para Marina.')
    expect(html).not.toContain('Peça algo sobre')
    expect(html).not.toContain(`>${messages.application.questions}</h3>`)
    expect(html.indexOf('rc-closure')).toBeLessThan(html.indexOf('rc-talk'))
    const sent = render({
      ...closed,
      closure: { ...closure, feedback: 'sent', feedbackAt: '2026-12-18T15:00:00.000Z', undoId: null },
    })
    expect(sent).not.toContain('Trazer de volta')
    expect(sent).toContain('A devolutiva saiu em 18/dez.')
    const byPerson = render({
      ...closed,
      closure: {
        ...closure,
        byAgent: false,
        cause: 'stated',
        reason: 'Joana decidiu não seguir.',
        undoId: null,
      },
    })
    expect(byPerson).toContain('Candidatura encerrada em Prova de IA, em 17/dez.</h2>')
    expect(byPerson).toContain('<p class="rc-closure-reason">Joana decidiu não seguir.</p>')
  })

  it('keeps the closure notice away from an open application', () => {
    const html = render(marina)
    expect(html).not.toContain('rc-closure')
    expect(html).toContain('Peça algo sobre')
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

describe('interviews tab', () => {
  const recorded = marina.evidence.interviews?.[0] as NonNullable<
    Application['evidence']['interviews']
  >[number]
  const withInterview = (interview: typeof recorded) => ({
    ...marina,
    evidence: { ...marina.evidence, interviews: [interview] },
  })

  it('shows the AI reading of the recorded interview with the verdict of each must-have', () => {
    const html = render(marina, { initialEvidence: 'interviews' })
    expect(html).toContain('Conversa com Gente')
    expect(html).toContain('Gravação de 41 min')
    expect(html).toMatch(/<p class="rc-interview-summary"><svg class="e-ai-mark"/)
    expect(html).toMatch(
      /<span class="rc-verdict"><span class="e-dot ok" aria-hidden="true"><\/span>mostrou<\/span><span class="rc-verdict-note">Dois anos em loja/,
    )
    expect(html).toContain('<span class="e-dot warn" aria-hidden="true"></span>não ficou claro</span>')
  })

  it('lets who can open the transcript jump to the moment of a signal', () => {
    const html = render(marina, { initialEvidence: 'interviews' })
    expect(html).toContain('aria-label="Ver na gravação aos 5:12">5:12</button>')
    expect(html).toMatch(
      /<summary class="rc-interview-transcript-toggle"><svg[^>]*class="rc-interview-caret"/,
    )
    expect(html).not.toContain('Só o time de Gente e quem entrevistou')
  })

  it('keeps the moment as plain text and says why for who cannot open the recording', () => {
    const html = render(withInterview({ ...recorded, transcript: false, video: false }), {
      initialEvidence: 'interviews',
    })
    expect(html).toContain('<span class="rc-moment">5:12</span>')
    expect(html).not.toContain('rc-moment-seek')
    expect(html).not.toContain('rc-interview-transcript')
    expect(html).toContain('Só o time de Gente e quem entrevistou abrem a gravação e a transcrição.')
  })

  it('puts the last interview summary in the brief as AI writing', () => {
    expect(render()).toMatch(
      /<p class="rc-brief-interview"><svg class="e-ai-mark"[\s\S]*?<strong>Da Conversa com Gente:<\/strong>/,
    )
  })

  it('says where the recorder is before the reading exists', () => {
    expect(interviewStatus({ ...recorded, recording: 'scheduled' })).toBe(
      'O gravador entra na sala 2 minutos antes do horário.',
    )
    expect(
      interviewStatus({
        ...recorded,
        recording: 'failed',
        failure: 'Ninguém deixou o gravador entrar na sala.',
      }),
    ).toBe('Ninguém deixou o gravador entrar na sala.')
    expect(interviewStatus({ ...recorded, summary: null, signals: [] })).toBe(
      'A gravação não tem fala para a IA ler.',
    )
  })

  it('finds the transcript line said at a moment', () => {
    const lines = [
      { speaker: 'Joana', text: 'Oi', atSeconds: 0 },
      { speaker: 'Marina', text: 'Olá', atSeconds: 30 },
      { speaker: 'Joana', text: 'Conta', atSeconds: 90 },
    ]
    expect(lineAt(lines, 45)).toBe(1)
    expect(lineAt(lines, 90)).toBe(2)
    expect(lineAt(lines, 0)).toBe(0)
  })
})

describe('evidence tabs', () => {
  it('lists only the evidence there is, in stage order', () => {
    expect(evidenceTabs(marina.evidence)).toEqual(['calls', 'assessment', 'group', 'interviews'])
    expect(evidenceTabs(igor.evidence)).toEqual([])
  })

  it('keeps the conversation out of the evidence tabs', () => {
    expect(evidenceTabs({ ...igor.evidence, messages: marina.evidence.messages })).toEqual([])
  })

  it('names who wrote each message', () => {
    const [first, second] = marina.evidence.messages as [
      Application['evidence']['messages'][number],
      Application['evidence']['messages'][number],
    ]
    expect(messageAuthor(first, 'Marina Duarte')).toBe('IA, em nome de Joana')
    expect(messageAuthor(second, 'Marina Duarte')).toBe('Marina')
    expect(messageAuthor({ ...first, onBehalfOf: null }, 'Marina Duarte')).toBe('IA')
    expect(messageAuthor({ ...first, from: 'person', onBehalfOf: null }, 'Marina Duarte')).toBe('Gente')
  })
})

describe('who talks to the candidate', () => {
  const viewer = { id: '00000000-0000-4000-8000-000000000901', name: 'Marta Quintela' }
  const someoneElse = '00000000-0000-4000-8000-000000000902'
  const takenAt = new Date(2026, 11, 15, 14, 20).toISOString()
  const talkAs = (talk: Talk, canHold = true) => render(marina, { conversation: { talk, canHold } })

  it('shows that the AI talks and lets the people team take over', () => {
    const html = talkAs({ by: 'agent' })
    expect(html).toContain('class="rc-talk agent"')
    expect(html).toContain('A IA conversa com Marina</h2>')
    expect(html).toContain('Ela responde Marina e marca as próximas etapas.')
    expect(html).toContain('>Assumir a conversa</button>')
    expect(html).toContain('placeholder="Peça algo sobre Marina…"')
    expect(html).not.toContain('rc-compose')
  })

  it('lets the person who holds it write as themselves and hand it back', () => {
    const html = talkAs({ by: 'viewer', name: viewer.name, since: takenAt })
    expect(html).toContain('class="rc-talk viewer"')
    expect(html).toContain('Você conversa com Marina</h2>')
    expect(html).toContain('A IA não escreve para Marina até a conversa voltar para ela. Desde 14:20.')
    expect(html).toContain('>Devolver para a IA</button>')
    expect(html).toMatch(/<label for="[^"]+" class="e-visually-hidden">Mensagem para Marina<\/label>/)
    expect(html).toContain('placeholder="Escreva para Marina…"')
    expect(html).toContain('Sai no mesmo WhatsApp que a IA usa.')
    expect(html).not.toContain('Peça algo sobre Marina')
  })

  it('names who else holds it and offers to take it over', () => {
    const html = talkAs({ by: 'other', name: 'Joana Ribeiro', since: takenAt })
    expect(html).toContain('Joana conversa com Marina</h2>')
    expect(html).toContain('>Assumir a conversa</button>')
    expect(html).not.toContain('rc-compose')
    expect(html).not.toContain('Peça algo sobre Marina')
    expect(talkAs({ by: 'other', name: null, since: null })).toContain(
      'Alguém do time de Gente conversa com Marina</h2>',
    )
  })

  it('shows who talks without the controls to someone outside the people team', () => {
    const html = talkAs({ by: 'other', name: 'Joana Ribeiro', since: takenAt }, false)
    expect(html).toContain('Joana conversa com Marina</h2>')
    expect(html).not.toContain('Assumir a conversa')
    expect(html).not.toContain('Devolver para a IA')
  })

  it('tells the person when taking over or handing back fails', () => {
    const html = render(marina, { conversation: { failed: true } })
    expect(html).toContain('role="alert">Não deu certo. Tente de novo.</p>')
  })

  it('marks the messages a person wrote apart from the AI', () => {
    const written = {
      ...marina,
      evidence: {
        ...marina.evidence,
        messages: [
          ...marina.evidence.messages,
          {
            id: '00000000-0000-4000-8000-000000000798',
            channel: 'whatsapp' as const,
            from: 'person' as const,
            onBehalfOf: 'Marta Quintela',
            text: 'Oi, Marina! Aqui é a Marta, do time de Gente.',
            at: now.toISOString(),
          },
        ],
      },
    }
    const html = render(written)
    expect(html).toMatch(/class="rc-group person">.*<span class="rc-group-author">Marta<\/span><time/)
  })

  it('reads who holds the conversation from the hold and the thread', () => {
    const free = { id: marina.id, takenOverBy: null, takenOverAt: null }
    expect(whoTalks(free, viewer, marina.evidence.messages)).toEqual({ by: 'agent' })
    expect(whoTalks({ ...free, takenOverBy: viewer.id, takenOverAt: takenAt }, viewer, [])).toEqual({
      by: 'viewer',
      name: viewer.name,
      since: takenAt,
    })
    const wrote = {
      id: '00000000-0000-4000-8000-000000000797',
      channel: 'whatsapp' as const,
      from: 'person' as const,
      onBehalfOf: 'Joana Ribeiro',
      text: 'Oi!',
      at: new Date(Date.parse(takenAt) - 1000).toISOString(),
    }
    const heldByOther = { ...free, takenOverBy: someoneElse, takenOverAt: takenAt }
    expect(whoTalks(heldByOther, viewer, [wrote])).toEqual({
      by: 'other',
      name: 'Joana Ribeiro',
      since: takenAt,
    })
    const old = { ...wrote, at: new Date(Date.parse(takenAt) - 3_600_000).toISOString() }
    expect(whoTalks(heldByOther, viewer, [old])).toEqual({ by: 'other', name: null, since: takenAt })
  })

  it('explains the WhatsApp window when a message is refused', () => {
    const refused = new ApiError(409, '/applications/x/messages')
    expect(writeFailure(refused, 'whatsapp', 'Marina')).toBe(
      'Não deu para enviar. No WhatsApp, você só escreve depois que Marina mandar uma mensagem nas últimas 24 horas.',
    )
    expect(writeFailure(refused, 'email', 'Marina')).toBe('Não deu certo. Tente de novo.')
    expect(writeFailure(new ApiError(503, '/x'), 'whatsapp', 'Marina')).toBe('Não deu certo. Tente de novo.')
  })
})

describe('application loading', () => {
  const html = renderToStaticMarkup(<ApplicationLoading />)

  it('draws the header, the candidate, the steps and both columns before the data arrives', () => {
    expect(html.match(/class="sk-bone rc-bone-crumb"/g)).toHaveLength(3)
    expect(html).toContain('<div class="rc-hero rc-hero-person" aria-hidden="true">')
    expect(html.match(/class="rc-progress-item"/g)).toHaveLength(5)
    expect(html).toContain('<div class="e-body rc-application" role="status" aria-busy="true">')
    expect(html).toContain('<div class="rc-application-main" aria-hidden="true">')
    expect(html).toContain('<div class="rc-evidence" aria-hidden="true">')
  })

  it('reads only the loading label to screen readers in the page body', () => {
    const body = html.slice(html.indexOf('<div class="e-body rc-application"'))
    const visible = body.replace(/<span class="e-visually-hidden">[^<]*<\/span>/, '').replace(/<[^>]+>/g, '')
    expect(visible).toBe('')
    expect(body).toContain(`<span class="e-visually-hidden">${messages.loading}</span>`)
  })
})

describe('closure', () => {
  it('runs a waiting bring-back when the page is left, and once more on unmount', () => {
    const target = new EventTarget()
    const flush = vi.fn()
    const stop = flushOnLeave(target, flush)
    target.dispatchEvent(new Event('pagehide'))
    expect(flush).toHaveBeenCalledTimes(1)
    stop()
    expect(flush).toHaveBeenCalledTimes(2)
    target.dispatchEvent(new Event('pagehide'))
    expect(flush).toHaveBeenCalledTimes(2)
  })

  it('shows the AI working while it reopens, and the first message time when it is done', () => {
    const quiet = renderToStaticMarkup(<Reopened at={new Date(2026, 11, 17, 15, 4)} busy />)
    expect(quiet).toContain('<span class="rc-reopened-busy">Reabrindo…</span>')
    const busy = renderToStaticMarkup(<Reopened at={new Date(2026, 11, 17, 15, 4)} busy aiWrites />)
    expect(busy).toMatch(/<span class="rc-reopened-busy is-ai"><svg class="e-ai-mark is-working"/)
    expect(busy).toContain('Reabrindo…</span>')
    const done = renderToStaticMarkup(
      <Reopened at={new Date(2026, 11, 17, 15, 4)} messageAt={new Date(2026, 11, 17, 15, 5)} />,
    )
    expect(done).toContain(
      '<p class="rc-reopened e-fresh" role="status">Candidatura reaberta. A IA mandou a primeira mensagem às 15:05.',
    )
  })

  it('shows the reopened line with an undo while the bring-back waits', () => {
    const html = renderToStaticMarkup(<Reopened at={new Date(2026, 11, 17, 15, 4)} onUndo={() => {}} />)
    expect(html).toContain('<p class="rc-reopened e-fresh" role="status">Candidatura reaberta às 15:04.')
    expect(html).toContain('>Desfazer</button>')
    expect(renderToStaticMarkup(<Reopened at={new Date(2026, 11, 17, 15, 4)} fresh={false} />)).not.toContain(
      'Desfazer',
    )
  })

  const base = {
    status: 'rejected' as const,
    stage: 'Triagem',
    at: '2026-12-17T15:00:00.000Z',
    cause: 'stated' as const,
    score: null,
    minScore: null,
    reason: null,
    byAgent: false,
    feedback: null,
    feedbackAt: null,
    undoId: null,
  }

  it('names who closed, where, when and the short reason', () => {
    expect(closureTitle({ ...base, byAgent: true, cause: 'profile' }, 'Rui')).toBe(
      'A IA encerrou a candidatura em Triagem, em 17/dez: fora do perfil.',
    )
    expect(closureTitle(base, 'Rui')).toBe('Candidatura encerrada em Triagem, em 17/dez.')
    expect(closureTitle({ ...base, stage: null }, 'Rui')).toBe('Candidatura encerrada em 17/dez.')
    expect(closureTitle({ ...base, cause: 'score', score: 4.5 }, 'Rui')).toBe(
      'Candidatura encerrada em Triagem, em 17/dez.',
    )
    expect(closureTitle({ ...base, status: 'hired' }, 'Rui')).toBe('Contratação fechada com Rui em 17/dez.')
    expect(closureTitle({ ...base, status: 'withdrawn' }, 'Rui')).toBe('Rui saiu do processo em 17/dez.')
  })

  it('says where the feedback is', () => {
    expect(closureFeedback(base)).toBeNull()
    expect(closureFeedback({ ...base, feedback: 'pending' })).toBe('A devolutiva ainda não saiu.')
    expect(
      closureFeedback({ ...base, feedback: 'pending', undoId: '00000000-0000-4000-8000-000000000777' }),
    ).toBe('A devolutiva ainda não saiu. Dá para trazer a candidatura de volta.')
    expect(closureFeedback({ ...base, feedback: 'sent' })).toBe('A devolutiva já saiu.')
    expect(closureFeedback({ ...base, feedback: 'sent', feedbackAt: '2026-12-18T15:00:00.000Z' })).toBe(
      'A devolutiva saiu em 18/dez.',
    )
    expect(closureFeedback({ ...base, status: 'hired', feedback: 'pending' })).toBeNull()
  })
})

describe('team questions', () => {
  const open = {
    id: '00000000-0000-4000-8000-000000000881',
    question: 'Quantas viagens por mês a vaga tem?',
    at: now.toISOString(),
    answer: null,
    draft: null as {
      answer: string
      gap: string | null
      sources: { policyId: string; title: string; section: string }[]
    } | null,
  }
  const answered = { ...open, id: '00000000-0000-4000-8000-000000000882', answer: 'Uma por mês.' }
  const show = (questions: (typeof open | typeof answered)[], onAnswer?: () => Promise<void>) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <TeamQuestions questions={questions} name="Marina" onAnswer={onAnswer} />
      </MemoryRouter>,
    )

  it('asks the people team to answer what the AI left open', () => {
    const html = show([open, answered], async () => {})
    expect(html).toContain('Marina deixou uma pergunta para Gente')
    expect(html).toContain('Quantas viagens por mês a vaga tem?</label>')
    expect(html).toContain(
      'A IA repassa sua resposta a Marina e responde igual quem perguntar o mesmo depois.',
    )
    expect(html).toContain('e-dot warn')
    expect(html).not.toContain('e-ai')
    expect(html).toMatch(/<button[^>]*type="submit"(?![^>]*disabled)[^>]*>Responder<\/button>/)
    expect(html).not.toContain(answered.id)
  })

  it('says when the answer went out once nothing is left open', () => {
    const at = new Date(2026, 11, 18, 14, 32)
    const html = renderToStaticMarkup(
      <TeamQuestions questions={[answered]} name="Marina" onAnswer={async () => {}} answeredAt={at} />,
    )
    expect(html).toContain('Você respondeu às 14:32. A IA mandou para Marina.')
    expect(html).toContain('e-fresh')
  })

  it('brings the answer the AI found in a published policy for the people team to approve', () => {
    const drafted = {
      ...open,
      draft: {
        answer: 'A empresa paga as viagens a trabalho.',
        gap: null,
        sources: [{ policyId: 'policy-1', title: 'Política de viagens', section: 'Reembolso' }],
      },
    }
    const html = show([drafted], async () => {})
    expect(html).toContain('Rascunho da IA com base em:')
    expect(html).toContain(
      'href="/me/policies?policy=policy-1&amp;section=Reembolso" data-discover="true">Política de viagens · Reembolso</a>',
    )
    expect(html).toContain('rc-team-question-draft e-ai-draft"')
    expect(html).toMatch(
      /<textarea[^>]*class="[^"]*e-ai-wash"[^>]*>A empresa paga as viagens a trabalho.<\/textarea>/,
    )
    expect(html).toContain('>Aprovar e mandar</button>')
    expect(html).not.toContain('Confira antes de mandar.')
    expect(show([open], async () => {})).not.toContain('rc-team-question-draft')
  })

  it('warns the people team about what the policy leaves out before they approve', () => {
    const html = show(
      [
        {
          ...open,
          draft: {
            answer: 'Quem trabalha remoto recebe R$ 800 uma vez para montar o posto de trabalho.',
            gap: 'A política não fala de cadeira e monitor.',
            sources: [{ policyId: 'policy-1', title: 'Benefícios', section: 'Home office' }],
          },
        },
      ],
      async () => {},
    )
    expect(html).toContain(
      '<p class="rc-team-question-gap">A política não fala de cadeira e monitor. Confira antes de mandar.</p>',
    )
    expect(html.indexOf('rc-team-question-gap')).toBeLessThan(html.indexOf('<textarea'))
  })

  it('stays out of the way when nothing is open or the viewer cannot answer', () => {
    expect(show([answered], async () => {})).toBe('')
    expect(show([open])).toBe('')
  })

  it('puts the open question first in the page, before the conversation', () => {
    const html = render({ ...marina, teamQuestions: [open] })
    expect(html.indexOf('rc-team-questions')).toBeGreaterThan(-1)
    expect(html.indexOf('rc-team-questions')).toBeLessThan(html.indexOf('rc-talk'))
  })

  it('counts more than one question', () => {
    expect(show([open, { ...open, id: '00000000-0000-4000-8000-000000000883' }], async () => {})).toContain(
      'Marina deixou 2 perguntas para Gente',
    )
  })
})
