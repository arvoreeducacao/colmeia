import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import { createReviewAlerts, loadReviewAlertConfig } from '../careers/reviews/index.js'
import { reviewAlertText } from '../careers/reviews/slack.js'
import type { Pool } from '../db/pool.js'
import type { SlackWebApi } from '../slack/web-api.js'
import { createEmployerBrandApi } from './api.js'
import { type Terms, termsSchema } from './model.js'
import { EmployerBrandService } from './service.js'
import { EmployerBrandStore } from './store.js'

export const termsVariable = 'EMPLOYER_BRAND_TERMS'
export const channelVariable = 'EMPLOYER_BRAND_SLACK_CHANNEL'

export type EmployerBrandConfig = { channel: string | null; firstTerms: Terms | undefined }

export function loadEmployerBrandConfig(env: NodeJS.ProcessEnv = process.env): EmployerBrandConfig {
  const terms = env[termsVariable]?.trim()
  const channel = env[channelVariable]?.trim() || null
  if (channel && !/^[CG][A-Z0-9]{6,}$/.test(channel))
    throw new Error(`${channelVariable} must be the id of a Slack channel`)
  return { channel, firstTerms: terms ? termsSchema.parse(JSON.parse(terms)) : undefined }
}

export function createEmployerBrandModule(deps: {
  pool: Pool
  gateway: ModelGateway | null
  actions: AgentActionLog
  slack: Pick<SlackWebApi, 'post'> | null
  company: string
  baseUrl: string
  timeZone?: string
  env?: NodeJS.ProcessEnv
  now?: () => Date
}) {
  const { channel, firstTerms } = loadEmployerBrandConfig(deps.env)
  const { slack } = deps
  const post =
    slack && channel
      ? (message: Parameters<typeof slack.post>[2]) => slack.post(channel, null, message)
      : null
  const store = new EmployerBrandStore(deps.pool)
  const service = new EmployerBrandService({
    store,
    gateway: deps.gateway,
    actions: deps.actions,
    post,
    reviewsOn: loadReviewAlertConfig(deps.env) !== null,
    company: deps.company,
    firstTerms,
    baseUrl: deps.baseUrl,
    timeZone: deps.timeZone,
    now: deps.now,
  })
  return {
    service,
    routes: createEmployerBrandApi(service),
    reviewAlerts: createReviewAlerts({
      env: deps.env,
      store,
      notifier: post
        ? {
            async notify(alert) {
              await post({ text: reviewAlertText(alert) })
            },
          }
        : null,
    }),
    start: () => service.start(),
  }
}

export type EmployerBrandModule = ReturnType<typeof createEmployerBrandModule>
