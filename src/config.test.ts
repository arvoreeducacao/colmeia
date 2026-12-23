import { describe, expect, it } from 'vitest'
import { parseEarlyAccess, parseRoleGrants } from './config.js'

describe('early access', () => {
  it('is off without a list and reads the e-mails of a list', () => {
    expect(parseEarlyAccess(undefined)).toBeUndefined()
    expect(parseEarlyAccess(' ')).toBeUndefined()
    expect(parseEarlyAccess(' Ana@Example.com, bo@example.com,')).toEqual(
      new Set(['ana@example.com', 'bo@example.com']),
    )
  })
})

describe('role grants', () => {
  it('reads email and role pairs and ignores unknown roles', () => {
    expect(
      parseRoleGrants(' Ana@Example.com:people_team, ana@example.com:admin, bo@example.com:boss,:admin'),
    ).toEqual({
      'ana@example.com': ['people_team', 'admin'],
    })
    expect(parseRoleGrants(undefined)).toEqual({})
  })

  it('never gives the listening channel by setting', () => {
    expect(parseRoleGrants('ana@example.com:listening_recipient')).toEqual({})
  })
})
