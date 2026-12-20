import { describe, expect, it } from 'vitest'
import type { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import type { Hire, HireConversationLine, RecruitingHires } from '../recruiting/hires.js'
import type { EmailFacts } from '../recruiting/mailboxes.js'
import { ChannelUnavailableError } from '../recruiting/ports.js'
import { AdmissionConversation } from './conversation.js'

const hire: Hire = {
  applicationId: 'app-1',
  candidateName: 'Marina Oliveira Santos',
  email: 'marina@example.com',
  phone: '+55 11 98888-7777',
  openingId: 'opening-1',
  openingTitle: 'Analista de Dados',
  contract: 'clt',
  teamId: null,
  hiringManagerId: 'leader-1',
  requestedBy: 'leader-1',
  peoplePartnerId: 'people-1',
  startDate: '2027-01-04',
}

const request = { id: 'request-1', status: 'running', requestedBy: 'leader-1' } as FlowRequest

const steps = [
  {
    key: 'documents',
    definition: { name: 'Pedir os documentos' },
    owner: 'agent',
    approval: 'people_team',
    assigneeId: 'people-2',
    status: 'waiting',
  },
  {
    key: 'contract',
    definition: { name: 'Mandar o contrato' },
    owner: 'agent',
    approval: null,
    assigneeId: null,
    status: 'pending',
  },
] as unknown as FlowStep[]

function setup(
  options: {
    heldBy?: string | null
    handoff?: boolean
    duplicate?: boolean
    open?: boolean
    facts?: Record<string, EmailFacts>
    mailboxOff?: boolean
  } = {},
) {
  const lines: HireConversationLine[] = [
    {
      channel: 'email',
      direction: 'outbound',
      body: 'Oi, Marina! Mande os seus documentos por este link.',
      byPerson: false,
      at: '',
    },
  ]
  const replies: string[] = []
  const replyChannels: (string | undefined)[] = []
  const received: { channel?: string; externalId: string }[] = []
  const handed: { personId: string; summary: string }[] = []
  const notices: { personId: string; text: string }[] = []
  let holder = options.heldBy ?? null
  const hires: RecruitingHires = {
    hire: async (id) => (id === hire.applicationId ? hire : undefined),
    message: async () => ({ channel: 'email' }),
    receive: async (_id, message) => {
      if (options.duplicate) return false
      received.push({ channel: message.channel, externalId: message.externalId })
      lines.push({
        channel: message.channel ?? 'whatsapp',
        direction: 'inbound',
        body: message.body,
        byPerson: false,
        at: '',
      })
      return true
    },
    conversation: async () => lines,
    heldBy: async () => holder,
    emailFacts: async (externalId) => options.facts?.[externalId] ?? null,
    reply: async (_id, text, channel) => {
      if (options.mailboxOff && channel === 'email') throw new ChannelUnavailableError('email')
      replies.push(text)
      replyChannels.push(channel)
    },
    handTo: async (_id, personId, summary) => {
      holder = personId
      handed.push({ personId, summary })
    },
  }
  const gateway = createFakeGateway({
    admission_conversation: {
      reply: options.handoff
        ? 'Entendi, Marina. Uma pessoa do time de Gente vai falar com você em breve.'
        : 'Oi, Marina! Falta só mandar os documentos pelo link.',
      handoff: options.handoff ?? false,
      reason: options.handoff
        ? 'A pessoa disse que talvez não queira mais a vaga.'
        : 'Dúvida sobre o que falta.',
    },
  })
  const conversation = new AdmissionConversation({
    hires,
    engine: {
      findOpen: async () => (options.open === false ? undefined : request),
      stepsOf: async () => steps,
    },
    core: {
      getPerson: async (id) =>
        ({ id, name: id === 'people-2' ? 'Ana Gente' : 'Outra Pessoa', status: 'active' }) as never,
    },
    gateway,
    actions: { record: async () => ({}) } as unknown as AgentActionLog,
    baseUrl: 'https://colmeia.example.com/',
    now: () => new Date('2027-01-02T12:00:00Z'),
    notify: async (personId, text) => {
      notices.push({ personId, text })
      return true
    },
    documentsLink: () => 'https://colmeia.example.com/public/admission/abc',
  })
  return { conversation, gateway, replies, replyChannels, received, handed, notices }
}

describe('the admission agent on WhatsApp', () => {
  it('answers in the context of the admission, with the steps and the documents link', async () => {
    const { conversation, gateway, replies, replyChannels, handed, notices } = setup()
    await conversation.receive('app-1', { body: 'O que falta?', externalId: 'wamid.1' })
    expect(replies).toEqual(['Oi, Marina! Falta só mandar os documentos pelo link.'])
    expect(replyChannels).toEqual(['whatsapp'])
    expect(gateway.calls[0]?.system).toContain('answering by WhatsApp')
    const prompt = gateway.calls[0]?.prompt ?? ''
    expect(prompt).toContain('Role: Analista de Dados')
    expect(prompt).toContain('- Pedir os documentos: waiting')
    expect(prompt).toContain('https://colmeia.example.com/public/admission/abc')
    expect(prompt).toContain('person: O que falta?')
    expect(handed).toEqual([])
    expect(notices).toEqual([])
  })

  it('hands the conversation to the people team person of the admission and tells her in Slack', async () => {
    const { conversation, replies, handed, notices } = setup({ handoff: true })
    await conversation.receive('app-1', {
      body: 'e se eu não quiser trabalhar com vcs?',
      externalId: 'wamid.2',
    })
    expect(replies).toEqual(['Entendi, Marina. Uma pessoa do time de Gente vai falar com você em breve.'])
    expect(handed).toEqual([
      {
        personId: 'people-2',
        summary:
          'A IA passou a conversa para Ana Gente: A pessoa disse que talvez não queira mais a vaga. A IA não escreve para esta pessoa até devolverem.',
      },
    ])
    expect(notices[0]?.personId).toBe('people-2')
    expect(notices[0]?.text).toContain('*Marina Oliveira Santos*')
    expect(notices[0]?.text).toContain('https://colmeia.example.com/admissions/request-1')
    expect(notices[0]?.text).toContain('conversa no WhatsApp')
  })

  it('stays quiet while a person holds the conversation and only tells that person', async () => {
    const { conversation, gateway, replies, notices } = setup({ heldBy: 'people-2' })
    await conversation.receive('app-1', { body: 'Oi?', externalId: 'wamid.3' })
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
    expect(notices.map((n) => n.personId)).toEqual(['people-2'])
    expect(notices[0]?.text).toContain('"Oi?"')
  })

  it('says nothing on hand back when the last message is already ours', async () => {
    const { conversation, gateway, replies } = setup()
    await conversation.resume('app-1')
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
  })

  it('answers the last message of the person after the hand back', async () => {
    const held = setup({ heldBy: 'people-2' })
    await held.conversation.receive('app-1', { body: 'Alguém aí?', externalId: 'wamid.5' })
    expect(held.replies).toEqual([])
    const back = setup()
    const lines = await back.conversation['deps'].hires.conversation('app-1')
    lines.push({ channel: 'whatsapp', direction: 'inbound', body: 'Alguém aí?', byPerson: false, at: '' })
    await back.conversation.resume('app-1')
    expect(back.replies).toEqual(['Oi, Marina! Falta só mandar os documentos pelo link.'])
    expect(back.gateway.calls[0]?.prompt).toContain('person: Alguém aí?')
  })

  it('ignores a message it already received', async () => {
    const { conversation, gateway, replies } = setup({ duplicate: true })
    await conversation.receive('app-1', { body: 'Oi?', externalId: 'wamid.1' })
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
  })
})

describe('the admission agent by e-mail', () => {
  const email = (
    body: string,
    extra: { sentAt?: string; automatic?: boolean; from?: string; sameDomain?: boolean } = {},
  ) => ({
    body,
    from: extra.from ?? 'Marina@Example.com',
    sameDomain: extra.sameDomain ?? false,
    externalId: `gmail:leader-1:t1:${body.length}`,
    channel: 'email' as const,
    sentAt: extra.sentAt ?? '2027-01-02T11:00:00Z',
    automatic: extra.automatic ?? false,
  })

  it('answers by e-mail, with the e-mail wording, in the same thread', async () => {
    const { conversation, gateway, replies, replyChannels, received } = setup()
    await conversation.receive('app-1', email('Recebi o link, obrigada.'))
    expect(received).toEqual([{ channel: 'email', externalId: 'gmail:leader-1:t1:24' }])
    expect(replies).toHaveLength(1)
    expect(replyChannels).toEqual(['email'])
    expect(gateway.calls[0]?.system).toContain('answering by e-mail')
    expect(gateway.calls[0]?.system).not.toContain('WhatsApp')
  })

  it('hands over and tells the person in Slack that the message came by e-mail', async () => {
    const { conversation, replyChannels, handed, notices } = setup({ handoff: true })
    await conversation.receive('app-1', email('Posso mudar a data de início?'))
    expect(replyChannels).toEqual(['email'])
    expect(handed.map((h) => h.personId)).toEqual(['people-2'])
    expect(notices[0]?.text).toContain('A IA passou para você a conversa por e-mail')
    expect(notices[0]?.text).not.toContain('WhatsApp')
  })

  it('only tells the person who holds the conversation, saying it came by e-mail', async () => {
    const { conversation, gateway, replies, notices } = setup({ heldBy: 'people-2' })
    await conversation.receive('app-1', email('Oi?'))
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
    expect(notices[0]?.text).toContain('escreveu por e-mail')
  })

  it('records an e-mail older than a day without answering it', async () => {
    const { conversation, gateway, replies, received } = setup()
    await conversation.receive('app-1', email('Mensagem antiga', { sentAt: '2026-12-31T09:00:00Z' }))
    expect(received).toHaveLength(1)
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
  })

  it('records an automatic reply without answering it', async () => {
    const { conversation, gateway, replies, received } = setup()
    await conversation.receive('app-1', email('Estou de férias até dia 10.', { automatic: true }))
    expect(received).toHaveLength(1)
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
  })

  it('follows the e-mail only while the admission is open', async () => {
    expect(await setup().conversation.isOpen('app-1')).toBe(true)
    expect(await setup({ open: false }).conversation.isOpen('app-1')).toBe(false)
  })

  const handBack = async (facts: Partial<EmailFacts> | null) => {
    const back = setup({
      facts: facts
        ? {
            'gmail:leader-1:t1:9': {
              from: 'marina@example.com',
              sentAt: '2027-01-02T11:00:00Z',
              automatic: false,
              sameDomain: false,
              ...facts,
            },
          }
        : {},
    })
    const lines = await back.conversation['deps'].hires.conversation('app-1')
    lines.push({
      externalId: 'gmail:leader-1:t1:9',
      channel: 'email',
      direction: 'inbound',
      body: 'Mensagem que chegou enquanto alguém estava com a conversa.',
      byPerson: false,
      at: '',
    })
    await back.conversation.resume('app-1')
    return back
  }

  it('answers an e-mail from the person on hand back, in the same thread', async () => {
    const back = await handBack({})
    expect(back.replyChannels).toEqual(['email'])
  })

  it('does not answer on hand back an out-of-office, an old e-mail or another address', async () => {
    for (const facts of [
      { automatic: true },
      { sentAt: '2026-12-31T09:00:00Z' },
      { from: 'marina.pessoal@example.org' },
      { from: 'dp@colmeia.example.com', sameDomain: true },
      null,
    ]) {
      const back = await handBack(facts)
      expect(back.gateway.calls).toEqual([])
      expect(back.replies).toEqual([])
    }
  })

  it('warns who runs the admission when the mailbox of the thread is not connected', async () => {
    const { conversation, replies, notices } = setup({ mailboxOff: true })
    await conversation.receive('app-1', email('Recebi o link.'))
    expect(replies).toEqual([])
    expect(notices.map((n) => n.personId)).toEqual(['people-2'])
    expect(notices[0]?.text).toContain('não está conectada')
  })

  it('records a reply from another address and only warns who runs the admission', async () => {
    const { conversation, gateway, replies, received, notices } = setup()
    await conversation.receive(
      'app-1',
      email('Sou eu, de outro e-mail.', { from: 'marina.pessoal@example.org' }),
    )
    expect(received).toHaveLength(1)
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
    expect(notices.map((n) => n.personId)).toEqual(['people-2'])
    expect(notices[0]?.text).toContain('não é o cadastrado')
  })

  it('leaves out a colleague of the mailbox domain who answers all, without a reply', async () => {
    const { conversation, gateway, replies, received, notices } = setup()
    await conversation.receive(
      'app-1',
      email('Marina, o exame é na quinta.', { from: 'dp@colmeia.example.com', sameDomain: true }),
    )
    expect(received).toEqual([])
    expect(gateway.calls).toEqual([])
    expect(replies).toEqual([])
    expect(notices).toEqual([])
  })

  it('treats the registered address as the person even on the mailbox domain', async () => {
    const { conversation, replies } = setup()
    await conversation.receive('app-1', email('Recebi.', { sameDomain: true }))
    expect(replies).toHaveLength(1)
  })
})
