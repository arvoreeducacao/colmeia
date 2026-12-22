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

  it('takes the new contact when no process of the candidate is open', async () => {
    await h.apply(first.slug, candidate('Rui Melo', 'rui@example.com', { phone: '+55 21 96666-1111' }))
    const applicationId = await h.applicationIdOf('rui@example.com')
    await h.pool.query("UPDATE recruiting_applications SET status = 'withdrawn' WHERE id = $1", [
      applicationId,
    ])
    await h.apply(second.slug, candidate('Rui Melo Lima', 'rui@example.com', { phone: '+55 21 95555-2222' }))
    expect(await contactOf(applicationId)).toMatchObject({
      name: 'Rui Melo Lima',
      phone: '+55 21 95555-2222',
    })
  })
})
