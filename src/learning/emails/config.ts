import { z } from 'zod'

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

const trackEmailConfigSchema = z.object({
  sendingEnabled: z.boolean(),
  provider: z.enum(['log', 'cloudflare']),
  senderDomains: z.array(z.string()),
  allowlist: z.array(z.string()),
  cloudflareAccountId: z.string().optional(),
  cloudflareToken: z.string().optional(),
  publicUrl: z.url(),
  appUrl: z.url(),
  dispatchMinutes: z.number().int().min(1).max(120),
  plainFrom: z.email().optional(),
})

export type TrackEmailConfig = z.infer<typeof trackEmailConfigSchema>

export function loadTrackEmailConfig(env: NodeJS.ProcessEnv = process.env): TrackEmailConfig {
  const appUrl = env.BASE_URL || 'http://localhost:3000'
  return trackEmailConfigSchema.parse({
    sendingEnabled: env.LEARNING_EMAIL_SENDING_ENABLED === 'true',
    provider: env.LEARNING_EMAIL_PROVIDER === 'cloudflare' ? 'cloudflare' : 'log',
    senderDomains: list(env.BAIT_SENDER_DOMAINS),
    allowlist: list(env.LEARNING_EMAIL_ALLOWLIST),
    cloudflareAccountId: env.CLOUDFLARE_ACCOUNT_ID || undefined,
    cloudflareToken: env.CLOUDFLARE_EMAIL_TOKEN || undefined,
    publicUrl: env.BAIT_PUBLIC_URL || appUrl,
    appUrl,
    dispatchMinutes: Number(env.LEARNING_EMAIL_DISPATCH_MINUTES || 5),
    plainFrom: env.LEARNING_EMAIL_FROM?.trim().toLowerCase() || undefined,
  })
}

export const defaultTrackEmailConfig: TrackEmailConfig = loadTrackEmailConfig({})
