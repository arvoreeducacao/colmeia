import { describe, expect, it } from 'vitest'
import { loadSlackConfig, slackSocketConfig } from './index.js'

describe('loadSlackConfig', () => {
  it('turns Slack off without tokens', () => {
    expect(loadSlackConfig({})).toBeUndefined()
    expect(loadSlackConfig({ SLACK_APP_TOKEN: ' ', SLACK_BOT_TOKEN: '' })).toBeUndefined()
  })

  it('sends outgoing messages with the bot token alone and keeps socket mode off', () => {
    const config = loadSlackConfig({ SLACK_BOT_TOKEN: 'xoxb-1' })
    expect(config).toEqual({ appToken: null, botToken: 'xoxb-1' })
    expect(config && slackSocketConfig(config)).toBeUndefined()
  })

  it('turns socket mode on with both tokens', () => {
    const config = loadSlackConfig({ SLACK_APP_TOKEN: 'xapp-1', SLACK_BOT_TOKEN: 'xoxb-1' })
    expect(config).toEqual({ appToken: 'xapp-1', botToken: 'xoxb-1' })
    expect(config && slackSocketConfig(config)).toEqual({ appToken: 'xapp-1', botToken: 'xoxb-1' })
  })

  it('refuses the app token without the bot token', () => {
    expect(() => loadSlackConfig({ SLACK_APP_TOKEN: 'xapp-1' })).toThrow('SLACK_BOT_TOKEN')
  })

  it('refuses tokens of the wrong kind', () => {
    expect(() => loadSlackConfig({ SLACK_BOT_TOKEN: 'xapp-1' })).toThrow('SLACK_BOT_TOKEN')
    expect(() => loadSlackConfig({ SLACK_APP_TOKEN: 'xoxb-2', SLACK_BOT_TOKEN: 'xoxb-1' })).toThrow('xapp-')
  })
})
