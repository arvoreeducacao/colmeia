import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { ConversationRow, Conversations } from './api/schemas.js'
import { feature } from './feature.js'
import {
  filterConversations,
  InboxView,
  liveRow,
  panelName,
  preview,
  rowState,
  keptPending,
  shownHold,
  waitingOnViewer,
} from './inbox-page.js'

const me = fixtureSession.person.id
const paula = { id: '2b1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e61', name: 'Paula Mendes' }
const now = new Date('2026-12-18T20:30:00Z')

const row = (over: Partial<ConversationRow> & { applicationId: string }): ConversationRow => ({
  openingId: '9d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e62',
  candidateName: 'Marina Oliveira',
  openingTitle: 'Analista de Dados',
  stage: 'conversation',
  status: 'active',
  hold: null,
  last: { body: 'Oi!', direction: 'inbound', channel: 'whatsapp', by: null, at: '2026-12-18T20:19:00.000Z' },
  unanswered: 0,
  admission: null,
  ...over,
})

const marina = row({
  applicationId: '0a1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e70',
  status: 'hired',
  hold: { by: { id: me, name: 'Marta Quintela' }, at: '2026-12-18T20:19:00.000Z' },
  last: {
    body: 'e se eu não quiser mais entrar?',
    direction: 'inbound',
    channel: 'whatsapp',
    by: null,
    at: '2026-12-18T20:19:00.000Z',
  },
  unanswered: 1,
  admission: { requestId: 'r1', steps: [{ key: 'documents', name: 'Documentos', status: 'waiting' }] },
})
const caio = row({
  applicationId: '0a1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e71',
  candidateName: 'Caio Ferreira',
  hold: { by: paula, at: null },
  unanswered: 2,
})
const lucas = row({
  applicationId: '0a1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e72',
  candidateName: 'Lucas Rocha',
  last: {
    body: 'A dinâmica fica para quinta.',
    direction: 'outbound',
    channel: 'whatsapp',
    by: null,
    at: '2026-12-17T12:00:00.000Z',
  },
})
const data: Conversations = { viewerId: me, conversations: [marina, caio, lucas] }

const render = (selectedId: string | null = null, conversations = data) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <InboxView
        data={conversations}
        viewer={{ id: me, name: 'Marta Quintela' }}
        canHold
        selectedId={selectedId}
        onChanged={() => {}}
        now={now}
      />
    </MemoryRouter>,
  )

describe('the conversations inbox', () => {
  it('splits conversations by who holds them, and counts only what waits on the viewer', () => {
    const names = (tab: 'mine' | 'agent' | 'all', query = '') =>
      filterConversations(data.conversations, tab, me, query).map((item) => item.candidateName)
    expect(names('mine')).toEqual(['Marina Oliveira'])
    expect(names('agent')).toEqual(['Lucas Rocha'])
    expect(names('all')).toHaveLength(3)
    expect(names('all', 'dinamica')).toEqual(['Lucas Rocha'])
    expect(waitingOnViewer(data.conversations, me)).toBe(1)
  })

  it('says whose turn it is and who wrote the last message', () => {
    expect(rowState(marina, me).label).toBe('Esperando você')
    expect(rowState(caio, me).label).toBe('Esperando Paula')
    expect(rowState(lucas, me).label).toBe('Com a IA')
    expect(preview(lucas, me)).toBe('IA: A dinâmica fica para quinta.')
    expect(preview(marina, me)).toBe('e se eu não quiser mais entrar?')
  })

  it('opens on the viewer tab and shows the unread badge only on their conversations', () => {
    const html = render()
    expect(html).toContain('Escolha uma conversa')
    expect(html).toContain('Marina Oliveira')
    expect(html).not.toContain('Caio Ferreira')
    expect(html).toContain('1 mensagem sem resposta')
  })

  it('opens no conversation until the viewer picks one, and says what waits in the empty side', () => {
    const html = render()
    expect(html).not.toContain('ib-conversation')
    expect(html).not.toContain('class="ib open"')
    expect(html).toContain('<p class="ib-pick-counts">1 esperando você · 1 com a IA</p>')
    const opened = render(data.conversations[0]?.applicationId ?? null)
    expect(opened).toContain('class="ib open"')
    expect(opened).toContain('ib-head-back')
    expect(opened.match(/<header class="ib-head">/g)).toHaveLength(1)
    expect(opened).toContain('aria-label="Devolver para a IA"')
    expect(opened).not.toContain('rc-talk-head')
  })

  it('shows a full empty state when nobody wrote yet', () => {
    const html = render(null, { viewerId: me, conversations: [] })
    expect(html).toContain('Nenhuma conversa no WhatsApp ainda')
  })

  it('adds Conversas to the people team menu', () => {
    expect(renderSignedIn('/conversations', fixtureSession, [feature])).toContain('href="/conversations"')
  })
})

describe('the hold shown in the head', () => {
  const viewer = { id: me, name: 'Marta Quintela' }
  it('follows the thread right after taking over, before the list refreshes', () => {
    const taken = liveRow(marina, { id: marina.applicationId, takenOverBy: me, takenOverAt: null }, viewer)
    expect(taken.hold?.by.id).toBe(me)
    expect(rowState(taken, me).status).not.toBe('agent')
  })
  it('goes back to the agent right after handing back', () => {
    expect(
      liveRow(caio, { id: caio.applicationId, takenOverBy: null, takenOverAt: null }, viewer).hold,
    ).toBeNull()
  })
  it('keeps the row as it is when the thread agrees with it', () => {
    expect(
      liveRow(lucas, { id: lucas.applicationId, takenOverBy: paula.id, takenOverAt: null }, viewer),
    ).toBe(lucas)
  })
})

describe('the steps toggle name', () => {
  it('does not repeat the label on a row with no admission', () => {
    expect(panelName(row({ applicationId: '0a1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e79' }))).not.toContain(' · ')
    expect(panelName(marina)).toMatch(/^Etapas 0\/1 · /)
  })
})

describe('the hold the open conversation shows', () => {
  const viewer = { id: me, name: 'Marta Quintela' }
  const withAgent = { ...lucas, hold: null }
  const withPaula = { ...lucas, hold: { by: paula, at: null } }
  const withMe = { ...lucas, hold: { by: viewer, at: null } }
  const tookOver = { hold: { id: lucas.applicationId, takenOverBy: me, takenOverAt: null }, listHolder: null }

  it('shows my take over from the server answer until the list catches up', () => {
    expect(shownHold(withAgent, tookOver).takenOverBy).toBe(me)
    expect(shownHold(withMe, tookOver).takenOverBy).toBe(me)
  })

  it('follows the list when a colleague takes over while the conversation is open', () => {
    const hold = shownHold(withPaula, null)
    expect(hold.takenOverBy).toBe(paula.id)
    expect(rowState(liveRow(withPaula, hold, viewer), me).status).not.toBe('agent')
    expect(shownHold(withPaula, tookOver).takenOverBy).toBe(paula.id)
  })

  it('follows the list when a colleague hands back while the conversation is open', () => {
    expect(shownHold(withAgent, null).takenOverBy).toBeNull()
    expect(rowState(liveRow(withAgent, shownHold(withAgent, null), viewer), me).status).toBe('agent')
  })

  it('forgets my answer once the list moves, so a later hand back shows the agent', () => {
    let pending: typeof tookOver | null = tookOver
    const shown = (row: typeof withAgent) => {
      pending = keptPending(pending, row)
      return shownHold(row, pending).takenOverBy
    }
    expect(shown(withAgent)).toBe(me)
    expect(shown(withMe)).toBe(me)
    expect(shown(withPaula)).toBe(paula.id)
    expect(shown(withAgent)).toBeNull()
  })

  it('keeps what the list says when the server refuses my action', () => {
    expect(shownHold(withAgent, null).takenOverBy).toBeNull()
    expect(shownHold(withPaula, null).takenOverBy).toBe(paula.id)
  })
})
