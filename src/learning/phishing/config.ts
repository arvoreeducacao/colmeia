import { z } from 'zod'

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

const phishingConfigSchema = z.object({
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

export type PhishingConfig = z.infer<typeof phishingConfigSchema>

export function loadPhishingConfig(env: NodeJS.ProcessEnv = process.env): PhishingConfig {
  const appUrl = env.BASE_URL || 'http://localhost:3000'
  return phishingConfigSchema.parse({
    sendingEnabled: env.PHISHING_SENDING_ENABLED === 'true',
    provider: env.PHISHING_EMAIL_PROVIDER === 'cloudflare' ? 'cloudflare' : 'log',
    senderDomains: list(env.PHISHING_SENDER_DOMAINS),
    allowlist: list(env.PHISHING_SEND_ALLOWLIST),
    cloudflareAccountId: env.CLOUDFLARE_ACCOUNT_ID || undefined,
    cloudflareToken: env.CLOUDFLARE_EMAIL_TOKEN || undefined,
    publicUrl: env.PHISHING_PUBLIC_URL || appUrl,
    appUrl,
    dispatchMinutes: Number(env.PHISHING_DISPATCH_MINUTES || 5),
    plainFrom: env.LEARNING_EMAIL_FROM?.trim().toLowerCase() || undefined,
  })
}

export const defaultPhishingConfig: PhishingConfig = loadPhishingConfig({})
