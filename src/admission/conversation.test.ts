import { describe, expect, it } from 'vitest'
import type { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import type { Hire, HireConversationLine, RecruitingHires } from '../recruiting/hires.js'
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

function setup(options: { heldBy?: string | null; handoff?: boolean; duplicate?: boolean } = {}) {
  const lines: HireConversationLine[] = [
    {
      direction: 'outbound',
      body: 'Oi, Marina! Mande os seus documentos por este link.',
      byPerson: false,
      at: '',
    },
  ]
  const replies: string[] = []
  const handed: { personId: string; summary: string }[] = []
  const notices: { personId: string; text: string }[] = []
  let holder = options.heldBy ?? null
  const hires: RecruitingHires = {
    hire: async (id) => (id === hire.applicationId ? hire : undefined),
    message: async () => ({ channel: 'email' }),
    receive: async (_id, message) => {
      if (options.duplicate) return false
      lines.push({ direction: 'inbound', body: message.body, byPerson: false, at: '' })
      return true
    },
    conversation: async () => lines,
    heldBy: async () => holder,
    reply: async (_id, text) => {
      replies.push(text)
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
      findOpen: async () => request,
      stepsOf: async () => steps,
    },
    core: {
      getPerson: async (id) =>
        ({ id, name: id === 'people-2' ? 'Ana Gente' : 'Outra Pessoa', status: 'active' }) as never,
    },
    gateway,
    actions: { record: async () => ({}) } as unknown as AgentActionLog,
    baseUrl: 'https://colmeia.example.com/',
    notify: async (personId, text) => {
      notices.push({ personId, text })
      return true
    },
    documentsLink: () => 'https://colmeia.example.com/public/admission/abc',
  })
  return { conversation, gateway, replies, handed, notices }
}

describe('the admission agent on WhatsApp', () => {
  it('answers in the context of the admission, with the steps and the documents link', async () => {
    const { conversation, gateway, replies, handed, notices } = setup()
    await conversation.receive('app-1', { body: 'O que falta?', externalId: 'wamid.1' })
    expect(replies).toEqual(['Oi, Marina! Falta só mandar os documentos pelo link.'])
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
    lines.push({ direction: 'inbound', body: 'Alguém aí?', byPerson: false, at: '' })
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
