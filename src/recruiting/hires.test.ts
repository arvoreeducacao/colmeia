import { describe, expect, it } from 'vitest'
import { createRecruitingHires } from './hires.js'
import { createFakeMessenger } from './ports.js'
import type { RecruitingStore } from './store.js'
import type { CandidateMessage } from './types.js'

const now = new Date('2027-03-01T12:00:00Z')

function setup(options: { phone: boolean; inbound?: string; failEmail?: boolean }) {
  const added: { channel: string; body: string }[] = []
  const store = {
    getApplication: async () => ({ id: 'app', openingId: 'op', candidateId: 'cand', status: 'hired' }),
    getOpening: async () => ({
      id: 'op',
      title: 'Analista',
      requestedBy: 'gente',
      draft: null,
      flowTemplate: 'direct_hire',
    }),
    getCandidate: async () => ({ id: 'cand', name: 'Bianca Prado', hasPhone: options.phone }),
    readCandidateContact: async (_reader: unknown, _id: string, field: string) =>
      field === 'email' ? 'bianca@example.org' : '+55 11 98888-7777',
    listMessages: async (): Promise<Partial<CandidateMessage>[]> =>
      options.inbound ? [{ channel: 'whatsapp', direction: 'inbound', sentAt: options.inbound }] : [],
    addMessage: async (input: { channel: string; body: string }) => {
      added.push(input)
    },
    directHireFacts: async () => ({ contract: 'pj', positionId: 'pos', startDate: '2027-04-05' }),
  } as unknown as RecruitingStore
  const fake = createFakeMessenger()
  const messenger = {
    send: async (message: Parameters<typeof fake.send>[0]) => {
      if (options.failEmail && message.channel === 'email') throw new Error('mailbox down')
      return fake.send(message)
    },
  }
  return { hires: createRecruitingHires({ store, messenger, now: () => now }), sent: fake.sent, added }
}

const whatsapp = {
  text: 'Oi, Bianca! Mande os documentos: https://link',
  template: { name: 'admission_documents', language: 'pt_BR', params: ['Bianca', 'https://link'] },
}

describe('messages to a hire', () => {
  it('sends the e-mail and the WhatsApp template when the person has a phone', async () => {
    const { hires, sent } = setup({ phone: true })
    const result = await hires.message('app', { subject: 'Documentos', body: 'Corpo', whatsapp })
    expect(result).toEqual({ channel: 'email', whatsapp: true })
    expect(sent.map((message) => [message.channel, message.template?.name ?? null])).toEqual([
      ['email', null],
      ['whatsapp', 'admission_documents'],
    ])
  })

  it('writes plain text on WhatsApp while the person answered in the last day', async () => {
    const { hires, sent } = setup({ phone: true, inbound: '2027-03-01T08:00:00Z' })
    await hires.message('app', {
      subject: 'Documentos',
      body: 'Corpo',
      whatsapp: { ...whatsapp, template: null },
    })
    expect(sent.at(-1)).toMatchObject({ channel: 'whatsapp', body: whatsapp.text })
    expect(sent.at(-1)?.template).toBeUndefined()
  })

  it('keeps to the e-mail when there is no approved template and the window is closed', async () => {
    const { hires, sent } = setup({ phone: true })
    await hires.message('app', {
      subject: 'Documentos',
      body: 'Corpo',
      whatsapp: { ...whatsapp, template: null },
    })
    expect(sent.map((message) => message.channel)).toEqual(['email'])
  })

  it('still reaches the person on WhatsApp when the e-mail fails', async () => {
    const { hires } = setup({ phone: true, failEmail: true })
    expect(await hires.message('app', { subject: 'Documentos', body: 'Corpo', whatsapp })).toEqual({
      channel: 'whatsapp',
      whatsapp: true,
    })
  })

  it('reads the contract, role and first day of a direct hire from the opening', async () => {
    const { hires } = setup({ phone: false })
    expect(await hires.hire('app')).toMatchObject({
      contract: 'pj',
      positionId: 'pos',
      startDate: '2027-04-05',
    })
  })
})
