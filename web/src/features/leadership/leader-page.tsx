import { Check, LockSimple, WarningCircle, X } from '@phosphor-icons/react'
import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AiMark } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Chip } from '../../ui/chip.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type LeaderContent, type LeaderSummary, type LeaderView, loadLeader, type PeriodKey } from './api.js'
import { messages } from './messages.js'
import { MetBar, PeriodSwitch, TopBar, usePeriod } from './parts.js'
import { alertText, alertTone, contactLine, firstName, relativeDay, scoreText } from './view.js'

const t = messages.leader

function Hero({ summary }: { summary: LeaderSummary }) {
  const late = summary.contacts.filter((contact) => contact.late).length
  const score = scoreText(summary.score)
  const previous = scoreText(summary.previousScore)
  const position = summary.leader.positionTitle ?? summary.leader.teamName
  return (
    <div className="ld-hero">
      <Avatar name={summary.leader.name} size="lg" />
      <div className="ld-hero-who">
        <h2 className="ld-hero-name">{summary.leader.name}</h2>
        <p className="e-muted">
          {position
            ? interpolate(t.position, { position, people: plural(summary.people, messages.list.people) })
            : plural(summary.people, messages.list.people)}
        </p>
      </div>
      <div className="ld-hero-chips">
        {late > 0 ? (
          <Chip>
            <StatusDot status="risk" />
            {plural(late, t.late)}
          </Chip>
        ) : null}
        {score ? (
          <Chip>
            {interpolate(t.score, {
              score: previous ? interpolate(t.previous, { score, previous }) : score,
            })}
          </Chip>
        ) : null}
      </div>
    </div>
  )
}

function Contacts({ summary, period, self }: { summary: LeaderSummary; period: PeriodKey; self: boolean }) {
  const title = self ? t.talkedTitleSelf : t.talkedTitle
  return (
    <section className="ld-section" aria-labelledby="ld-contacts-title">
      <h2 id="ld-contacts-title" className="ld-section-title">
        {title}
        <span className="e-muted">
          {interpolate(t.talkedMeta, {
            count: summary.talkedWith,
            total: summary.people,
            period: messages.periodPhrase[period],
          })}
        </span>
        <HelpTip label={title} text={t.talkedHelp} />
      </h2>
      <ul className="ld-contacts">
        {summary.contacts.map((contact) => {
          const line = contactLine(contact)
          return (
            <li key={contact.person.id} className="ld-contact">
              <Avatar name={contact.person.name} />
              <div>
                <b>{firstName(contact.person)}</b>
                <span className={line.late ? 'ld-contact-late' : 'e-muted'}>
                  {line.late ? <StatusDot status="risk" /> : null}
                  {line.text}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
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
                    <Chip key={criterion.key} outlined={!criterion.met}>
                      {criterion.met ? null : <StatusDot status="warn" />}
                      {criterion.met
                        ? criterion.name
                        : interpolate(t.without, { name: criterion.name.toLocaleLowerCase('pt-BR') })}
                    </Chip>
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

export function CriteriaAggregate({ summary, period }: { summary: LeaderSummary; period: PeriodKey }) {
  const scored = summary.criteria.filter((criterion) => criterion.total > 0)
  const parts = (['one_on_one', 'results_meeting'] as const).filter((part) =>
    scored.some((criterion) => criterion.part === part),
  )
  return (
    <section className="ld-section" aria-labelledby="ld-criteria-title">
      <h2 id="ld-criteria-title" className="ld-section-title">
        {t.criteriaTitle}
        <HelpTip label={t.criteriaTitle} text={t.criteriaHelp} />
      </h2>
      {parts.length === 0 ? (
        <p className="e-muted">{t.noCriteria}</p>
      ) : (
        <div className="ld-criteria">
          {parts.map((part) => (
            <div key={part} className="e-card ld-criteria-part">
              <h3 className="ld-criteria-title">{messages.parts[part]}</h3>
              <ul>
                {scored
                  .filter((criterion) => criterion.part === part)
                  .map((criterion) => (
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
          ))}
        </div>
      )}
      <p className="ld-line">
        <b>{interpolate(t.feedbackLine, { period: messages.periodPhrase[period] })}</b>
        <span className="e-num">
          {interpolate(t.feedbackCount, {
            count: summary.feedbacks.given,
            example: summary.feedbacks.withExample,
          })}
        </span>
      </p>
      <p className="ld-sealed">
        <LockSimple aria-hidden="true" />
        {t.sealed}
      </p>
    </section>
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
const meetingBones = ['first', 'second', 'third'] as const
const feedbackBones = ['first', 'second'] as const

export function LeaderLoading() {
  return (
    <div className="ld-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="e-visually-hidden">{t.loading}</span>
      <div className="ld-loading-bones" aria-hidden="true">
        <div className="ld-hero">
          <i className="sk-bone ld-bone-avatar" />
          <div className="ld-hero-who ld-bone-lines">
            <i className="sk-bone ld-bone-name" />
            <i className="sk-bone ld-bone-meta" />
          </div>
          <div className="ld-hero-chips">
            <i className="sk-bone ld-bone-chip" />
          </div>
        </div>
        <div className="ld-section">
          <i className="sk-bone ld-bone-title" />
          <ul className="ld-contacts">
            {contactBones.map((bone) => (
              <li key={bone} className="ld-contact">
                <i className="sk-bone sk-round" />
                <div className="ld-bone-lines">
                  <i className="sk-bone ld-bone-short" />
                  <i className="sk-bone ld-bone-shorter" />
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="ld-section">
          <i className="sk-bone ld-bone-title" />
          <div className="ld-bone-table">
            {meetingBones.map((bone) => (
              <div key={bone} className="ld-bone-row">
                <i className="sk-bone ld-bone-cell" />
              </div>
            ))}
          </div>
        </div>
        <div className="ld-section">
          <i className="sk-bone ld-bone-title" />
          <ul className="ld-feedbacks">
            {feedbackBones.map((bone) => (
              <li key={bone} className="e-card ld-feedback ld-bone-lines">
                <i className="sk-bone ld-bone-quote" />
                <i className="sk-bone ld-bone-shorter" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

export function LeaderBody({ view, self }: { view: LeaderView; self: boolean }) {
  return (
    <>
      <Hero summary={view.summary} />
      <Alerts summary={view.summary} />
      <Contacts summary={view.summary} period={view.period.key} self={self} />
      {view.content ? (
        <>
          <MeetingsTable content={view.content} />
          <FeedbacksGiven content={view.content} summary={view.summary} />
        </>
      ) : (
        <CriteriaAggregate summary={view.summary} period={view.period.key} />
      )}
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
        {forbidden ? (
          <EmptyState icon={WarningCircle} title={messages.forbidden.title} text={messages.forbidden.text} />
        ) : resource.status === 'loading' ? (
          <LeaderLoading />
        ) : (
          <ResourceView resource={resource} loading={t.loading} shape="person" error={messages.failure}>
            {(view) => <LeaderBody view={view} self={view.summary.leader.id === session.person.id} />}
          </ResourceView>
        )}
      </div>
    </>
  )
}
