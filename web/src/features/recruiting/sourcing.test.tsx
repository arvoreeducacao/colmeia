import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { createHttpRecruitingClient } from './api/client.js'
import { buildExampleData, exampleProspects } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import {
  type LinkedInConnection,
  type OpeningDetail,
  type OpeningSetup,
  prospectSchema,
} from './api/schemas.js'
import { LinkedInCardView } from './linkedin.js'
import { AgentRail, canSearch, type SearchState } from './opening-page.js'
import { fixedPart, leftForTomorrow, OutreachReview, waitingOutreach } from './outreach-review.js'
import { SetupView } from './setup-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const opening = data.openings[0] as OpeningDetail
const setup = data.setups[0] as OpeningSetup
const prospects = exampleProspects('SDR Júnior (teste)')

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const rail = (search: SearchState | null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <AgentRail
        opening={opening}
        now={now}
        onUndo={() => {}}
        onRetry={() => {}}
        onAsk={async () => {}}
        search={search}
      />
    </MemoryRouter>,
  )

describe('sourcing in the opening rail', () => {
  it('offers the search only to who can run it on an open opening', () => {
    expect(rail({ status: 'idle' })).toContain('Buscar pessoas')
    expect(rail(null)).not.toContain('Buscar pessoas')
    const people = { person: { id: 'someone' }, roles: ['people_team'] }
    const leader = { person: { id: opening.manager.id }, roles: ['employee'] }
    const other = { person: { id: 'someone' }, roles: ['employee'] }
    expect(canSearch(opening, people)).toBe(true)
    expect(canSearch(opening, leader)).toBe(true)
    expect(canSearch(opening, other)).toBe(false)
    expect(canSearch({ ...opening, status: 'closed' }, people)).toBe(false)
  })

  it('puts the search first in the Now list with its time running, and gives the button back after', () => {
    const working = rail({ status: 'working', startedAt: Date.now() })
    expect(working).toContain('Procurando pessoas com o perfil da vaga')
    expect(working).toContain('role="timer"')
    expect(working).not.toContain('Buscar pessoas')
    expect(working.indexOf('Procurando pessoas')).toBeLessThan(
      working.indexOf('rc-rail-task-title', working.indexOf('Procurando pessoas')),
    )
    expect(rail({ status: 'idle' })).not.toContain('Procurando pessoas')
    expect(rail({ status: 'failed' })).toContain('A busca não terminou')
  })
})

describe('outreach review', () => {
  const render = (list = prospects) =>
    renderToStaticMarkup(
      <OutreachReview
        prospects={list}
        busy={false}
        onEdit={async () => prospects[0] as never}
        onDiscard={() => {}}
        onContacted={async () => prospects[3] as never}
        onSend={() => {}}
        onBack={() => {}}
      />,
    )

  it('lists everyone with a draft, marking who has no e-mail, each with where and why', () => {
    expect(waitingOutreach(prospects).map((prospect) => prospect.name)).toEqual([
      'Larissa Nogueira',
      'Diego Fontes',
      'Marina Prado',
      'Caio Bezerra',
    ])
    const html = render()
    expect(html).toContain('Larissa Nogueira')
    expect(html).toContain('palestra num encontro de vendas B2B')
    expect(html).toContain('Faz prospecção para escolas')
    expect(html).toContain('LinkedIn · sem e-mail')
    expect(html.match(/>Tirar</g)).toHaveLength(4)
    expect(html).toContain('aria-label="Tirar Diego Fontes da lista"')
  })

  it('opens the first draft to edit and keeps the fixed part apart', () => {
    const html = render()
    expect(html).toContain('Assunto')
    expect(html).toContain('Primeiro parágrafo')
    expect(html).toContain('Vi sua fala sobre prospecção para escolas')
    expect(html).toContain('a inscrição leva uns 15 minutos')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('aria-label="Mandar para 3"')
    const email = prospects[0]?.email
    if (!email) throw new Error('missing draft')
    expect(fixedPart(email).startsWith('Se fizer sentido')).toBe(true)
    expect(fixedPart({ ...email, opening: 'texto que não está no corpo' })).toBe('')
  })

  it('gives someone without e-mail the message to copy and the button to mark the approach, never an e-mail', () => {
    const caio = prospects.filter((prospect) => !prospect.hasEmail)
    const html = render(caio)
    expect(html).toContain('Copiar mensagem e abrir perfil')
    expect(html).toContain('Abordei pelo LinkedIn')
    expect(html).toContain('Escrita pela IA · para mandar pelo LinkedIn')
    expect(html).not.toContain('Assunto')
    expect(html).not.toContain('Mandar para')
    expect(html).not.toContain('responda')
    const email = caio[0]?.email
    if (!email) throw new Error('missing draft')
    expect(fixedPart(email, true).startsWith('Se fizer sentido')).toBe(true)
    expect(fixedPart(email, true)).not.toContain('sair')
  })

  it('says how many wait for tomorrow when the batch is bigger than what is left today', () => {
    const html = renderToStaticMarkup(
      <OutreachReview
        prospects={prospects}
        room={{ email: 1, linkedIn: null }}
        busy={false}
        onEdit={async () => prospects[0] as never}
        onDiscard={() => {}}
        onContacted={async () => prospects[3] as never}
        onSend={() => {}}
        onBack={() => {}}
      />,
    )
    expect(html).toContain('aria-label="Mandar para 3, 2 ficam para amanhã"')
    expect(html).toContain('<span class="rc-send-later"> · 2 ficam para amanhã</span>')
    expect(leftForTomorrow(prospects, { email: 15, linkedIn: 20 })).toBe(0)
    expect(leftForTomorrow(prospects, null)).toBe(0)
  })
})

describe('listing switch', () => {
  const render = (listed: boolean, onListing?: (listed: boolean) => void) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <SetupView
          setup={{ ...setup, listed }}
          onPassRule={() => {}}
          onTest={() => {}}
          onPublish={() => {}}
          onListing={onListing}
        />
      </MemoryRouter>,
    )

  it('shows the careers page switch to the people team, with the hint when hidden', () => {
    expect(render(true)).not.toContain('Na página de carreiras')
    const listed = render(true, () => {})
    expect(listed).toContain('Na página de carreiras')
    expect(listed).toContain('Não aparece')
    expect(listed).not.toContain('Só quem a IA abordar')
    expect(render(false, () => {})).toContain('Só quem a IA abordar recebe o link da vaga.')
  })
})

describe('first contact switch', () => {
  it('says the AI contacts by itself unless the opening asks for approval', () => {
    const render = (outreachApproval: boolean) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <SetupView
            setup={{ ...setup, outreachApproval }}
            onPassRule={() => {}}
            onTest={() => {}}
            onPublish={() => {}}
            onOutreach={() => {}}
          />
        </MemoryRouter>,
      )
    const own = render(false)
    expect(own).toContain('Primeiro contato com quem a IA achou')
    expect(own).toContain('dentro do limite diário e em horário comercial')
    expect(render(true)).toContain('A IA prepara o texto e espera a Gente mandar o lote.')
  })
})

describe('sourcing client', () => {
  it('calls the prospect routes and validates what comes back', async () => {
    const card = prospectSchema.parse(prospects[0])
    const answers = [
      { prospects: [card] },
      { found: 1, prospects: [card] },
      { ok: true },
      { prospect: card },
      { approved: 1 },
      { ...setup, listed: false },
      { prospect: { ...card, status: 'contacted' } },
    ]
    const fetchFn = vi.fn(async () => jsonResponse(answers.shift()))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    expect(await client.listProspects('o/1')).toHaveLength(1)
    expect(await client.searchProspects('o/1')).toBe(1)
    await client.discardProspect('p/1')
    expect((await client.editOutreach('p/1', { subject: 'Oi', opening: 'Texto' })).id).toBe(card.id)
    expect(await client.approveProspects('o/1', [card.id])).toBe(1)
    expect((await client.setListing('o/1', false)).listed).toBe(false)
    expect((await client.markContacted('p/1')).status).toBe('contacted')
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([path, init]) => `${init.method ?? 'GET'} ${path}`)).toEqual([
      'GET /base/openings/o%2F1/prospects',
      'POST /base/openings/o%2F1/prospects/search',
      'POST /base/prospects/p%2F1/discard',
      'PUT /base/prospects/p%2F1/outreach',
      'POST /base/openings/o%2F1/prospects/approve',
      'PUT /base/openings/o%2F1/setup/listing',
      'POST /base/prospects/p%2F1/contacted',
    ])
    expect(JSON.parse(String(calls[4]?.[1].body))).toEqual({ prospectIds: [card.id] })
  })

  it('makes the mock search raise an outreach decision that follows removals and the send', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const id = opening.id
    expect(await client.searchProspects(id)).toBe(4)
    expect(await client.searchProspects(id)).toBe(0)
    const decision = (await client.getOpening(id)).decisions[0]
    expect(decision?.title).toBe('Abordar 4 pessoas que a IA achou')
    expect(decision?.preview?.kind).toBe('outreach')
    const [first, second] = waitingOutreach(await client.listProspects(id))
    if (!first || !second) throw new Error('missing prospects')
    await client.discardProspect(first.id)
    expect((await client.getOpening(id)).decisions[0]?.title).toBe('Abordar 3 pessoas que a IA achou')
    const edited = await client.editOutreach(second.id, { subject: 'Nova vaga', opening: 'Oi, Diego.' })
    expect(edited.email?.body.startsWith('Oi, Diego.')).toBe(true)
    expect(await client.approveProspects(id, [second.id])).toBe(1)
    expect((await client.getOpening(id)).decisions[0]?.title).toBe('Abordar 2 pessoas que a IA achou')
    const caio = (await client.listProspects(id)).find((prospect) => !prospect.hasEmail)
    if (!caio) throw new Error('missing prospect without e-mail')
    expect(await client.approveProspects(id, [caio.id])).toBe(0)
    expect((await client.markContacted(caio.id)).status).toBe('contacted')
    expect((await client.getOpening(id)).decisions[0]?.title).toBe('Abordar 1 pessoa que a IA achou')
    expect((await client.setListing(id, false)).listed).toBe(false)
  })
})

describe('LinkedIn of who leads the opening', () => {
  const card = (status: 'connecting' | 'active' | 'disconnected' | null) =>
    renderToStaticMarkup(
      <LinkedInCardView
        linkedIn={{
          available: true,
          status,
          connectedAt: status === 'active' ? now.toISOString() : null,
          session:
            status === 'active'
              ? {
                  state: 'ok',
                  lastOkAt: now.toISOString(),
                  lastFailedAt: null,
                  failingSince: null,
                  profile: null,
                }
              : null,
        }}
        now={now}
        onConnect={async () => {}}
        onDisconnect={async () => {}}
      />,
    )

  it('offers the connection, waits for the login and shows the caps once connected', () => {
    expect(card(null)).toContain('>Conectar</button>')
    expect(card('connecting')).toContain('Gerar outro link')
    expect(card('connecting')).toContain('Esperando você entrar no LinkedIn')
    expect(card('disconnected')).toContain('Conectar de novo')
    const active = card('active')
    expect(active).toContain('Conectado desde agora')
    expect(active).toContain('no máximo 20 convites por dia')
    expect(active).toContain('>Desconectar</button>')
    expect(active).not.toContain('>Conectar</button>')
  })

  it('shows the session the service last saw, offers to reconnect when it fell and names the profile', () => {
    const yesterday = new Date(2026, 11, 14, 15, 0).toISOString()
    const view = (session: NonNullable<LinkedInConnection['session']>) =>
      renderToStaticMarkup(
        <LinkedInCardView
          linkedIn={{ available: true, status: 'active', connectedAt: yesterday, session }}
          now={now}
          onConnect={async () => {}}
          onDisconnect={async () => {}}
        />,
      )
    const profile = { name: 'Joana Prado', url: 'https://www.linkedin.com/in/joana-prado-exemplo/' }
    const down = view({
      state: 'down',
      lastOkAt: yesterday,
      lastFailedAt: now.toISOString(),
      failingSince: new Date(2026, 11, 14, 18, 0).toISOString(),
      profile,
    })
    expect(down).toContain('A sessão de Joana Prado caiu ontem às 18h')
    expect(down).toContain('a IA parou de mandar convites')
    expect(down).toContain('>Reconectar</button>')
    expect(down).not.toContain('Conectado')
    const ok = view({
      state: 'ok',
      lastOkAt: now.toISOString(),
      lastFailedAt: null,
      failingSince: null,
      profile,
    })
    expect(ok).toContain('Conectado como Joana Prado desde')
    expect(ok).toContain('>Desconectar</button>')
    const unknown = view({
      state: 'unknown',
      lastOkAt: null,
      lastFailedAt: null,
      failingSince: null,
      profile: null,
    })
    expect(unknown).toContain('Não deu para conferir a sessão agora')
    expect(unknown).not.toContain('Conectado')
    expect(unknown).toContain('>Reconectar</button>')
    expect(unknown).not.toContain('e-btn-primary')
    const stale = view({
      state: 'unknown',
      lastOkAt: new Date(2026, 11, 15, 11, 5).toISOString(),
      lastFailedAt: null,
      failingSince: null,
      profile,
    })
    expect(stale).toContain('Não deu para conferir a sessão desde 11:05')
    expect(stale).not.toContain('Conectado')
    const noAccount = renderToStaticMarkup(
      <LinkedInCardView
        linkedIn={{ available: true, status: 'active', connectedAt: yesterday, session: null }}
        now={now}
        onConnect={async () => {}}
        onDisconnect={async () => {}}
      />,
    )
    expect(noAccount).not.toContain('Conectado')
    expect(noAccount).toContain('Não deu para conferir a sessão agora')
  })

  it('says until when the login link it just opened is valid', () => {
    const html = renderToStaticMarkup(
      <LinkedInCardView
        linkedIn={{ available: true, status: 'connecting', connectedAt: null }}
        now={now}
        waitingUntil={new Date(2026, 11, 15, 15, 20)}
        onConnect={async () => {}}
        onDisconnect={async () => {}}
      />,
    )
    expect(html).toContain('Esperando você entrar na aba do LinkedIn · o link vale até 15:20')
  })

  it('sends people with a LinkedIn invite in the batch and shows the note and the message after it', () => {
    const caio = prospects
      .filter((prospect) => !prospect.hasEmail)
      .map((prospect) => ({
        ...prospect,
        linkedIn: { by: 'Joana' },
      }))
    const html = renderToStaticMarkup(
      <OutreachReview
        prospects={caio}
        busy={false}
        onEdit={async () => prospects[0] as never}
        onDiscard={() => {}}
        onContacted={async () => prospects[3] as never}
        onSend={() => {}}
        onBack={() => {}}
      />,
    )
    expect(html).toContain('LinkedIn · convite pela conta de Joana')
    expect(html).toContain('Escrita pela IA · vai pelo LinkedIn de Joana')
    expect(html).toContain('Nota do convite')
    expect(html).toContain('Mensagem depois que a pessoa aceitar')
    expect(html).toContain('aria-label="Mandar para 1"')
    expect(html).not.toContain('Abordei pelo LinkedIn')
  })
})
