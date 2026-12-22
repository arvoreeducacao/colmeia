import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Application, ConversationRow, Conversations } from './api/schemas.js'
import { feature } from './feature.js'
import type { PendingHold } from './inbox-page.js'
import {
  filterConversations,
  holdChange,
  InboxView,
  keptPending,
  liveRow,
  panelName,
  preview,
  rowState,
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
  replyWaiting: false,
  waitingSince: null,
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
        onChanged={() => undefined}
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
    expect(rowState(marina, me, now).label).toBe('Esperando você')
    expect(rowState(caio, me, now).label).toBe('Esperando Paula')
    expect(rowState(lucas, me, now).label).toBe('Com a IA')
    expect(preview(lucas, me)).toBe('IA: A dinâmica fica para quinta.')
    expect(preview(marina, me)).toBe('e se eu não quiser mais entrar?')
  })

  it('puts a reply that waits for the ok with the viewer, even with the AI in the conversation', () => {
    const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString()
    const waiting = { ...lucas, replyWaiting: true, waitingSince: hoursAgo(3) }
    expect(rowState(waiting, me, now)).toEqual({ status: 'warn', label: 'Esperando seu ok há 3 h' })
    const forgotten = { ...marina, waitingSince: hoursAgo(26) }
    expect(rowState(forgotten, me, now)).toEqual({ status: 'risk', label: 'Esperando você desde ontem' })
    expect(filterConversations([waiting, marina, caio, forgotten], 'mine', me, '')).toEqual([
      forgotten,
      waiting,
      marina,
    ])
    expect(preview({ ...waiting, last: { ...waiting.last, body: '' } }, me)).toBe(
      'A primeira mensagem ainda não saiu.',
    )
    expect(filterConversations([marina, caio, waiting], 'agent', me, '')).toEqual([])
    expect(waitingOnViewer([marina, caio, waiting], me)).toBe(2)
    const held = { ...caio, replyWaiting: true }
    expect(rowState(held, me, now).label).toBe('Esperando Paula')
    expect(waitingOnViewer([held], me)).toBe(0)
    const opened = render(waiting.applicationId, { viewerId: me, conversations: [waiting] })
    expect(opened).toContain('A IA só responde Lucas depois do seu ok.')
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
    expect(rowState(taken, me, now).status).not.toBe('agent')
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
  const answer = (takenOverBy: string | null) => ({ id: lucas.applicationId, takenOverBy, takenOverAt: null })
  const shown = (row: typeof withAgent, pending: PendingHold | null, listSeq: number) => {
    const hold = shownHold(row, keptPending(pending, listSeq))
    const head = rowState(liveRow(row, hold, viewer), me, now).status
    return { holder: hold.takenOverBy, head }
  }

  it('shows my take over until the first list asked after it, then only what the server says', () => {
    const pending = { hold: answer(me), until: 3 }
    expect(shown(withAgent, pending, 2).holder).toBe(me)
    expect(shown(withAgent, pending, 2).head).not.toBe('agent')
    expect(shown(withMe, pending, 3).holder).toBe(me)
    expect(shown(withAgent, pending, 4)).toEqual({ holder: null, head: 'agent' })
  })

  it('shows my hand back until the next list, then whoever the server says took it', () => {
    const pending = { hold: answer(null), until: 5 }
    expect(shown(withMe, pending, 4).holder).toBeNull()
    expect(shown(withMe, pending, 5).holder).toBe(me)
  })

  it('ignores a list that was already on its way before my click', () => {
    expect(shown(withAgent, { hold: answer(me), until: 7 }, 6).holder).toBe(me)
  })

  it('follows the list when a colleague takes over or hands back', () => {
    expect(shown(withPaula, null, 1).holder).toBe(paula.id)
    expect(shown(withPaula, null, 1).head).not.toBe('agent')
    expect(shown(withAgent, null, 2)).toEqual({ holder: null, head: 'agent' })
  })

  it('keeps what the list says when the server refuses my action', () => {
    expect(shown(withAgent, null, 0).holder).toBeNull()
    expect(shown(withPaula, null, 0).holder).toBe(paula.id)
  })
})

describe('a take over the server refuses', () => {
  it('changes nothing and reports the failure, without reading the conversation again', async () => {
    let fetched = 0
    const result = await holdChange(
      () => Promise.reject(new Error('refused')),
      async () => {
        fetched += 1
        return {} as Application
      },
    )
    expect(result).toEqual({ ok: false })
    expect(fetched).toBe(0)
  })

  it('returns the server answer and the fresh conversation when it succeeds', async () => {
    const application = {} as Application
    const hold = { id: lucas.applicationId, takenOverBy: me, takenOverAt: null }
    expect(
      await holdChange(
        async () => hold,
        async () => application,
      ),
    ).toEqual({ ok: true, application, hold })
  })
})
