import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { OpeningDetail } from './api/schemas.js'
import {
  AgentRail,
  changedStages,
  DecisionBrief,
  exitsLine,
  FeedbackPreview,
  feedOf,
  firstName,
  freshActivity,
  isWorking,
  liveStages,
  OPENING_ASK_ID,
  OpeningView,
  openingConfirmText,
  retrying,
  splitByDay,
  stageColumns,
  withoutActivity,
  withoutDecision,
  withRequest,
  workLine,
} from './opening-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const opening = buildExampleData(now).openings[0] as OpeningDetail

const render = (detail: OpeningDetail = opening, failed = false, showRejections = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <OpeningView
        opening={detail}
        now={now}
        failed={failed}
        showRejections={showRejections}
        onDecide={() => {}}
        onUndo={() => {}}
        onAsk={async () => {}}
      />
    </MemoryRouter>,
  )

describe('opening approval', () => {
  const approval = {
    id: '00000000-0000-4000-8000-000000000771',
    title: 'Abrir a vaga Consultor(a) de Implementação Júnior',
    detail: 'Para pedir ajuste no rascunho, escreva o pedido nesta vaga.',
    people: [],
    options: [{ id: 'approve', label: 'Abrir a vaga', primary: true }],
    preview: null,
    brief: {
      summary: 'Você acompanha escolas na implantação. '.repeat(12).trim(),
      workplace: { mode: 'remote' as const, city: null, onsiteDays: null },
      contract: 'clt' as const,
      listed: true,
    },
  }

  it('shows the opening text the people team is about to open, before the button', () => {
    const html = render({ ...opening, decisions: [approval] })
    expect(html).toContain('<p class="rc-decision-facts">Remoto · CLT</p>')
    expect(html).toContain('rc-decision-brief-text is-clamped')
    expect(html).toContain('Você acompanha escolas na implantação.')
    expect(html).toMatch(/aria-expanded="false"[^>]*>Ler o texto todo<\/button>/)
    expect(html.indexOf('rc-decision-brief')).toBeLessThan(html.indexOf('>Abrir a vaga</button>'))
    expect(html.indexOf('rc-decision-brief')).toBeLessThan(html.indexOf('Para pedir ajuste no rascunho'))
    expect(html).toContain('Escrita pela IA')
    expect(html).toContain(
      `Para pedir ajuste no rascunho, <a class="rc-decision-adjust" href="#${OPENING_ASK_ID}">escreva o pedido</a> nesta vaga.`,
    )
    expect(html).toContain(`id="${OPENING_ASK_ID}"`)
  })

  it('lets the people team edit the text from the approval and from an open opening', () => {
    const page = (detail: OpeningDetail, canEditText: boolean) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <OpeningView
            opening={detail}
            now={now}
            canEditText={canEditText}
            onDecide={() => {}}
            onUndo={() => {}}
            onAsk={async () => {}}
          />
        </MemoryRouter>,
      )
    const waiting = { ...opening, status: 'draft' as const, decisions: [approval] }
    const link = `href="/openings/${opening.id}/text"`
    expect(page(waiting, true).split(link)).toHaveLength(2)
    expect(page({ ...opening, decisions: [] }, true).split(link)).toHaveLength(2)
    expect(page(waiting, false)).not.toContain(link)
    expect(page(opening, false)).not.toContain(link)
  })

  it('asks before opening, saying what opening does', () => {
    expect(openingConfirmText(true)).toBe(
      'Ela aparece na página de carreiras e a IA começa a triar quem se candidatar.',
    )
    expect(openingConfirmText(false)).toBe(
      'A IA começa a triar quem se candidatar. A vaga não aparece na página de carreiras.',
    )
  })

  it('shows a short text whole, with nothing to expand', () => {
    const html = renderToStaticMarkup(
      <DecisionBrief brief={{ ...approval.brief, summary: 'Você acompanha escolas na implantação.' }} />,
    )
    expect(html).not.toContain('is-clamped')
    expect(html).not.toContain('Ler o texto todo')
  })
})

describe('opening page', () => {
  it('shows the breadcrumb, the public page and the setup link', () => {
    const html = render()
    expect(html).toMatch(/<a class="rc-crumb-link" href="\/openings"[^>]*>Vagas<\/a>/)
    expect(html).toContain('<span aria-current="page">SDR Júnior</span>')
    expect(html).toContain('href="/careers/sdr-junior" target="_blank" rel="noreferrer"')
    expect(html).toContain('<a class="e-btn e-btn-default" href="/careers/sdr-junior"')
    expect(html).toContain(`href="/openings/${exampleIds.sdrOpening}/setup"`)
  })

  it('summarises manager, team, pay and age, and the goal with its candidates', () => {
    const html = render()
    expect(html).toContain('Pedro Almeida · Novos Negócios · R$ 2.000 + comissão · aberta há 6 dias')
    expect(html).toContain('Entrega até sex, 18/dez')
    expect(html).toContain('2 de 3 na agenda de Pedro')
    expect(html).not.toContain('rc-slot')
  })

  it('tells a draft apart from an open opening by the day it was asked for', () => {
    const html = render({ ...opening, status: 'draft', openedAt: '2026-12-16T15:00:00.000Z' })
    expect(html).toContain('Rascunho pedido em 16/dez')
    expect(html).not.toContain('aberta hoje')
  })

  it('balances the stage rows so no stage sits alone on the last one', () => {
    expect([1, 4, 5, 6, 7, 8, 10, 11].map(stageColumns)).toEqual([1, 4, 5, 3, 4, 4, 5, 4])
    expect(stageColumns(0)).toBe(1)
    expect(render()).toContain(`style="--stage-cols:${stageColumns(opening.stages.length)}"`)
  })

  it('shows every stage with who runs it and what it needs to pass', () => {
    const html = render()
    expect(html).toContain(
      '<h3 class="rc-stage-name">Prova de IA</h3><p class="rc-stage-count e-num"><span class="e-roll"><span>58</span></span></p>',
    )
    expect(html).toContain('IA corrige')
    expect(html).toContain('<b class="rc-stage-highlight">4 conversas agora</b> · 3 sem resposta')
    expect(html).toContain('class="rc-stage person"')
    expect(html).toContain('Para passar: </span>Pedro decide')
  })

  it('lists the decisions with their options and the agent activity with undo', () => {
    const html = render()
    expect(html).toContain(
      'Com você <span class="rc-h-count e-muted e-num"><span class="e-roll"><span>3</span></span></span>',
    )
    expect(html).toContain('Mandar as 14')
    expect(html).toContain('e-btn e-btn-primary e-btn-sm')
    expect(html).toContain('Tirou 4 que moram fora do Rio')
    expect(html).toContain('aria-label="Desfazer: Tirou 4 que moram fora do Rio"')
    expect(html).toMatch(/>14:48<\/time>/)
    expect(html).toContain('>14/dez</time>')
    expect(html).toContain('placeholder="Peça algo nesta vaga…"')
  })

  it('puts the AI work in a side rail: running now, then today, then earlier', () => {
    const html = render()
    expect(html).toMatch(/<aside class="rc-rail" aria-labelledby="[^"]+">/)
    expect(html).toContain('class="e-ai-mark is-lg is-working"')
    expect(html).toContain(
      '<p class="rc-rail-task-title"><span class="e-ai-shimmer">Conversando com 4 pessoas</span></p>',
    )
    expect(html).toContain('<p class="rc-rail-task-sub">WhatsApp · 3 sem resposta</p>')
    expect(html.indexOf('rc-with-you')).toBeLessThan(html.indexOf('rc-stages'))
    expect(html).toContain('<h3 class="rc-rail-label">Hoje</h3>')
    expect(html).toContain('<h3 class="rc-rail-label">Antes</h3>')
    expect(html).toMatch(/3 ações hoje|\d+ ações hoje|1 ação hoje/)
    expect(liveStages(opening).map((stage) => workLine(stage))).toContain('Lendo 18 inscrições')
  })

  it('marks what arrived since the last look and the stages whose count moved', () => {
    const [first, ...rest] = opening.activity
    if (!first) throw new Error('expected activity')
    const before = { ...opening, activity: rest }
    const after = {
      ...opening,
      stages: opening.stages.map((stage, index) =>
        index === 0 ? { ...stage, count: stage.count + 1 } : stage,
      ),
    }
    expect(freshActivity(before, opening)).toEqual([first.id])
    expect(changedStages(opening, after)).toEqual([opening.stages[0]?.id])
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AgentRail
          opening={opening}
          now={now}
          fresh={[first.id]}
          onUndo={() => {}}
          onRetry={() => {}}
          onAsk={async () => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('class="rc-ev e-enter e-fresh"')
    const { today, earlier } = splitByDay(opening.activity, now)
    expect(today.length + earlier.length).toBe(opening.activity.length)
  })

  it('links a cut line to the candidate page so the whole reason can be read', () => {
    const [first, ...rest] = opening.activity
    if (!first) throw new Error('example activity missing')
    const cut = {
      ...first,
      summary: 'Rui: Não há evidência de vendas…',
      clipped: true,
      applicationId: exampleIds.igorApplication,
    }
    const html = render({ ...opening, activity: [cut, ...rest] })
    expect(html).toContain(`href="/openings/${opening.id}/applications/${exampleIds.igorApplication}"`)
    expect(html).toContain('aria-label="Ler tudo na candidatura: Rui: Não há evidência de vendas…"')
    expect(html).toContain('<p class="rc-ev-clamp">Rui: Não há evidência de vendas…</p>')
    expect(render().match(/Ler tudo/g)).toBeNull()
  })

  it('shows the feedback text and who gets it before it goes out', () => {
    const preview = {
      to: 'Bruno Teixeira',
      body: 'Oi, Bruno. Desta vez você não segue.',
      more: 13,
      channel: 'email' as const,
      kind: 'feedback' as const,
    }
    const html = renderToStaticMarkup(
      <FeedbackPreview
        title="Mandar 14"
        preview={preview}
        busy={false}
        onConfirm={() => {}}
        onBack={() => {}}
      />,
    )
    expect(html).toContain('Vai por e-mail para Bruno e mais 13 pessoas.')
    expect(html).toMatch(
      /<figure class="rc-preview"><figcaption class="rc-preview-by"><svg class="e-ai-mark"[\s\S]*?<\/svg>Escrita pela IA<\/figcaption><blockquote aria-label="Texto da devolutiva">Oi, Bruno. Desta vez você não segue.<\/blockquote><\/figure>/,
    )
    expect(html).toContain('>Mandar agora</button>')
    expect(html).toContain('>Voltar</button>')
    const one = renderToStaticMarkup(
      <FeedbackPreview
        title="Mandar 1"
        preview={{ ...preview, more: 0 }}
        busy
        onConfirm={() => {}}
        onBack={() => {}}
      />,
    )
    expect(one).toContain('Vai por e-mail para Bruno.')
    expect(one.match(/disabled=""/g)).toHaveLength(2)
    const whatsapp = (channel: 'whatsapp_and_email' | 'whatsapp_or_email', more: number) =>
      renderToStaticMarkup(
        <FeedbackPreview
          title="Mandar"
          preview={{ ...preview, channel, more }}
          busy={false}
          onConfirm={() => {}}
          onBack={() => {}}
        />,
      )
    expect(whatsapp('whatsapp_or_email', 0)).toContain(
      'Vai por WhatsApp para Bruno quando der, senão por e-mail.',
    )
    expect(whatsapp('whatsapp_or_email', 13)).toContain(
      'Vai por WhatsApp para Bruno e mais 13 pessoas quando der, senão por e-mail.',
    )
    expect(whatsapp('whatsapp_and_email', 0)).toContain(
      'Vai por e-mail para Bruno, e também por WhatsApp quando der.',
    )
  })

  it('says how many feedback messages went out after the send', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OpeningView
          opening={opening}
          now={now}
          sent={14}
          onDecide={() => {}}
          onUndo={() => {}}
          onAsk={async () => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toMatch(
      /class="rc-outcome rc-sent" role="status"><svg[\s\S]*?<\/svg>14 devolutivas enviadas\.<\/p>/,
    )
    expect(render()).not.toContain('rc-sent')
    const holding = renderToStaticMarkup(
      <MemoryRouter>
        <OpeningView
          opening={opening}
          now={now}
          sending={{ decisionId: opening.decisions[0]?.id ?? '', count: 14 }}
          onDecide={() => {}}
          onUndo={() => {}}
          onAsk={async () => {}}
        />
      </MemoryRouter>,
    )
    expect(holding).toContain(
      '14 devolutivas saem em 10 s.<button type="button" class="rc-undo">Desfazer</button>',
    )
    expect(holding).not.toContain(opening.decisions[0]?.title ?? '')
  })

  it('shows calm empty states and an alert when an action fails', () => {
    const html = render({ ...opening, decisions: [], activity: [], requests: [] }, true)
    expect(html).toContain('Nada esperando você nesta vaga.')
    expect(html).toContain('A IA ainda não fez nada nesta vaga.')
    expect(html).toContain('role="alert">Não deu certo. Tente de novo.')
  })

  it('shows a request as the person line and the AI answer under it', () => {
    const html = render()
    expect(html).toContain('<b class="rc-req-who">Pedro</b> Tira quem mora fora do Rio')
    expect(html).toMatch(
      /<p class="rc-req-ai"><svg class="e-ai-mark rc-req-mark"[\s\S]*?<span>Anotou para a triagem: a partir da próxima inscrição, quem mora fora do Rio não passa.<\/span><\/p>/,
    )
    expect(html).toContain('aria-live="polite"')
  })

  it('shows the AI working on a request, and a plain error with a retry when the turn fails', () => {
    const [request] = opening.requests
    if (!request) throw new Error('expected an example request')
    const working = render({ ...opening, requests: [{ ...request, status: 'working', answer: null }] })
    expect(working).toContain('<span class="e-ai-shimmer">Lendo o pedido e a vaga</span>')
    expect(working).not.toContain('Anotou para a triagem')
    const failed = render({ ...opening, requests: [{ ...request, status: 'failed', answer: null }] })
    expect(failed).toContain('A IA não respondeu agora. O pedido continua aqui.')
    expect(failed).toContain('aria-label="Tentar de novo: Tira quem mora fora do Rio"')
    expect(failed).toContain('<b class="rc-req-who">Pedro</b> Tira quem mora fora do Rio')
  })

  it('hides the public page link when the opening is not published', () => {
    expect(render({ ...opening, publicSlug: null })).not.toContain('/careers/')
  })
})

describe('opening page helpers', () => {
  it('summarises who left and the feedback still waiting', () => {
    expect(exitsLine({ total: 312, withFeedback: 312, feedbackWaiting: 14 })).toEqual([
      '312 saíram, todas com devolutiva',
      '14 devolutivas esperando você',
    ])
    expect(exitsLine({ total: 10, withFeedback: 7, feedbackWaiting: 0 })).toEqual([
      '10 saíram, 7 com devolutiva',
    ])
    expect(exitsLine({ total: 0, withFeedback: 0, feedbackWaiting: 0 })).toEqual(['Ninguém saiu ainda'])
    expect(exitsLine({ total: 1, withFeedback: 0, feedbackWaiting: 1 })).toEqual([
      '1 saiu, sem devolutiva',
      '1 devolutiva esperando você',
    ])
    expect(exitsLine({ total: 3, withFeedback: 0, feedbackWaiting: 0 })).toEqual([
      '3 saíram, nenhuma com devolutiva',
    ])
  })

  it('removes a decided decision and an undone activity without touching the rest', () => {
    const decision = opening.decisions[0]
    const activity = opening.activity[2]
    if (!decision || !activity) throw new Error('expected example decisions and activity')
    expect(withoutDecision(opening, decision.id).decisions).toHaveLength(opening.decisions.length - 1)
    expect(withoutActivity(opening, activity.id).activity.map((a) => a.id)).not.toContain(activity.id)
    expect(opening.decisions).toHaveLength(3)
  })

  it('mixes requests into the feed by time and follows a request until it is answered', () => {
    const [request] = opening.requests
    if (!request) throw new Error('expected an example request')
    const feed = feedOf(opening)
    expect(feed.map((item) => item.at)).toEqual([...feed.map((item) => item.at)].sort().reverse())
    expect(feed.filter((item) => item.type === 'request')).toHaveLength(1)
    const sent = {
      ...request,
      id: '00000000-0000-4000-8000-000000000999',
      status: 'working' as const,
      answer: null,
    }
    const asked = withRequest(opening, sent)
    expect(asked.requests.map((r) => r.id)).toEqual([sent.id, request.id])
    expect(isWorking(asked)).toBe(true)
    expect(isWorking(opening)).toBe(false)
    const answered = withRequest(asked, { ...sent, status: 'answered', answer: 'Pronto.' })
    expect(freshActivity(asked, answered)).toEqual([sent.id])
    expect(retrying(answered, sent.id).requests[0]?.status).toBe('working')
  })

  it('takes the first name for short labels', () => {
    expect(firstName('Pedro Almeida')).toBe('Pedro')
    expect(firstName('  Ana ')).toBe('Ana')
  })
})

describe('opening rejections entry', () => {
  it('shows the rejections review only to the people team', () => {
    expect(render()).not.toContain('/rejections')
    expect(render(opening, false, true)).toMatch(
      new RegExp(`href="/openings/${exampleIds.sdrOpening}/rejections"[^>]*>.*Reprovações</a>`),
    )
  })
})
