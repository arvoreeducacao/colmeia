import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openingSetupSchema } from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { WhatsAppError } from './channels/whatsapp.js'
import type { CandidateMessenger, OutboundMessage } from './ports.js'
import { RecruitingStore } from './store.js'
import { candidate, createHarness, type Harness, NOW } from './test-harness.js'

const HOUR = 60 * 60 * 1000
const FEEDBACK = 'Agradecemos a conversa. Seguimos com outras pessoas nesta vaga.'

describe.skipIf(!testDatabaseUrl)('how the devolutiva goes out', () => {
  let h: Harness
  let store: RecruitingStore
  let opening: { id: string; slug: string }
  let whatsappDown = false
  let applicants = 0
  let clock = NOW
  const sent: OutboundMessage[] = []
  const messenger: CandidateMessenger = {
    async send(message) {
      if (message.channel === 'whatsapp' && whatsappDown) {
        throw new WhatsAppError(400, 'whatsapp send failed with code 131047')
      }
      sent.push(message)
      return { externalId: `message-${sent.length}` }
    },
  }

  const setChannel = (as: string, channel: string) =>
    h.call(as, 'PUT', `/openings/${opening.id}/setup/feedback-channel`, { channel })

  const rejected = async (
    options: { phone?: string | null; wroteOnWhatsAppHoursAgo?: number } = {},
  ): Promise<string> => {
    applicants += 1
    const email = `pessoa${applicants}@example.com`
    const phone =
      options.phone === undefined ? `+55 21 98888-00${String(applicants).padStart(2, '0')}` : options.phone
    await h.apply(opening.slug, candidate(`Pessoa ${applicants}`, email, { phone }))
    const id = await h.applicationIdOf(email)
    if (options.wroteOnWhatsAppHoursAgo !== undefined) {
      const inbound = await store.addMessage({
        applicationId: id,
        channel: 'whatsapp',
        direction: 'inbound',
        body: 'Oi, tudo bem?',
        externalId: `inbound-${applicants}`,
      })
      await h.pool.query('UPDATE recruiting_messages SET sent_at = $2 WHERE id = $1', [
        inbound.id,
        new Date(NOW.getTime() - options.wroteOnWhatsAppHoursAgo * HOUR),
      ])
    }
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/reject`, {
      reason: 'Prefere vaga só remota',
    })
    return id
  }

  const send = async (id: string) => {
    const before = sent.length
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/feedback/approve`, { text: FEEDBACK })
    clock = new Date(NOW.getTime() + 10_000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(1)
    clock = NOW
    const record = (await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)).body
    const event = record.events.findLast((e: { type: string }) => e.type === 'feedback_sent')
    return {
      channels: sent.slice(before).map((message) => message.channel),
      bodies: sent.slice(before).map((message) => message.body),
      event: { summary: event.summary, data: event.data },
      stored: record.messages
        .filter((m: { direction: string }) => m.direction === 'outbound')
        .map((m: { channel: string }) => m.channel),
    }
  }

  beforeAll(async () => {
    h = await createHarness({}, { messenger, now: () => clock })
    store = new RecruitingStore(h.pool, h.vault)
    opening = await h.openOpening()
  }, 30_000)

  beforeEach(() => {
    whatsappDown = false
  })

  afterAll(async () => {
    await h.close()
  })

  it('starts on e-mail and lets the leader and the people team change it in how the opening runs', async () => {
    const setup = await h.call(people.manager, 'GET', `/openings/${opening.id}/setup`)
    expect(openingSetupSchema.parse(setup.body).feedbackChannel).toBe('email')
    expect((await setChannel(people.peer, 'whatsapp_or_email')).status).toBe(404)
    expect((await setChannel(people.manager, 'sms')).status).toBe(400)
    const changed = await setChannel(people.manager, 'whatsapp_and_email')
    expect(changed.status).toBe(200)
    expect(openingSetupSchema.parse(changed.body).feedbackChannel).toBe('whatsapp_and_email')
    expect((await setChannel(people.peopleTeam, 'email')).body.feedbackChannel).toBe('email')
  })

  it('sends only by e-mail when the opening keeps the default', async () => {
    await setChannel(people.manager, 'email')
    const id = await rejected({ wroteOnWhatsAppHoursAgo: 1 })
    expect(await send(id)).toEqual({
      channels: ['email'],
      bodies: [FEEDBACK],
      event: { summary: 'Devolutiva enviada por e-mail', data: { channels: ['email'] } },
      stored: ['email'],
    })
  })

  it('sends by WhatsApp and by e-mail when the candidate wrote on WhatsApp in the last 24 hours', async () => {
    await setChannel(people.manager, 'whatsapp_and_email')
    const id = await rejected({ wroteOnWhatsAppHoursAgo: 2 })
    const result = await send(id)
    expect(result.channels.sort()).toEqual(['email', 'whatsapp'])
    expect(result.bodies).toEqual([FEEDBACK, FEEDBACK])
    expect(result.event).toEqual({
      summary: 'Devolutiva enviada por WhatsApp e por e-mail',
      data: { channels: ['whatsapp', 'email'] },
    })
    expect(result.stored.sort()).toEqual(['email', 'whatsapp'])
  })

  it('sends only by WhatsApp when the opening prefers it and the window is open', async () => {
    await setChannel(people.manager, 'whatsapp_or_email')
    const id = await rejected({ wroteOnWhatsAppHoursAgo: 23 })
    expect(await send(id)).toEqual({
      channels: ['whatsapp'],
      bodies: [FEEDBACK],
      event: { summary: 'Devolutiva enviada por WhatsApp', data: { channels: ['whatsapp'] } },
      stored: ['whatsapp'],
    })
  })

  it('falls back to e-mail when the candidate has not written on WhatsApp in the last 24 hours', async () => {
    await setChannel(people.manager, 'whatsapp_or_email')
    const quiet = await rejected({ wroteOnWhatsAppHoursAgo: 25 })
    expect(await send(quiet)).toEqual({
      channels: ['email'],
      bodies: [FEEDBACK],
      event: {
        summary:
          'Devolutiva enviada por e-mail, porque a pessoa não escreveu no WhatsApp nas últimas 24 horas',
        data: { channels: ['email'], whatsappMissed: 'window_closed' },
      },
      stored: ['email'],
    })
    const never = await rejected()
    expect((await send(never)).event.data).toEqual({ channels: ['email'], whatsappMissed: 'window_closed' })
  })

  it('falls back to e-mail when the candidate left no phone', async () => {
    await setChannel(people.manager, 'whatsapp_or_email')
    const id = await rejected({ phone: null })
    expect(await send(id)).toEqual({
      channels: ['email'],
      bodies: [FEEDBACK],
      event: {
        summary: 'Devolutiva enviada por e-mail, porque a pessoa não deixou telefone',
        data: { channels: ['email'], whatsappMissed: 'no_phone' },
      },
      stored: ['email'],
    })
  })

  it('falls back to e-mail when WhatsApp refuses the message', async () => {
    await setChannel(people.manager, 'whatsapp_or_email')
    const preferred = await rejected({ wroteOnWhatsAppHoursAgo: 1 })
    whatsappDown = true
    expect(await send(preferred)).toEqual({
      channels: ['email'],
      bodies: [FEEDBACK],
      event: {
        summary: 'Devolutiva enviada por e-mail, porque o WhatsApp não entregou a mensagem',
        data: { channels: ['email'], whatsappMissed: 'failed' },
      },
      stored: ['email'],
    })
    await setChannel(people.manager, 'whatsapp_and_email')
    const both = await rejected({ wroteOnWhatsAppHoursAgo: 1 })
    expect(await send(both)).toMatchObject({
      channels: ['email'],
      event: {
        summary: 'Devolutiva enviada por e-mail, porque o WhatsApp não entregou a mensagem',
        data: { channels: ['email'], whatsappMissed: 'failed' },
      },
    })
  })
})
