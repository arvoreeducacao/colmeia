import { useCallback, useId } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AiMark } from '../../ui/ai.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { itemFacts } from '../learning/stages.js'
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
    <nav className="jo-tabs" aria-label={text.tabs.label}>
      {phaseOrder.map((id) => {
        const waiting = waitingIn(steps, id)
        return (
          <Link
            key={id}
            to={hrefOf(id)}
            replace
            preventScrollReset
            className="jo-tab"
            aria-current={id === phase ? 'page' : undefined}
          >
            <b>{text.phases[id]}</b>
            <span>{dates[id]}</span>
            {waiting > 0 ? (
              <span className="jo-tab-waiting">
                <StatusDot status="warn" />
                {plural(waiting, text.tabs.waiting)}
              </span>
            ) : null}
          </Link>
        )
      })}
    </nav>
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

export function PersonContents({
  contents,
  name,
}: {
  contents: readonly JourneyContent[] | null
  name: string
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
  return next ? interpolate(t.nextText, { day: next.day, date: dayMonth(next.dueOn), name }) : t.done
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
