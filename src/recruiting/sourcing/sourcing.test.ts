import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openingDetailSchema } from '../../../web/src/features/recruiting/api/schemas.js'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { createRecruitingOpeningsSource } from '../openings-source.js'
import { candidate, createHarness, type Harness, NOW } from '../test-harness.js'
import { SourcingService, type ThreadReader } from './service.js'

const DAY = 24 * 60 * 60 * 1000

let round = 0

const found = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  city: 'Rio de Janeiro',
  headline: 'Escreve sobre prospecção por telefone',
  profileUrl: `https://${name.toLowerCase().replace(/\s+/g, '')}.example.com`,
  foundWhere: 'site pessoal',
  why: 'Conta no site como organizou uma cadência de ligações para escolas.',
  publicEmail: `${name.toLowerCase().replace(/\s+/g, '.')}${round}@example.org`,
  ...extra,
})

describe.skipIf(!testDatabaseUrl)('an opening that goes out and finds people', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  let thread: { mailbox: string; messages: { id: string; from: string; text: string }[] }
  const reader: ThreadReader = { thread: async () => thread }
  let sourcing: SourcingService

  beforeAll(async () => {
    h = await createHarness(
      {},
      { sourcing: { baseUrl: 'https://people.example.com', secret: 's'.repeat(32), searchOnOpen: false } },
    )
    h.gateway.answer('recruiting.sourcing_search', () => ({
      people: [
        found('Rita Lopes'),
        found('Caio Nunes'),
        found('Lia Prado', {
          profileUrl: 'https://www.linkedin.com/in/liaprado',
          publicEmail: 'lia@example.org',
        }),
      ],
    }))
    h.gateway.answer('recruiting.sourcing_outreach', {
      subject: 'Vaga de SDR Júnior',
      opening: 'Oi! Vi no seu site como você organizou ligações para escolas e lembrei da nossa vaga.',
    })
    sourcing = new SourcingService(
      h.recruiting.context,
      h.recruiting.prospects,
      { baseUrl: 'https://people.example.com', secret: 's'.repeat(32) },
      reader,
    )
  })

  beforeEach(async () => {
    round += 1
    await h.pool.query('DELETE FROM recruiting_prospects')
    await h.pool.query('DELETE FROM recruiting_contact_blocks')
    h.messenger.sent.length = 0
    opening = await h.openOpening()
    await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/message-approval`, {
      kind: 'outreach',
      required: true,
    })
  })

  afterAll(() => h.close())

  const search = () => h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
  const detail = async () =>
    openingDetailSchema.parse((await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}`)).body)

  it('finds people with a public e-mail, keeps the LinkedIn profile without one and asks the people team first', async () => {
    const response = await search()
    expect(response.status).toBe(201)
    expect(response.body.found).toBe(3)
    const lia = response.body.prospects.find((p: { name: string }) => p.name === 'Lia Prado')
    expect(lia.hasEmail).toBe(false)
    expect(h.messenger.sent).toHaveLength(0)
    const outreach = h.gateway.calls.find((call) => call.feature === 'recruiting.sourcing_outreach')
    expect(outreach?.prompt).toMatch(/^Company: \S/m)
    expect(outreach?.system).toContain('name only the company in the Company line')

    const view = await detail()
    const batch = view.decisions.find((decision) => decision.title.startsWith('Abordar'))
    expect(batch?.title).toBe('Abordar 3 pessoas que a IA achou')
    expect(batch?.preview?.body).toContain('Achei seu contato em site pessoal')
    expect(batch?.preview?.body).toContain(`https://people.example.com/careers/${opening.slug}`)
    expect(view.activity.map((item) => item.summary)).toContain('Achou 3 pessoas · esperam seu ok')

    const leader = await h.call(people.manager, 'GET', `/openings/${opening.id}`)
    expect(leader.body.decisions.some((d: { title: string }) => d.title.startsWith('Abordar'))).toBe(false)
  })

  it('contacts everyone it found by itself when the opening does not ask for approval', async () => {
    const off = await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/message-approval`, {
      kind: 'outreach',
      required: false,
    })
    expect(off.status).toBe(200)
    expect(off.body.messageApproval.now.outreach).toBe(false)
    const response = await search()
    expect(response.body.found).toBe(3)
    expect(h.messenger.sent.length).toBeGreaterThan(0)
    const view = await detail()
    expect(view.decisions.some((decision) => decision.title === 'Abordar 3 pessoas que a IA achou')).toBe(
      false,
    )
    expect(view.activity.map((item) => item.summary)).toEqual(
      expect.arrayContaining([
        'Mandou o primeiro e-mail para Rita Lopes',
        'Mandou o primeiro e-mail para Caio Nunes',
      ]),
    )
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    expect(listed.filter((p: { status: string }) => p.status === 'found')).toHaveLength(1)
    expect(listed.find((p: { status: string }) => p.status === 'found').hasEmail).toBe(false)
    const outsider = await h.call(people.peer, 'PUT', `/openings/${opening.id}/setup/message-approval`, {
      kind: 'outreach',
      required: true,
    })
    expect(outsider.status).toBe(404)
  })

  it('sends the approved batch from the opening owner with a one-click opt-out', async () => {
    await search()
    const batch = (await detail()).decisions.find((decision) => decision.title.startsWith('Abordar'))
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${batch?.id}`, { optionId: 'send' })
    expect(decided.status).toBe(200)
    expect(h.messenger.sent).toHaveLength(2)
    const [first] = h.messenger.sent
    expect(first?.channel).toBe('email')
    expect(first?.senderId).toBe(people.manager)
    expect(first?.headers?.find((header) => header.name === 'List-Unsubscribe')?.value).toMatch(
      /^<https:\/\/people\.example\.com\/public\/recruiting\/opt-out\/.+>$/,
    )
    expect((await detail()).activity.map((item) => item.summary)).toContain(
      'Mandou o primeiro e-mail para 2 pessoas',
    )
  })

  it('never sends more than the daily limit and lets the people team drop someone before', async () => {
    const limited = new SourcingService(h.recruiting.context, h.recruiting.prospects, {
      baseUrl: 'https://people.example.com',
      secret: 's'.repeat(32),
      dailyLimit: 1,
    })
    await search()
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    const caio = listed.find((p: { name: string }) => p.name === 'Caio Nunes')
    expect(caio.email.body).toContain('responda "sair"')
    expect((await h.call(people.peopleTeam, 'POST', `/prospects/${caio.id}/discard`)).status).toBe(200)
    const viewer = { personId: people.peopleTeam, roles: ['people_team' as const] }
    await limited.approve(viewer as never, opening.id)
    expect(h.messenger.sent).toHaveLength(1)
    expect(h.messenger.sent[0]?.to).toBe(`rita.lopes${round}@example.org`)
  })

  it('sends the e-mail the people team edited, keeping the link and the opt-out', async () => {
    await search()
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    const rita = listed.find((p: { name: string }) => p.name === 'Rita Lopes')
    const edited = await h.call(people.peopleTeam, 'PUT', `/prospects/${rita.id}/outreach`, {
      subject: 'Uma vaga que lembra seu trabalho',
      opening: 'Oi, Rita! Li seu texto sobre ligações para escolas.',
    })
    expect(edited.status).toBe(200)
    const leader = await h.call(people.manager, 'PUT', `/prospects/${rita.id}/outreach`, {
      subject: 'x',
      opening: 'y',
    })
    expect(leader.status).toBe(403)
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {
      prospectIds: [rita.id],
    })
    const [message] = h.messenger.sent
    expect(message?.subject).toBe('Uma vaga que lembra seu trabalho')
    expect(message?.body.startsWith('Oi, Rita! Li seu texto sobre ligações para escolas.')).toBe(true)
    expect(message?.body).toContain('responda "sair"')
  })

  it('forgets a person who opts out and never finds them again', async () => {
    await search()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {})
    const link = h.messenger.sent[0]?.headers?.[0]?.value.slice(1, -1) as string
    const path = new URL(link).pathname
    expect((await h.app.request(path)).status).toBe(200)
    expect((await h.app.request(path, { method: 'POST' })).status).toBe(200)
    expect((await h.app.request(path, { method: 'POST' })).status).toBe(200)
    expect((await h.app.request(`${path}x`, { method: 'POST' })).status).toBe(404)
    const left = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body.prospects
    expect(left).toHaveLength(2)
    const again = await search()
    expect(again.body.found).toBe(0)
  })

  it('answers an interested reply with the link and links the application when the person applies', async () => {
    await search()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {})
    const rita = (await h.recruiting.prospects.list({ openingId: opening.id })).find(
      (p) => p.name === 'Rita Lopes',
    )
    thread = {
      mailbox: 'otavio@example.com',
      messages: [
        { id: 'm1', from: 'otavio@example.com', text: 'primeiro e-mail' },
        { id: 'm2', from: `rita.lopes${round}@example.org`, text: 'Oi! Topo sim, como faço?' },
      ],
    }
    h.gateway.answer('recruiting.sourcing_reply', {
      intent: 'interested',
      answer: 'Que bom! A inscrição está no link abaixo e leva uns 15 minutos.',
      summary: 'topou se inscrever',
    })
    await h.pool.query(`UPDATE recruiting_prospects SET status = 'discarded' WHERE id <> $1`, [rita?.id])
    expect(await sourcing.readReplies()).toBe(1)
    const reply = h.messenger.sent.at(-1)
    expect(reply?.to).toBe(`rita.lopes${round}@example.org`)
    expect(reply?.thread).toBeTruthy()
    expect(reply?.body).toContain(`https://people.example.com/careers/${opening.slug}`)
    expect(await sourcing.readReplies()).toBe(0)
    expect((await detail()).activity.map((item) => item.summary)).toContain(
      'Rita topou e recebeu o link da inscrição',
    )

    await h.apply(opening.slug, candidate('Rita Lopes', `Rita.Lopes${round}@example.org`))
    const applicationId = await h.applicationIdOf(`rita.lopes${round}@example.org`)
    const { rows } = await h.pool.query('SELECT source FROM recruiting_applications WHERE id = $1', [
      applicationId,
    ])
    expect(rows[0].source).toBe('sourcing')
    const after = await h.recruiting.prospects.get(rita?.id as string)
    expect(after?.status).toBe('applied')
    expect(after?.applicationId).toBe(applicationId)
  })

  it('knows who it found when they apply with another e-mail, sure by LinkedIn and asking when only name and city match', async () => {
    await search()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {})
    const listed = await h.recruiting.prospects.list({ openingId: opening.id })
    const caio = listed.find((p) => p.name === 'Caio Nunes')
    const lia = listed.find((p) => p.name === 'Lia Prado')
    await h.call(people.peopleTeam, 'POST', `/prospects/${lia?.id}/contacted`)

    await h.apply(
      opening.slug,
      candidate('Lia Prado', `outra.lia${round}@example.org`, {
        linkedinUrl: 'https://linkedin.com/in/liaprado',
      }),
    )
    const liaApplication = await h.applicationIdOf(`outra.lia${round}@example.org`)
    expect((await h.recruiting.prospects.get(lia?.id as string))?.applicationId).toBe(liaApplication)

    await h.apply(
      opening.slug,
      candidate('Caio  Nunes', `pessoal.caio${round}@example.org`, { city: 'rio de janeiro' }),
    )
    const caioApplication = await h.applicationIdOf(`pessoal.caio${round}@example.org`)
    expect((await h.recruiting.prospects.get(caio?.id as string))?.status).toBe('contacted')
    const same = (await detail()).decisions.find(
      (decision) => decision.title === 'Ver se Caio é quem a IA achou',
    )
    expect(same?.detail).toContain('Pode ser a mesma pessoa')
    const leader = await h.call(people.manager, 'GET', `/openings/${opening.id}`)
    expect(leader.body.decisions.some((d: { title: string }) => d.title.startsWith('Ver se'))).toBe(false)

    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${same?.id}`, { optionId: 'same' })
    expect(decided.status).toBeLessThan(300)
    const after = await h.recruiting.prospects.get(caio?.id as string)
    expect(after?.status).toBe('applied')
    expect(after?.applicationId).toBe(caioApplication)
    expect((await detail()).decisions.some((decision) => decision.title.startsWith('Ver se'))).toBe(false)
  })

  it('treats "sair" as an opt-out without asking the model', async () => {
    await search()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {})
    await h.pool.query(`UPDATE recruiting_prospects SET status = 'discarded' WHERE name <> 'Caio Nunes'`)
    thread = {
      mailbox: 'otavio@example.com',
      messages: [{ id: 'x2', from: `caio.nunes${round}@example.org`, text: 'sair' }],
    }
    const calls = h.gateway.calls.length
    expect(await sourcing.readReplies()).toBe(1)
    expect(h.gateway.calls.length).toBe(calls)
    const { rows } = await h.pool.query(`SELECT count(*) FROM recruiting_prospects WHERE name = 'Caio Nunes'`)
    expect(Number(rows[0].count)).toBe(0)
    const { rows: blocks } = await h.pool.query('SELECT count(*) FROM recruiting_contact_blocks')
    expect(Number(blocks[0].count)).toBe(1)
  })

  it('reminds once after a week of silence and then stops', async () => {
    await search()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {})
    const sent = h.messenger.sent.length
    await h.pool.query('UPDATE recruiting_prospects SET contacted_at = $1', [
      new Date(NOW.getTime() - 8 * DAY),
    ])
    expect(await sourcing.remind()).toBe(2)
    expect(h.messenger.sent.length).toBe(sent + 2)
    expect(await sourcing.remind()).toBe(0)
    await h.pool.query('UPDATE recruiting_prospects SET reminded_at = $1', [
      new Date(NOW.getTime() - 8 * DAY),
    ])
    await sourcing.remind()
    const statuses = (await h.recruiting.prospects.list({ openingId: opening.id })).map((p) => p.status)
    expect(statuses.filter((status) => status === 'no_reply')).toHaveLength(2)
  })

  it('lets the people team approach someone without e-mail by hand and asks to follow up a week later', async () => {
    await search()
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    const lia = listed.find((p: { name: string }) => p.name === 'Lia Prado')
    expect(lia.email.manual).toContain(`https://people.example.com/careers/${opening.slug}`)
    expect(lia.email.manual).not.toContain('sair')
    const leader = await h.call(people.manager, 'POST', `/prospects/${lia.id}/contacted`)
    expect(leader.status).toBe(403)
    const marked = await h.call(people.peopleTeam, 'POST', `/prospects/${lia.id}/contacted`)
    expect(marked.body.prospect.status).toBe('contacted')
    expect(h.messenger.sent).toHaveLength(0)
    expect((await detail()).activity.map((item) => item.summary)).toContain(
      'A Gente abordou 1 pessoa pelo perfil, com a mensagem da IA',
    )
    expect((await detail()).decisions.some((d) => d.title.startsWith('Seguir'))).toBe(false)

    await h.pool.query('UPDATE recruiting_prospects SET contacted_at = $1 WHERE id = $2', [
      new Date(NOW.getTime() - 8 * DAY),
      lia.id,
    ])
    expect(await sourcing.remind()).toBe(0)
    const followUp = (await detail()).decisions.find((d) => d.title.startsWith('Seguir'))
    expect(followUp?.title).toBe('Seguir com 1 pessoa abordada pelo perfil')
    expect(followUp?.people).toEqual([{ name: 'Lia Prado' }])
    const done = await h.call(people.peopleTeam, 'POST', `/decisions/${followUp?.id}`, {
      optionId: 'followed',
    })
    expect(done.status).toBe(200)
    expect((await detail()).decisions.some((d) => d.title.startsWith('Seguir'))).toBe(false)
    await h.pool.query('UPDATE recruiting_prospects SET reminded_at = $1 WHERE id = $2', [
      new Date(NOW.getTime() - 8 * DAY),
      lia.id,
    ])
    await sourcing.remind()
    expect((await h.recruiting.prospects.get(lia.id))?.status).toBe('no_reply')
  })

  it('keeps an unlisted opening off the careers page while its link still takes applications', async () => {
    const listing = await h.call(people.peopleTeam, 'PUT', `/openings/${opening.id}/setup/listing`, {
      listed: false,
    })
    expect((listing.body as { listed: boolean }).listed).toBe(false)
    const { CoreStore } = await import('../../core/store.js')
    const source = createRecruitingOpeningsSource(h.recruiting.store, new CoreStore(h.pool, h.vault))
    expect((await source.listPublished()).map((item) => item.slug)).not.toContain(opening.slug)
    expect(await source.getPublished(opening.slug)).toBeDefined()
    expect((await h.apply(opening.slug, candidate('Teo Dias', 'teo@example.org'))).status).toBe(202)
    const leader = await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/listing`, {
      listed: true,
    })
    expect(leader.status).toBe(403)
  })

  it('deletes people who never answered after 90 days', async () => {
    await search()
    await h.pool.query('UPDATE recruiting_prospects SET created_at = $1', [
      new Date(NOW.getTime() - 91 * DAY),
    ])
    expect(await sourcing.purge()).toBe(3)
  })
})

describe.skipIf(!testDatabaseUrl)('an opening that People approves', () => {
  let h: Harness

  beforeAll(async () => {
    h = await createHarness(
      {},
      { sourcing: { baseUrl: 'https://people.example.com', secret: 's'.repeat(32) } },
    )
    h.gateway.answer('recruiting.sourcing_search', () => ({
      people: [found('Rita Lopes'), found('Caio Nunes')],
    }))
    h.gateway.answer('recruiting.sourcing_outreach', {
      subject: 'Vaga de SDR Júnior',
      opening: 'Oi! Vi no seu site como você organizou ligações para escolas e lembrei da nossa vaga.',
    })
  })

  afterAll(() => h.close())

  it('starts looking for people as soon as People approves, with no click', async () => {
    const opening = await h.openOpening()
    const listed = async () =>
      (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body.prospects as {
        name: string
      }[]
    let prospects = await listed()
    for (let tries = 0; prospects.length < 2 && tries < 50; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      prospects = await listed()
    }
    expect(prospects.map((p) => p.name).sort()).toEqual(['Caio Nunes', 'Rita Lopes'])
  })
})
