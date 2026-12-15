import type { Hono } from 'hono'
import { createReviewAlertService } from './alerts.js'
import { createReviewAlertsApi } from './api.js'
import { createSlackWebhookNotifier } from './slack.js'
import { createInMemoryReviewAlertStore, type ReviewAlertStore } from './store.js'

export const reviewInboundTokenVariable = 'CAREERS_REVIEW_INBOUND_TOKEN'
export const reviewWebhookVariable = 'CAREERS_REVIEW_ALERT_WEBHOOK_URL'

export type ReviewAlertConfig = { inboundToken: string; webhookUrl: string }

export function loadReviewAlertConfig(env: NodeJS.ProcessEnv = process.env): ReviewAlertConfig | null {
  const inboundToken = env[reviewInboundTokenVariable]?.trim() ?? ''
  const webhookUrl = env[reviewWebhookVariable]?.trim() ?? ''
  if (!inboundToken && !webhookUrl) return null
  if (!inboundToken || !webhookUrl) {
    throw new Error(`set both ${reviewInboundTokenVariable} and ${reviewWebhookVariable}, or neither`)
  }
  return { inboundToken, webhookUrl }
}

export type ReviewAlertsDeps = {
  env?: NodeJS.ProcessEnv
  store?: ReviewAlertStore
  fetch?: typeof fetch
}

export function createReviewAlerts(deps: ReviewAlertsDeps = {}): Hono | null {
  const config = loadReviewAlertConfig(deps.env)
  if (!config) return null
  const service = createReviewAlertService({
    store: deps.store ?? createInMemoryReviewAlertStore(),
    notifier: createSlackWebhookNotifier(config.webhookUrl, deps.fetch),
  })
  return createReviewAlertsApi({ service, inboundToken: config.inboundToken })
}
