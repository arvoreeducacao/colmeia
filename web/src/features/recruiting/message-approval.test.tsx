import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { buildExampleData } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { messageKinds } from './api/schemas.js'
import { ConversationPanel, ReplyReview, replyActionsFor, type WaitingReply } from './conversation-panel.js'
import { MessageApprovalRows, StandardApprovalForm } from './message-approval.js'

const now = new Date(2026, 11, 15, 15, 0)
const standard = { outreach: true, conversation: false, feedback: true }

const rows = (props: Partial<Parameters<typeof MessageApprovalRows>[0]> = {}) =>
  renderToStaticMarkup(<MessageApprovalRows approval={standard} onChange={() => {}} {...props} />)

const reply = (over: Partial<WaitingReply> = {}): WaitingReply => ({
  id: '4f1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e01',
  body: 'Oi, Lia. A etapa seguinte é a entrevista.',
  channel: 'whatsapp',
  windowClosed: false,
  at: now.toISOString(),
  ...over,
})

const review = (over: Partial<WaitingReply> = {}) =>
  renderToStaticMarkup(
    <ReplyReview
      name="Lia"
      reply={reply(over)}
      actions={{ approve: async () => null, discard: async () => null }}
    />,
  )

describe('who sends each kind of message', () => {
  it('names the three kinds and marks who sends each one', () => {
    const html = rows()
    for (const title of ['Primeiro contato', 'Conversa', 'Devolutiva']) expect(html).toContain(title)
    const chosen = [...html.matchAll(/aria-checked="true"[^>]*>([^<]+)</g)].map((match) => match[1])
    expect(chosen).toEqual(['Gente aprova', 'A IA manda', 'Gente aprova'])
  })

  it('says when the opening differs from the company standard', () => {
    expect(rows({ standard })).not.toContain('No padrão da empresa')
    const html = rows({ approval: { ...standard, feedback: false }, standard })
    expect(html.match(/No padrão da empresa/g)).toHaveLength(1)
  })

  it('locks the choices the person cannot change', () => {
    const locked = (html: string) => html.match(/<button[^>]*role="radio"[^>]*disabled=""/g)?.length ?? 0
    expect(locked(rows())).toBe(0)
    expect(locked(rows({ editable: ['outreach'] }))).toBe(4)
    expect(locked(rows({ busy: true }))).toBe(6)
  })

  it('starts the company settings from what is saved', () => {
    const html = renderToStaticMarkup(
      <StandardApprovalForm saved={standard} onSave={async (approval) => approval} />,
    )
    expect(html).toContain('Primeiro contato')
    expect(html).toContain('Tudo salvo')
  })

  it('keeps the opening on the standard until it chooses for itself', async () => {
    const data = buildExampleData(now)
    const client = createMockRecruitingClient({ data, now: () => now })
    const openingId = data.setups[0]?.openingId ?? ''
    expect((await client.getOpeningSetup(openingId)).messageApproval.now.conversation).toBe(true)
    await client.setMessageApproval(openingId, 'conversation', false)
    const own = (await client.getOpeningSetup(openingId)).messageApproval
    expect(own.now.conversation).toBe(false)
    expect(own.standard.conversation).toBe(true)
    await client.setMessageApproval(openingId, 'conversation', null)
    const back = (await client.getOpeningSetup(openingId)).messageApproval.now
    expect(messageKinds.map((kind) => back[kind])).toEqual([true, true, true])
  })
})

describe('the reply that waits for the ok', () => {
  it('shows the text ready to edit, with who wrote it and how it goes out', () => {
    const html = review()
    expect(html).toContain('Escrita pela IA')
    expect(html).toContain('Resposta da IA para Lia')
    expect(html).toContain('A etapa seguinte é a entrevista.</textarea>')
    expect(html).toContain('>Descartar</button>')
    expect(html).toContain('>Enviar mensagem</button>')
  })

  it('goes by e-mail when WhatsApp no longer delivers', () => {
    const html = review({ windowClosed: true })
    expect(html).toContain('O WhatsApp só entrega em até 24 horas.')
    expect(html).toContain('>Enviar por e-mail</button>')
  })

  it('takes the place of the ask box, and only for who may answer', () => {
    const panel = (replyActions?: Parameters<typeof ConversationPanel>[0]['replyActions']) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <ConversationPanel
            candidateName="Lia Prado"
            talk={{ by: 'agent' }}
            canHold
            channel="whatsapp"
            history={[]}
            now={now}
            busy={false}
            failed={false}
            onTakeOver={() => {}}
            onHandBack={() => {}}
            onWrite={async () => null}
            onAsk={async () => {}}
            reply={reply()}
            replyActions={replyActions}
          />
        </MemoryRouter>,
      )
    const mine = panel({ approve: async () => null, discard: async () => null })
    expect(mine).toContain('A IA escreveu a resposta e espera seu ok.')
    expect(mine).not.toContain('rc-ask-input')
    const other = panel()
    expect(other).not.toContain('Escrita pela IA')
    expect(other).toContain('rc-ask-input')
  })

  it('says what happened when the reply is gone or discarded', async () => {
    const notes: (string | null)[] = []
    const actions = (fail?: number) => {
      const send = async () => {
        if (fail) throw new ApiError(fail, '/reply')
      }
      return replyActionsFor({ approve: send, discard: send }, (note) => notes.push(note))
    }
    expect(await actions().approve('a', 'Oi')).toBeNull()
    expect(await actions().discard('a')).toBeNull()
    expect(notes).toEqual([null, 'Resposta descartada. Para escrever você, assuma a conversa.'])
    expect(await actions(409).approve('a', 'Oi')).toContain('esta já saiu')
    expect(await actions(500).approve('a', 'Oi')).toBe('Não deu certo. Tente de novo.')
    expect(notes).toHaveLength(2)
  })
})
