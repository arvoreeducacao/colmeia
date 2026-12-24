import './my-openings.css'
import { Briefcase, CaretRight, MagnifyingGlass, Plus } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { isMissing, OutsideTeam } from '../../app/team-scope.js'
import { interpolate, plural } from '../../i18n/format.js'
import { followsHiring } from '../../session/session.js'
import { useMaybeSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Skeleton } from '../../ui/skeleton.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import type {
  LeaderActivity,
  LeaderOpening,
  LeaderOpeningRow,
  LeaderOpenings,
  LeaderReading,
  VerdictSuggestion,
} from './api/schemas.js'
import {
  daysSince,
  formatClockOrDay,
  formatDay,
  formatRelativeTime,
  formatWhen,
  stageInSentence,
} from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'

const text = messages.mine
const base = '/me/openings'

export const suggestionDot: Record<VerdictSuggestion, Status> = {
  advance: 'ok',
  reject: 'risk',
  unsure: 'idle',
}

const lower = stageInSentence

export function candidatePath(openingId: string, applicationId: string): string {
  return `${base}/${openingId}/applications/${applicationId}`
}

export function nextLabel(reading: Pick<LeaderReading, 'next' | 'nextIsYou'>): string {
  return reading.nextIsYou ? text.withYou : lower(reading.next)
}

export function suggestionLabel(reading: LeaderReading): string {
  if (reading.suggestion === 'advance')
    return interpolate(text.suggestion.advance, { next: nextLabel(reading) })
  return text.suggestion[reading.suggestion]
}

export function metLine(reading: Pick<LeaderReading, 'met' | 'total'>): string | null {
  if (reading.met === null || reading.total === null || reading.total === 0) return null
  return interpolate(text.met, { met: reading.met, total: reading.total })
}

export function activityLine(item: LeaderActivity): string {
  const name = item.name ?? ''
  const stage = item.stage ? lower(item.stage) : ''
  if (item.kind === 'screened') return plural(item.count ?? 0, text.activity.screened)
  if (item.kind === 'requested') return interpolate(text.activity.requested, { title: item.openingTitle })
  if (item.kind === 'hired') return interpolate(text.activity.hired, { name })
  return interpolate(text.activity[item.kind], { name, stage })
}

export function rowFacts(row: LeaderOpeningRow): { text: string; dot?: Status }[] {
  if (row.group === 'with_people_team') {
    const status = text.status[row.status]
    return status ? [{ text: status, dot: 'warn' }] : []
  }
  if (row.group === 'closed') {
    return [
      row.closedAt ? { text: interpolate(text.closedOn, { date: formatDay(row.closedAt) }) } : null,
      row.hired > 0 ? { text: plural(row.hired, text.hired) } : null,
    ].filter((fact): fact is { text: string } => fact !== null)
  }
  const facts: { text: string; dot?: Status }[] = [{ text: plural(row.applications, text.applications) }]
  for (const stage of row.stages) {
    if (stage.owner === 'agent' || stage.active === 0) continue
    facts.push({
      text:
        stage.owner === 'leader'
          ? interpolate(text.withYouAt, { count: stage.active })
          : interpolate(text.atStage, { count: stage.active, stage: lower(stage.name) }),
    })
  }
  if (row.newReadings > 0) facts.push({ text: plural(row.newReadings, text.newReadings), dot: 'info' })
  if (facts.length === 1) facts.push({ text: text.agentScreens })
  return facts
}

function Facts({ facts }: { facts: { text: string; dot?: Status }[] }) {
  if (facts.length === 0) return null
  return (
    <ul className="mo-facts">
      {facts.map((fact) => (
        <li key={fact.text} className={fact.dot ? 'mo-fact is-strong' : 'mo-fact'}>
          {fact.dot ? <StatusDot status={fact.dot} /> : null}
          {fact.text}
        </li>
      ))}
    </ul>
  )
}

function Side({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="mo-side" aria-label={title}>
      <h3 className="mo-side-title">{title}</h3>
      {children}
    </aside>
  )
}

function Activity({ items, now }: { items: readonly LeaderActivity[]; now: Date }) {
  if (items.length === 0) return <p className="mo-muted">{text.sinceEmpty}</p>
  return (
    <ul className="mo-activity">
      {items.map((item) => (
        <li key={item.id}>
          <time dateTime={item.at}>{formatClockOrDay(item.at, now)}</time>
          <span>{activityLine(item)}</span>
        </li>
      ))}
    </ul>
  )
}

function minutes(seconds: number | null): string | null {
  return seconds === null ? null : interpolate(text.minutes, { count: Math.max(1, Math.round(seconds / 60)) })
}

function LatestReading({ reading, now }: { reading: LeaderReading; now: Date }) {
  const when = formatWhen(reading.startsAt, now)
  return (
    <section className="mo-hero" aria-labelledby="mo-hero-title">
      <p className="mo-hero-eyebrow">
        <StatusDot status="info" />
        <span>{text.latest.eyebrow}</span>
        <span className="mo-muted">· {reading.openingTitle}</span>
      </p>
      <h3 className="mo-hero-title" id="mo-hero-title">
        {interpolate(text.latest.title, { name: reading.name, stage: lower(reading.stage), when })}
      </h3>
      {reading.summary ? <p className="mo-hero-detail">{reading.summary}</p> : null}
      <dl className="mo-hero-facts">
        <div>
          <dt>{text.latest.suggests}</dt>
          <dd>
            <StatusDot status={suggestionDot[reading.suggestion]} />
            {suggestionLabel(reading)}
          </dd>
        </div>
        <div>
          <dt>{text.latest.decides}</dt>
          <dd>{text.decider[reading.decider]}</dd>
        </div>
        {reading.durationSeconds !== null ? (
          <div>
            <dt>{text.latest.length}</dt>
            <dd>{minutes(reading.durationSeconds)}</dd>
          </div>
        ) : null}
      </dl>
      <ButtonLink to={candidatePath(reading.openingId, reading.applicationId)} variant="primary">
        {text.latest.read}
      </ButtonLink>
    </section>
  )
}

function OpeningRowItem({ row, now }: { row: LeaderOpeningRow; now: Date }) {
  const eyebrow =
    row.group === 'with_people_team'
      ? interpolate(text.requested, { date: formatDay(row.createdAt) })
      : row.group === 'open'
        ? [
            row.team,
            interpolate(text.openedFor, {
              days: plural(daysSince(row.openedAt ?? row.createdAt, now), text.days),
            }),
          ]
            .filter(Boolean)
            .join(' · ')
        : row.team
  const to = `${base}/${row.id}`
  return (
    <li className="mo-row">
      <div className="mo-text">
        {eyebrow ? <p className="mo-eyebrow">{eyebrow}</p> : null}
        <h4 className="mo-title">
          <Link to={to} className="mo-title-link">
            {row.title}
          </Link>
        </h4>
        <Facts facts={rowFacts(row)} />
      </div>
      <ButtonLink to={to} variant="tertiary" className="mo-action" tabIndex={-1} aria-hidden="true">
        {row.group === 'with_people_team' ? text.seeRequest : text.seeOpening}
      </ButtonLink>
    </li>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="mo-group">
      <h3 className="mo-group-title">
        {title}
        <span className="e-num">{count}</span>
      </h3>
      <ul className="mo-list">{children}</ul>
    </section>
  )
}

const groups = ['open', 'with_people_team', 'closed'] as const

function AskButton({ leads }: { leads: boolean }) {
  return (
    <ButtonLink to={`${base}/new`} variant={leads ? 'primary' : 'default'}>
      <Plus aria-hidden="true" />
      {text.ask}
    </ButtonLink>
  )
}

export function MyOpeningsView({ data, now }: { data: LeaderOpenings; now: Date }) {
  const open = data.openings.filter((row) => row.group === 'open').length
  const ask = <AskButton leads={!data.latest || data.openings.length === 0} />
  return (
    <div className="mo">
      <ReadingMemory shown={data.openings.length > 0 && data.latest !== null && data.latest !== undefined} />
      <header className="mo-head">
        <p className="mo-eyebrow">{text.eyebrow}</p>
        <h2 className="mo-h1">{text.title}</h2>
        <div className="mo-summary-row">
          <p className="mo-summary">
            {data.newReadings > 0 ? (
              <>
                <b>{plural(data.newReadings, text.readings)}</b>
                {text.readingsTail}
              </>
            ) : null}
            {data.newReadings > 0 ? plural(open, text.open) : sentenceStart(plural(open, text.open))}
          </p>
          {data.openings.length > 0 ? ask : null}
        </div>
      </header>
      {data.openings.length === 0 ? (
        <div className="mo-empty">
          <EmptyState icon={Briefcase} title={text.empty.title} text={text.empty.text} action={ask} />
        </div>
      ) : (
        <div className="mo-main">
          {data.latest ? <LatestReading reading={data.latest} now={now} /> : null}
          {groups.map((group) => {
            const rows = data.openings.filter((row) => row.group === group)
            if (rows.length === 0) return null
            return (
              <Group key={group} title={text.groups[group]} count={rows.length}>
                {rows.map((row) => (
                  <OpeningRowItem key={row.id} row={row} now={now} />
                ))}
              </Group>
            )
          })}
        </div>
      )}
      <Side title={text.since}>
        <Activity items={data.activity} now={now} />
      </Side>
    </div>
  )
}

export function MyOpeningsPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listMine(), [client])
  const resource = useResource(load)
  return (
    <>
      <MyCrumbs />
      <div className="e-body">
        {resource.status === 'loading' ? (
          <MineLoading
            eyebrow={text.eyebrow}
            title={text.title}
            label={text.loading}
            action={<AskButton leads={!lastHadReading()} />}
            hero={lastHadReading()}
          />
        ) : (
          <ResourceView resource={resource} loading={text.loading} shape="groups" error={text.failure}>
            {(data) => <MyOpeningsView data={data} now={new Date()} />}
          </ResourceView>
        )}
      </div>
    </>
  )
}

const heroKey = 'colmeia.my-openings.hero'

export function lastHadReading(): boolean {
  try {
    return globalThis.localStorage?.getItem(heroKey) !== 'none'
  } catch {
    return true
  }
}

function rememberReading(shown: boolean) {
  try {
    if (shown) globalThis.localStorage?.removeItem(heroKey)
    else globalThis.localStorage?.setItem(heroKey, 'none')
  } catch {}
}

function ReadingMemory({ shown }: { shown: boolean }) {
  useEffect(() => rememberReading(shown), [shown])
  return null
}

function ReadingBones() {
  return (
    <div className="mo-hero mo-hero-bones" aria-hidden="true">
      <i className="sk-bone mo-bone-eyebrow" />
      <span className="mo-bone-block mo-bone-title">
        <i className="sk-bone" />
        <i className="sk-bone mo-bone-narrow" />
      </span>
      <span className="mo-bone-block mo-bone-detail">
        <i className="sk-bone" />
        <i className="sk-bone" />
        <i className="sk-bone mo-bone-narrow" />
        <i className="sk-bone mo-bone-narrow" />
      </span>
      <i className="sk-bone mo-bone-facts" />
      <i className="sk-bone mo-bone-action" />
    </div>
  )
}

export function MineLoading({
  eyebrow,
  title,
  label,
  action = null,
  hero = false,
}: {
  eyebrow: string
  title: string
  label: string
  action?: ReactNode
  hero?: boolean
}) {
  return (
    <div className="mo" aria-busy="true">
      <header className="mo-head">
        <p className="mo-eyebrow">{eyebrow}</p>
        <h2 className="mo-h1">{title}</h2>
        <div className="mo-summary-row">
          <i className="sk-bone mo-summary-bone" aria-hidden="true" />
          {action}
        </div>
      </header>
      <div className="mo-main">
        {hero ? <ReadingBones /> : null}
        <Skeleton shape="groups" label={label} rows={hero ? 1 : 2} />
      </div>
    </div>
  )
}

function MyCrumbs({ opening }: { opening?: { title: string } }) {
  const title = opening?.title ?? text.title
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        {opening ? (
          <>
            <Link className="rc-crumb-link" to={base}>
              {text.crumb}
            </Link>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{opening.title}</span>
          </>
        ) : (
          <span aria-current="page">{text.crumb}</span>
        )}
      </nav>
    </header>
  )
}

const o = text.opening

function Funnel({ stages }: { stages: LeaderOpening['stages'] }) {
  return (
    <ol className="mo-funnel" aria-label={o.funnelLabel}>
      {stages.map((stage) => (
        <li key={stage.key} className={stage.owner === 'leader' ? 'mo-stage is-yours' : 'mo-stage'}>
          <span className="mo-stage-count e-num">{stage.count}</span>
          <span className="mo-stage-name">{stage.owner === 'leader' ? o.withYou : stage.name}</span>
          {o.owners[stage.owner] === stage.name ? null : (
            <span className="mo-stage-owner">{o.owners[stage.owner]}</span>
          )}
        </li>
      ))}
    </ol>
  )
}

function CandidateRow({
  to,
  eyebrow,
  name,
  facts,
  action,
}: {
  to: string
  eyebrow: string | null
  name: string
  facts: { text: string; dot?: Status }[]
  action: string
}) {
  return (
    <li className="mo-row">
      <div className="mo-text">
        {eyebrow ? <p className="mo-eyebrow">{eyebrow}</p> : null}
        <h4 className="mo-title">
          <Link to={to} className="mo-title-link">
            {name}
          </Link>
        </h4>
        <Facts facts={facts} />
      </div>
      <ButtonLink to={to} variant="tertiary" className="mo-action" tabIndex={-1} aria-hidden="true">
        {action}
      </ButtonLink>
    </li>
  )
}

function scheduled(at: string | null): string {
  return at ? interpolate(o.scheduledFor, { date: formatDay(at) }) : o.scheduling
}

function workplaceOf(opening: LeaderOpening): string | null {
  if (!opening.workplace) return null
  const mode = o.workplace[opening.workplace.mode]
  return opening.workplace.city ? interpolate(o.workplaceIn, { mode, city: opening.workplace.city }) : mode
}

export function MyOpeningView({
  opening,
  now,
  viewerId,
}: {
  opening: LeaderOpening
  now: Date
  viewerId: string | null
}) {
  const eyebrow = [
    opening.team,
    opening.openedAt
      ? interpolate(text.openedFor, { days: plural(daysSince(opening.openedAt, now), text.days) })
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const waiting = text.status[opening.status] ? `${text.status[opening.status]}.` : null
  const facts: [string, string | null][] = [
    [o.requestedBy, opening.requestedBy.id === viewerId ? o.you : opening.requestedBy.name],
    [o.peoplePartner, opening.peoplePartner?.name ?? null],
    [o.seats, String(opening.headcount)],
    [o.where, workplaceOf(opening)],
  ]
  return (
    <div className="mo">
      <header className="mo-head">
        {eyebrow ? <p className="mo-eyebrow">{eyebrow}</p> : null}
        <h2 className="mo-h1">{opening.title}</h2>
        <p className="mo-summary">
          {opening.newReadings.length > 0 ? (
            <>
              <b>{plural(opening.newReadings.length, o.summaryReadings)}</b>,{' '}
            </>
          ) : null}
          {waiting
            ? waiting
            : opening.newReadings.length > 0
              ? plural(opening.withYou.length, o.summaryWithYou)
              : sentenceStart(plural(opening.withYou.length, o.summaryWithYou))}
        </p>
        {opening.status === 'intake' ? (
          <div className="mo-answer">
            <ButtonLink to={`/me/openings/new?opening=${opening.id}`} variant="primary">
              {text.answer}
            </ButtonLink>
          </div>
        ) : null}
      </header>
      <div className="mo-main">
        <Funnel stages={opening.stages} />
        <Group title={o.newReadings} count={opening.newReadings.length}>
          {opening.newReadings.length === 0 ? (
            <li className="mo-row is-empty">{o.noReadings}</li>
          ) : (
            opening.newReadings.map((reading) => (
              <CandidateRow
                key={reading.applicationId}
                to={candidatePath(opening.id, reading.applicationId)}
                eyebrow={[
                  reading.stage,
                  formatRelativeTime(reading.startsAt, now),
                  minutes(reading.durationSeconds),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                name={reading.name}
                facts={[
                  ...(metLine(reading) ? [{ text: metLine(reading) as string }] : []),
                  { text: text.suggestionShort[reading.suggestion], dot: suggestionDot[reading.suggestion] },
                  { text: text.deciderLine[reading.decider] },
                ]}
                action={o.readIt}
              />
            ))
          )}
        </Group>
        <Group title={o.withYou} count={opening.withYou.length}>
          {opening.withYou.length === 0 ? (
            <li className="mo-row is-empty">{o.nobody}</li>
          ) : (
            opening.withYou.map((person) => (
              <CandidateRow
                key={person.applicationId}
                to={candidatePath(opening.id, person.applicationId)}
                eyebrow={scheduled(person.interviewAt)}
                name={person.name}
                facts={[
                  ...(person.previous
                    ? [
                        {
                          text: interpolate(text.metOf, {
                            stage: person.previous.stage,
                            met: person.previous.met,
                            total: person.previous.total,
                          }),
                        },
                      ]
                    : []),
                  ...(person.enteredAt
                    ? [{ text: interpolate(o.movedOn, { date: formatDay(person.enteredAt) }) }]
                    : []),
                ]}
                action={
                  person.previous
                    ? interpolate(o.readPrevious, { stage: lower(person.previous.stage) })
                    : o.see
                }
              />
            ))
          )}
        </Group>
        {opening.withPeopleTeam.people.length > 0 ? (
          <Group
            title={
              opening.withPeopleTeam.stage
                ? interpolate(o.withPeopleTeam, { stage: lower(opening.withPeopleTeam.stage) })
                : o.withPeopleTeamPlain
            }
            count={opening.withPeopleTeam.people.length}
          >
            {opening.withPeopleTeam.people.map((person) => (
              <CandidateRow
                key={person.applicationId}
                to={candidatePath(opening.id, person.applicationId)}
                eyebrow={null}
                name={person.name}
                facts={[{ text: scheduled(person.interviewAt) }]}
                action={o.see}
              />
            ))}
          </Group>
        ) : null}
      </div>
      <Side title={o.side}>
        <dl className="mo-sheet">
          {facts.map(([label, value]) =>
            value ? (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
        <h3 className="mo-side-title">{text.since}</h3>
        <Activity items={opening.activity} now={now} />
      </Side>
    </div>
  )
}

export function MyOpeningPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const session = useMaybeSession()
  const load = useCallback(() => client.getMine(openingId), [client, openingId])
  const resource = useResource(load)
  return (
    <>
      <MyCrumbs opening={resource.status === 'ready' ? resource.data : { title: text.crumb }} />
      <div className="e-body">
        {isMissing(resource) ? (
          <OutsideTeam follows={followsHiring} to={`/openings/${encodeURIComponent(openingId)}`}>
            <EmptyState
              icon={MagnifyingGlass}
              {...messages.opening.notFound}
              action={<ButtonLink to={base}>{messages.opening.backToOpenings}</ButtonLink>}
            />
          </OutsideTeam>
        ) : (
          <ResourceView resource={resource} loading={o.loading} shape="groups" error={o.failure}>
            {(data) => (
              <MyOpeningView opening={data} now={new Date()} viewerId={session?.person.id ?? null} />
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}

function sentenceStart(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
