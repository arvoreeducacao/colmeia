export type SlackConnectionsConfig = { clientId: string; clientSecret: string }

export const SLACK_USER_SCOPES = [
  'channels:history',
  'channels:read',
  'im:history',
  'im:read',
  'mpim:history',
  'mpim:read',
] as const

export const SLACK_CALLBACK_PATH = '/auth/slack/callback'

export function loadSlackConnectionsConfig(
  env: NodeJS.ProcessEnv = process.env,
): SlackConnectionsConfig | undefined {
  const clientId = env.SLACK_CLIENT_ID?.trim() || undefined
  const clientSecret = env.SLACK_CLIENT_SECRET?.trim() || undefined
  if (!clientId && !clientSecret) return undefined
  if (!clientId || !clientSecret) throw new Error('set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET together')
  return { clientId, clientSecret }
}
