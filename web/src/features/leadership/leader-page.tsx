import { CalendarBlank, Check, LockSimple, Ruler, WarningCircle, X } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { AiMark } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { EvidenceSources } from '../evidence/evidence-sources.js'
import {
  type CalendarItem,
  type Contact,
  type LeaderContent,
  type LeaderSummary,
  type LeaderView,
  loadLeader,
  type PeriodKey,
} from './api.js'
import { messages } from './messages.js'
import { CriterionChip, MetBar, PeriodSwitch, TopBar, usePeriod } from './parts.js'
import { alertText, alertTone, firstName, hourOf, longDay, relativeDay, scoreText } from './view.js'

const t = messages.leader

function Hero({ summary }: { summary: LeaderSummary }) {
  const position = summary.leader.positionTitle ?? summary.leader.teamName
  return (
    <div className="ld-hero">
      <Avatar name={summary.leader.name} personId={summary.leader.id} size="lg" />
      <div className="ld-hero-who">
        <h2 className="ld-hero-name">{summary.leader.name}</h2>
        <p className="e-muted">
          {position
            ? interpolate(t.position, { position, people: plural(summary.people, messages.list.people) })
            : plural(summary.people, messages.list.people)}
        </p>
      </div>
    </div>
  )
}

export function LeaderKpis({
  summary,
  period,
  self,
  rubric,
}: {
  summary: LeaderSummary
  period: PeriodKey
  self: boolean
  rubric: boolean
}) {
  const k = t.kpis
  const phrase = messages.periodPhrase[period]
  const late = summary.contacts.filter((contact) => contact.late).length
  const score = scoreText(summary.score)
  const previous = scoreText(summary.previousScore)
  return (
    <section className="e-kpis ld-kpis" aria-label={k.label}>
      <div>
        <b>
          {summary.talkedWith} <small>{interpolate(k.of, { total: summary.people })}</small>
        </b>
        <span className="ld-kpi-help">
          {interpolate(self ? k.talkedSelf : k.talked, { period: phrase })}
          <HelpTip
            label={interpolate(self ? k.talkedSelf : k.talked, { period: phrase })}
            text={k.talkedHelp}
            side="below"
          />
        </span>
      </div>
      <div>
        <b>
          {score ?? '—'}
          {score && previous ? <small> {interpolate(k.before, { score: previous })}</small> : null}
        </b>
        <span className="ld-kpi-help">
          {k.score}
          <HelpTip label={k.score} text={k.scoreHelp} side="below" />
        </span>
      </div>
      {rubric ? (
        <div>
          <b>
            {summary.feedbacks.withExample}{' '}
            <small>{interpolate(k.of, { total: summary.feedbacks.given })}</small>
          </b>
          <span className="ld-kpi-help">
            {k.withExample}
            <HelpTip label={k.withExample} text={k.withExampleHelp} side="below" />
          </span>
        </div>
      ) : (
        <div>
          <b>{summary.feedbacks.given}</b>
          <span className="ld-kpi-help">
            {interpolate(k.given, { period: phrase })}
            <HelpTip label={interpolate(k.given, { period: phrase })} text={k.givenHelp} side="below" />
          </span>
        </div>
      )}
      <div>
        <b>
          {late}
          {late > 0 ? <StatusDot status="risk" /> : null}
        </b>
        <span className="ld-kpi-help">
          {k.late}
          <HelpTip label={k.late} text={k.lateHelp} side="below" align="end" />
        </span>
      </div>
    </section>
  )
}

export function lastContactText(contact: Contact): string {
  if (contact.lastAt === null) return t.noContact
  const channel =
    contact.channel === 'meeting' && contact.kind && contact.kind !== 'other'
      ? messages.kinds[contact.kind]
      : contact.channel
        ? messages.channels[contact.channel]
        : t.noContact
  return interpolate(t.lastContact, { channel, when: relativeDay(contact.lastAt) })
}

const weekSlots = ['w12', 'w11', 'w10', 'w9', 'w8', 'w7', 'w6', 'w5', 'w4', 'w3', 'w2', 'w1'] as const

function Weeks({ weeks }: { weeks: readonly number[] }) {
  const talked = weeks.filter((count) => count > 0).length
  const label = plural(talked, t.cadence.weeksLabel)
  return (
    <span className="ld-weeks" role="img" aria-label={label} title={label}>
      {weekSlots.map((slot, index) => (
        <i key={slot} className={(weeks[index] ?? 0) > 0 ? 'ld-week ld-week-talked' : 'ld-week'} />
      ))}
    </span>
  )
}

function Contacts({ summary, period }: { summary: LeaderSummary; period: PeriodKey }) {
  const c = t.cadence
  return (
    <section className="ld-section" aria-labelledby="ld-contacts-title">
      <h2 id="ld-contacts-title" className="ld-section-title">
        {c.title}
        <span className="e-muted">
          {interpolate(c.meta, {
            count: summary.talkedWith,
            total: summary.people,
            period: messages.periodPhrase[period],
          })}
        </span>
        <HelpTip label={c.title} text={c.help} />
      </h2>
      <p className="ld-legend e-muted">
        <span>
          <i className="ld-week ld-week-talked" aria-hidden="true" />
          {c.talkedWeek}
        </span>
        <span>
          <i className="ld-week" aria-hidden="true" />
          {c.quietWeek}
        </span>
      </p>
      <section
        className="ld-tbl-wrap"
        aria-label={c.caption}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than the phone must take keyboard focus to scroll
        tabIndex={0}
      >
        <table className="e-tbl ld-cadence">
          <caption className="e-visually-hidden">{c.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{c.person}</th>
              <th scope="col">{c.weeks}</th>
              <th scope="col">{c.last}</th>
              <th scope="col" className="e-num">
                {c.without}
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.contacts.map((contact) => (
              <tr key={contact.person.id}>
                <td>
                  <span className="ld-cadence-who">
                    <Avatar name={contact.person.name} personId={contact.person.id} size="sm" />
                    {contact.person.name}
                  </span>
                </td>
                <td>
                  <Weeks weeks={contact.weeks} />
                </td>
                <td className="e-muted">{lastContactText(contact)}</td>
                <td className="e-num">
                  {contact.daysWithout === null ? (
                    <span className="e-muted">{t.noContact}</span>
                  ) : (
                    <span className={contact.late ? 'ld-contact-late' : undefined}>
                      {contact.late ? <StatusDot status="risk" /> : null}
                      {plural(contact.daysWithout, t.daysWithout)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </section>
  )
}

function Mark({ met }: { met: boolean }) {
  return met ? (
    <Check className="ld-met" weight="bold" role="img" aria-label={t.met} />
  ) : (
    <X className="ld-missed" weight="bold" role="img" aria-label={t.missed} />
  )
}

export function MeetingsTable({ content }: { content: LeaderContent }) {
  const columns = new Map<string, string>()
  for (const meeting of content.meetings) {
    if (meeting.kind !== 'one_on_one') continue
    for (const criterion of meeting.criteria) {
      if (!columns.has(criterion.key)) columns.set(criterion.key, criterion.name)
    }
  }
  for (const meeting of content.meetings) {
    for (const criterion of meeting.criteria) {
      if (!columns.has(criterion.key)) columns.set(criterion.key, criterion.name)
    }
  }
  return (
    <section className="ld-section" aria-labelledby="ld-meetings-title">
      <h2 id="ld-meetings-title" className="ld-section-title">
        {t.meetingsTitle}
        <span className="e-muted">{plural(content.meetings.length, t.meetingsMeta)}</span>
      </h2>
      {content.meetings.length === 0 ? (
        <p className="e-muted">{t.noMeetings}</p>
      ) : (
        <section
          className="ld-tbl-wrap ld-meetings-wrap"
          aria-label={t.meetingsCaption}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than the phone must take keyboard focus to scroll
          tabIndex={0}
        >
          <table className="e-tbl ld-meetings">
            <caption className="e-visually-hidden">{t.meetingsCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{t.meeting}</th>
                {[...columns].map(([key, name]) => (
                  <th key={key} scope="col">
                    {name}
                  </th>
                ))}
                <th scope="col">{t.scoreColumn}</th>
              </tr>
            </thead>
            <tbody>
              {content.meetings.map((meeting) => {
                const label = meeting.person
                  ? interpolate(messages.mine.withOne, {
                      kind: messages.kinds[meeting.kind],
                      name: firstName(meeting.person),
                    })
                  : messages.kinds[meeting.kind]
                return (
                  <tr key={meeting.id}>
                    <td>
                      <Link className="ld-meeting-link" to={`/me/conversations/${meeting.id}`}>
                        {label}
                        <span className="e-muted"> · {relativeDay(meeting.heldAt)}</span>
                      </Link>
                    </td>
                    {[...columns.keys()].map((key) => {
                      const found = meeting.criteria.find((criterion) => criterion.key === key)
                      return (
                        <td key={key}>
                          {found ? (
                            <Mark met={found.met} />
                          ) : (
                            <span className="e-muted">{t.notApplicable}</span>
                          )}
                        </td>
                      )
                    })}
                    <td className="e-num">{scoreText(meeting.score) ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
    </section>
  )
}

export function FeedbacksGiven({ content, summary }: { content: LeaderContent; summary: LeaderSummary }) {
  return (
    <section className="ld-section" aria-labelledby="ld-feedbacks-title">
      <h2 id="ld-feedbacks-title" className="ld-section-title">
        {t.feedbacksTitle}
        <span className="e-muted">
          {interpolate(t.feedbacksMeta, {
            count: summary.feedbacks.given,
            example: summary.feedbacks.withExample,
          })}
        </span>
      </h2>
      {content.feedbacks.length === 0 ? (
        <p className="e-muted">{t.noFeedbacks}</p>
      ) : (
        <ul className="ld-feedbacks">
          {content.feedbacks.map((feedback) => (
            <li key={feedback.id} className="e-card ld-feedback">
              <div className="ld-feedback-top">
                <q>{feedback.quote}</q>
                <span className="ld-feedback-chips">
                  {feedback.criteria.map((criterion) => (
                    <CriterionChip key={criterion.key} criterion={criterion} />
                  ))}
                </span>
              </div>
              <p className="e-muted ld-feedback-meta">
                {interpolate(t.feedbackTo, {
                  name: feedback.receiver.name,
                  when: relativeDay(feedback.givenAt),
                })}
              </p>
              {feedback.suggestion ? (
                <p className="ld-suggestion">
                  <AiMark />
                  <b>{t.suggestion}</b> {feedback.suggestion}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CriteriaCard({
  title,
  meta,
  rows,
}: {
  title: string
  meta: string
  rows: readonly { key: string; name: string; met: number; total: number }[]
}) {
  return (
    <div className="e-card ld-criteria-part">
      <h3 className="ld-criteria-title">
        {title}
        <span className="e-muted">{meta}</span>
      </h3>
      <ul>
        {rows.map((criterion) => (
          <li key={criterion.key}>
            <span>{criterion.name}</span>
            <MetBar met={criterion.met} total={criterion.total} />
            <span className="e-num e-muted">
              {interpolate(t.criterion, { met: criterion.met, total: criterion.total })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Quality({
  view,
  self,
  canPublish,
}: {
  view: LeaderView
  self: boolean
  canPublish: boolean
}) {
  const q = t.quality
  const { summary } = view
  const feedback = summary.feedbacks.criteria.filter((criterion) => criterion.total > 0)
  const oneOnOne = summary.criteria.filter(
    (criterion) => criterion.part === 'one_on_one' && criterion.total > 0,
  )
  const results = summary.criteria.filter(
    (criterion) => criterion.part === 'results_meeting' && criterion.total > 0,
  )
  const publish = canPublish && !self
  return (
    <section className="ld-section" aria-labelledby="ld-quality-title">
      <h2 id="ld-quality-title" className="ld-section-title">
        {q.title}
        <HelpTip label={q.title} text={t.criteriaHelp} />
      </h2>
      {view.rubric === null ? (
        <div className="ld-empty">
          <Ruler aria-hidden="true" />
          <div className="ld-empty-text">
            <p>
              <b>{q.noRubricTitle}</b>
              <span className="e-muted">{self ? q.noRubricSelf : q.noRubric}</span>
            </p>
            {publish ? (
              <ButtonLink variant="primary" size="sm" to="/leadership/rubric">
                {q.publish}
              </ButtonLink>
            ) : null}
          </div>
        </div>
      ) : feedback.length === 0 && oneOnOne.length === 0 && results.length === 0 ? (
        <div className="ld-empty">
          <Ruler aria-hidden="true" />
          <div className="ld-empty-text">
            <p>
              <b>{t.noCriteria}</b>
              <span className="e-muted">{t.noCriteriaText}</span>
            </p>
          </div>
        </div>
      ) : (
        <div className="ld-criteria">
          {feedback.length > 0 ? (
            <CriteriaCard
              title={q.feedback}
              meta={plural(summary.feedbacks.given, q.feedbackMeta)}
              rows={feedback}
            />
          ) : null}
          {oneOnOne.length > 0 ? (
            <CriteriaCard
              title={q.oneOnOne}
              meta={plural(summary.meetings.oneOnOnes, q.meetingsMeta)}
              rows={oneOnOne}
            />
          ) : null}
          {results.length > 0 ? (
            <CriteriaCard
              title={q.results}
              meta={plural(summary.meetings.resultsMeetings, q.meetingsMeta)}
              rows={results}
            />
          ) : null}
        </div>
      )}
      <p className="ld-sealed">
        <LockSimple aria-hidden="true" />
        {t.sealed}
      </p>
    </section>
  )
}

const CALENDAR_ROWS = 6

const calendarTone: Record<CalendarItem['status'], Status> = {
  scheduled: 'idle',
  held: 'ok',
  cancelled: 'warn',
}

function CalendarRows({ items, ahead = false }: { items: readonly CalendarItem[]; ahead?: boolean }) {
  const c = t.calendar
  return (
    <ul className="ld-calendar-list">
      {items.map((item) => (
        <li key={`${item.person.id}-${item.startsAt}`} className="ld-calendar-row">
          <Avatar name={item.person.name} personId={item.person.id} size="sm" />
          <span className="ld-calendar-who">{item.person.name}</span>
          <span className="ld-calendar-when e-muted">
            {interpolate(item.onCalendar ? c.when : c.offCalendar, {
              day: longDay(item.startsAt),
              hour: hourOf(item.startsAt),
            })}
          </span>
          {ahead && item.status === 'scheduled' ? null : (
            <span className="ld-calendar-status">
              <StatusDot status={calendarTone[item.status]} />
              {c.status[item.status]}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

export function OneOnOneCalendar({
  items,
  now = new Date(),
}: {
  items: readonly CalendarItem[]
  now?: Date
}) {
  const c = t.calendar
  const at = now.toISOString()
  const ahead = (item: CalendarItem) => item.status === 'scheduled' || item.startsAt >= at
  const next = items.filter(ahead)
  const past = items.filter((item) => !ahead(item)).reverse()
  return (
    <section className="ld-section" aria-labelledby="ld-calendar-title">
      <div className="ld-calendar-title">
        <h2 id="ld-calendar-title" className="ld-section-title">
          {c.title}
          <HelpTip label={c.title} text={c.help} />
        </h2>
        <p className="e-muted">{c.source}</p>
      </div>
      {items.length === 0 ? (
        <div className="ld-empty">
          <CalendarBlank aria-hidden="true" />
          <div className="ld-empty-text">
            <p>
              <b>{c.emptyTitle}</b>
              <span className="e-muted">{c.emptyText}</span>
            </p>
          </div>
        </div>
      ) : (
        <div className="ld-calendar">
          <CalendarColumn title={c.next} empty={c.noNext} items={next} ahead />
          <CalendarColumn title={c.history} empty={c.noHistory} items={past} />
        </div>
      )}
    </section>
  )
}

function CalendarColumn({
  title,
  empty,
  items,
  ahead = false,
}: {
  title: string
  empty: string
  items: readonly CalendarItem[]
  ahead?: boolean
}) {
  const c = t.calendar
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, CALENDAR_ROWS)
  return (
    <div className="ld-calendar-col">
      <h3 className="ld-calendar-head">
        {title}
        {items.length > 0 ? <span className="e-muted">{plural(items.length, c.count)}</span> : null}
      </h3>
      {items.length === 0 ? <p className="e-muted">{empty}</p> : <CalendarRows items={shown} ahead={ahead} />}
      {items.length > CALENDAR_ROWS ? (
        <Button variant="quiet" size="sm" className="ld-calendar-more" onClick={() => setAll(!all)}>
          {all ? c.showLess : interpolate(c.showAll, { count: items.length })}
        </Button>
      ) : null}
    </div>
  )
}

function Alerts({ summary }: { summary: LeaderSummary }) {
  if (summary.alerts.length === 0) return null
  return (
    <section className="ld-section" aria-labelledby="ld-alerts-title">
      <h2 id="ld-alerts-title" className="ld-section-title">
        {t.alertsTitle}
      </h2>
      <ul className="ld-alerts ld-alerts-block">
        {summary.alerts.map((alert) => (
          <li key={alert.kind === 'weak_criterion' ? `${alert.part}-${alert.key}` : alert.kind}>
            <StatusDot status={alertTone(alert)} />
            {alertText(alert)}
          </li>
        ))}
      </ul>
    </section>
  )
}

const contactBones = ['first', 'second', 'third', 'fourth'] as const
const kpiBones = ['first', 'second', 'third', 'fourth'] as const
const sideBones = ['first', 'second'] as const
const meetingBones = ['first', 'second', 'third'] as const
const feedbackBones = ['first', 'second'] as const

function BoneSection({ children }: { children: ReactNode }) {
  return (
    <div className="ld-section">
      <i className="sk-bone ld-bone-title" />
      {children}
    </div>
  )
}

export function LeaderLoading({ own = false }: { own?: boolean } = {}) {
  return (
    <div className="ld-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="e-visually-hidden">{t.loading}</span>
      <div className="ld-loading-bones" aria-hidden="true">
        {own ? null : (
          <div className="ld-hero">
            <i className="sk-bone ld-bone-avatar" />
            <div className="ld-hero-who ld-bone-lines">
              <i className="sk-bone ld-bone-name" />
              <i className="sk-bone ld-bone-meta" />
            </div>
          </div>
        )}
        <div className="e-kpis ld-kpis">
          {kpiBones.map((bone) => (
            <div key={bone} className="ld-bone-kpi">
              <i className="sk-bone ld-bone-kpi-value" />
              <i className="sk-bone ld-bone-kpi-label" />
            </div>
          ))}
        </div>
        <div className="ld-grid">
          <div className="ld-grid-main">
            <BoneSection>
              <div className="ld-bone-table">
                {contactBones.map((bone) => (
                  <div key={bone} className="ld-bone-row ld-bone-person">
                    <i className="sk-bone sk-round" />
                    <i className="sk-bone ld-bone-short" />
                  </div>
                ))}
              </div>
            </BoneSection>
          </div>
          <div className="ld-grid-side">
            {sideBones.map((bone) => (
              <BoneSection key={bone}>
                <div className="ld-bone-lines">
                  <i className="sk-bone ld-bone-short" />
                  <i className="sk-bone ld-bone-shorter" />
                </div>
              </BoneSection>
            ))}
          </div>
        </div>
        <BoneSection>
          <div className="ld-bone-table">
            {meetingBones.map((bone) => (
              <div key={bone} className="ld-bone-row">
                <i className="sk-bone ld-bone-cell" />
              </div>
            ))}
          </div>
        </BoneSection>
        <BoneSection>
          <div className="ld-bone-table">
            {feedbackBones.map((bone) => (
              <div key={bone} className="ld-bone-row ld-bone-lines">
                <i className="sk-bone ld-bone-quote" />
                <i className="sk-bone ld-bone-shorter" />
              </div>
            ))}
          </div>
        </BoneSection>
      </div>
    </div>
  )
}

export function LeaderBody({
  view,
  self,
  own = false,
  canPublish = false,
}: {
  view: LeaderView
  self: boolean
  own?: boolean
  canPublish?: boolean
}) {
  return (
    <>
      {own ? null : <Hero summary={view.summary} />}
      <LeaderKpis summary={view.summary} period={view.period.key} self={self} rubric={view.rubric !== null} />
      <div className="ld-grid">
        <div className="ld-grid-main">
          <Contacts summary={view.summary} period={view.period.key} />
          {view.calendar ? <OneOnOneCalendar items={view.calendar} /> : null}
        </div>
        <div className="ld-grid-side">
          <Alerts summary={view.summary} />
          <Quality view={view} self={self} canPublish={canPublish} />
        </div>
      </div>
      {view.content ? (
        <>
          <MeetingsTable content={view.content} />
          <FeedbacksGiven content={view.content} summary={view.summary} />
        </>
      ) : null}
    </>
  )
}

export function MyLeadershipPage() {
  const session = useSession()
  return <LeaderPage leaderId={session.person.id} own />
}

export function LeaderPage({ leaderId: given, own = false }: { leaderId?: string; own?: boolean } = {}) {
  const params = useParams()
  const leaderId = given ?? params.leaderId ?? ''
  const session = useSession()
  const [period, setPeriod] = usePeriod()
  const load = useCallback(
    (signal: AbortSignal) => loadLeader(leaderId, period, session.person.id, signal),
    [leaderId, period, session.person.id],
  )
  const resource = useResource(load)
  const title = own ? t.own : resource.status === 'ready' ? resource.data.summary.leader.name : t.crumb
  const forbidden =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 403
  return (
    <>
      <TopBar
        title={title}
        crumb={
          own
            ? undefined
            : { label: t.crumb, to: period === '15d' ? '/leadership' : `/leadership?period=${period}` }
        }
        actions={<PeriodSwitch value={period} onChange={setPeriod} />}
      />
      <div className="e-body ld-body">
        {own ? (
          <ModelHead
            eyebrow={shellMessages.nav.groups.my_team}
            title={t.own}
            pending={resource.status === 'loading'}
            summary={
              resource.status === 'ready' ? plural(resource.data.summary.people, t.ownPeople) : undefined
            }
          />
        ) : null}
        {forbidden ? (
          <EmptyState icon={WarningCircle} title={messages.forbidden.title} text={messages.forbidden.text} />
        ) : resource.status === 'loading' ? (
          <LeaderLoading own={own} />
        ) : (
          <ResourceView resource={resource} loading={t.loading} shape="detail" error={messages.failure}>
            {(view) => (
              <LeaderBody
                view={view}
                self={view.summary.leader.id === session.person.id}
                own={own}
                canPublish={session.roles.includes('people_team')}
              />
            )}
          </ResourceView>
        )}
        {own ? <EvidenceSources scope="team" /> : null}
      </div>
    </>
  )
}
