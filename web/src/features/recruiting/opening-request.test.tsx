import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { createMockRecruitingClient, exampleRequestedOpening } from './api/mock.js'
import type { RequestedOpening } from './api/schemas.js'
import {
  answeredFor,
  answerOf,
  DraftCard,
  draftSteps,
  extraQuestions,
  failureOf,
  leaderFromRequest,
  OpeningRequestPage,
  openQuestions,
  QuestionCard,
  ReadyCard,
  readSteps,
  subtitleOf,
  workplaceOf,
} from './opening-request.js'
import { RecruitingProvider } from './recruiting-context.js'

const asking: RequestedOpening = {
  id: '6f9c1e2a-4b3d-4c5e-9f00-1a2b3c4d5e6f',
  title: 'SDR Júnior',
  status: 'intake',
  teamName: 'Vendas Nordeste',
  headcount: 1,
  hiringManager: { id: 'p1', name: 'Renata Prado' },
  requestedBy: { id: 'p1', name: 'Renata Prado' },
  questions: exampleRequestedOpening.questions,
  answers: [],
  draft: null,
  stages: exampleRequestedOpening.stages,
}
const halfway: RequestedOpening = { ...asking, answers: [{ questionId: 'workplace', answer: 'Remoto' }] }
const drafted: RequestedOpening = {
  ...asking,
  status: 'awaiting_approval',
  answers: [
    { questionId: 'workplace', answer: 'Remoto' },
    { questionId: 'english', answer: 'Não pede' },
  ],
  draft: exampleRequestedOpening.draft,
}

const card = (props: Partial<Parameters<typeof DraftCard>[0]> = {}) =>
  renderToStaticMarkup(
    <DraftCard opening={asking} asking={null} preview={null} flashed={null} sent={false} {...props} />,
  )

describe('opening request helpers', () => {
  it('lists only the questions still open while the opening waits for answers', () => {
    expect(openQuestions(asking).map((q) => q.id)).toEqual(['workplace', 'english'])
    expect(openQuestions(halfway).map((q) => q.id)).toEqual(['english'])
    expect(openQuestions(drafted)).toEqual([])
    expect(answerOf(halfway, 'workplace')).toBe('Remoto')
    expect(answerOf(halfway, 'english')).toBeNull()
  })

  it('writes the subtitle, the place of work and the steps from what the server returned', () => {
    expect(subtitleOf(asking)).toBe('Vendas Nordeste · 1 vaga · liderança de Renata Prado')
    expect(workplaceOf({ mode: 'hybrid', city: 'Recife', onsiteDays: 3 })).toBe(
      'Híbrido em Recife, 3 dias no escritório',
    )
    expect(workplaceOf({ mode: 'remote', city: null, onsiteDays: null })).toBe('Remoto')
    expect(readSteps(asking)).toEqual([
      'Leu o pedido: SDR Júnior',
      'Achou o time: Vendas Nordeste',
      'Faltam 2 respostas suas',
    ])
    expect(draftSteps(asking)).toEqual([])
    expect(draftSteps(drafted)).toEqual([
      'Juntou as suas respostas ao pedido',
      'Sugeriu a faixa de R$ 3.900 a 4.700 + comissão',
      'Escreveu a descrição da vaga',
      'Usou as 6 etapas do processo',
    ])
  })

  it('folds the questions the draft already covers into its own rows', () => {
    expect(extraQuestions(asking).map((q) => q.id)).toEqual(['english'])
    expect(extraQuestions(drafted).map((q) => q.id)).toEqual(['english'])
    expect(
      extraQuestions(asking, { workplace: exampleRequestedOpening.draft.workplace }).map((q) => q.id),
    ).toEqual(['english'])
  })

  it('tells who cannot ask, an agent that did not answer and other failures apart', () => {
    expect(failureOf(new ApiError(403, '/requests'))).toBe('forbidden')
    expect(failureOf(new ApiError(503, '/requests'))).toBe('agent')
    expect(failureOf(new Error('x'))).toBe('other')
  })
})

describe('draft card', () => {
  it('waits with bones before the request comes back', () => {
    const html = card({ opening: null })
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('orq-bone-title')
  })

  it('marks what is missing and highlights the row the AI is asking about', () => {
    const html = card({ asking: 'workplace' })
    expect(html).toContain('SDR Júnior')
    expect(html).toMatch(/class="orq-row is-asking"><dt class="orq-key">Onde trabalha<\/dt>/)
    expect(html).toContain('<span class="orq-missing is-asking">Falta responder</span>')
    expect(html).toContain('<span class="orq-missing">Falta responder</span>')
    expect(html).toContain('class="e-chip e-ai-tag">Triagem · IA</span>')
    expect(html).toContain('<span class="e-chip">Conversa com líder</span>')
  })

  it('previews the hovered option and shows the answer once given', () => {
    expect(card({ preview: { questionId: 'workplace', value: 'Híbrido em Recife' } })).toContain(
      '<span class="orq-preview">Híbrido em Recife</span>',
    )
    expect(card({ opening: halfway, flashed: 'workplace' })).toMatch(
      /class="orq-row e-flash">.*sua resposta.*Remoto/,
    )
  })

  it('fills the draft field by field as the AI writes it', () => {
    const draft = exampleRequestedOpening.draft
    const early = card({ opening: null, pieces: { title: 'SDR Pleno' } })
    expect(early).toContain('SDR Pleno')
    expect(early).not.toContain('orq-bone-title')
    const midway = card({
      opening: halfway,
      pieces: { workplace: draft.workplace, contract: draft.contract },
    })
    expect(midway).toMatch(
      /<dt class="orq-key">Onde trabalha<span class="orq-source">sua resposta<\/span><\/dt><dd class="orq-value"><span class="e-enter">/,
    )
    expect(midway).toContain('CLT')
    expect(midway).toMatch(/<dt class="orq-key">Faixa<\/dt><dd class="orq-value"><i class="orq-dash"><\/i>/)
    const rows = (html: string) => html.match(/class="orq-row[^"]*"/g)?.length
    expect(rows(midway)).toBe(rows(card({ opening: halfway, pieces: { ...draft } })))
    expect(midway).not.toContain('R$ 3.900')
    expect(midway).not.toContain('Sobre a vaga')
    expect(card({ opening: halfway, pieces: { ...draft } })).toContain('Sobre a vaga')
  })

  it('says where each value came from: the request, the person, the process or the AI', () => {
    const html = card({ opening: drafted })
    expect(html).toMatch(
      /Onde trabalha<span class="orq-source">sua resposta<\/span><\/dt><dd class="orq-value"><span class="e-enter">[^<]*<\/span><\/dd>/,
    )
    expect(html).toMatch(
      /Contrato<span class="orq-source">a IA sugeriu<\/span><\/dt><dd class="orq-value"><span class="e-enter">CLT<\/span><\/dd>/,
    )
    expect(html).toMatch(
      /Faixa<span class="orq-source">a IA sugeriu<\/span><\/dt><dd class="orq-value"><span class="e-enter">[^<]*<\/span><\/dd>/,
    )
    expect(html).toMatch(/Etapas<span class="orq-source">do processo<\/span><\/dt>/)
    expect(answeredFor(drafted, 'Onde trabalha')).toBe(true)
    expect(answeredFor(asking, 'Onde trabalha')).toBe(false)
    expect(answeredFor(drafted, 'onde TRABALHA ')).toBe(true)
  })

  it('shows the whole draft once it lands and becomes the person’s once sent', () => {
    const all = card({ opening: drafted, sent: true })
    expect(all).toContain('R$ 3.900 a 4.700 + comissão')
    expect(all).toContain('CLT')
    expect(all).toContain('Sobre a vaga')
    expect(all).toContain('e-ai-draft is-owned')
    expect(all).toContain('Enviada para aprovação · agora')
  })

  it('keeps the AI mark on the text about the opening after it is sent', () => {
    for (const sent of [false, true]) {
      const html = card({ opening: drafted, sent })
      expect(html).toMatch(
        /<section class="orq-about e-enter"><h3 class="orq-key">Sobre a vaga<\/h3><p>.*<\/p><span class="e-chip e-ai-tag"><span class="orq-about-by">.*Escrita pela IA<\/span><\/span><\/section>/,
      )
    }
  })

  it('says the leader came from the request only when someone else asked for the opening', () => {
    const named: RequestedOpening = { ...drafted, requestedBy: { id: 'p9', name: 'Laura Teixeira' } }
    expect(leaderFromRequest(named)).toBe(true)
    expect(leaderFromRequest(drafted)).toBe(false)
    expect(leaderFromRequest({ ...named, requestedBy: null })).toBe(false)
    expect(leaderFromRequest({ ...named, hiringManager: null })).toBe(false)
    expect(card({ opening: named })).toContain(
      'liderança de Renata Prado<span class="orq-draft-origin"> · do pedido</span>',
    )
    expect(card({ opening: drafted })).not.toContain('orq-draft-origin')
  })
})

describe('question card', () => {
  it('marks the suggested option with its reason and offers another answer or skipping', () => {
    const [question] = asking.questions
    if (!question) throw new Error('no question')
    const html = renderToStaticMarkup(
      <QuestionCard
        question={question}
        index={0}
        total={2}
        busy={false}
        onAnswer={() => {}}
        onPreview={() => {}}
      />,
    )
    expect(html).toContain('Pergunta 1 de 2')
    expect(html).toContain('A pessoa trabalha de onde?')
    expect(html).toMatch(
      /class="e-choice e-enter is-suggested"[^>]*><span>Remoto<\/span><span class="e-choice-why">as vagas de SDR do ano são remotas<\/span><span class="e-choice-badge">sugerida<\/span>/,
    )
    expect(html.match(/class="e-choice /g)).toHaveLength(3)
    expect(html).toContain('Outra resposta')
    expect(html).toContain('Deixar para o time de Gente')
  })
})

describe('request page', () => {
  it('opens on the composer with a labelled text area and a send button that waits for text', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RecruitingProvider source={{ client: createMockRecruitingClient(), example: true }}>
          <OpeningRequestPage />
        </RecruitingProvider>
      </MemoryRouter>,
    )
    expect(html).toContain('<h1 class="orq-title">Pedir uma vaga</h1>')
    expect(html).toContain('A IA monta a vaga e pergunta só o que faltar.')
    expect(html).toMatch(
      /<label for="([^"]+)" class="e-visually-hidden">Do que você precisa\?<\/label><textarea[^>]*id="\1"/,
    )
    expect(html).toContain('maxLength="4000"')
    expect(html).toMatch(
      /<button type="submit" class="e-composer-send" aria-label="Enviar pedido" disabled="">/,
    )
    expect(html).toContain('href="/openings"')
    expect(html).toMatch(
      /<p class="orq-outline-lead"><svg class="e-ai-mark"[\s\S]*?<\/svg>A vaga aparece aqui, campo a campo, quando você mandar o pedido\.<\/p>/,
    )
    expect(html).not.toContain('is-working')
    expect(html.match(/class="orq-dash"/g)).toHaveLength(5)
    expect(html).not.toContain('e-ai-draft')
    expect(html).toContain('Comece por um exemplo')
    expect(html).toContain(
      '<button type="button" class="orq-example">Mais um SDR júnior no time comercial, começando em janeiro.</button>',
    )
  })

  it('ends with the way to the opening and to ask for another one', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReadyCard opening={drafted} onAnother={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('A vaga está pronta')
    expect(html).toContain('Ela já foi para o time de Gente, que confere e publica.')
    expect(html).toContain(`href="/openings/${drafted.id}"`)
    expect(html).toContain('Pedir outra vaga')
  })

  it('tells the people team that the next step is theirs', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReadyCard opening={drafted} onAnother={() => {}} approves />
      </MemoryRouter>,
    )
    expect(html).toContain('Falta você conferir o texto e abrir a vaga.')
    expect(html).toMatch(new RegExp(`href="/openings/${drafted.id}"[^>]*>Conferir e abrir</a>`))
    expect(html).not.toContain('Ela já foi para o time de Gente')
  })

  it('heads the sent draft with who acts next', () => {
    const card = (approves: boolean) =>
      renderToStaticMarkup(
        <DraftCard opening={drafted} asking={null} preview={null} flashed={null} sent approves={approves} />,
      )
    expect(card(true)).toContain('Esperando você conferir · agora')
    expect(card(false)).toContain('Enviada para aprovação · agora')
  })
})
