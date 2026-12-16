import type { Icon } from '@phosphor-icons/react'
import {
  Baby,
  Barbell,
  Books,
  CaretRight,
  ChatCircleDots,
  ForkKnife,
  Gift,
  Heartbeat,
  HouseLine,
  MagnifyingGlass,
  Tooth,
} from '@phosphor-icons/react'
import { useCallback, useEffect, useId } from 'react'
import { Link, useSearchParams } from 'react-router'
import type {
  Benefit,
  CareersContent,
  CareersPage as CareersPageData,
  OpeningCard,
} from '../../../../src/careers/types.js'
import { plural } from '../../i18n/format.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Select } from '../../ui/select.js'
import { formatPay } from '../recruiting/format.js'
import { useLoader } from '../recruiting/use-loader.js'
import { PublicFrame, PublicLoadError, useCareers } from './careers-context.js'
import { CustomPublicPage } from './page-frame.js'
import { careersTemplateData, renderPageDocument } from './page-templates.js'
import {
  filterOpenings,
  formatQuoteMonth,
  formatRating,
  type OpeningFilters,
  placeLabel,
  placeOptions,
  ratingTitle,
  safeExternalUrl,
  teamOptions,
  workplaceLabel,
} from './format.js'
import { messages } from './messages.js'

const benefitIcons: Record<Benefit['kind'], Icon> = {
  meal: ForkKnife,
  health: Heartbeat,
  dental: Tooth,
  childcare: Baby,
  fitness: Barbell,
  education: Books,
  remote: HouseLine,
  other: Gift,
}

export function TalentPoolLink({ content }: { content: CareersContent }) {
  const url = safeExternalUrl(content.talentPoolUrl)
  if (!url) return null
  return (
    <a className="e-btn e-btn-default" href={url} rel="noreferrer">
      {messages.talentPool}
    </a>
  )
}

function OpeningRow({ opening }: { opening: OpeningCard }) {
  const teamLine = [opening.team, opening.teamSize ? plural(opening.teamSize, messages.teamSize) : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <li>
      <Link className="cp-job" to={`/careers/${opening.slug}`}>
        <span className="cp-job-main">
          <span className="cp-job-title">{opening.title}</span>
          <span className="cp-job-team">{teamLine}</span>
        </span>
        <span className="cp-job-meta">{workplaceLabel(opening.workplace)}</span>
        <span className="cp-job-meta">{opening.pay ? formatPay(opening.pay) : messages.payUnknown}</span>
        <CaretRight className="cp-job-caret" aria-hidden="true" />
      </Link>
    </li>
  )
}

function Filters({
  openings,
  filters,
  onChange,
}: {
  openings: readonly OpeningCard[]
  filters: OpeningFilters
  onChange: (next: OpeningFilters) => void
}) {
  const searchId = useId()
  const teamId = useId()
  const placeId = useId()
  return (
    <search className="cp-filters" aria-label={messages.filters.label}>
      <label htmlFor={searchId} className="e-visually-hidden">
        {messages.filters.search}
      </label>
      <span className="cp-search">
        <MagnifyingGlass aria-hidden="true" />
        <input
          id={searchId}
          type="search"
          className="cp-search-input"
          placeholder={messages.filters.search}
          value={filters.query}
          onChange={(event) => onChange({ ...filters, query: event.target.value })}
        />
      </span>
      <Select
        id={teamId}
        label={messages.filters.team}
        hideLabel
        size="lg"
        className="cp-select"
        value={filters.team ?? ''}
        options={[
          { value: '', label: messages.filters.allTeams },
          ...teamOptions(openings).map((team) => ({ value: team, label: team })),
        ]}
        onChange={(team) => onChange({ ...filters, team: team || null })}
      />
      <Select
        id={placeId}
        label={messages.filters.where}
        hideLabel
        size="lg"
        className="cp-select"
        value={filters.place ?? ''}
        options={[
          { value: '', label: messages.filters.everywhere },
          ...placeOptions(openings).map((place) => ({ value: place, label: placeLabel(place) })),
        ]}
        onChange={(place) => onChange({ ...filters, place: place || null })}
      />
    </search>
  )
}

function Rating({ rating }: { rating: NonNullable<CareersContent['employerRating']> }) {
  return (
    <section className="cp-card" aria-labelledby="cp-rating">
      <h2 id="cp-rating" className="cp-card-title">
        {ratingTitle(rating.source)}
      </h2>
      <p className="cp-rating">
        <b className="cp-rating-value">{formatRating(rating.rating)}</b>
        <span className="cp-muted">
          {messages.rating.outOf} · {plural(rating.reviewCount, messages.rating.reviews)}
        </span>
      </p>
      {rating.quote ? (
        <figure className="cp-quote">
          <blockquote>“{rating.quote.text}”</blockquote>
          <figcaption className="cp-muted">
            {rating.quote.role}, {formatQuoteMonth(rating.quote.month)}
          </figcaption>
        </figure>
      ) : null}
    </section>
  )
}

function Benefits({ benefits }: { benefits: readonly Benefit[] }) {
  return (
    <section className="cp-card" aria-labelledby="cp-benefits">
      <h2 id="cp-benefits" className="cp-card-title">
        {messages.benefits}
      </h2>
      <ul className="cp-benefits">
        {benefits.map((benefit) => {
          const BenefitIcon = benefitIcons[benefit.kind]
          return (
            <li key={benefit.label} className="cp-benefit">
              <BenefitIcon aria-hidden="true" />
              {benefit.label}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function Contact({ content }: { content: CareersContent }) {
  const url = safeExternalUrl(content.contactUrl)
  if (!url) return null
  return (
    <a className="cp-contact" href={url} rel="noreferrer">
      <ChatCircleDots className="cp-contact-icon" aria-hidden="true" />
      <span>
        <b>{messages.contact.title}</b>
        <span className="cp-muted">{messages.contact.link}</span>
      </span>
    </a>
  )
}

export function CareersView({
  page,
  filters,
  example = false,
  onFilters,
}: {
  page: CareersPageData
  filters: OpeningFilters
  example?: boolean
  onFilters: (next: OpeningFilters) => void
}) {
  const { content } = page
  const shown = filterOpenings(page.openings, filters)
  const filtered = filters.query.trim() !== '' || filters.team !== null || filters.place !== null
  const promise = content.responseDays ? plural(content.responseDays, messages.responseDays) : null
  const talentPoolUrl = safeExternalUrl(content.talentPoolUrl)

  return (
    <PublicFrame
      companyName={content.companyName}
      example={example}
      aside={<TalentPoolLink content={content} />}
    >
      <div className="cp-wrap">
        <section className="cp-list" aria-labelledby="cp-headline">
          <h1 id="cp-headline" className="cp-headline">
            {content.headline}
          </h1>
          {content.subheadline || promise ? (
            <p className="cp-sub">{[content.subheadline, promise].filter(Boolean).join(' ')}</p>
          ) : null}
          {page.openings.length === 0 ? (
            <EmptyState
              icon={MagnifyingGlass}
              title={messages.empty.title}
              text={talentPoolUrl ? messages.empty.text : messages.empty.textWithoutTalentPool}
              action={talentPoolUrl ? <TalentPoolLink content={content} /> : undefined}
            />
          ) : (
            <>
              <Filters openings={page.openings} filters={filters} onChange={onFilters} />
              <h2 className="e-visually-hidden">{messages.openingsLabel}</h2>
              <p className="e-visually-hidden" role="status">
                {plural(shown.length, messages.openingsCount)}
              </p>
              {shown.length === 0 && filtered ? (
                <EmptyState
                  icon={MagnifyingGlass}
                  title={messages.emptyFiltered.title}
                  text={messages.emptyFiltered.text}
                  action={<ButtonLink to="/careers">{messages.emptyFiltered.clear}</ButtonLink>}
                />
              ) : (
                <ul className="cp-jobs">
                  {shown.map((opening) => (
                    <OpeningRow key={opening.slug} opening={opening} />
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
        <aside className="cp-side">
          {content.employerRating ? <Rating rating={content.employerRating} /> : null}
          {content.benefits.length > 0 ? <Benefits benefits={content.benefits} /> : null}
          <Contact content={content} />
        </aside>
      </div>
    </PublicFrame>
  )
}

const loadingRows = ['first', 'second', 'third', 'fourth', 'fifth'] as const
const loadingCards = ['rating', 'benefits', 'contact'] as const

export function CareersLoading() {
  return (
    <div className="cp-wrap cp-skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <div className="cp-list" aria-hidden="true">
        <div className="cp-headline">
          <i className="sk-bone cp-line-bone" style={{ width: '78%' }} />
          <i className="sk-bone cp-line-bone" style={{ width: '52%' }} />
        </div>
        <div className="cp-sub">
          <i className="sk-bone cp-line-bone" style={{ width: '64%' }} />
        </div>
        <div className="cp-filters">
          <i className="sk-input cp-search" />
          <i className="sk-input cp-select cp-field-bone" />
          <i className="sk-input cp-select cp-field-bone" />
        </div>
        <div className="cp-jobs">
          {loadingRows.map((row) => (
            <div key={row} className="cp-job">
              <span className="cp-job-main">
                <span className="cp-job-title">
                  <i className="sk-bone cp-line-bone" style={{ width: '46%' }} />
                </span>
                <span className="cp-job-team">
                  <i className="sk-bone cp-line-bone" style={{ width: '30%' }} />
                </span>
              </span>
              <span className="cp-job-meta">
                <i className="sk-bone cp-line-bone" style={{ width: '72%' }} />
              </span>
              <span className="cp-job-meta">
                <i className="sk-bone cp-line-bone" style={{ width: '72%' }} />
              </span>
              <span className="cp-job-caret" />
            </div>
          ))}
        </div>
      </div>
      <div className="cp-side" aria-hidden="true">
        {loadingCards.map((card) => (
          <i key={card} className={`sk-input cp-card-bone ${card}`} />
        ))}
      </div>
    </div>
  )
}

export function readFilters(params: URLSearchParams): OpeningFilters {
  return {
    query: params.get('q') ?? '',
    team: params.get('team') || null,
    place: params.get('where') || null,
  }
}

export function writeFilters(filters: OpeningFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.query) params.set('q', filters.query)
  if (filters.team) params.set('team', filters.team)
  if (filters.place) params.set('where', filters.place)
  return params
}

export function CareersPage() {
  const { client, example } = useCareers()
  const [params, setParams] = useSearchParams()
  const load = useCallback(
    () => Promise.all([client.getPage(), client.getPublishedPage('careers')] as const),
    [client],
  )
  const { state, reload } = useLoader(load)
  const companyName = state.status === 'ready' ? state.data[0].content.companyName : null

  useEffect(() => {
    if (companyName) document.title = `${messages.openingsLabel} · ${companyName}`
  }, [companyName])

  if (state.status === 'loading') {
    return (
      <PublicFrame companyName={null} example={example} loading>
        <CareersLoading />
      </PublicFrame>
    )
  }

  if (state.status === 'error') {
    return (
      <PublicFrame companyName={null} example={example}>
        <PublicLoadError onRetry={reload} />
      </PublicFrame>
    )
  }

  const [page, published] = state.data
  const custom = published
    ? renderPageDocument(
        published,
        careersTemplateData(page),
        `${messages.openingsLabel} · ${page.content.companyName}`,
      )
    : null
  if (custom) {
    return (
      <CustomPublicPage document={custom} title={`${messages.openingsLabel} · ${page.content.companyName}`} />
    )
  }

  return (
    <CareersView
      page={page}
      filters={readFilters(params)}
      example={example}
      onFilters={(next) => setParams(writeFilters(next), { replace: true })}
    />
  )
}
