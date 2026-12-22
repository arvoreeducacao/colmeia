import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { createHttpRecruitingClient } from './api/client.js'
import { buildExampleData, exampleIds, examplePeople } from './api/example-data.js'
import { exampleLiveIds } from './api/example-live.js'
import { createMockRecruitingClient } from './api/mock.js'
import {
  type Application,
  type LiveAttempt,
  type LiveSession,
  liveAttemptsSchema,
  liveSessionSchema,
} from './api/schemas.js'
import { ApplicationView } from './application-page.js'
import { LiveNowList, LiveNowLoading } from './challenges-page.js'
import { CodingAttemptsView } from './coding-page.js'
import { feature } from './feature.js'
import {
  actionFailure,
  eventLine,
  extendChoices,
  extraRoom,
  lastTests,
  liveByTrial,
  liveLog,
  liveRoomPath,
  liveStatus,
  minutesLeft,
  openFile,
  pasteCount,
  screenSource,
} from './live.js'
import { agentCards } from './live-agents.js'
import { BrowserView, noBrowser, readBrowser } from './live-browser.js'
import { ChangesView, LiveControls, LiveRoomView } from './live-room-page.js'
import { fontFor, sizeOf } from './live-terminal.js'
import { groupTurns } from './turns.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const [tomas, rafael] = data.liveSessions as [
  (typeof data.liveSessions)[number],
  (typeof data.liveSessions)[number],
]
const viewerId = fixtureSession.person.id
const names = { [examplePeople.recruiter.id]: examplePeople.recruiter.name }
const yes = async () => true
const sessionOf = (live: typeof tomas): LiveSession => ({
  attempt: live.attempt,
  events: live.events,
  aiCalls: live.aiCalls,
  remarks: live.remarks,
  agents: live.agents,
  traps: live.traps,
  setup: null,
  readOnly: false,
  interviewers: [],
})

const room = (session: LiveSession, extra: Partial<Parameters<typeof LiveRoomView>[0]> = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <LiveRoomView
        session={session}
        now={now}
        names={names}
        viewerId={viewerId}
        client={createMockRecruitingClient({ now: () => now })}
        onMessage={yes}
        onNote={yes}
        onExtend={yes}
        onCut={yes}
        onRelease={yes}
        onEnd={yes}
        {...extra}
      />
    </MemoryRouter>,
  )

describe('live room of who interviews', () => {
  it('shows the attempt without any action, note or trap', () => {
    const team = room(sessionOf(tomas))
    const guest = room({ ...sessionOf(tomas), readOnly: true })
    for (const hidden of ['Enviar mensagem', 'data-action="cut"', 'rc-live-note', 'rc-live-traps'])
      expect(guest).not.toContain(hidden)
    expect(team).toContain('data-action="cut"')
    expect(guest).toContain('Você acompanha porque vai entrevistar esta pessoa')
    expect(guest).not.toContain('href="/assessments/coding"')
  })

  it('tells the people team who else can watch', () => {
    expect(room({ ...sessionOf(tomas), interviewers: ['Ana Lima', 'Bia Reis'] })).toContain(
      'Ana Lima e Bia Reis',
    )
    expect(room(sessionOf(tomas))).not.toContain('Copiar o link da sala')
  })
})

describe('live room helpers', () => {
  it('counts the minutes left and the extra time that still fits', () => {
    expect(minutesLeft(tomas.attempt, now)).toBe(32)
    expect(minutesLeft({ deadlineAt: '2020-01-01T00:00:00.000Z' }, now)).toBe(0)
    expect(extraRoom({ extraMinutes: 15 })).toBe(225)
    expect(extendChoices({ extraMinutes: 0 })).toEqual([5, 10, 15, 30, 60])
    expect(extendChoices({ extraMinutes: 220 })).toEqual([5, 10, 15])
    expect(extendChoices({ extraMinutes: 240 })).toEqual([])
  })

  it('warns when a running attempt is past its deadline', () => {
    expect(liveStatus(tomas.attempt, now)).toBe('ok')
    const late = { ...tomas.attempt, deadlineAt: '2020-01-01T00:00:00.000Z' }
    expect(liveStatus(late, now)).toBe('warn')
    expect(liveStatus({ ...late, status: 'done' }, now)).toBe('idle')
    expect(liveStatus({ ...tomas.attempt, status: 'grading' }, now)).toBe('agent')
    const html = room({ ...sessionOf(tomas), attempt: late })
    expect(html).toContain('Tempo esgotado')
    expect(html).not.toContain('>Ao vivo<')
  })

  it('keeps only open attempts by trial, and points the room at the session', () => {
    const grading: LiveAttempt = { ...rafael.attempt, status: 'grading' }
    const map = liveByTrial([tomas.attempt, grading])
    expect([...map.keys()]).toEqual([exampleLiveIds.tomasTrial])
    expect(liveRoomPath(tomas.attempt.id)).toBe(`/assessments/coding/live/${tomas.attempt.id}`)
    expect(feature.routes.map((route) => route.path)).toContain('assessments/coding/live/:sessionId')
  })

  it('writes who did what, with the viewer as "Você"', () => {
    const [extend, cut] = rafael.events as [LiveSession['events'][number], LiveSession['events'][number]]
    expect(eventLine(extend, names, viewerId)).toBe('Joana Ribeiro deu mais 15 min')
    expect(eventLine(cut, {}, viewerId)).toBe('Alguém do time de Gente cortou a IA')
    expect(eventLine({ ...cut, kind: 'end', actorId: viewerId }, names, viewerId)).toBe(
      'Você encerrou a prova',
    )
    expect(eventLine({ ...cut, kind: 'end', actorId: viewerId }, names, viewerId, true)).toBe(
      'Você encerrou o treino',
    )
    expect(
      eventLine(
        { ...cut, kind: 'paste', actorId: null, data: { source: 'terminal', chars: 4200 } },
        names,
        viewerId,
      ),
    ).toBe('A pessoa colou 4.200 caracteres no terminal')
  })

  it('reads failures and screen images', () => {
    expect(actionFailure(new ApiError(409, '/x'))).toBe('A prova já não está aberta.')
    expect(actionFailure(new ApiError(422, '/x'))).toBe('Passa do limite de 240 min a mais.')
    expect(actionFailure(new Error('x'))).toBe('Não deu certo. Tente de novo.')
    expect(screenSource('abc')).toBe('data:image/jpeg;base64,abc')
    expect(screenSource('data:image/png;base64,abc')).toBe('data:image/png;base64,abc')
  })
})

describe('live room client', () => {
  it('calls the people-team routes and builds the live addresses', async () => {
    const calls: [string, string][] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push([url, init?.method ?? 'GET'])
      if (url.endsWith('/agents'))
        return Response.json({
          agents: [{ key: 'main', name: null, status: 'waiting', pendingFiles: 0 }],
          max: 4,
        })
      if (url.endsWith('/files')) return Response.json({ files: [{ path: 'a.ts', size: 2, mtime: 1 }] })
      if (url.includes('/file?'))
        return Response.json({
          path: 'a.ts',
          size: 2,
          mtime: 1,
          content: 'ok',
          tooLarge: false,
          binary: false,
        })
      if (url.endsWith('/live')) return Response.json({ attempts: [tomas.attempt] })
      if (url.includes('/changes?')) return Response.json({ diff: tomas.diff })
      if (url === '/api/org/chart') return Response.json({ people: [{ id: 'p1', name: 'Ana' }], areas: [] })
      if (init?.method === 'POST') return Response.json({ attempt: tomas.attempt })
      return Response.json(sessionOf(tomas))
    })
    const client = createHttpRecruitingClient(fetcher)
    const id = tomas.attempt.id
    expect(await client.listLiveAttempts()).toHaveLength(1)
    expect((await client.getLiveSession(id)).aiCalls).toHaveLength(4)
    await client.extendAttempt(id, 15)
    await client.cutAttemptAi(id)
    await client.endAttempt(id)
    expect(await client.getAttemptChanges(id, 'agent-2')).toBe(tomas.diff)
    expect(await client.getAttemptAgents(id)).toEqual([{ key: 'main', status: 'waiting' }])
    expect(await client.getAttemptFiles(id)).toHaveLength(1)
    expect((await client.getAttemptFile(id, 'src/a b.ts')).content).toBe('ok')
    expect(client.attemptFileUrl(id, 'a b.png', { version: 3, download: true })).toBe(
      `/api/recruiting/coding/sessions/${id}/raw?path=a%20b.png&v=3&download=1`,
    )
    expect(client.attemptBrowser(id, 'https://colmeia.test')).toEqual({
      kind: 'socket',
      url: `wss://colmeia.test/api/recruiting/coding/sessions/${id}/browser/live`,
    })
    expect(await client.personNames()).toEqual({ p1: 'Ana' })
    expect(client.attemptTerminal(id, 'https://colmeia.test', 'agent-2')).toEqual({
      kind: 'socket',
      url: `wss://colmeia.test/api/recruiting/coding/sessions/${id}/terminal?agent=agent-2`,
    })
    expect(calls).toEqual([
      ['/api/recruiting/coding/live', 'GET'],
      [`/api/recruiting/coding/sessions/${id}`, 'GET'],
      [`/api/recruiting/coding/sessions/${id}/extend`, 'POST'],
      [`/api/recruiting/coding/sessions/${id}/cut-ai`, 'POST'],
      [`/api/recruiting/coding/sessions/${id}/end`, 'POST'],
      [`/api/recruiting/coding/sessions/${id}/changes?agent=agent-2`, 'GET'],
      [`/api/recruiting/coding/sessions/${id}/agents`, 'GET'],
      [`/api/recruiting/coding/sessions/${id}/files`, 'GET'],
      [`/api/recruiting/coding/sessions/${id}/file?path=src%2Fa%20b.ts`, 'GET'],
      ['/api/org/chart', 'GET'],
    ])
    expect(JSON.parse(String(fetcher.mock.calls[2]?.[1]?.body))).toEqual({ minutes: 15 })
  })

  it('keeps the example data in the shape the server sends', () => {
    expect(
      liveAttemptsSchema.parse({ attempts: data.liveSessions.map((s) => s.attempt) }).attempts,
    ).toHaveLength(3)
    for (const live of data.liveSessions) liveSessionSchema.parse(sessionOf(live))
  })

  it('follows the server rules in the example client', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const id = exampleLiveIds.rafaelAttempt
    await expect(client.extendAttempt(id, 60)).resolves.toMatchObject({ extraMinutes: 75 })
    await client.extendAttempt(id, 60)
    await client.extendAttempt(id, 60)
    await expect(client.extendAttempt(id, 60)).rejects.toMatchObject({ status: 422 })
    await expect(client.cutAttemptAi(id)).resolves.toMatchObject({ aiCut: true })
    await expect(client.releaseAttemptBrowser(id)).resolves.toMatchObject({ browserReleased: true })
    await expect(client.endAttempt(id)).resolves.toMatchObject({ status: 'grading' })
    await expect(client.endAttempt(id)).rejects.toMatchObject({ status: 409 })
    await expect(client.extendAttempt(id, 5)).rejects.toMatchObject({ status: 409 })
    const session = await client.getLiveSession(id)
    expect(session.events.map((event) => event.kind)).toEqual([
      'extend',
      'cut_ai',
      'extend',
      'extend',
      'extend',
      'browser_release',
      'end',
    ])
    expect(client.attemptTerminal(exampleLiveIds.tomasAttempt, '', 'main')).toMatchObject({ kind: 'replay' })
    await expect(client.getLiveSession(crypto.randomUUID())).rejects.toMatchObject({ status: 404 })
  })
})

describe('messages and notes', () => {
  it('posts each one to its own route', async () => {
    const calls: [string, unknown][] = []
    const client = createHttpRecruitingClient(async (input, init) => {
      calls.push([String(input), JSON.parse(String(init?.body))])
      return Response.json({ saved: true }, { status: 201 })
    })
    const id = tomas.attempt.id
    await client.sendAttemptMessage(id, 'Pode seguir.')
    await client.addAttemptNote(id, 'Leu o CSV.', 95)
    expect(calls).toEqual([
      [`/api/recruiting/coding/sessions/${id}/messages`, { text: 'Pode seguir.' }],
      [`/api/recruiting/coding/sessions/${id}/notes`, { text: 'Leu o CSV.', atSeconds: 95 }],
    ])
  })

  it('puts the note at the minute it was started, among what happened', () => {
    const [note] = tomas.remarks as [(typeof tomas.remarks)[number]]
    const [cut] = rafael.events as [LiveSession['events'][number]]
    const start = Date.parse(tomas.attempt.startedAt)
    const log = liveLog({
      attempt: tomas.attempt,
      events: [{ ...cut, createdAt: new Date(start + 60_000 * 12).toISOString() }],
      remarks: [
        { ...note, atSeconds: 60 * 11, createdAt: new Date(start + 60_000 * 13).toISOString() },
        { ...note, atSeconds: 60 * 20 },
      ],
    })
    expect(log.map((entry) => ('remark' in entry ? entry.remark.atSeconds : 'event'))).toEqual([
      1200,
      'event',
      660,
    ])
  })
})

describe('live room screen', () => {
  it('shows the person, the time and money left, the controls and the tabs', () => {
    const html = room(sessionOf(tomas))
    expect(html).toContain('Tomás Vieira')
    expect(html).toContain('Engenheira de Software Pleno · Estoque de livros')
    expect(html).toContain('faltam 32 min')
    expect(html).toContain('de 60 min')
    expect(html).toContain('US$')
    expect(html).toContain('Dar mais tempo')
    expect(html).toContain('Cortar a IA')
    expect(html).toContain('Encerrar a prova')
    for (const tab of ['Pedidos', 'Acontecimentos', 'Código', 'Mudanças', 'Navegador'])
      expect(html).toContain(tab)
    expect(html).toContain('A pessoa vê que você acompanha')
    expect(html).toContain('de 5 passam')
    expect(html).toContain('Armadilhas para conversar depois')
    expect(html).toContain('Mandar mensagem')
    expect(html).toContain('para guardar no minuto 28')
    const events = room(sessionOf(tomas), { initialTab: 'events' })
    expect(events).toContain('Joana Ribeiro · minuto 11')
    expect(events.indexOf('minuto 19')).toBeLessThan(events.indexOf('minuto 11'))
    expect(events).toContain('A pessoa pediu a Testes extras')
    expect(
      room({ ...sessionOf(tomas), events: [], aiCalls: [], remarks: [] }, { initialTab: 'events' }),
    ).toContain('Nada aconteceu na prova ainda.')
    expect(html).toContain('href="/assessments/coding"')
  })

  it('marks the cut AI and the extra time, and lists what the team did', () => {
    const html = room(sessionOf(rafael), { initialTab: 'requests' })
    expect(html).toContain('IA cortada')
    expect(html).toContain('+15 min extras')
    expect(html).toContain('A IA recusou este pedido')
    expect(room(sessionOf(rafael), { initialTab: 'events' })).toContain('Joana Ribeiro deu mais 15 min')
    expect(html).toMatch(/<button[^>]*data-action="cut"[^>]*disabled/)
  })

  it('asks before it ends the attempt or cuts the AI', () => {
    const controls = (asking: 'message' | 'end' | 'cut' | 'release' | 'extend', attempt = tomas.attempt) =>
      renderToStaticMarkup(
        <LiveControls
          attempt={attempt}
          busy={false}
          initialAsking={asking}
          onMessage={yes}
          onExtend={yes}
          onCut={yes}
          onRelease={yes}
          onEnd={yes}
        />,
      )
    expect(controls('end')).toContain('Encerrar a prova de Tomás Vieira agora?')
    expect(controls('end')).toContain('Encerrar agora')
    expect(controls('cut')).toContain('Cortar a IA de Tomás Vieira?')
    expect(controls('release')).toContain('Liberar outro navegador para Tomás Vieira?')
    expect(controls('release')).toContain('Liberar a troca')
    expect(controls('message')).toContain('Mensagem para Tomás Vieira')
    expect(controls('message')).toContain('Aparece na prova com o seu nome.')
    const extend = controls('extend', { ...tomas.attempt, extraMinutes: 220 })
    expect(extend).toContain('Ainda dá para somar 20 de 240 min a mais nesta prova.')
    expect(extend).toContain('15 min')
    expect(extend).not.toContain('30 min')
  })

  it('drops the controls and the live panes once the attempt closes', () => {
    const html = room({ ...sessionOf(tomas), attempt: { ...tomas.attempt, status: 'grading' } })
    expect(html).toContain('A IA está corrigindo')
    expect(html).toContain('Esta prova não está mais aberta')
    expect(html).not.toContain('Dar mais tempo')
    expect(html).not.toContain('Mandar mensagem')
    expect(html).not.toContain('para guardar no minuto')
    expect(html).not.toContain('>Mudanças<')
    expect(html).not.toContain('A pessoa vê que você acompanha')
  })

  it('shows one card per agent, with what each one is doing', () => {
    const session = sessionOf(tomas)
    const { turns } = groupTurns(session.aiCalls)
    const cards = agentCards(session, turns, tomas.working)
    expect(cards).toMatchObject([
      { key: 'main', name: 'Principal', status: 'waiting', prompts: 2, merged: false },
      { key: 'agent-2', name: 'Testes extras', status: 'working', prompts: 1 },
    ])
    expect(cards[0]?.costUsd).toBeCloseTo(0.16)
    const closed = { ...session, agents: session.agents.map((a) => ({ ...a, closedAt: a.createdAt })) }
    expect(agentCards(closed, turns, tomas.working)[1]?.status).toBe('closed')
    const html = room(session)
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('Mostrar 1 chamada interna do Claude Code')
    expect(room({ ...session, agents: [] })).not.toContain('Agentes da pessoa')
  })

  it('reads tests, pastes and the open file from what happened', () => {
    expect(lastTests(tomas.events)).toEqual({ passed: 4, total: 5 })
    expect(lastTests([])).toBeNull()
    expect(pasteCount(tomas.events)).toBe(1)
    expect(openFile(tomas.events)).toBe('src/stock.ts')
    expect(openFile([])).toBeNull()
  })

  it('follows the size of the terminal of the person', () => {
    const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).buffer as ArrayBuffer
    expect(sizeOf(bytes({ type: 'size', cols: 120, rows: 32 }))).toEqual({ cols: 120, rows: 32 })
    expect(sizeOf(bytes({ type: 'other' }))).toBeNull()
    expect(fontFor({ cols: 200, rows: 50 }, { cols: 120, rows: 32 })).toBe(13)
    expect(fontFor({ cols: 60, rows: 50 }, { cols: 120, rows: 32 })).toBe(6.5)
    expect(fontFor({ cols: 20, rows: 50 }, { cols: 120, rows: 32 })).toBe(6)
  })

  it('shows the browser of the person or of the agent, and the changes', () => {
    const view = (state = noBrowser, source: 'own' | 'agent' = 'own') =>
      renderToStaticMarkup(<BrowserView state={state} source={source} onSource={() => undefined} />)
    expect(view()).toContain('Conectando ao navegador')
    const linked = { ...noBrowser, linked: true }
    expect(view(linked)).toContain('A pessoa ainda não abriu uma página')
    const page = readBrowser(linked, 'own', { type: 'page', url: 'http://localhost:3000/', title: 'Loja' })
    const framed = readBrowser(page, 'own', { type: 'frame', image: 'abc' })
    expect(view(framed)).toContain('alt="Navegador da pessoa: Loja"')
    expect(view(framed)).toContain('src="data:image/jpeg;base64,abc"')
    const agent = readBrowser(linked, 'agent', {
      type: 'status',
      agent: { url: 'http://localhost:5173/', title: 'Estoque' },
    })
    expect(view(readBrowser(agent, 'agent', { type: 'frame', image: 'x' }), 'agent')).toContain(
      'Navegador do agente: Estoque',
    )
    expect(view(readBrowser(agent, 'agent', { type: 'status', agent: null }), 'agent')).toContain(
      'O agente ainda não abriu o navegador',
    )
    const changes = renderToStaticMarkup(<ChangesView diff={tomas.diff} />)
    expect(changes).toContain('src/stock.ts')
    expect(changes).toContain('+2 −1')
    expect(renderToStaticMarkup(<ChangesView diff="" />)).toContain('Nenhuma mudança nos arquivos ainda.')
  })
})

describe('practice runs', () => {
  const bianca = data.liveSessions.find((s) => s.attempt.practice) as typeof tomas

  it('reads an attempt without the flag as a real one', () => {
    const { practice: _, ...old } = tomas.attempt
    expect(liveAttemptsSchema.parse({ attempts: [old] }).attempts[0]?.practice).toBe(false)
  })

  it('marks a practice run as "Treino" in the room and the list', () => {
    const html = room(sessionOf(bianca))
    expect(html).toContain('Treino')
    expect(html).toContain('Não vale nota e não conta como tentativa.')
    expect(html).toContain('Encerrar o treino')
    expect(room(sessionOf(tomas))).not.toContain('Treino')
    const list = renderToStaticMarkup(
      <MemoryRouter>
        <LiveNowList attempts={data.liveSessions.map((s) => s.attempt)} now={now} />
      </MemoryRouter>,
    )
    expect(list).toContain('Bianca Lima')
    expect(list).toContain('Treino')
    expect(list).toMatch(/rc-h-count[^>]*>2 provas · 1 em treino</)
  })

  it('keeps practice out of the attempts and the live badge', () => {
    expect(data.codingAttempts[bianca.attempt.trialId]).toBeUndefined()
    expect(liveByTrial([bianca.attempt]).size).toBe(0)
  })
})

describe('ways into the room', () => {
  it('lists who is live on the challenges page', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <LiveNowList attempts={data.liveSessions.map((s) => s.attempt)} now={now} />
      </MemoryRouter>,
    )
    expect(html).toContain('Ao vivo agora')
    expect(html).toContain('Abrir a sala de Tomás Vieira')
    expect(html).toContain(`href="/assessments/coding/live/${exampleLiveIds.rafaelAttempt}"`)
    expect(html).toContain('faltam 32 min')
    const empty = renderToStaticMarkup(
      <MemoryRouter>
        <LiveNowList attempts={[]} now={now} />
      </MemoryRouter>,
    )
    expect(empty).toContain('Ninguém está fazendo um desafio agora.')
  })

  it('loads the live list as its heading and one line, the shape of the empty list', () => {
    const html = renderToStaticMarkup(<LiveNowLoading />)
    expect(html).toContain('Ao vivo agora')
    expect(html).toContain('role="status"')
    expect(html.match(/sk-bone/g)).toHaveLength(1)
    expect(html).not.toContain('rc-live-list')
  })

  it('puts an "Ao vivo" badge on the coding card of a live trial', () => {
    const application = data.applications.find(
      (item) => item.id === exampleIds.tomasApplication,
    ) as Application
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ApplicationView
          application={application}
          now={now}
          initialEvidence="coding"
          live={liveByTrial([tomas.attempt])}
          conversation={{
            talk: { by: 'agent' },
            canHold: true,
            onTakeOver: () => {},
            onHandBack: () => {},
            onWrite: async () => null,
          }}
          onApprove={() => {}}
          onReject={() => {}}
          onAsk={async () => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('Acompanhar ao vivo a prova de Tomás Vieira')
    expect(html).toContain(`href="/assessments/coding/live/${tomas.attempt.id}"`)
  })

  it('opens the room from the running attempt', () => {
    const application = data.applications.find(
      (item) => item.id === exampleIds.tomasApplication,
    ) as Application
    const attempts = data.codingAttempts[exampleLiveIds.tomasTrial] ?? []
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CodingAttemptsView data={{ application, attempts }} now={now} />
      </MemoryRouter>,
    )
    expect(html).toContain('A pessoa está fazendo o desafio agora.')
    expect(html).toContain('Abra a sala para ver as mudanças ao vivo.')
    expect(html).toContain(`href="/assessments/coding/live/${tomas.attempt.id}"`)
  })
})
