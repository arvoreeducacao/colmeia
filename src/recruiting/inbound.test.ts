import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

const whatsapp = {
  token: 'test-token',
  phoneNumberId: '111',
  appSecret: 'test-secret',
  verifyToken: 'test-verify',
  graphUrl: 'https://graph.example.test/v25.0',
}

const webhookBody = (id: string, from: string, text: string, phoneNumberId = '111') =>
  JSON.stringify({
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: phoneNumberId },
              messages: [{ id, from, type: 'text', text: { body: text } }],
            },
          },
        ],
      },
    ],
  })

describe.skipIf(!testDatabaseUrl)('candidate replies arriving from the real channels', () => {
  let h: Harness
  let openingId: string
  const ids: Record<string, string> = {}

  const post = (body: string, secret = 'test-secret') =>
    h.app.request('/hooks/whatsapp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
      },
      body,
    })

  beforeAll(async () => {
    h = await createHarness({}, { whatsapp })
    const opening = await h.openOpening()
    openingId = opening.id
    for (const [key, body] of Object.entries({
      camila: candidate('Camila Souza', 'camila@example.com'),
      leo: candidate('Leo Reis', 'leo@example.com', { phone: null }),
      nina: candidate('Nina Lopes', 'nina@example.com', { phone: '+55 11 97777-1234' }),
    })) {
      await h.apply(opening.slug, body)
      ids[key] = await h.applicationIdOf(body.email)
    }
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('opens a WhatsApp conversation with the approved template, since the candidate never wrote', () => {
    const first = h.messenger.sent.find((m) => m.channel === 'whatsapp')
    expect(first?.template).toEqual({
      name: 'recruiting_first_contact',
      language: 'pt_BR',
      params: ['Camila', 'SDR Júnior'],
    })
    expect(first?.body).toContain('Oi, Camila! Aqui é do recrutamento da Colmeia')
    expect(h.messenger.sent.find((m) => m.channel === 'email')?.template).toBeUndefined()
  })

  it('answers the verification of the webhook only with the right token', async () => {
    const ok = await h.app.request(
      '/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=42',
    )
    expect(await ok.text()).toBe('42')
    expect(
      (await h.app.request('/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42'))
        .status,
    ).toBe(403)
  })

  it('takes a signed reply, finds the candidate by phone and lets the agent answer in free text', async () => {
    expect((await post(webhookBody('wamid.1', '5521999990000', 'Topo a faixa'), 'wrong')).status).toBe(403)
    const before = h.messenger.sent.length
    const response = await post(webhookBody('wamid.1', '552199990000', 'Topo a faixa'))
    expect(await response.json()).toEqual({ received: 1 })
    const reply = h.messenger.sent.slice(before)
    expect(reply.map((m) => [m.channel, m.template])).toEqual([
      ['whatsapp', undefined],
      ['whatsapp', undefined],
    ])
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${ids.camila}/record`)
    expect(record.body.messages.find((m: { body: string }) => m.body === 'Topo a faixa')).toMatchObject({
      direction: 'inbound',
      externalId: 'wamid.1',
    })
    expect(record.body.application.stage).toBe('people_interview')
    const again = h.messenger.sent.length
    await post(webhookBody('wamid.1', '552199990000', 'Topo a faixa'))
    await post(webhookBody('wamid.10', '552199990000', 'Outro número da empresa', '222'))
    expect(h.messenger.sent.length).toBe(again)
  })

  it('answers a number it does not know, at most twice a day, without storing the message', async () => {
    const before = h.messenger.sent.length
    for (const [index, text] of ['Quem é?', 'Oi?', 'Alô?'].entries()) {
      await post(webhookBody(`wamid.stranger.${index}`, '5511988887777', text))
    }
    const sent = h.messenger.sent.slice(before)
    expect(sent.map((m) => [m.channel, m.to, m.template])).toEqual([
      ['whatsapp', '5511988887777', undefined],
      ['whatsapp', '5511988887777', undefined],
    ])
    expect(sent[0]?.body).toContain('processos seletivos e admissões')
    const prompt = h.gateway.calls.findLast((c) => c.feature === 'recruiting.stranger_reply')?.prompt
    expect(prompt).toContain('Oi?')
  })

  it('still answers a candidate who writes during a stage run by a person, about the process only', async () => {
    const before = h.messenger.sent.length
    const calls = h.gateway.calls.length
    await post(webhookBody('wamid.2', '552199990000', 'Posso sim'))
    expect(h.messenger.sent.slice(before).map((m) => [m.channel, m.template])).toEqual([
      ['whatsapp', undefined],
    ])
    const prompt = h.gateway.calls.slice(calls).find((c) => c.feature === 'recruiting.conversation')?.prompt
    expect(prompt).toContain('A person from the team runs the stage')
    expect(prompt).toContain('It is scheduled for')
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${ids.camila}/record`)
    expect(record.body.application.stage).toBe('people_interview')
    expect(record.body.application.status).toBe('active')
  })

  it('books with the interview template when the candidate never wrote, so the time still arrives', async () => {
    await h.call(people.peopleTeam, 'POST', `/applications/${ids.nina}/move`, { stage: 'people_interview' })
    const before = h.messenger.sent.length
    const booked = await h.call(people.peopleTeam, 'POST', `/applications/${ids.nina}/interviews`, {})
    expect(booked.status).toBe(201)
    const [sent] = h.messenger.sent.slice(before)
    expect(sent?.template?.name).toBe('recruiting_interview_time')
    expect(sent?.template?.params.slice(0, 3)).toEqual(['Nina', 'Dinâmica', 'SDR Júnior'])
    expect(sent?.body).toContain('está marcada para')
  })

  it('tells the candidate the new time when the interview moves in the calendar, only once', async () => {
    const [interview] = await h.recruiting.store.listInterviews(ids.camila)
    if (!interview) throw new Error('no interview')
    const startsAt = new Date(Date.parse(interview.startsAt) + 2 * 3600_000).toISOString()
    const endsAt = new Date(Date.parse(interview.endsAt) + 2 * 3600_000).toISOString()
    h.calendar.move(interview.calendarEventId, startsAt, endsAt)
    const before = h.messenger.sent.length
    await h.recruiting.conversation.syncInterviewTimes()
    await h.recruiting.conversation.syncInterviewTimes()
    const sent = h.messenger.sent.slice(before).filter((m) => m.body.includes('mudou de horário'))
    expect(sent).toHaveLength(1)
    expect(sent[0]?.body).toContain('mudou de horário: agora é')
    const [moved] = await h.recruiting.store.listInterviews(ids.camila)
    expect(moved?.startsAt).toBe(startsAt)
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${ids.camila}/record`)
    expect(record.body.events.map((e: { type: string }) => e.type)).toContain('interview_rescheduled')
  })

  it('reminds the candidate once on the day before the interview', async () => {
    const [interview] = await h.recruiting.store.listInterviews(ids.nina)
    if (!interview) throw new Error('no interview')
    const now = h.recruiting.context.now().getTime()
    const startsAt = new Date(now + 3 * 3600_000).toISOString()
    const endsAt = new Date(now + 4 * 3600_000).toISOString()
    h.calendar.move(interview.calendarEventId, startsAt, endsAt)
    await h.recruiting.conversation.syncInterviewTimes()
    await h.recruiting.conversation.syncInterviewTimes()
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${ids.nina}/record`)
    expect(record.body.events.filter((e: { type: string }) => e.type === 'interview_reminded')).toHaveLength(
      1,
    )
  })

  it('notices an interview cancelled in the calendar and asks who interviews to book it again', async () => {
    const [interview] = await h.recruiting.store.listInterviews(ids.camila)
    if (!interview) throw new Error('no interview')
    h.calendar.cancel(interview.calendarEventId)
    await h.recruiting.conversation.syncInterviewTimes()
    const [after] = await h.recruiting.store.listInterviews(ids.camila)
    expect(after?.status).toBe('cancelled')
    const detail = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}`)
    const book = detail.body.decisions.find((d: { title: string }) => d.title === 'Marcar Dinâmica de Camila')
    expect(book).toBeDefined()
    const leader = await h.call(people.manager, 'GET', `/openings/${openingId}`)
    expect(leader.body.decisions.some((d: { title: string }) => d.title.startsWith('Marcar Dinâmica'))).toBe(
      false,
    )
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${book.id}`, { optionId: 'book' })
    expect(decided.status).toBeLessThan(300)
    const interviews = await h.recruiting.store.listInterviews(ids.camila)
    expect(interviews.filter((i) => i.status === 'scheduled')).toHaveLength(1)
    const again = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}`)
    expect(again.body.decisions.some((d: { title: string }) => d.title === 'Marcar Dinâmica de Camila')).toBe(
      false,
    )
  })
})
