import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe.skipIf(!testDatabaseUrl)('the contact of a candidate who applies again', () => {
  let h: Harness
  let first: { id: string; slug: string }
  let second: { id: string; slug: string }

  beforeAll(async () => {
    h = await createHarness()
    first = await h.openOpening()
    second = await h.openOpening()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  const contactOf = async (applicationId: string) => {
    const { body } = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    return body.candidate as { name: string; phone: string | null }
  }

  const applicationIn = async (openingId: string, email: string) => {
    const { rows } = await h.pool.query<{ id: string }>(
      `SELECT a.id FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id
       WHERE a.opening_id = $1 AND c.email_index = $2`,
      [openingId, h.vault.index('email', email)],
    )
    return rows[0]?.id as string
  }

  const setStatus = (applicationId: string, status: string) =>
    h.pool.query('UPDATE recruiting_applications SET status = $2 WHERE id = $1', [applicationId, status])

  const matched = async (phone: string) => {
    const rows = await h.recruiting.store.activeApplicationIdsByContact(
      { agent: 'test', purpose: 'test' },
      { phone },
    )
    return rows.map((row) => row.id)
  }

  it('keeps the name and the phone the candidate already gave', async () => {
    await h.apply(first.slug, candidate('Lia Prado', 'lia@example.com', { phone: '+55 21 98888-1111' }))
    const applicationId = await h.applicationIdOf('lia@example.com')
    const answer = await h.apply(
      second.slug,
      candidate('Outra Pessoa', 'LIA@example.com', { phone: '+55 11 97777-2222' }),
    )
    expect(answer.status).toBe(202)
    expect(await contactOf(applicationId)).toMatchObject({ name: 'Lia Prado', phone: '+55 21 98888-1111' })
    const { body } = await h.call(people.peopleTeam, 'GET', `/openings/${second.id}`)
    const notice = body.activity.find((item: { summary: string }) =>
      item.summary.includes('outro nome e outro telefone'),
    )
    expect(notice).toBeDefined()
    expect(JSON.stringify(body.activity)).not.toContain('97777')
  })

  it('says nothing when the contact is the same', async () => {
    const third = await h.openOpening()
    await h.apply(third.slug, candidate('lia prado', 'lia@example.com', { phone: '21988881111' }))
    const { body } = await h.call(people.peopleTeam, 'GET', `/openings/${third.id}`)
    expect(JSON.stringify(body.activity)).not.toContain('contato de antes')
  })

  it('uses a new contact only in the new application when no process is open', async () => {
    await h.apply(first.slug, candidate('Rui Melo', 'rui@example.com', { phone: '+55 21 96666-1111' }))
    const old = await h.applicationIdOf('rui@example.com')
    await setStatus(old, 'withdrawn')
    await h.apply(first.slug, candidate('Rui Lima', 'rui@example.com', { phone: '+55 21 94444-2222' }))
    await h.apply(second.slug, candidate('Rui Lima', 'rui@example.com', { phone: '+55 21 95555-2222' }))
    const fresh = await applicationIn(second.id, 'rui@example.com')
    expect(await contactOf(old)).toMatchObject({ name: 'Rui Melo', phone: '+55 21 96666-1111' })
    expect(await contactOf(fresh)).toMatchObject({ name: 'Rui Lima', phone: '+55 21 95555-2222' })
    expect(await matched('5521966661111')).toEqual([])
    expect(await matched('5521955552222')).toEqual([fresh])
    await setStatus(old, 'active')
    expect(await matched('5521955552222')).toEqual([fresh])
  })

  it('answers the same to who applies again and to who applies for the first time', async () => {
    const known = await h.apply(first.slug, candidate('Lia', 'lia@example.com'))
    const unknown = await h.apply(first.slug, candidate('Ana Reis', 'ana@example.com'))
    expect([known.status, await known.json()]).toEqual([unknown.status, await unknown.json()])
  })

  it('keeps one candidate and one contact when two applications arrive together', async () => {
    const openings = [await h.openOpening(), await h.openOpening(), await h.openOpening()]
    await Promise.all(
      openings.map((opening, index) =>
        h.apply(
          opening.slug,
          candidate('Noa Dias', index % 2 ? 'NOA@example.com' : 'noa@example.com', {
            phone: `+55 21 9333${index}-000${index}`,
          }),
        ),
      ),
    )
    const { rows } = await h.pool.query(
      `SELECT c.id, a.contact_phone, a.offered_phone FROM recruiting_candidates c
       JOIN recruiting_applications a ON a.candidate_id = c.id WHERE c.email_index = $1`,
      [h.vault.index('email', 'noa@example.com')],
    )
    expect(rows).toHaveLength(3)
    expect(new Set(rows.map((row) => row.id)).size).toBe(1)
    expect(rows.every((row) => row.contact_phone === null)).toBe(true)
    expect(rows.filter((row) => row.offered_phone !== null)).toHaveLength(2)
  })

  describe('the new contact on offer', () => {
    const current = '+55 21 92222-1111'
    const offered = '+55 11 91111-2222'
    let held: string
    let fresh: string

    const offerOf = async (as: string = people.peopleTeam) =>
      (await h.call(as, 'GET', `/applications/${fresh}`)).body.contactOffer
    const settle = (as: string, decision: string, phone = offered) =>
      h.call(as, 'POST', `/applications/${fresh}/contact-offer`, { decision, name: null, phone })

    beforeAll(async () => {
      await h.apply(first.slug, candidate('Eva Luz', 'eva@example.com', { phone: current }))
      await h.apply(second.slug, candidate('Eva Luz', 'eva@example.com', { phone: offered }))
      held = await applicationIn(first.id, 'eva@example.com')
      fresh = await applicationIn(second.id, 'eva@example.com')
    })

    it('shows both phones to the people team only', async () => {
      expect(await offerOf()).toMatchObject({ name: null, phone: { current, offered } })
      expect(await offerOf(people.manager)).toBeNull()
      expect((await settle(people.manager, 'accept')).status).toBe(403)
      expect(await contactOf(fresh)).toMatchObject({ phone: current })
      expect(await matched('5511911112222')).toEqual([])
    })

    it('does not accept a phone that is not the one on offer', async () => {
      expect((await settle(people.peopleTeam, 'accept', '+55 11 90000-0000')).status).toBe(409)
      expect(await contactOf(held)).toMatchObject({ phone: current })
    })

    it('uses the new phone in every open process after the people team accepts it', async () => {
      expect((await settle(people.peopleTeam, 'accept')).status).toBe(200)
      expect(await contactOf(held)).toMatchObject({ phone: offered })
      expect(await contactOf(fresh)).toMatchObject({ phone: offered })
      expect(await offerOf()).toBeNull()
      expect((await settle(people.peopleTeam, 'accept')).status).toBe(409)
      const { rows } = await h.pool.query(
        "SELECT actor_id, data FROM recruiting_application_events WHERE application_id = $1 AND type = 'contact_accepted'",
        [fresh],
      )
      expect(rows).toEqual([{ actor_id: people.peopleTeam, data: {} }])
    })

    it('keeps the current phone when the people team refuses the new one', async () => {
      const third = await h.openOpening()
      await h.apply(third.slug, candidate('Eva Luz', 'eva@example.com', { phone: current }))
      fresh = await applicationIn(third.id, 'eva@example.com')
      expect((await settle(people.peopleTeam, 'refuse', current)).status).toBe(200)
      expect(await contactOf(fresh)).toMatchObject({ phone: offered })
      expect(await offerOf()).toBeNull()
    })
  })

  it('leaves an open process alone when the person is referred or admitted directly', async () => {
    const phone = '+55 21 97676-1111'
    await h.apply(first.slug, candidate('Ivo Sá', 'ivo@example.com', { phone }))
    const held = await applicationIn(first.id, 'ivo@example.com')
    await h.recruiting.store.ensureCandidate({
      name: 'Outro',
      email: ' IVO@example.com',
      phone: null,
      city: null,
    })
    const { applicationId } = await h.recruiting.store.createDirectHire({
      name: 'Ivo Sá',
      email: 'IVO@example.com',
      phone: '+55 11 97676-2222',
      title: 'SDR',
      contract: 'clt',
      positionId: null,
      startDate: null,
      teamId: null,
      teamName: null,
      hiringManagerId: people.manager,
      requestedBy: people.peopleTeam,
    })
    expect(await contactOf(held)).toMatchObject({ name: 'Ivo Sá', phone })
    const store = h.recruiting.store
    const read = { agent: 'test', purpose: 'test' }
    expect(await store.readApplicantContact(read, applicationId, 'phone')).toBe('+55 11 97676-2222')
  })
})
