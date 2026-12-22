import type { Hono } from 'hono'
import { createReviewAlertService } from './alerts.js'
import { createReviewAlertsApi } from './api.js'
import { createSlackWebhookNotifier, type ReviewAlertNotifier } from './slack.js'
import { createInMemoryReviewAlertStore, type ReviewAlertStore } from './store.js'

export const reviewInboundTokenVariable = 'CAREERS_REVIEW_INBOUND_TOKEN'
export const reviewWebhookVariable = 'CAREERS_REVIEW_ALERT_WEBHOOK_URL'

export type ReviewAlertConfig = { inboundToken: string; webhookUrl: string | null }

export function loadReviewAlertConfig(env: NodeJS.ProcessEnv = process.env): ReviewAlertConfig | null {
  const inboundToken = env[reviewInboundTokenVariable]?.trim() ?? ''
  const webhookUrl = env[reviewWebhookVariable]?.trim() ?? ''
  if (!inboundToken && !webhookUrl) return null
  if (!inboundToken) throw new Error(`${reviewWebhookVariable} needs ${reviewInboundTokenVariable}`)
  return { inboundToken, webhookUrl: webhookUrl || null }
}

export type ReviewAlertsDeps = {
  env?: NodeJS.ProcessEnv
  store?: ReviewAlertStore
  notifier?: ReviewAlertNotifier | null
  fetch?: typeof fetch
}

export function createReviewAlerts(deps: ReviewAlertsDeps = {}): Hono | null {
  const config = loadReviewAlertConfig(deps.env)
  if (!config) return null
  const service = createReviewAlertService({
    store: deps.store ?? createInMemoryReviewAlertStore(),
    notifier:
      deps.notifier ?? (config.webhookUrl ? createSlackWebhookNotifier(config.webhookUrl, deps.fetch) : null),
  })
  return createReviewAlertsApi({ service, inboundToken: config.inboundToken })
}
