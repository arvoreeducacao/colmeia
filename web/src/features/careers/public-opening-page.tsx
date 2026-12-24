import { Briefcase, CurrencyCircleDollar, MagnifyingGlass, MapPin } from '@phosphor-icons/react'
import { useCallback, useEffect } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import type { CareersPage } from '../../../../src/careers/types.js'
import { ApiError } from '../../api/fetch-json.js'
import { plural } from '../../i18n/format.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { formatPay } from '../recruiting/format.js'
import { useLoader } from '../recruiting/use-loader.js'
import { applicationSource } from './application-source.js'
import type { PublicOpening } from './careers-client.js'
import { PublicFrame, PublicLoadError, PublicLoading, useCareers } from './careers-context.js'
import { Contact, TalentPoolLink } from './careers-page.js'
import { workplaceLabel } from './format.js'
import { messages } from './messages.js'
import { CustomPublicPage } from './page-frame.js'
import { openingTemplateData, renderPageDocument } from './page-templates.js'
import { referralToken } from './referral-invitation.js'

const text = messages.opening

export function mountStructuredData(
  host: Pick<Document, 'createElement' | 'head'>,
  data: Record<string, unknown>,
): () => void {
  const script = host.createElement('script')
  script.type = 'application/ld+json'
  script.textContent = JSON.stringify(data)
  host.head.append(script)
  return () => script.remove()
}

export function PublicOpeningView({
  data,
  page,
  example = false,
}: {
  data: PublicOpening
  page: CareersPage
  example?: boolean
}) {
  const { opening } = data
  const others = page.openings.filter((card) => card.slug !== opening.slug).length

  useEffect(() => mountStructuredData(document, data.structuredData), [data.structuredData])

  return (
    <PublicFrame
      companyName={data.companyName}
      example={example}
      aside={
        <Link className="cp-top-link" to="/careers">
          {plural(others, text.otherOpenings)}
        </Link>
      }
    >
      <div className="cp-wrap cp-opening">
        <article className="cp-opening-main" aria-labelledby="cp-opening-title">
          <p className="cp-eyebrow">{opening.team}</p>
          <h1 id="cp-opening-title" className="cp-opening-title">
            {opening.title}
          </h1>
          <ul className="cp-facts" aria-label={text.details}>
            <li>
              <MapPin aria-hidden="true" />
              {workplaceLabel(opening.workplace)}
            </li>
            {opening.contract ? (
              <li>
                <Briefcase aria-hidden="true" />
                {messages.contract[opening.contract]}
              </li>
            ) : null}
            <li>
              <CurrencyCircleDollar aria-hidden="true" />
              {opening.pay ? formatPay(opening.pay) : messages.payUnknown}
            </li>
          </ul>
          <p className="cp-summary">{opening.summary}</p>
          {opening.responsibilities.length > 0 ? (
            <section aria-labelledby="cp-responsibilities">
              <h2 id="cp-responsibilities" className="cp-section-title">
                {text.responsibilities}
              </h2>
              <ul className="cp-bullets">
                {opening.responsibilities.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {opening.requirements.length > 0 ? (
            <section aria-labelledby="cp-requirements">
              <h2 id="cp-requirements" className="cp-section-title">
                {text.requirements}
              </h2>
              <ul className="cp-bullets">
                {opening.requirements.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
        <aside className="cp-side">
          <section className="cp-card cp-apply" aria-labelledby="cp-apply">
            <h2 id="cp-apply" className="cp-card-title">
              {text.apply.title}
            </h2>
            <p className="cp-muted">{text.apply.text}</p>
            <ButtonLink variant="primary" to={`/careers/${opening.slug}/apply`}>
              {text.apply.start}
            </ButtonLink>
            <TalentPoolLink content={page.content} />
          </section>
          <Contact content={page.content} />
        </aside>
      </div>
    </PublicFrame>
  )
}

export function NotFoundOpening({ companyName, example }: { companyName: string | null; example: boolean }) {
  return (
    <PublicFrame companyName={companyName} example={example}>
      <EmptyState
        icon={MagnifyingGlass}
        title={text.notFound.title}
        text={text.notFound.text}
        action={<ButtonLink to="/careers">{text.notFound.back}</ButtonLink>}
      />
    </PublicFrame>
  )
}

export function PublicOpeningPage() {
  const { slug = '' } = useParams()
  const { search } = useLocation()
  useEffect(() => {
    referralToken(slug, search)
    applicationSource(slug, search)
  }, [slug, search])
  const { client, example } = useCareers()
  const load = useCallback(
    () =>
      Promise.all([client.getOpening(slug), client.getPage(), client.getPublishedPage('opening')] as const),
    [client, slug],
  )
  const { state, reload } = useLoader(load)
  const missing = state.status === 'error' && state.error instanceof ApiError && state.error.status === 404
  const title =
    state.status === 'ready'
      ? `${state.data[0].opening.title} · ${state.data[0].companyName}`
      : missing
        ? text.notFound.title
        : null

  useEffect(() => {
    if (title) document.title = title
  }, [title])

  if (state.status === 'loading') {
    return (
      <PublicFrame companyName={null} example={example} loading>
        <PublicLoading shape="detail" heading />
      </PublicFrame>
    )
  }
  if (state.status === 'error') {
    if (missing) return <NotFoundOpening companyName={null} example={example} />
    return (
      <PublicFrame companyName={null} example={example}>
        <PublicLoadError onRetry={reload} />
      </PublicFrame>
    )
  }
  const [data, page, published] = state.data
  const custom =
    published && title
      ? renderPageDocument(published, openingTemplateData(data.opening, data.companyName), title)
      : null
  if (custom && title) return <CustomPublicPage document={custom} title={title} />
  return <PublicOpeningView data={data} page={page} example={example} />
}
