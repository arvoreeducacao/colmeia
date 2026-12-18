import { CaretRight, UserCircleDashed } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect } from 'react'
import { Link, useParams } from 'react-router'
import { historyRules } from '../../../../src/profile/history.js'
import type { PersonRef, Profile } from '../../../../src/profile/profile.js'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { PersonMemorySection } from '../memory/memory-page.js'
import { loadProbationOf } from '../reviews/probation-api.js'
import { ProbationSection } from '../reviews/probation-panel.js'
import { formatPhone, localToday, tenure } from './format.js'
import { LeaderParts } from './leader-view.js'
import { loadPerson } from './load.js'
import { messages as peopleMessages } from './messages.js'
import { PersonPageLoading } from './person-loading.js'

const text = peopleMessages.person
const tierOrder = ['personal', 'pay'] as const
const partTypes = new Set<string>([...historyRules.positions.types, ...historyRules.reviews.types])

type Field = Profile['fields'][number]

function Crumb({ name }: { name?: string }) {
  return (
    <header className="e-top">
      <nav aria-label={text.breadcrumb} className="pp-crumb">
        <Link className="pp-crumb-link" to="/people">
          {peopleMessages.people.title}
        </Link>
        {name ? (
          <>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{name}</span>
          </>
        ) : null}
      </nav>
    </header>
  )
}

function PersonLink({ person }: { person: PersonRef }) {
  return (
    <Link className="pp-person" to={`/people/${person.id}`}>
      <Avatar name={person.name} personId={person.id} size="sm" />
      <span className="pp-person-text">
        <b>{person.name}</b>
        {person.positionTitle ? <small>{person.positionTitle}</small> : null}
      </span>
    </Link>
  )
}

export function statusChips(profile: Profile): string[] {
  const { person } = profile
  const chips: string[] = []
  if (person.arriving) {
    chips.push(
      person.startDate
        ? interpolate(text.status.arriving, { date: formatCalendarDate(person.startDate) })
        : text.status.arrivingSoon,
    )
  } else if (person.status === 'on_leave') chips.push(text.status.on_leave)
  else if (person.status === 'onboarding') chips.push(text.status.onboarding)
  else if (person.status === 'offboarded' && person.endDate) {
    chips.push(interpolate(text.status.left, { date: formatCalendarDate(person.endDate, 'long') }))
  }
  if (profile.relation !== 'other') chips.push(text.relation[profile.relation])
  return chips
}

export function stateTone(profile: Profile): Status | null {
  const { person } = profile
  if (person.arriving) return 'person'
  if (person.status === 'on_leave') return 'warn'
  if (person.status === 'onboarding') return 'ok'
  if (person.status === 'offboarded' && person.endDate) return 'idle'
  return null
}

export function fieldValue(field: Field): string | null {
  if (field.value && field.field === 'birth_date') return formatCalendarDate(field.value, 'long')
  if (field.value && field.field === 'phone') return formatPhone(field.value)
  return field.value
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pp-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Missing() {
  return <span className="e-muted">{text.notInformed}</span>
}

export function PersonContent({
  profile,
  today,
  leaderParts,
  journey,
  memory,
}: {
  profile: Profile
  today: string
  leaderParts?: ReactNode
  journey?: ReactNode
  memory?: ReactNode
}) {
  const { person } = profile
  useEffect(() => {
    document.title = pageTitle(person.name)
  }, [person.name])
  const meta = [person.positionTitle, person.teamName].filter(Boolean).join(' · ')
  const chips = statusChips(profile)
  const tone = stateTone(profile)
  const [state, ...relation] = tone ? chips : [null, ...chips]
  const tiers = tierOrder
    .map((tier) => ({ tier, fields: profile.fields.filter((field) => field.tier === tier) }))
    .filter((group) => group.fields.length > 0)
  const events = leaderParts ? profile.events.filter((event) => !partTypes.has(event.type)) : profile.events
  return (
    <>
      <Crumb name={person.name} />
      <div className="pp-page">
        <div className="pp-main">
          <div className="pp-hero">
            <Avatar name={person.name} personId={person.id} size="lg" />
            <div className="pp-hero-text">
              <p className="e-model-eyebrow">{text.eyebrow}</p>
              <h1 className="e-model-title">{person.name}</h1>
              {meta || chips.length > 0 ? (
                <p className="pp-hero-meta">
                  {meta ? <span>{meta}</span> : null}
                  {state && tone ? (
                    <span className="pp-state">
                      <StatusDot status={tone} />
                      {state}
                    </span>
                  ) : null}
                  {relation.map((item) => (
                    <span key={item} className="pp-relation">
                      {item}
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          </div>

          {journey}

          <section className="pp-section" aria-labelledby="pp-about">
            <h2 className="pp-h" id="pp-about">
              {text.about}
            </h2>
            <dl className="pp-facts">
              <Fact label={text.facts.position}>{person.positionTitle ?? <Missing />}</Fact>
              <Fact label={text.facts.level}>{person.level ?? <Missing />}</Fact>
              <Fact label={text.facts.team}>{person.teamName ?? <Missing />}</Fact>
              <Fact label={text.facts.leader}>
                {profile.leader ? (
                  <Link className="pp-link" to={`/people/${profile.leader.id}`}>
                    {profile.leader.name}
                  </Link>
                ) : (
                  <span className="e-muted">{text.noLeader}</span>
                )}
              </Fact>
              <Fact label={text.facts.email}>
                <a className="pp-link" href={`mailto:${person.workEmail}`}>
                  {person.workEmail}
                </a>
              </Fact>
              <Fact label={text.facts.startDate}>
                {person.startDate ? formatCalendarDate(person.startDate, 'long') : <Missing />}
              </Fact>
              {person.startDate && !person.arriving && person.status !== 'offboarded' ? (
                <Fact label={text.facts.tenure}>{tenure(person.startDate, today)}</Fact>
              ) : null}
              {person.endDate ? (
                <Fact label={text.facts.endDate}>{formatCalendarDate(person.endDate, 'long')}</Fact>
              ) : null}
            </dl>
          </section>

          {memory}

          {leaderParts}

          {tiers.map(({ tier, fields }) => (
            <section key={tier} className="pp-section" aria-labelledby={`pp-${tier}`}>
              <h2 className="pp-h" id={`pp-${tier}`}>
                {text.tiers[tier].title}
                <HelpTip label={text.whoSees} text={text.tiers[tier].whoSees} />
              </h2>
              <dl className="pp-facts">
                {fields.map((field) => (
                  <Fact key={field.field} label={text.fields[field.field]}>
                    {fieldValue(field) ?? <Missing />}
                  </Fact>
                ))}
              </dl>
            </section>
          ))}

          <section className="pp-section" aria-labelledby="pp-history">
            <h2 className="pp-h" id="pp-history">
              {text.history}
            </h2>
            {events.length === 0 ? (
              <p className="pp-note">{text.historyEmpty}</p>
            ) : (
              <ol className="pp-timeline">
                {events.map((event) => (
                  <li key={event.id}>
                    <time className="e-num" dateTime={event.occurredAt}>
                      {formatCalendarDate(event.occurredAt.slice(0, 10), 'long')}
                    </time>
                    <p>
                      {event.summary}
                      {event.tier === 'general' ? null : (
                        <span className="pp-tier">{text.eventTiers[event.tier]}</span>
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="pp-side">
          <section aria-labelledby="pp-chain">
            <h2 className="pp-h" id="pp-chain">
              {text.chain}
            </h2>
            {profile.chain.length === 0 ? (
              <p className="pp-note">{text.noLeader}</p>
            ) : (
              <ol className="pp-people">
                {profile.chain.map((leader) => (
                  <li key={leader.id}>
                    <PersonLink person={leader} />
                  </li>
                ))}
              </ol>
            )}
          </section>
          {profile.reports.length > 0 ? (
            <section aria-labelledby="pp-reports">
              <h2 className="pp-h" id="pp-reports">
                {text.reports}
                <span className="pp-h-meta e-num">{plural(profile.teamSize, text.teamSize)}</span>
              </h2>
              <ul className="pp-people">
                {profile.reports.map((report) => (
                  <li key={report.id}>
                    <PersonLink person={report} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </>
  )
}

export const readsProbation = (profile: Profile, session: Session) =>
  profile.relation === 'leader' || (profile.relation === 'other' && session.roles.includes('people_team'))

export function PersonPage() {
  const { personId = '' } = useParams()
  const session = useSession()
  const load = useCallback(
    (signal: AbortSignal) => loadPerson(personId, session, signal),
    [personId, session],
  )
  const profile = useResource(load)
  const loadJourney = useCallback(
    (signal: AbortSignal) => loadProbationOf(personId, session)(signal),
    [personId, session],
  )
  const probation = useResource(loadJourney)
  const reads = profile.status === 'ready' && readsProbation(profile.data, session)
  if (profile.status === 'ready' && !(reads && probation.status === 'loading')) {
    const leads = profile.data.relation === 'leader'
    return (
      <PersonContent
        profile={profile.data}
        today={localToday()}
        leaderParts={leads ? <LeaderParts personId={profile.data.person.id} session={session} /> : undefined}
        journey={reads ? <ProbationSection resource={probation} /> : undefined}
        memory={
          session.roles.includes('people_team') ? (
            <PersonMemorySection personId={profile.data.person.id} />
          ) : undefined
        }
      />
    )
  }
  if (profile.status !== 'error') {
    return (
      <>
        <Crumb />
        <PersonPageLoading />
      </>
    )
  }
  const notFound =
    profile.status === 'error' && profile.error instanceof ApiError && profile.error.status === 404
  return (
    <>
      <Crumb />
      <div className="e-body">
        {notFound ? (
          <EmptyState
            icon={UserCircleDashed}
            title={text.notFound.title}
            text={text.notFound.text}
            action={<ButtonLink to="/people">{text.notFound.back}</ButtonLink>}
          />
        ) : (
          <ResourceView resource={profile} loading={text.loading} shape="person" error={text.error}>
            {() => null}
          </ResourceView>
        )}
      </div>
    </>
  )
}
