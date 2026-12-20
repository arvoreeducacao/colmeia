import { describe, expect, it } from 'vitest'
import { createRecruitingHires, HireUnreachableError } from './hires.js'
import { createFakeMessenger } from './ports.js'
import type { RecruitingStore } from './store.js'
import type { CandidateMessage } from './types.js'

const now = new Date('2027-03-01T12:00:00Z')

function setup(options: {
  phone: boolean
  inbound?: string
  failEmail?: boolean
  history?: Partial<CandidateMessage>[]
}) {
  const added: { channel: string; body: string; direction?: string }[] = []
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
      options.history ??
      (options.inbound ? [{ channel: 'whatsapp', direction: 'inbound', sentAt: options.inbound }] : []),
    hasMessage: async () => false,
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

  it('keeps the channel of a reply that came by e-mail', async () => {
    const { hires, added } = setup({ phone: true })
    expect(
      await hires.receive('app', { body: 'Recebi, obrigada.', externalId: 'gmail:p:t:m2', channel: 'email' }),
    ).toBe(true)
    expect(await hires.receive('app', { body: 'Oi', externalId: 'wamid.1' })).toBe(true)
    expect(added.map((m) => [m.channel, m.direction])).toEqual([
      ['email', 'inbound'],
      ['whatsapp', 'inbound'],
    ])
  })

  it('answers by e-mail in the same thread, from the mailbox that owns the thread', async () => {
    const { hires, sent, added } = setup({
      phone: true,
      history: [
        {
          channel: 'email',
          direction: 'outbound',
          externalId: 'gmail:outra-dona:t1:m1',
          sentAt: '2027-02-28T10:00:00Z',
        },
        {
          channel: 'email',
          direction: 'inbound',
          externalId: 'gmail:outra-dona:t1:m2',
          sentAt: '2027-03-01T10:00:00Z',
        },
      ],
    })
    await hires.reply('app', 'Oi, Bianca! Falta só o comprovante.', 'email')
    expect(sent).toEqual([
      expect.objectContaining({
        channel: 'email',
        to: 'bianca@example.org',
        senderId: 'outra-dona',
        thread: 'gmail:outra-dona:t1:m2',
        body: 'Oi, Bianca! Falta só o comprovante.',
      }),
    ])
    expect(added.at(-1)).toMatchObject({ channel: 'email', direction: 'outbound' })
  })

  it('does not start a new e-mail when there is no thread to answer', async () => {
    const { hires, sent } = setup({ phone: false })
    await expect(hires.reply('app', 'Oi', 'email')).rejects.toBeInstanceOf(HireUnreachableError)
    expect(sent).toEqual([])
  })

  it('still answers on WhatsApp by default', async () => {
    const { hires, sent } = setup({ phone: true })
    await hires.reply('app', 'Oi, Bianca!')
    expect(sent.map((m) => [m.channel, m.to])).toEqual([['whatsapp', '+55 11 98888-7777']])
  })
})
