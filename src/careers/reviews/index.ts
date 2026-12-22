import type { Hono } from 'hono'
import { createReviewAlertService } from './alerts.js'
import { createReviewAlertsApi } from './api.js'
import { createGoogleSenderIdentity, type SenderConfig } from './identity.js'
import { createSlackWebhookNotifier, type ReviewAlertNotifier } from './slack.js'
import { createInMemoryReviewAlertStore, type ReviewAlertStore } from './store.js'

export const reviewInboundTokenVariable = 'CAREERS_REVIEW_INBOUND_TOKEN'
export const reviewWebhookVariable = 'CAREERS_REVIEW_ALERT_WEBHOOK_URL'
export const reviewSenderEmailVariable = 'CAREERS_REVIEW_SENDER_EMAIL'
export const reviewSenderClientVariable = 'CAREERS_REVIEW_SENDER_CLIENT_ID'

export type ReviewAlertConfig = {
  inboundToken: string
  webhookUrl: string | null
  sender: SenderConfig | null
}

function loadSender(env: NodeJS.ProcessEnv): SenderConfig | null {
  const email = env[reviewSenderEmailVariable]?.trim().toLowerCase() ?? ''
  const clientId = env[reviewSenderClientVariable]?.trim() ?? ''
  if (!email && !clientId) return null
  if (!email || !clientId)
    throw new Error(`set ${reviewSenderEmailVariable} and ${reviewSenderClientVariable} together`)
  return { email, clientId }
}

export function loadReviewAlertConfig(env: NodeJS.ProcessEnv = process.env): ReviewAlertConfig | null {
  const inboundToken = env[reviewInboundTokenVariable]?.trim() ?? ''
  const webhookUrl = env[reviewWebhookVariable]?.trim() ?? ''
  if (!inboundToken && !webhookUrl) return null
  if (!inboundToken) throw new Error(`${reviewWebhookVariable} needs ${reviewInboundTokenVariable}`)
  return { inboundToken, webhookUrl: webhookUrl || null, sender: loadSender(env) }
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
  return createReviewAlertsApi({
    service,
    inboundToken: config.inboundToken,
    identity: config.sender ? createGoogleSenderIdentity(config.sender, { fetch: deps.fetch }) : null,
  })
}
