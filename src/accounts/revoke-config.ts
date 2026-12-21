import { googleFederationOf } from './google-federation.js'

export const revokeSystems = ['google', 'github', 'aws', 'cloudflare', 'hubspot'] as const

export type RevokeSystem = (typeof revokeSystems)[number]

const isRevokeSystem = (value: string): value is RevokeSystem =>
  (revokeSystems as readonly string[]).includes(value)

export function revokeConfigOf(env: NodeJS.ProcessEnv) {
  const systems: RevokeSystem[] = []
  for (const raw of (env.ACCESS_REVOKE_SYSTEMS ?? '').split(',')) {
    const value = raw.trim().toLowerCase()
    if (!value) continue
    if (!isRevokeSystem(value))
      throw new Error(`ACCESS_REVOKE_SYSTEMS has ${value}, which the Colmeia cannot revoke`)
    if (!systems.includes(value)) systems.push(value)
  }
  const google = googleFederationOf(env)
  const googleCreate = env.ACCESS_GOOGLE_CREATE === 'on'
  if (googleCreate && (!google || !systems.includes('google')))
    throw new Error(
      'ACCESS_GOOGLE_CREATE needs google in ACCESS_REVOKE_SYSTEMS and the GOOGLE_OFFBOARDING_* federation',
    )
  return {
    systems,
    google,
    googleCreate,
    awsDisableFunctionArn: env.AWS_IDENTITY_DISABLE_FUNCTION_ARN || null,
    cloudflareToken: env.CLOUDFLARE_MEMBERS_WRITE_TOKEN || null,
  }
}
