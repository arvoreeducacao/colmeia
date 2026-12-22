import { ArrowLeft, Printer, SealCheck } from '@phosphor-icons/react'
import { useEffect, useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Certificate, loadCertificate, type TrackPeople } from './api.js'
import { messages } from './messages.js'
import { trackRoute } from './my-tracks-page.js'
import { peopleRoute, teamRoute } from './training-page.js'

export const myCertificateRoute = (trackId: string) => `/me/tracks/${encodeURIComponent(trackId)}/certificate`

export function CertificateArticle({ certificate }: { certificate: Certificate }) {
  const text = messages.certificate
  const brand = certificate.organization ? `${text.brand} · ${certificate.organization}` : text.brand
  return (
    <article className="lr-cert" aria-label={interpolate(text.label, { name: certificate.person.name })}>
      <p className="lr-cert-brand">
        <SealCheck weight="fill" aria-hidden="true" className="lr-cert-mark" />
        {brand}
      </p>
      <p className="lr-cert-kicker">{text.kicker}</p>
      <h1 className="lr-cert-name">{certificate.person.name}</h1>
      <p className="lr-cert-text">
        {certificate.units.length === 0
          ? interpolate(text.whole, { track: certificate.track.title })
          : interpolate(text.text, {
              track: certificate.track.title,
              units: plural(certificate.units.length, text.units),
            })}
      </p>
      <ol className="lr-cert-units">
        {certificate.units.map((unit, index) => (
          <li key={unit.title}>
            <span className="lr-cert-unit-n" aria-hidden="true">
              {index + 1}
            </span>
            {unit.title}
            {unit.framing === 'privacy' ? <span className="lr-cert-tag">{text.privacyTag}</span> : null}
          </li>
        ))}
      </ol>
      <dl className="lr-cert-foot">
        <div>
          <dt>{text.completedOn}</dt>
          <dd>
            <time dateTime={certificate.completedOn}>
              {formatCalendarDate(certificate.completedOn, 'long')}
            </time>
          </dd>
        </div>
        <div>
          <dt>{text.email}</dt>
          <dd>{certificate.person.email}</dd>
        </div>
      </dl>
    </article>
  )
}

export function CertificateView({ certificate, backTo }: { certificate: Certificate; backTo: string }) {
  return (
    <div className="lr-cert-page">
      <div className="lr-cert-bar">
        <Link to={backTo} className="lr-proof-back">
          <ArrowLeft aria-hidden="true" />
          {messages.certificate.back}
        </Link>
        <Button variant="primary" onClick={() => window.print()}>
          <Printer aria-hidden="true" />
          {messages.certificate.print}
        </Button>
      </div>
      <CertificateArticle certificate={certificate} />
    </div>
  )
}

export function CertificatePending({ trackId }: { trackId: string }) {
  const { pending } = messages.certificate
  return (
    <EmptyState
      icon={SealCheck}
      title={pending.title}
      text={pending.text}
      action={<ButtonLink to={trackRoute(trackId)}>{pending.action}</ButtonLink>}
    />
  )
}

export function CertificatePage({ scope = 'everyone' }: { scope?: TrackPeople['scope'] }) {
  const { trackId = '', personId = null } = useParams()
  const load = useMemo(() => loadCertificate(trackId, personId), [trackId, personId])
  const resource = useResource(load)
  useEffect(() => {
    document.title = pageTitle(messages.certificate.title)
  }, [])
  const pending =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 409
  const backTo = personId ? (scope === 'team' ? teamRoute : peopleRoute)(trackId) : trackRoute(trackId)
  return (
    <div className="e-body lr-body">
      {pending ? (
        <CertificatePending trackId={trackId} />
      ) : (
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="detail"
          error={{ title: messages.certificate.loadError, ...messages.failure }}
        >
          {(certificate) => <CertificateView certificate={certificate} backTo={backTo} />}
        </ResourceView>
      )}
    </div>
  )
}
