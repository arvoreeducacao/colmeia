import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { defaultWorkingHours, formatLocal } from './slots.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe('interview time for people', () => {
  it('shows the slot in local time', () => {
    expect(formatLocal('2026-12-17T12:00:00.000Z', defaultWorkingHours)).toBe('17/12 às 09h')
    expect(formatLocal('2026-12-17T12:30:00.000Z', defaultWorkingHours)).toBe('17/12 às 09h30')
  })
})

describe.skipIf(!testDatabaseUrl)('the agent talks to candidates and books interviews', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    h = await createHarness({
      [people.peopleTeam]: [{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T21:00:00Z' }],
    })
    opening = await h.openOpening()
    for (const [key, body] of Object.entries({
      camila: candidate('Camila Souza', 'camila@example.com'),
      leo: candidate('Leo Reis', 'leo@example.com', { phone: null }),
    })) {
      await h.apply(opening.slug, body)
      ids[key] = await h.applicationIdOf(body.email)
    }
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('starts the conversation with who passes the screening, on WhatsApp or by e-mail', () => {
    expect(h.messenger.sent.map((m) => [m.channel, m.to])).toEqual([
      ['whatsapp', '+55 21 99999-0000'],
      ['email', 'leo@example.com'],
    ])
    const prompt = h.gateway.calls.find((c) => c.feature === 'recruiting.conversation')?.prompt ?? ''
    expect(prompt).toContain('Published pay: BRL 2000 to 2600 per month plus commission.')
  })

  it('takes a request about one candidate from the people team and acts on it in the conversation', async () => {
    const id = ids.leo as string
    expect(
      (await h.call(people.manager, 'POST', `/applications/${id}/requests`, { text: 'Pergunte do inglês' }))
        .status,
    ).toBe(403)
    const before = h.messenger.sent.length
    const asked = await h.call(people.peopleTeam, 'POST', `/applications/${id}/requests`, {
      text: 'Pergunte se pode começar em janeiro',
    })
    expect(asked.status).toBe(202)
    expect(h.messenger.sent.slice(before).map((m) => m.to)).toEqual(['leo@example.com'])
    const prompt = h.gateway.calls.filter((c) => c.feature === 'recruiting.conversation').at(-1)?.prompt ?? ''
    expect(prompt).toContain('Pergunte se pode começar em janeiro')
  })

  it('moves the candidate on when pay and schedule fit, and books the interview crossing the agendas', async () => {
    const id = ids.camila as string
    expect(
      (
        await h.call(people.manager, 'POST', `/applications/${id}/messages/inbound`, {
          channel: 'whatsapp',
          body: 'oi',
        })
      ).status,
    ).toBe(403)
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    const page = await h.call(people.manager, 'GET', `/applications/${id}/record`)
    expect(page.body.application.stage).toBe('people_interview')
    expect(page.body.interviews).toEqual([
      expect.objectContaining({
        stage: 'people_interview',
        startsAt: '2026-12-17T12:00:00.000Z',
        interviewerIds: [people.peopleTeam],
      }),
    ])
    expect(h.calendar.events[0]).toMatchObject({
      guestEmails: ['camila@example.com'],
      attendeePersonIds: [people.peopleTeam],
    })
    expect(page.body.messages.map((m: { direction: string }) => m.direction)).toEqual([
      'outbound',
      'inbound',
      'outbound',
      'outbound',
    ])
    expect(page.body.messages.at(-1).body).toContain('17/12 às 09h')
    expect(page.body.events.map((e: { type: string }) => e.type)).toEqual([
      'applied',
      'screened',
      'moved',
      'interview_scheduled',
    ])
  })

  it('lets the leader pick a free slot in their own agenda for their stage', async () => {
    const id = ids.camila as string
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'leader_interview' })
    const slots = await h.call(people.manager, 'GET', `/applications/${id}/slots`)
    expect(slots.body.interviewers).toEqual([people.manager])
    expect(slots.body.slots[0].startsAt).toBe('2026-12-16T15:00:00.000Z')
    const booked = await h.call(people.manager, 'POST', `/applications/${id}/interviews`, {
      startsAt: slots.body.slots[1].startsAt,
    })
    expect(booked.status).toBe(201)
    expect(booked.body.interview.startsAt).toBe(slots.body.slots[1].startsAt)
    expect(
      (
        await h.call(people.manager, 'POST', `/applications/${id}/interviews`, {
          startsAt: '2026-12-16T03:00:00Z',
        })
      ).status,
    ).toBe(409)
  })

  it('ends the conversation with a reason when the job does not fit, and leaves the feedback for the batch', async () => {
    const id = ids.leo as string
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'email',
      body: 'Só posso remoto.',
    })
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)
    expect(page.body.application).toMatchObject({
      status: 'rejected',
      rejectedStage: 'conversation',
      rejectionReason: 'Só pode trabalhar remoto.',
      rejectedByAgent: true,
      feedbackStatus: 'pending',
    })
  })
})
