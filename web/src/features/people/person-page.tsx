import { CaretRight, UserCircleDashed } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { historyRules } from '../../../../src/profile/history.js'
import type { PersonRef, Profile } from '../../../../src/profile/profile.js'
import { ApiError } from '../../api/fetch-json.js'
import { announceChange, useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { useOpensInPeopleOps } from '../../shell/nav-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs.js'
import { PersonMemorySection } from '../memory/memory-page.js'
import { editsPositions } from '../positions/api.js'
import { CorrectPlacement } from '../positions/correct-dialog.js'
import { ProposeButton } from '../promotions/propose-dialog.js'
import { loadProbationOf } from '../reviews/probation-api.js'
import { ProbationSection } from '../reviews/probation-panel.js'
import { readsStandout } from '../standout/api.js'
import { StandoutSection } from '../standout/section.js'
import { ComparisonSection } from './comparison-section.js'
import { localToday, tenure } from './format.js'
import { AbsenceParts, CareerParts } from './leader-view.js'
import { loadPerson } from './load.js'
import { messages as peopleMessages } from './messages.js'
import { PastRecords } from './past-records.js'
import { PayTab } from './pay-tab.js'
import { PersonFeedbacks } from './person-feedbacks.js'
import { PersonPageLoading } from './person-loading.js'
import { PersonalTab } from './personal-tab.js'
import { messages as recordsMessages } from './records-messages.js'

const text = peopleMessages.person
const partTypes = new Set<string>([...historyRules.positions.types, ...historyRules.reviews.types])

export const personTabs = ['summary', 'journey', 'data', 'pay'] as const
export type PersonTab = (typeof personTabs)[number]

export function tabsOf(profile: Pick<Profile, 'relation' | 'readable'>): PersonTab[] {
  const { relation, readable } = profile
  if (relation === 'other' && readable.length === 0) return []
  return personTabs.filter(
    (tab) => tab === 'summary' || tab === 'journey' || readable.includes(tab === 'data' ? 'personal' : 'pay'),
  )
}

function Crumb({ name, mine = false }: { name?: string; mine?: boolean }) {
  if (mine) {
    return (
      <header className="e-top">
        <p className="pp-crumb">{text.mine}</p>
      </header>
    )
  }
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

function AwayNote({ to }: { to: string }) {
  return useOpensInPeopleOps(to) ? <small className="pp-away">{shellMessages.seeInPeopleOps}</small> : null
}

function PersonLink({ person, mine }: { person: PersonRef; mine: boolean }) {
  return (
    <Link className="pp-person" to={`/people/${person.id}`}>
      <Avatar name={person.name} personId={person.id} size="sm" />
      <span className="pp-person-text">
        <b>{person.name}</b>
        {person.positionTitle ? <small>{person.positionTitle}</small> : null}
        {mine ? <AwayNote to={`/people/${person.id}`} /> : null}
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

function Hero({ profile, mine }: { profile: Profile; mine: boolean }) {
  const { person } = profile
  const meta = [person.positionTitle, person.teamName].filter(Boolean).join(' · ')
  const chips = statusChips(profile)
  const tone = stateTone(profile)
  const [state, ...relation] = tone ? chips : [null, ...chips]
  const beside = relation.filter((item) => !mine || item !== text.relation.self)
  return (
    <div className="pp-hero">
      <Avatar name={person.name} personId={person.id} size="lg" />
      <div className="pp-hero-text">
        <p className="e-model-eyebrow">{mine ? text.mineEyebrow : text.eyebrow}</p>
        <h1 className="e-model-title">{person.name}</h1>
        {meta || state || beside.length > 0 ? (
          <p className="pp-hero-meta">
            {meta ? <span>{meta}</span> : null}
            {state && tone ? (
              <span className="pp-state">
                <StatusDot status={tone} />
                {state}
              </span>
            ) : null}
            {beside.map((item) => (
              <span key={item} className="pp-relation">
                {item}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function About({
  profile,
  today,
  mine,
  correct,
}: {
  profile: Profile
  today: string
  mine: boolean
  correct?: ReactNode
}) {
  const { person } = profile
  return (
    <section className="pp-section" aria-labelledby="pp-about">
      <div className="pp-h-row">
        <h2 className="pp-h" id="pp-about">
          {text.about}
        </h2>
        {correct}
      </div>
      <dl className="pp-facts">
        <Fact label={text.facts.position}>{person.positionTitle ?? <Missing />}</Fact>
        <Fact label={text.facts.level}>{person.level ?? <Missing />}</Fact>
        <Fact label={text.facts.team}>{person.teamName ?? <Missing />}</Fact>
        <Fact label={text.facts.leader}>
          {profile.leader ? (
            <Link className="pp-link" to={`/people/${profile.leader.id}`}>
              {profile.leader.name}
              {mine ? <AwayNote to={`/people/${profile.leader.id}`} /> : null}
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
  )
}

function EventHistory({ events }: { events: Profile['events'] }) {
  return (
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
  )
}

export type PersonPanels = {
  correct?: ReactNode
  standout?: ReactNode
  journey?: ReactNode
  memory?: ReactNode
  absences?: ReactNode
  career?: ReactNode
  data?: ReactNode
  pay?: ReactNode
}

export function PersonContent({
  profile,
  today,
  tab,
  onTab,
  mine = false,
  panels = {},
}: {
  profile: Profile
  today: string
  tab?: PersonTab
  onTab?: (tab: PersonTab) => void
  mine?: boolean
  panels?: PersonPanels
}) {
  const { person } = profile
  useEffect(() => {
    document.title = pageTitle(mine ? text.mine : person.name)
  }, [mine, person.name])
  const tabs = tabsOf(profile)
  const current = tab && tabs.includes(tab) ? tab : 'summary'
  const about = <About profile={profile} today={today} mine={mine} correct={panels.correct} />
  const content: Record<PersonTab, ReactNode> = {
    summary: (
      <>
        {panels.standout}
        {panels.journey}
        {about}
        {panels.memory}
        {panels.absences}
      </>
    ),
    journey: (
      <>
        {panels.career}
        <EventHistory events={profile.events.filter((event) => !partTypes.has(event.type))} />
      </>
    ),
    data: panels.data,
    pay: panels.pay,
  }
  return (
    <>
      <Crumb name={person.name} mine={mine} />
      <div className="pp-page">
        <div className="pp-main">
          <Hero profile={profile} mine={mine} />
          {tabs.length === 0 ? (
            <>
              {about}
              <EventHistory events={profile.events} />
            </>
          ) : (
            <Tabs className="pp-tabs" value={current} onValueChange={(next) => onTab?.(next as PersonTab)}>
              <TabsList aria-label={recordsMessages.tabs.label}>
                {tabs.map((item) => (
                  <TabsTrigger key={item} value={item}>
                    {recordsMessages.tabs[item]}
                  </TabsTrigger>
                ))}
              </TabsList>
              {tabs.map((item) => (
                <TabsContent key={item} value={item} className="pp-panel">
                  {content[item]}
                </TabsContent>
              ))}
            </Tabs>
          )}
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
                    <PersonLink person={leader} mine={mine} />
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
                    <PersonLink person={report} mine={mine} />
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

export const proposesFor = (profile: Profile, session: Session) =>
  !profile.person.arriving && profile.person.status !== 'offboarded' && readsProbation(profile, session)

export function MyDataPage() {
  const session = useSession()
  return <PersonView personId={session.person.id} mine />
}

export function PersonPage() {
  const { personId = '' } = useParams()
  return <PersonView personId={personId} />
}

function PersonView({ personId, mine = false }: { personId: string; mine?: boolean }) {
  const session = useSession()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const tab = personTabs.find((item) => item === asked) ?? (mine ? 'data' : 'summary')
  const load = useCallback(
    (signal: AbortSignal) => loadPerson(personId, session, signal),
    [personId, session],
  )
  const profile = useResource(load, { live: true })
  const loadJourney = useCallback(
    (signal: AbortSignal) => loadProbationOf(personId, session)(signal),
    [personId, session],
  )
  const probation = useResource(loadJourney)
  const reads = profile.status === 'ready' && readsProbation(profile.data, session)
  if (profile.status === 'ready' && !(reads && probation.status === 'loading')) {
    const { person, relation, readable } = profile.data
    const parts = { personId: person.id, session, relation }
    return (
      <PersonContent
        profile={profile.data}
        today={localToday()}
        mine={mine}
        tab={tab}
        onTab={(next) => setParams({ tab: next }, { replace: true })}
        panels={{
          correct: (
            <span className="pp-h-actions">
              {proposesFor(profile.data, session) ? (
                <ProposeButton
                  person={{ id: person.id, name: person.name }}
                  byPeopleTeam={relation !== 'leader'}
                />
              ) : null}
              {editsPositions(session) ? (
                <CorrectPlacement personId={person.id} onSaved={announceChange} />
              ) : null}
            </span>
          ),
          standout:
            readsStandout(session) && relation !== 'self' ? (
              <StandoutSection personId={person.id} session={session} />
            ) : null,
          journey: reads ? <ProbationSection resource={probation} /> : null,
          memory: session.roles.includes('people_team') ? <PersonMemorySection personId={person.id} /> : null,
          absences: <AbsenceParts {...parts} />,
          career: (
            <>
              {reads ? (
                <ComparisonSection personId={person.id} session={session} leads={relation === 'leader'} />
              ) : null}
              <CareerParts {...parts} />
              <PersonFeedbacks personId={person.id} />
              <PastRecords personId={person.id} mine={mine} />
            </>
          ),
          data: (
            <PersonalTab personId={person.id} session={session} self={readable.includes('self_declared')} />
          ),
          pay: <PayTab personId={person.id} session={session} />,
        }}
      />
    )
  }
  if (profile.status !== 'error') {
    return (
      <>
        <Crumb mine={mine} />
        <PersonPageLoading />
      </>
    )
  }
  const notFound =
    profile.status === 'error' && profile.error instanceof ApiError && profile.error.status === 404
  return (
    <>
      <Crumb mine={mine} />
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
