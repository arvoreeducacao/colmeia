import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { conversationsSchema } from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe.skipIf(!testDatabaseUrl)('the people team sees every WhatsApp conversation in one inbox', () => {
  let h: Harness
  let ana: string
  let rui: string

  const inbox = async () =>
    conversationsSchema.parse((await h.call(people.peopleTeam, 'GET', '/conversations')).body)

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        admissionOf: async (applicationId) =>
          applicationId === rui
            ? {
                requestId: 'admission-1',
                steps: [
                  { key: 'documents', name: 'Documentos', status: 'in_progress' },
                  { key: 'contract', name: 'Contrato', status: 'pending' },
                ],
              }
            : null,
      },
    )
    const { slug } = await h.openOpening()
    await h.apply(slug, candidate('Ana Lima', 'ana@example.org'))
    await h.apply(slug, candidate('Rui Melo', 'rui@example.org'))
    ana = await h.applicationIdOf('ana@example.org')
    rui = await h.applicationIdOf('rui@example.org')
    await h.recruiting.screening.screenPending()
    await h.recruiting.conversation.receiveMessage(ana, {
      channel: 'whatsapp',
      body: 'Oi! Qual é o horário?',
    })
    await h.call(people.peopleTeam, 'POST', `/applications/${ana}/takeover`)
    await h.recruiting.conversation.receiveMessage(ana, { channel: 'whatsapp', body: 'e o salário?' })
    await h.recruiting.store.updateApplication(rui, { status: 'hired' })
    await h.recruiting.store.addMessage({
      applicationId: rui,
      channel: 'whatsapp',
      direction: 'inbound',
      body: 'Já mandei o RG',
      externalId: 'wamid.rui',
      sentBy: null,
    })
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('shows only to the people team', async () => {
    expect((await h.call(people.manager, 'GET', '/conversations')).status).toBe(403)
  })

  it('lists each conversation with its last message, who holds it and how many messages wait', async () => {
    const { viewerId, conversations } = await inbox()
    expect(viewerId).toBe(people.peopleTeam)
    const held = conversations.find((row) => row.applicationId === ana)
    expect(held).toMatchObject({
      candidateName: 'Ana Lima',
      hold: { by: { id: people.peopleTeam, name: 'Thaliny' } },
      last: { body: 'e o salário?', direction: 'inbound' },
      unanswered: 1,
      admission: null,
    })
    expect(conversations[0]?.applicationId).toBe(rui)
  })

  it('brings the admission steps of a hired person', async () => {
    const { conversations } = await inbox()
    expect(conversations.find((row) => row.applicationId === rui)).toMatchObject({
      status: 'hired',
      hold: null,
      admission: { requestId: 'admission-1', steps: [{ name: 'Documentos', status: 'in_progress' }, {}] },
    })
  })

  it('records a read of each message once, however often the inbox refreshes, and none for the menu count', async () => {
    const reads = async () =>
      (
        await h.pool.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM read_audit WHERE purpose = 'conversations_inbox' AND viewer_id = $1",
          [people.peopleTeam],
        )
      ).rows[0]?.n ?? 0
    await inbox()
    const before = await reads()
    await inbox()
    await inbox()
    expect(await reads()).toBe(before)

    const summary = conversationsSchema.parse(
      (await h.call(people.peopleTeam, 'GET', '/conversations?summary=1')).body,
    )
    expect(summary.conversations.every((row) => row.last.body === '')).toBe(true)
    expect(summary.conversations.find((row) => row.applicationId === ana)?.unanswered).toBe(1)
    expect(await reads()).toBe(before)

    await h.recruiting.conversation.receiveMessage(ana, { channel: 'whatsapp', body: 'alguém aí?' })
    const after = await inbox()
    expect(after.conversations.find((row) => row.applicationId === ana)?.last.body).toBe('alguém aí?')
    expect(await reads()).toBe(before + 1)
  })

  it('leaves out closed applications', async () => {
    await h.recruiting.store.updateApplication(ana, { status: 'withdrawn' })
    expect((await inbox()).conversations.map((row) => row.applicationId)).not.toContain(ana)
  })
})
