import type { ServiceAccountKey } from '../recruiting/channels/google.js'
import { type ArvoreReaderConfig, arvoreConfigOf } from './arvore.js'
import { type ArvoreExecutorConfig, arvoreExecutorConfigOf } from './arvore-executor.js'
import type { AwsIdentityConfig } from './aws.js'
import { type CloudflareReaderConfig, cloudflareConfigOf } from './cloudflare.js'
import {
  type ExecutorMode,
  type ExecutorServiceConfig,
  executorExitsOf,
  executorModeOf,
  executorServiceConfigOf,
  googleSuspendByServiceOf,
} from './executor-service.js'
import type { GitHubReaderConfig } from './github.js'
import { type GlitchtipReaderConfig, glitchtipConfigOf } from './glitchtip.js'
import type { GoogleDirectoryConfig } from './google.js'
import type { GoogleFederationConfig } from './google-federation.js'
import { googleFederationOf } from './google-federation.js'
import { type HubSpotReaderConfig, hubspotConfigOf } from './hubspot.js'
import {
  type InternalUserSystem,
  type InternalUsersConfig,
  internalUserSystems,
  internalUsersConfigOf,
} from './internal-users.js'
import { type MetabaseReaderConfig, metabaseConfigOf } from './metabase.js'
import { type PostHogReaderConfig, posthogConfigOf } from './posthog.js'
import { type RevokeSystem, revokeConfigOf } from './revoke-config.js'

export type AccountsConfig = {
  google: GoogleDirectoryConfig | null
  slack: { botToken: string } | null
  github: GitHubReaderConfig | null
  aws: AwsIdentityConfig | null
  arvore: ArvoreReaderConfig | null
  arvoreExecutor: ArvoreExecutorConfig | null
  metabase: MetabaseReaderConfig | null
  posthog: PostHogReaderConfig | null
  glitchtip: GlitchtipReaderConfig | null
  hubspot: HubSpotReaderConfig | null
  cloudflare: CloudflareReaderConfig | null
  internal: Partial<Record<InternalUserSystem, InternalUsersConfig>>
  revoke: {
    systems: RevokeSystem[]
    google: GoogleFederationConfig | null
    googleCreate: boolean
    awsDisableFunctionArn: string | null
    cloudflareToken: string | null
  }
  executorMode: ExecutorMode
  executorService: ExecutorServiceConfig | null
  exits: boolean
  googleSuspendByService: boolean
  arrivalGrants: boolean
  intervalMs: number
}

const pem = (value: string) => value.replace(/\\n/g, '\n')

function googleOf(env: NodeJS.ProcessEnv): GoogleDirectoryConfig | null {
  const { GOOGLE_SERVICE_ACCOUNT_KEY, GOOGLE_DIRECTORY_ADMIN } = env
  const customer = env.GOOGLE_DIRECTORY_CUSTOMER || 'my_customer'
  if (env.GOOGLE_DIRECTORY_FEDERATED === 'on') {
    const federation = googleFederationOf(env)
    if (!federation || !GOOGLE_DIRECTORY_ADMIN)
      throw new Error('GOOGLE_DIRECTORY_FEDERATED needs GOOGLE_OFFBOARDING_* and GOOGLE_DIRECTORY_ADMIN')
    return { federation, admin: GOOGLE_DIRECTORY_ADMIN, customer }
  }
  if (!GOOGLE_SERVICE_ACCOUNT_KEY || !GOOGLE_DIRECTORY_ADMIN) return null
  const key = JSON.parse(GOOGLE_SERVICE_ACCOUNT_KEY) as ServiceAccountKey
  if (!key.client_email || !key.private_key)
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is not a service account key')
  return { key, admin: GOOGLE_DIRECTORY_ADMIN, customer }
}

function githubOf(env: NodeJS.ProcessEnv): GitHubReaderConfig | null {
  const org = env.GITHUB_READER_ORG
  if (!org) return null
  if (env.GITHUB_READER_APP_ID && env.GITHUB_READER_PRIVATE_KEY)
    return {
      org,
      auth: { kind: 'app', appId: env.GITHUB_READER_APP_ID, privateKey: pem(env.GITHUB_READER_PRIVATE_KEY) },
    }
  if (env.GITHUB_READER_TOKEN) return { org, auth: { kind: 'token', token: env.GITHUB_READER_TOKEN } }
  return null
}

function awsOf(env: NodeJS.ProcessEnv): AwsIdentityConfig | null {
  const identityStoreId = env.AWS_IDENTITY_STORE_ID
  const region = env.AWS_IDENTITY_REGION || env.AWS_REGION
  if (!identityStoreId || !region) return null
  return { identityStoreId, region, roleArn: env.AWS_IDENTITY_READ_ROLE_ARN || null }
}

function internalOf(env: NodeJS.ProcessEnv): AccountsConfig['internal'] {
  const internal: AccountsConfig['internal'] = {}
  for (const system of internalUserSystems) {
    const config = internalUsersConfigOf(system, env)
    if (config) internal[system] = config
  }
  return internal
}

export function loadAccountsConfig(env: NodeJS.ProcessEnv = process.env): AccountsConfig {
  const minutes = Number(env.ACCOUNT_READ_MINUTES || 60)
  if (!Number.isFinite(minutes) || minutes < 5) throw new Error('ACCOUNT_READ_MINUTES must be 5 or more')
  const executorMode = executorModeOf(env)
  return {
    google: googleOf(env),
    slack: env.SLACK_BOT_TOKEN ? { botToken: env.SLACK_BOT_TOKEN } : null,
    github: githubOf(env),
    aws: awsOf(env),
    arvore: arvoreConfigOf(env),
    arvoreExecutor: arvoreExecutorConfigOf(env),
    metabase: metabaseConfigOf(env),
    posthog: posthogConfigOf(env),
    glitchtip: glitchtipConfigOf(env),
    hubspot: hubspotConfigOf(env),
    cloudflare: cloudflareConfigOf(env),
    internal: internalOf(env),
    revoke: revokeConfigOf(env),
    executorMode,
    executorService: executorMode === 'off' ? null : executorServiceConfigOf(env),
    exits: executorExitsOf(env, executorMode),
    googleSuspendByService: googleSuspendByServiceOf(env, executorMode),
    arrivalGrants: env.ACCESS_ARRIVAL_GRANTS === 'on',
    intervalMs: minutes * 60_000,
  }
}
