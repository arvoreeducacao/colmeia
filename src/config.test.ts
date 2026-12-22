import { describe, expect, it } from 'vitest'
import { parseRoleGrants } from './config.js'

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
