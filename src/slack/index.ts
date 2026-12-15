import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { SlackDoor, type SlackRequestHandler } from './door.js'
import { startSocketMode } from './socket.js'
import { SlackThreads } from './threads.js'
import { createSlackWebApi } from './web-api.js'

export type SlackConfig = { appToken: string; botToken: string }

export function loadSlackConfig(env: NodeJS.ProcessEnv = process.env): SlackConfig | undefined {
  const appToken = env.SLACK_APP_TOKEN?.trim()
  const botToken = env.SLACK_BOT_TOKEN?.trim()
  if (!appToken && !botToken) return undefined
  if (!appToken?.startsWith('xapp-') || !botToken?.startsWith('xoxb-')) {
    throw new Error('set SLACK_APP_TOKEN (xapp-) and SLACK_BOT_TOKEN (xoxb-) together, or neither')
  }
  return { appToken, botToken }
}

export function createSlackModule(deps: {
  config: SlackConfig
  pool: Pool
  gateway: ModelGateway
  viewerByEmail(email: string): Promise<Viewer | undefined>
  handlers: SlackRequestHandler[]
  signInUrl: string
  fetch?: typeof fetch
}) {
  const door = new SlackDoor({
    api: createSlackWebApi(deps.config.botToken, deps.fetch),
    threads: new SlackThreads(deps.pool),
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    viewerByEmail: deps.viewerByEmail,
    handlers: deps.handlers,
    signInUrl: deps.signInUrl,
  })
  return {
    door,
    start(notifyEveryMs = 60_000) {
      const stopSocket = startSocketMode({
        appToken: deps.config.appToken,
        fetch: deps.fetch,
        onEnvelope: (envelope) => door.handle(envelope),
      })
      let notifying = false
      const timer = setInterval(() => {
        if (notifying) return
        notifying = true
        door
          .notify()
          .catch((error: unknown) =>
            console.error('slack notify failed', error instanceof Error ? error.message : error),
          )
          .finally(() => {
            notifying = false
          })
      }, notifyEveryMs)
      timer.unref()
      return () => {
        clearInterval(timer)
        stopSocket()
      }
    },
  }
}
