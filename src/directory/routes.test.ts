import { describe, expect, it } from 'vitest'
import { person, sourceOf, team } from './fixtures.js'
import { createDirectoryLookupRoutes } from './routes.js'

const sales = team('Sales')
const lead = person('lead@example.com', { team: sales })
const ana = person('ana@example.com', { team: sales, leader: lead })
const source = sourceOf([lead, ana], [sales])
const quiet = { log: () => undefined }

const call = (apiKey: string | null, path: string, key?: string) =>
  createDirectoryLookupRoutes({ source, apiKey, log: quiet }).request(path, {
    headers: key ? { 'x-api-key': key } : {},
  })

describe('directory lookup route', () => {
  it('does not exist without its key', async () => {
    expect((await call(null, '/people?email=lead@example.com', 'read-1')).status).toBe(404)
  })

  it('refuses a missing or wrong key', async () => {
    expect((await call('read-1', '/people?email=lead@example.com')).status).toBe(401)
    expect((await call('read-1', '/people?email=lead@example.com', 'read-2')).status).toBe(401)
  })

  it('asks for an email', async () => {
    expect((await call('read-1', '/people', 'read-1')).status).toBe(400)
  })

  it('answers the person and who reports to them', async () => {
    const response = await call('read-1', '/people?email=Lead%40example.com', 'read-1')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      person: { email: 'lead@example.com', area: 'Sales', managerEmail: null },
      reports: ['ana@example.com'],
    })
  })

  it('answers nothing for an unknown email', async () => {
    const response = await call('read-1', '/people?email=nobody@example.com', 'read-1')
    expect(await response.json()).toEqual({ person: null, reports: [] })
  })

  it('logs the outcome without the email', async () => {
    const lines: string[] = []
    await createDirectoryLookupRoutes({
      source,
      apiKey: 'read-1',
      log: { log: (line: string) => lines.push(line) },
    }).request('/people?email=ana@example.com', { headers: { 'x-api-key': 'read-1' } })
    expect(lines).toEqual(['directory lookup: found'])
  })
})
