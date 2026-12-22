import { useCallback, useId } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AiMark } from '../../ui/ai.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { RemindButton } from '../learning/remind-button.js'
import { itemFacts } from '../learning/stages.js'
import { personViewsRoute, remindTrack } from '../learning/visits-api.js'
import { visitsMessages } from '../learning/visits-messages.js'
import { loadProbationDetail, type ProbationDetail } from '../reviews/probation-api.js'
import type { StepView } from './api.js'
import type { JourneyContent, JourneyConversation, JourneyPhase, PersonJourney } from './journeys-api.js'
import { journeysMessages } from './journeys-messages.js'
import {
  checkinMark,
  contentMark,
  conversationState,
  dayMonth,
  isCheckin,
  type Mark,
  phaseDates,
  phaseOrder,
  waitingIn,
} from './journeys-view.js'
import '../recruiting/my-openings.css'

const text = journeysMessages

export function MarkLine({ mark, strong = mark.status !== 'idle' }: { mark: Mark; strong?: boolean }) {
  return (
    <span className={strong ? 'mo-fact is-strong' : 'mo-fact'}>
      <StatusDot status={mark.status} />
      {mark.label}
    </span>
  )
}

export type JourneyTab = { id: string; name: string; when: string; waiting: number; to: string }

export function JourneyTabs({
  label,
  current,
  tabs,
}: {
  label: string
  current: string
  tabs: readonly JourneyTab[]
}) {
  return (
    <nav className="jo-tabs" aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          to={tab.to}
          replace
          preventScrollReset
          className="jo-tab"
          aria-current={tab.id === current ? 'page' : undefined}
        >
          <b>{tab.name}</b>
          <span>{tab.when}</span>
          {tab.waiting > 0 ? (
            <span className="jo-tab-waiting">
              <StatusDot status="warn" />
              {plural(tab.waiting, text.tabs.waiting)}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  )
}

export function PhaseTabs({
  phase,
  startDate,
  steps,
  hrefOf,
}: {
  phase: JourneyPhase
  startDate: string | null
  steps: readonly StepView[]
  hrefOf: (phase: JourneyPhase) => string
}) {
  const dates = phaseDates(startDate)
  return (
    <JourneyTabs
      label={text.tabs.label}
      current={phase}
      tabs={phaseOrder.map((id) => ({
        id,
        name: text.phases[id],
        when: dates[id],
        waiting: waitingIn(steps, id),
        to: hrefOf(id),
      }))}
    />
  )
}

const previewOf = (content: JourneyContent) =>
  `/tracks/${encodeURIComponent(content.trackId)}/preview/lessons/${encodeURIComponent(content.lessonId)}`

const whenSeen = (content: JourneyContent) =>
  content.completedOn
    ? formatCalendarDate(content.completedOn)
    : content.day
      ? interpolate(text.contents.day, { day: content.day })
      : null

export const contentFacts = (content: JourneyContent) =>
  [
    content.kind === 'track' ? text.contents.track : itemFacts({ ...content, required: false }),
    content.required ? null : text.contents.optional,
  ]
    .filter(Boolean)
    .join(' · ')

function ContentRows({ title, contents }: { title: string; contents: readonly JourneyContent[] }) {
  const id = useId()
  if (contents.length === 0) return null
  return (
    <section className="mo-group" aria-labelledby={id}>
      <h2 className="mo-group-title jo-title" id={id}>
        {title} <span className="mo-muted">{plural(contents.length, text.contents.count)}</span>
      </h2>
      <ul className="mo-list">
        {contents.map((content) => (
          <li key={`${content.trackId}-${content.lessonId}`} className="mo-row jo-row">
            <span className="jo-when">{whenSeen(content)}</span>
            <span className="mo-text">
              <span className="mo-title">
                <Link className="mo-title-link" to={previewOf(content)}>
                  {content.title}
                </Link>
              </span>
              <span className="mo-muted">{contentFacts(content)}</span>
            </span>
            <MarkLine mark={contentMark(content)} />
            <span className="jo-open" aria-hidden="true">
              {text.contents.see}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const tracksIn = (contents: readonly JourneyContent[]) => [
  ...new Map(contents.map((content) => [content.trackId, content.trackTitle])),
]

function TimeLinks({ contents, personId }: { contents: readonly JourneyContent[]; personId: string }) {
  const tracks = tracksIn(contents)
  return (
    <p className="jo-times">
      {tracks.map(([trackId, title]) => (
        <Link key={trackId} className="jo-link" to={personViewsRoute(trackId, personId)}>
          {tracks.length === 1
            ? visitsMessages.journey.time
            : interpolate(visitsMessages.journey.timeOf, { track: title })}
        </Link>
      ))}
    </p>
  )
}

export function RemindSide({
  contents,
  name,
  personId,
}: {
  contents: readonly JourneyContent[] | null
  name: string
  personId: string
}) {
  const next = contents?.find((content) => content.state === 'now')
  if (!next) return null
  return (
    <section aria-labelledby="jo-remind">
      <h2 id="jo-remind">{visitsMessages.journey.remind}</h2>
      <p>{visitsMessages.journey.remindText}</p>
      <RemindButton
        label={visitsMessages.remindNow}
        text={interpolate(visitsMessages.remindPersonText, { name })}
        onRemind={() => remindTrack(next.trackId, personId)}
      />
    </section>
  )
}

export function PersonContents({
  contents,
  name,
  timeOf = null,
}: {
  contents: readonly JourneyContent[] | null
  name: string
  timeOf?: string | null
}) {
  if (!contents) return <p className="jo-none">{text.contents.noPerson}</p>
  if (contents.length === 0)
    return (
      <p className="jo-none">
        {interpolate(text.contents.none, { name })}{' '}
        <Link className="jo-link" to="/tracks">
          {text.contents.tracks}
        </Link>
      </p>
    )
  return (
    <>
      <ContentRows
        title={text.contents.seen}
        contents={contents.filter((content) => content.state === 'done')}
      />
      <ContentRows
        title={text.contents.pending}
        contents={contents.filter((content) => content.state !== 'done')}
      />
      {timeOf ? <TimeLinks contents={contents} personId={timeOf} /> : null}
    </>
  )
}

type FollowUpRow = { key: string; day: number; name: string; detail: string; mark: Mark; to: string | null }

export function followUps(
  steps: readonly StepView[],
  conversations: readonly JourneyConversation[],
  person: { name: string; href: string | null },
): FollowUpRow[] {
  const t = text.followUp
  const last = conversations.at(-1)
  return [
    ...steps.filter(isCheckin).map((step) => ({
      key: step.key,
      day: step.definition.day + 1,
      name: step.definition.name,
      detail: t.checkinDetail,
      mark: checkinMark(step),
      to: null,
    })),
    ...conversations.map((item) => ({
      key: `conversation-${item.day}`,
      day: item.day,
      name: interpolate(item === last ? t.decision : t.conversation, { day: item.day }),
      detail: interpolate(t.conversationDetail, { name: person.name }),
      mark: conversationState(item, person.name),
      to: person.href,
    })),
  ].sort((a, b) => a.day - b.day)
}

export function FollowUps({ rows, started }: { rows: readonly FollowUpRow[]; started: boolean }) {
  const t = text.followUp
  return (
    <section className="mo-group" aria-labelledby="jo-follow-ups">
      <h2 className="mo-group-title jo-title" id="jo-follow-ups">
        {t.title}
        <HelpTip label={t.help.label} text={t.help.text} />
      </h2>
      <ul className="mo-list">
        {rows.map((row) => (
          <li key={row.key} className="mo-row jo-row">
            <span className="jo-when">{interpolate(t.day, { day: row.day })}</span>
            <span className="mo-text">
              <span className="mo-title">
                {row.to ? (
                  <Link className="mo-title-link" to={row.to}>
                    {row.name}
                  </Link>
                ) : (
                  row.name
                )}
              </span>
              <span className="mo-muted">{row.detail}</span>
            </span>
            <MarkLine mark={row.mark} />
            <span className="jo-open" aria-hidden="true">
              {row.to ? t.see : null}
            </span>
          </li>
        ))}
      </ul>
      {started ? null : <p className="jo-none">{t.none}</p>}
    </section>
  )
}

export function nextStep(conversations: readonly JourneyConversation[], name: string): string {
  const t = text.reading
  const waiting = conversations.find((item) => item.status === 'ready')
  if (waiting) return interpolate(t.decide, { day: waiting.day })
  const next = conversations.find((item) => item.status === 'scheduled' || item.status === 'asking')
  return next
    ? interpolate(next.held ? t.heldText : t.nextText, { day: next.day, date: dayMonth(next.dueOn), name })
    : t.done
}

export const latestReading = (detail: ProbationDetail) =>
  [...detail.checkpoints].reverse().find((checkpoint) => checkpoint.reading)?.reading?.summary ?? null

export function ReadingSide({
  probation,
  name,
  href,
}: {
  probation: NonNullable<PersonJourney['probation']>
  name: string
  href: string
}) {
  const session = useSession()
  const load = useCallback(
    (signal: AbortSignal) => loadProbationDetail(probation.id, session)(signal),
    [probation.id, session],
  )
  const resource = useResource(load)
  const t = text.reading
  return (
    <aside className="jo-side">
      <section>
        <h2>{t.title}</h2>
        <ResourceView resource={resource} loading={t.loading} shape="detail" rows={2} error={t.failure}>
          {(detail) => {
            const summary = latestReading(detail)
            if (!summary) return <p>{t.none}</p>
            return (
              <>
                <p className="jo-reading">{summary}</p>
                <p className="jo-by-ai">
                  <AiMark />
                  {t.byAi}
                </p>
                <Link className="jo-link" to={href}>
                  {t.answers}
                </Link>
              </>
            )
          }}
        </ResourceView>
      </section>
      <section>
        <h2>{t.next}</h2>
        <p>{nextStep(probation.conversations, name)}</p>
      </section>
    </aside>
  )
}
