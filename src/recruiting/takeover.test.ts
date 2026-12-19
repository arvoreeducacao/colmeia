import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applicationSchema } from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe.skipIf(!testDatabaseUrl)('the people team takes over a candidate conversation', () => {
  let h: Harness
  let slug: string
  let ana: string

  const conversationCalls = () =>
    h.gateway.calls.filter((c) => c.feature === 'recruiting.conversation').length
  const record = async (id: string) =>
    (await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)).body

  beforeAll(async () => {
    h = await createHarness()
    ;({ slug } = await h.openOpening())
    await h.apply(slug, candidate('Ana Lima', 'ana@example.org'))
    ana = await h.applicationIdOf('ana@example.org')
    await h.recruiting.screening.screenPending()
    await h.recruiting.conversation.receiveMessage(ana, {
      channel: 'whatsapp',
      body: 'Oi! Qual é o horário?',
    })
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('lets only the people team take over', async () => {
    expect((await h.call(people.manager, 'POST', `/applications/${ana}/takeover`)).status).toBe(403)
    const taken = await h.call(people.peopleTeam, 'POST', `/applications/${ana}/takeover`)
    expect(taken.status).toBe(200)
    expect(taken.body.application).toMatchObject({ takenOverBy: people.peopleTeam, status: 'active' })
    const events = (await record(ana)).events.map((e: { type: string; summary: string }) => e.summary)
    expect(events).toContain('Thaliny assumiu a conversa. A IA não escreve para esta pessoa até devolverem.')
  })

  it('keeps the agent quiet while the people team holds the conversation', async () => {
    const calls = conversationCalls()
    const sent = h.messenger.sent.length
    await h.recruiting.conversation.receiveMessage(ana, {
      channel: 'whatsapp',
      body: 'Topo a faixa e o horário.',
    })
    expect(conversationCalls()).toBe(calls)
    expect(h.messenger.sent.length).toBe(sent)
    expect((await record(ana)).application.stage).toBe('conversation')
    const asked = await h.call(people.peopleTeam, 'POST', `/applications/${ana}/requests`, {
      text: 'Pergunte se ela pode começar em janeiro',
    })
    expect(asked.status).toBe(409)
    expect(conversationCalls()).toBe(calls)
    expect((await h.call(people.peopleTeam, 'POST', `/applications/${ana}/contact`, {})).status).toBe(409)
  })

  it('sends what the person writes in the same thread, and the timeline names who wrote it', async () => {
    const written = await h.call(people.peopleTeam, 'POST', `/applications/${ana}/messages`, {
      text: 'Oi, Ana! Aqui é a Thaliny, do time de Gente. Podemos falar amanhã às 10h?',
    })
    expect(written.status).toBe(201)
    expect(h.messenger.sent.at(-1)).toMatchObject({
      channel: 'whatsapp',
      body: 'Oi, Ana! Aqui é a Thaliny, do time de Gente. Podemos falar amanhã às 10h?',
      template: undefined,
    })
    const page = applicationSchema.parse(
      (await h.call(people.peopleTeam, 'GET', `/applications/${ana}`)).body,
    )
    expect(page.evidence.messages.at(-1)).toMatchObject({ from: 'person', onBehalfOf: 'Thaliny' })
    expect(page.evidence.messages.at(0)).toMatchObject({ from: 'agent' })
    expect(page.evidence.messages.find((m) => m.from === 'candidate')).toBeDefined()
  })

  it('refuses a free message on WhatsApp before the candidate ever wrote', async () => {
    await h.apply(slug, candidate('Rui Melo', 'rui@example.org', { phone: '+55 21 98888-0000' }))
    const rui = await h.applicationIdOf('rui@example.org')
    await h.recruiting.screening.screenPending()
    const sent = h.messenger.sent.length
    const written = await h.call(people.peopleTeam, 'POST', `/applications/${rui}/messages`, {
      text: 'Oi, Rui!',
    })
    expect(written.status).toBe(409)
    expect(h.messenger.sent.length).toBe(sent)
    expect((await record(rui)).application.takenOverBy).toBeNull()
    expect(
      (await h.call(people.manager, 'POST', `/applications/${rui}/messages`, { text: 'Oi' })).status,
    ).toBe(403)
  })

  it('hands back, and the agent answers the candidate who is waiting with the whole thread in view', async () => {
    await h.recruiting.conversation.receiveMessage(ana, {
      channel: 'whatsapp',
      body: 'Topo a faixa e o horário.',
    })
    const calls = conversationCalls()
    const back = await h.call(people.peopleTeam, 'POST', `/applications/${ana}/handback`)
    expect(back.status).toBe(200)
    expect(back.body.application.takenOverBy).toBeNull()
    expect(conversationCalls()).toBe(calls + 1)
    const prompt = h.gateway.calls.filter((c) => c.feature === 'recruiting.conversation').at(-1)?.prompt
    expect(prompt).toContain('people team: Oi, Ana! Aqui é a Thaliny')
    expect(prompt).toContain('handed the conversation back')
    const after = await record(ana)
    expect(after.application.stage).not.toBe('conversation')
    expect(after.events.map((e: { summary: string }) => e.summary)).toContain(
      'Thaliny devolveu a conversa para a IA.',
    )
    expect((await h.call(people.peopleTeam, 'POST', `/applications/${ana}/handback`)).status).toBe(409)
  })

  it('hands back a hired person to the admission agent instead of failing', async () => {
    await h.apply(slug, candidate('Bia Nunes', 'bia@example.org'))
    const bia = await h.applicationIdOf('bia@example.org')
    await h.recruiting.store.updateApplication(bia, {
      status: 'hired',
      stage: 'hired',
      takenOverBy: people.peopleTeam,
      takenOverAt: new Date().toISOString(),
    })
    const resumed: string[] = []
    h.recruiting.conversation.onHiredHandBack(async (id) => {
      resumed.push(id)
    })
    const calls = conversationCalls()
    const back = await h.call(people.peopleTeam, 'POST', `/applications/${bia}/handback`)
    expect(back.status).toBe(200)
    expect(back.body.application).toMatchObject({ takenOverBy: null, status: 'hired' })
    expect(resumed).toEqual([bia])
    expect(conversationCalls()).toBe(calls)
  })
})
