import { z } from 'zod'
import { ApiError, fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export const referralsPath = '/api/recruiting/referrals'

const dev = import.meta.env.DEV

export const referralSchema = z.object({
  id: z.string(),
  name: z.string(),
  openingId: z.string(),
  openingTitle: z.string(),
  teamName: z.string().nullable(),
  invitedAt: z.string(),
  linkSentAt: z.string().nullable(),
  state: z.enum(['invited', 'active', 'stopped', 'hired', 'withdrawn']),
  stage: z.string().nullable(),
  step: z.number().int(),
  steps: z.number().int(),
  at: z.string().nullable(),
  feedbackSent: z.boolean(),
})
export type Referral = z.infer<typeof referralSchema>

export const referableOpeningSchema = z.object({
  id: z.string(),
  title: z.string(),
  teamName: z.string().nullable(),
})
export type ReferableOpening = z.infer<typeof referableOpeningSchema>

export const myReferralsSchema = z.object({
  referrals: z.array(referralSchema),
  openings: z.array(referableOpeningSchema),
})
export type MyReferrals = z.infer<typeof myReferralsSchema>

export const referralFunnelSchema = z.object({
  openings: z.array(
    z.object({
      openingId: z.string(),
      title: z.string(),
      teamName: z.string().nullable(),
      referrals: z.number().int(),
      applied: z.number().int(),
      passedScreening: z.number().int(),
      reachedInterview: z.number().int(),
      hired: z.number().int(),
    }),
  ),
})
export type ReferralFunnel = z.infer<typeof referralFunnelSchema>['openings']

export const applicationReferralSchema = z.object({
  referral: z
    .object({ referrerName: z.string(), note: z.string().nullable(), linkedinUrl: z.string().nullable() })
    .nullable(),
})
export type ApplicationReferral = z.infer<typeof applicationReferralSchema>['referral']

export type ReferralInput = {
  openingId: string
  name: string
  email: string
  linkedinUrl: string | null
  note: string | null
}

export const loadMyReferrals = (signal: AbortSignal) =>
  fetchJsonOr(referralsPath, myReferralsSchema, {
    signal,
    fallback: dev ? async () => (await import('./example.js')).exampleReferrals() : undefined,
  })

export const loadReferralFunnel = async (signal: AbortSignal) =>
  (
    await fetchJsonOr(`${referralsPath}/funnel`, referralFunnelSchema, {
      signal,
      fallback: dev ? async () => ({ openings: (await import('./example.js')).exampleFunnel() }) : undefined,
    })
  ).openings

export const loadApplicationReferral = async (applicationId: string, signal?: AbortSignal) =>
  (
    await fetchJsonOr(
      `${referralsPath}/applications/${encodeURIComponent(applicationId)}`,
      applicationReferralSchema,
      { signal, fallback: dev ? () => ({ referral: null }) : undefined },
    )
  ).referral

const referralBody = z.object({ referral: referralSchema })

async function post(path: string, body: unknown, fetcher: typeof fetch): Promise<Referral> {
  try {
    const { referral } = await fetchJson(
      path,
      referralBody,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      fetcher,
    )
    return referral
  } catch (error) {
    if (dev && error instanceof ApiError && error.status === 404) {
      return (await import('./example.js')).exampleReferral(body)
    }
    throw error
  }
}

export const refer = (input: ReferralInput, fetcher: typeof fetch = fetch) =>
  post(referralsPath, input, fetcher)

export const resendLink = (id: string, fetcher: typeof fetch = fetch) =>
  post(`${referralsPath}/${encodeURIComponent(id)}/resend`, {}, fetcher)
