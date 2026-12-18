import { z } from 'zod'
import { fetchJson } from '../../api/fetch-json.js'

export const slackConnectionPath = '/api/slack/connection'
export const slackConnectPath = '/auth/slack/connect'
export const slackParam = 'slack'
export const slackPagePath = '/me/slack'

export const slackConnectionSchema = z.object({
  available: z.boolean(),
  connected: z.boolean(),
  connectedAt: z.string().nullable().default(null),
  scopes: z.array(z.string()).default([]),
})
export type SlackConnection = z.infer<typeof slackConnectionSchema>

export const slackResults = [
  'connected',
  'other_account',
  'access_denied',
  'missing_scope',
  'invalid_state',
  'oauth_failed',
  'sign_in_required',
] as const
export type SlackResult = (typeof slackResults)[number]

export function slackResult(code: string | null): SlackResult | null {
  return slackResults.find((result) => result === code) ?? null
}

export function loadSlackConnection(signal: AbortSignal): Promise<SlackConnection> {
  return fetchJson(slackConnectionPath, slackConnectionSchema, { signal })
}

export async function disconnectSlack(): Promise<void> {
  const response = await fetch(slackConnectionPath, { method: 'DELETE', credentials: 'same-origin' })
  if (!response.ok) throw new Error(`disconnect failed with ${response.status}`)
}

export function startSlackConnect(): void {
  window.location.assign(slackConnectPath)
}

export function slackHomeRedirect(search: string): string | null {
  const code = new URLSearchParams(search).get(slackParam)
  return code ? `${slackPagePath}?${slackParam}=${encodeURIComponent(code)}` : null
}
