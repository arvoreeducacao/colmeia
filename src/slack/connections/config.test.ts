import { describe, expect, it } from 'vitest'
import { loadSlackConnectionsConfig } from './config.js'

describe('slack connections config', () => {
  it('is off without the client', () => {
    expect(loadSlackConnectionsConfig({})).toBeUndefined()
  })

  it('needs the id and the secret together', () => {
    expect(() => loadSlackConnectionsConfig({ SLACK_CLIENT_ID: 'id' })).toThrow('together')
    expect(() => loadSlackConnectionsConfig({ SLACK_CLIENT_SECRET: 'secret' })).toThrow('together')
    expect(loadSlackConnectionsConfig({ SLACK_CLIENT_ID: ' id ', SLACK_CLIENT_SECRET: 'secret' })).toEqual({
      clientId: 'id',
      clientSecret: 'secret',
    })
  })
})
