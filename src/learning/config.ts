import { z } from 'zod'
import { loadTrackEmailConfig, type TrackEmailConfig } from './emails/config.js'

const learningConfigSchema = z.object({
  timeZone: z.string().min(1).default('America/Sao_Paulo'),
  orgName: z.string().trim().min(1).max(80).default('Sua Empresa'),
  orgDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
    .default('example.com'),
  reportEmail: z.email().optional(),
  privacyEmail: z.email().optional(),
  filesBucket: z.string().min(3).max(63).optional(),
  filesKey: z.string().min(1).optional(),
  region: z.string().min(1).optional(),
})

export type LearningConfig = z.infer<typeof learningConfigSchema> & { trackEmails: TrackEmailConfig }

export function loadLearningConfig(env: NodeJS.ProcessEnv = process.env): LearningConfig {
  const base = learningConfigSchema.parse({
    timeZone: env.TIME_ZONE || undefined,
    orgName: env.ORG_NAME || undefined,
    orgDomain: env.ORG_PRIMARY_DOMAIN || undefined,
    reportEmail: env.SECURITY_REPORT_EMAIL || undefined,
    privacyEmail: env.PRIVACY_CONTACT_EMAIL || undefined,
    filesBucket: env.LEARNING_BUCKET || undefined,
    filesKey: env.LEARNING_KEY_ARN || undefined,
    region: env.AWS_REGION || undefined,
  })
  return { ...base, trackEmails: loadTrackEmailConfig(env) }
}
