import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { type ApplicationReferral, loadApplicationReferral } from './api.js'
import { referralMessages } from './messages.js'

const t = referralMessages.application

const safeUrl = (value: string) => {
  const url = /^https?:\/\//i.test(value) ? value : `https://${value}`
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export function ApplicationReferralView({ referral }: { referral: NonNullable<ApplicationReferral> }) {
  const linkedin = referral.linkedinUrl ? safeUrl(referral.linkedinUrl) : null
  return (
    <section className="e-card in-card ref-referral" aria-labelledby="ref-referral-title">
      <h2 id="ref-referral-title" className="e-h2 in-h2">
        {interpolate(t.title, { name: referral.referrerName })}
      </h2>
      {referral.note ? <p>{referral.note}</p> : null}
      {linkedin ? (
        <a className="ref-link" href={linkedin} target="_blank" rel="noreferrer noopener">
          {t.linkedin}
        </a>
      ) : null}
    </section>
  )
}

export function ApplicationReferralNote({ applicationId }: { applicationId: string }) {
  const load = useCallback(
    (signal: AbortSignal) => loadApplicationReferral(applicationId, signal),
    [applicationId],
  )
  const resource = useResource(load)
  if (resource.status !== 'ready' || !resource.data) return null
  return <ApplicationReferralView referral={resource.data} />
}
