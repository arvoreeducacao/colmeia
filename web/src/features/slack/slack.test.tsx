import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { homeRedirect } from '../../shell/home.js'
import { buildNav, navItems } from '../../shell/nav.js'
import {
  disconnectSlack,
  loadSlackConnection,
  type SlackConnection,
  type SlackResult,
  slackConnectionSchema,
  slackHomeRedirect,
  slackResult,
  slackResults,
} from './api.js'
import { connectBadge, feature } from './feature.js'
import { messages } from './messages.js'
import { connectedSinceLabel, SlackConnectionView, SlackReading, SlackResultNotice } from './slack-page.js'

const email = 'marta.quintela@example.com'
const noop = () => {}
const resolved = async () => {}

const empty: SlackConnection = { available: true, connected: false, connectedAt: null, scopes: [] }
const connected: SlackConnection = {
  available: true,
  connected: true,
  connectedAt: '2026-12-18T15:00:00.000Z',
  scopes: ['im:history'],
}
const unavailable: SlackConnection = { ...empty, available: false }

const view = (connection: SlackConnection) =>
  renderToStaticMarkup(
    <SlackConnectionView connection={connection} email={email} onConnect={noop} onDisconnect={resolved} />,
  )

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('slack connection api', () => {
  it('reads the answer of the server', () => {
    expect(slackConnectionSchema.parse({ available: false, connected: false })).toEqual({
      available: false,
      connected: false,
      connectedAt: null,
      scopes: [],
    })
    expect(slackConnectionSchema.parse(connected)).toEqual(connected)
  })

  it('loads and disconnects through the connection route', async () => {
    const fetchFn = vi.fn(async (_path: string | URL | Request, init?: RequestInit) =>
      init?.method === 'DELETE' ? jsonResponse({ disconnected: true }) : jsonResponse(connected),
    )
    vi.stubGlobal('fetch', fetchFn)
    expect(await loadSlackConnection(new AbortController().signal)).toEqual(connected)
    await disconnectSlack()
    const calls = fetchFn.mock.calls.map(([path, init]) => `${init?.method ?? 'GET'} ${String(path)}`)
    expect(calls).toEqual(['GET /api/slack/connection', 'DELETE /api/slack/connection'])
  })

  it('fails when the server refuses to disconnect', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'slack_connection_unavailable' }, 404)),
    )
    await expect(disconnectSlack()).rejects.toThrow('404')
  })
})

describe('connect request in the menu', () => {
  it('asks everyone who can connect and has not yet', () => {
    const base = { connectedAt: null, scopes: [] }
    expect(connectBadge({ ...base, available: true, connected: false })).toBe(1)
    expect(connectBadge({ ...base, available: true, connected: true })).toBeUndefined()
    expect(connectBadge({ ...base, available: false, connected: false })).toBeUndefined()
    expect(feature.nav?.[0]?.visible).toBeUndefined()
    expect(feature.nav?.[0]?.strongBadge).toBe(true)
  })
})

describe('slack return codes', () => {
  it('knows every code the server sends and ignores the rest', () => {
    for (const code of slackResults) expect(slackResult(code)).toBe(code)
    expect(slackResult('anything')).toBeNull()
    expect(slackResult('')).toBeNull()
    expect(slackResult(null)).toBeNull()
  })

  it('has a message for each code', () => {
    for (const code of slackResults) expect(messages.results[code].title).not.toBe('')
  })

  it('lets the home page forward the old return address', () => {
    expect(slackHomeRedirect('?slack=connected')).toBe('/me/slack?slack=connected')
    expect(slackHomeRedirect('')).toBeNull()
    expect(homeRedirect([feature], '?slack=access_denied')).toBe('/me/slack?slack=access_denied')
    expect(homeRedirect([feature], '')).toBeNull()
  })
})

describe('result notice', () => {
  const render = (result: SlackResult) =>
    renderToStaticMarkup(<SlackResultNotice result={result} onClose={noop} />)

  it('confirms the connection with an ok icon on a neutral notice', () => {
    const html = render('connected')
    expect(html).toContain('sl-notice ok')
    expect(html).toContain('role="status"')
    expect(html).toContain(
      '<b>Slack conectado.</b> A Colmeia passa a ler os canais públicos em que você está e as conversas diretas em que todas as pessoas conectaram, e anota o feedback que a liderança dá nas mensagens diretas.',
    )
    expect(html).toContain('aria-label="Fechar aviso"')
  })

  it.each([
    [
      'other_account',
      'Essa conta do Slack não é a sua conta de trabalho.',
      'Entre no Slack com o seu e-mail da empresa e conecte de novo.',
    ],
    ['access_denied', 'Você cancelou a conexão.', 'Nada foi lido.'],
    [
      'missing_scope',
      'O Slack não deu a permissão de leitura.',
      'Conecte de novo e aceite todas as permissões.',
    ],
    ['invalid_state', 'Não foi possível conectar o Slack.', 'Tente de novo.'],
    ['oauth_failed', 'Não foi possível conectar o Slack.', 'Tente de novo.'],
  ] as const)('shows %s as an error with an icon', (code, title, text) => {
    const html = render(code)
    expect(html).toContain('sl-notice err')
    expect(html).toContain('role="alert"')
    expect(html).toContain(`<b>${title}</b> ${text}`)
    expect(html).toContain('<svg')
  })

  it('asks to sign in again without a trailing text', () => {
    const html = render('sign_in_required')
    expect(html).toContain('<b>Entre na Colmeia e conecte de novo.</b></p>')
    expect(html).toContain('role="alert"')
  })
})

describe('connection box', () => {
  it('offers to connect when nothing is connected', () => {
    const html = view(empty)
    expect(html).toContain('Slack não conectado')
    expect(html).toContain('Conecte com a sua conta de trabalho. Você desconecta quando quiser.')
    expect(html).toContain('>Conectar meu Slack</button>')
    expect(html).not.toContain('>Desconectar</button>')
  })

  it('shows the work e-mail, the date and a way out when connected', () => {
    const html = view(connected)
    expect(html).toContain(email)
    expect(html).toContain('Conectado desde 18 de dezembro de 2026 · só leitura')
    expect(html).toContain('>Desconectar</button>')
    expect(html).not.toContain('Conectar meu Slack')
    expect(html).not.toContain('Desconectar o Slack?')
  })

  it('has no button when the connection is not available', () => {
    const html = view(unavailable)
    expect(html).toContain('A conexão com o Slack ainda não está ligada')
    expect(html).toContain('Quando ela estiver pronta, o botão de conectar aparece aqui.')
    expect(html).not.toContain('<button')
  })

  it('formats the date in Brazilian Portuguese and tolerates a missing one', () => {
    expect(connectedSinceLabel('2026-12-18T15:00:00.000Z')).toBe(
      'Conectado desde 18 de dezembro de 2026 · só leitura',
    )
    expect(connectedSinceLabel('2026-12-19T01:30:00.000Z')).toBe(
      'Conectado desde 18 de dezembro de 2026 · só leitura',
    )
    expect(connectedSinceLabel(null)).toBeNull()
    expect(connectedSinceLabel('not a date')).toBeNull()
    expect(view({ ...connected, connectedAt: null })).toContain('Conectado · só leitura')
  })

  it('asks inline with Confirmar and Cancelar, with no red button', () => {
    expect(messages.confirm.confirm).toBe('Confirmar')
    expect(messages.confirm.cancel).toBe('Cancelar')
    expect(view(connected)).not.toContain('sl-danger')
  })

  it('words the confirmation without any climate promise', () => {
    expect(messages.confirm.title).toBe('Desconectar o Slack?')
    expect(messages.confirm.text).toBe(
      'A Colmeia apaga o acesso agora e para de ler as suas conversas. Um caso de conduta já aberto continua com quem recebe o canal de escuta.',
    )
  })
})

describe('what is read', () => {
  it('lists what is read, what comes out and what never shows, in this order', () => {
    const html = renderToStaticMarkup(<SlackReading />)
    const order = [
      'O que a Colmeia lê',
      'Os canais públicos em que você está',
      'Só os que você já vê no seu Slack.',
      'Suas mensagens diretas e grupos de mensagem direta',
      'Só as conversas em que todas as pessoas também conectaram o Slack.',
      'Só leitura',
      'A Colmeia nunca escreve, apaga nem reage no seu Slack.',
      'O que sai dessa leitura',
      'Temas de clima do time',
      'Só temas que juntam 5 pessoas ou mais, sem nome e sem citação.',
      'Feedback da liderança',
      'a IA guarda só esse trecho como evidência de feedback e avaliação. Só as duas pessoas leem o trecho.',
      'Caso de conduta grave, como assédio',
      'Vai em sigilo só para quem recebe o canal de escuta, com a conversa como prova.',
      'O que nunca aparece, fora caso de conduta grave',
      'Suas mensagens para Gente ou quem administra a Colmeia',
      'O que você escreve à sua liderança. Da conversa com ela, só fica o feedback que ela dá a você',
      'Conversa inteira, fora a prova de um caso de conduta',
      'Conversa com alguém que não conectou o Slack',
      'Canais privados',
    ]
    const at = order.map((text) => html.indexOf(text))
    expect(at.every((index) => index >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(html).not.toContain('públicos ou privados')
    expect(html).not.toContain('Sim')
  })

  it('has no choice to make on the page', () => {
    expect(view(connected)).not.toContain('clima')
    expect(view(connected)).not.toContain('radiogroup')
  })
})

describe('slack route', () => {
  it('shows the page with the reading block while the connection loads', () => {
    const html = renderSignedIn('/me/slack', fixtureSession, [feature])
    expect(html).toContain('<h1>Meu Slack</h1>')
    expect(html).toContain('role="status"')
    expect(html).toContain('O que a Colmeia lê')
    expect(html).toContain('O que nunca aparece')
  })

  it('shows the result that came back in the address', () => {
    const html = renderSignedIn('/me/slack?slack=other_account', fixtureSession, [feature])
    expect(html).toContain('Essa conta do Slack não é a sua conta de trabalho.')
    expect(html).toContain('role="alert"')
  })

  it('ignores a value it does not know', () => {
    const html = renderSignedIn('/me/slack?slack=whatever', fixtureSession, [feature])
    expect(html).not.toContain('sl-notice')
  })

  it('sits in the Eu menu right after Meus dados', () => {
    const profile = {
      id: 'profile',
      routes: [],
      nav: [
        { slot: 'payslips' as const, to: '/me/payslips' },
        { slot: 'my_data' as const, to: '/me/data' },
      ],
    }
    const nav = buildNav([feature, profile], fixtureSession)
    expect(navItems(nav, 'me').map((item) => item.label)).toEqual(['Meus dados', 'Meu Slack', 'Holerites'])
  })
})
