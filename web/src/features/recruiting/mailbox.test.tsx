import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { homeRedirect } from '../../shell/home.js'
import { createHttpRecruitingClient } from './api/client.js'
import { buildExampleData } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { type Mailbox, mailboxSchema, openingDetailSchema } from './api/schemas.js'
import { feature } from './feature.js'
import {
  MailboxCardView,
  MailboxNoticeView,
  MailboxPromptView,
  mailboxOutcome,
  mailboxReturnTarget,
  needsConnect,
  openedByViewer,
  safeReturnPath,
} from './mailbox.js'
import { OpeningView } from './opening-page.js'

const now = new Date('2026-12-15T15:00:00Z')
const connected: Mailbox = {
  available: true,
  connected: true,
  email: 'pessoa@example.com',
  connectedAt: '2026-12-15T14:59:30.000Z',
  needsReconnect: false,
}
const empty: Mailbox = {
  available: true,
  connected: false,
  email: null,
  connectedAt: null,
  needsReconnect: false,
}
const broken: Mailbox = { ...connected, needsReconnect: true }
const noop = () => {}
const resolved = async () => {}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('mailbox schema', () => {
  it('reads both answers of the server', () => {
    expect(mailboxSchema.parse({ available: false, connected: false })).toEqual({
      available: false,
      connected: false,
      email: null,
      connectedAt: null,
      needsReconnect: false,
    })
    expect(mailboxSchema.parse(connected)).toEqual(connected)
  })

  it('accepts an opening with or without who opened it', () => {
    const opening = buildExampleData(now).openings[0]
    expect(openingDetailSchema.parse({ ...opening, openedBy: undefined }).openedBy).toBeUndefined()
    expect(openingDetailSchema.parse({ ...opening, openedBy: null }).openedBy).toBeNull()
  })
})

describe('mailbox client', () => {
  it('reads, disconnects and points at the connect route', async () => {
    const fetchFn = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method === 'POST' ? jsonResponse({ disconnected: true }) : jsonResponse(connected),
    )
    const client = createHttpRecruitingClient(fetchFn, '/base')
    expect(await client.getMailbox()).toEqual(connected)
    expect(await client.disconnectMailbox()).toBe(true)
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][]
    expect(calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`)).toEqual([
      'GET /base/mailbox',
      'POST /base/mailbox/disconnect',
    ])
    expect(client.mailboxConnectUrl()).toBe('/base/mailbox/connect')
  })

  it('connects and disconnects in the example data', async () => {
    let stored: string | null = null
    const client = createMockRecruitingClient({
      now: () => now,
      mailbox: { get: () => stored, set: (value) => (stored = value) },
    })
    expect((await client.getMailbox()).connected).toBe(false)
    expect(client.mailboxConnectUrl()).toBe('/?mailbox=connected')
    expect(await client.getMailbox()).toMatchObject({ connected: true, connectedAt: now.toISOString() })
    expect(await client.disconnectMailbox()).toBe(true)
    expect(await client.disconnectMailbox()).toBe(false)
  })
})

describe('return from google', () => {
  it('knows every code the server sends', () => {
    expect(mailboxOutcome('connected')).toBe('connected')
    expect(mailboxOutcome('other_account')).toBe('other_account')
    expect(mailboxOutcome('anything')).toBe('unknown')
    expect(mailboxOutcome(null)).toBeNull()
  })

  it('goes back to the page that started the connection', () => {
    expect(mailboxReturnTarget('?mailbox=missing_scope', '/openings/abc')).toBe(
      '/openings/abc?mailbox=missing_scope',
    )
    expect(mailboxReturnTarget('?mailbox=connected', null)).toBe('/openings/settings?mailbox=connected')
    expect(mailboxReturnTarget('?mailbox=connected', '//evil.example')).toBe(
      '/openings/settings?mailbox=connected',
    )
    expect(mailboxReturnTarget('', '/openings/abc')).toBeNull()
    expect(safeReturnPath('/api/recruiting/mailbox/connect')).toBeNull()
    expect(safeReturnPath('https://evil.example')).toBeNull()
  })

  it('lets the home page follow the recruiting redirect', () => {
    expect(homeRedirect([feature], '?mailbox=connected')).toBe('/openings/settings?mailbox=connected')
    expect(homeRedirect([feature], '')).toBeNull()
  })

  it('shows a short message for each result', () => {
    const ok = renderToStaticMarkup(<MailboxNoticeView outcome="connected" onClose={noop} />)
    expect(ok).toContain('role="status"')
    expect(ok).toContain('Gmail conectado.')
    const wrong = renderToStaticMarkup(<MailboxNoticeView outcome="other_account" onClose={noop} />)
    expect(wrong).toContain('role="alert"')
    expect(wrong).toContain('Use a sua conta de trabalho.')
    expect(wrong).toContain('aria-label="Fechar aviso"')
  })
})

describe('mailbox card', () => {
  const render = (mailbox: Mailbox) =>
    renderToStaticMarkup(
      <MailboxCardView mailbox={mailbox} now={now} onConnect={noop} onDisconnect={resolved} />,
    )

  it('offers to connect when nothing is connected', () => {
    const html = render(empty)
    expect(html).toContain('Não conectado')
    expect(html).toContain('>Conectar</button>')
    expect(html).not.toContain('Desconectar')
  })

  it('shows the connected account and a way out', () => {
    const html = render(connected)
    expect(html).toContain('Conectado como pessoa@example.com · desde agora')
    expect(html).toContain('>Desconectar</button>')
    expect(html).not.toContain('>Conectar</button>')
  })

  it('asks to connect again when the account stopped working', () => {
    const html = render(broken)
    expect(html).toContain('A conexão caiu')
    expect(html).toContain('>Conectar de novo</button>')
    expect(html).not.toContain('Desconectar')
  })
})

describe('mailbox prompt on the opening', () => {
  it('shows only while the account is missing or broken', () => {
    expect(needsConnect(empty)).toBe(true)
    expect(needsConnect(broken)).toBe(true)
    expect(needsConnect(connected)).toBe(false)
    expect(needsConnect({ ...empty, available: false })).toBe(false)
    expect(renderToStaticMarkup(<MailboxPromptView mailbox={connected} onConnect={noop} />)).toBe('')
    const html = renderToStaticMarkup(<MailboxPromptView mailbox={empty} onConnect={noop} />)
    expect(html).toContain('As mensagens desta vaga saem do seu Gmail')
    expect(html).toContain('>Conectar Gmail</button>')
  })

  it('is meant only for the person who opened the opening', () => {
    expect(openedByViewer({ openedBy: { id: 'a', name: 'A' } }, 'a')).toBe(true)
    expect(openedByViewer({ openedBy: { id: 'a', name: 'A' } }, 'b')).toBe(false)
    expect(openedByViewer({ openedBy: null }, 'a')).toBe(false)
    expect(openedByViewer({}, 'a')).toBe(false)
  })
})

describe('opening page', () => {
  it('shows the prompt above the stages', () => {
    const opening = buildExampleData(now).openings[0]
    if (!opening) throw new Error('missing opening')
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OpeningView
          opening={opening}
          now={now}
          notice={<MailboxPromptView mailbox={empty} onConnect={noop} />}
          onDecide={noop}
          onUndo={noop}
          onAsk={resolved}
        />
      </MemoryRouter>,
    )
    expect(html).toMatch(/rc-mailbox-prompt[\s\S]*rc-stages/)
  })
})

describe('settings route', () => {
  it('loads the mailbox and the guidance with skeletons', () => {
    const html = renderSignedIn('/openings/settings', fixtureSession, [feature])
    expect(html).toMatch(/<h2 id="[^"]+">Suas contas<\/h2>/)
    expect(html).toContain('<h3>Gmail</h3>')
    expect(html).toContain('<h2>Orientação de diversidade</h2>')
    expect(html.match(/role="status"/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
