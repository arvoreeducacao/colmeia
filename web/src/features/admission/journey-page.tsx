import { ChatsCircle, Handshake } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useCallback, useId, useState } from 'react'
import { Link } from 'react-router'
import type { Profile } from '../../../../src/profile/profile.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { lessonPath, loadMine } from '../learning/api.js'
import { KindIcon } from '../learning/icons.js'
import { loadPerson } from '../people/load.js'
import { loadOwnLinks, type OwnLinks } from '../quick-links/api.js'
import { linksIn, OwnLinksGroup } from '../quick-links/own-links.js'
import { useReloadable } from '../time/use-reloadable.js'
import { answerCheckin, type JourneyView, loadJourney } from './api.js'
import { contentFacts, MarkLine } from './journey-tabs.js'
import { type JourneyContent, loadOwnJourney, type OwnJourney } from './journeys-api.js'
import { journeysMessages } from './journeys-messages.js'
import {
  contentMark,
  dayMonth,
  firstDaysEnd,
  ninetyDaysEnd,
  ownGroups,
  ownSummary,
  ownTitle,
} from './journeys-view.js'
import { messages } from './messages.js'
import { type PendingTrack, pendingTracks } from './own-history.js'
import { OwnFacts, OwnHistory, OwnPending } from './own-history-view.js'
import { clock, dayLabel, localDate } from './view.js'

const text = messages.journey
const mine = journeysMessages.mine

const lessonHref = (content: JourneyContent) => `/me${lessonPath(content.trackId, content.lessonId)}`

const scale = ['1', '2', '3', '4', '5'] as const

type Checkin = JourneyView['checkins'][number]
type Question = JourneyView['questions'][number]

export function completeValues(questions: Question[], values: Record<string, number>): boolean {
  return questions.filter((question) => question.kind === 'scale').every((question) => question.key in values)
}

function CheckinForm({
  checkin,
  questions,
  onSent,
  fetcher = fetch,
}: {
  checkin: Checkin
  questions: Question[]
  onSent: () => void
  fetcher?: typeof fetch
}) {
  const [values, setValues] = useState<Record<string, number>>({})
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'missing' | 'failed'>('idle')
  const titleId = `jr-${checkin.key}`
  const openId = useId()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!completeValues(questions, values)) {
      setState('missing')
      return
    }
    setState('sending')
    try {
      await answerCheckin(checkin.requestId, checkin.key, { values, text: note.trim() || null }, fetcher)
      onSent()
    } catch {
      setState('failed')
    }
  }

  return (
    <form className="e-card jr-checkin" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <h2 className="jr-h" id={titleId}>
        {checkin.name}
      </h2>
      <p className="e-muted jr-lead">{text.checkin.lead}</p>
      {questions.map((question) =>
        question.kind === 'scale' ? (
          <RadioGroup
            key={question.key}
            label={question.text}
            hint={text.checkin.scale}
            look="pill"
            className="jr-scale"
            name={`${checkin.key}-${question.key}`}
            value={values[question.key] === undefined ? null : String(values[question.key])}
            onChange={(value) => setValues((current) => ({ ...current, [question.key]: Number(value) }))}
            options={scale.map((value) => ({ value, label: value }))}
          />
        ) : (
          <div key={question.key} className="jr-open">
            <label className="jr-open-label" htmlFor={openId}>
              {question.text}
            </label>
            <span className="e-muted jr-open-hint" id={`${openId}-hint`}>
              {text.checkin.open}
            </span>
            <Textarea
              id={openId}
              aria-describedby={`${openId}-hint`}
              rows={3}
              maxLength={2000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        ),
      )}
      <div className="jr-actions">
        <Button type="submit" variant="primary" disabled={state === 'sending'}>
          {state === 'sending' ? text.checkin.sending : text.checkin.send}
        </Button>
        {state === 'missing' || state === 'failed' ? (
          <p className="e-field-error" role="alert">
            {state === 'missing' ? text.checkin.missing : text.checkin.failed}
          </p>
        ) : null}
      </div>
    </form>
  )
}

function OwnRow({ content, today }: { content: JourneyContent; today: string }) {
  const locked = content.state === 'locked'
  const mark = locked
    ? contentMark(content)
    : content.state === 'done'
      ? ({ status: 'ok', label: mine.completed } as const)
      : ({ status: 'idle', label: mine.toSee } as const)
  return (
    <li className="mo-row jo-own">
      <KindIcon kind={content.kind} className="lr-content-icon" />
      <span className="mo-text">
        <span className="mo-title">
          {locked ? (
            content.title
          ) : (
            <Link className="mo-title-link" to={lessonHref(content)}>
              {content.title}
            </Link>
          )}
        </span>
        <span className="mo-muted">
          {[
            contentFacts(content),
            content.completedOn && content.completedOn !== today ? dayMonth(content.completedOn) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <MarkLine mark={mark} />
      <span className="jo-open" aria-hidden="true">
        {locked ? null : content.state === 'done' ? mine.review : mine.open}
      </span>
    </li>
  )
}

function OwnGroup({
  id,
  title,
  note,
  contents,
  today,
  children,
}: {
  id: string
  title: string
  note?: string
  contents: readonly JourneyContent[]
  today: string
  children?: ReactNode
}) {
  if (contents.length === 0 && !children) return null
  return (
    <section className="mo-group" aria-labelledby={`jo-own-${id}`}>
      <h3 className="mo-group-title jo-title" id={`jo-own-${id}`}>
        {title} {note ? <span className="mo-muted">{note}</span> : null}
      </h3>
      <ul className="mo-list">
        {contents.map((content) => (
          <OwnRow key={`${content.trackId}-${content.lessonId}`} content={content} today={today} />
        ))}
        {children}
      </ul>
    </section>
  )
}

function Conversations({ own }: { own: OwnJourney }) {
  return own.conversations.map((item) => (
    <li key={item.day} className="mo-row jo-own">
      <ChatsCircle aria-hidden="true" className="lr-content-icon" />
      <span className="mo-text">
        <span className="mo-title">{interpolate(mine.conversation, { day: item.day })}</span>
        <span className="mo-muted">
          {own.leader
            ? interpolate(mine.conversationDetail, { leader: own.leader })
            : mine.conversationNoLeader}
        </span>
      </span>
      <MarkLine
        mark={
          item.answered
            ? { status: 'ok', label: mine.answered }
            : { status: 'idle', label: dayMonth(item.dueOn) }
        }
      />
      <span />
    </li>
  ))
}

function OwnContents({ own, today, leads }: { own: OwnJourney; today: string; leads: boolean }) {
  const groups = ownGroups(own, today)
  const { next } = groups
  const start = own.startDate
  return (
    <>
      {next ? (
        <section className="jo-hero" aria-labelledby="jo-next">
          <div>
            <p className="mo-hero-eyebrow">{mine.next}</p>
            <h3 className="mo-hero-title" id="jo-next">
              {next.title}
            </h3>
            <p className="mo-muted">{contentFacts(next)}</p>
          </div>
          <ButtonLink variant={leads ? 'primary' : 'default'} to={lessonHref(next)}>
            {mine.start}
          </ButtonLink>
        </section>
      ) : null}
      <OwnGroup
        id="now"
        title={own.phase === 'first_days' ? mine.today : mine.now}
        contents={groups.now}
        today={today}
      />
      {start ? (
        <OwnGroup
          id="week"
          title={interpolate(mine.week, { date: dayMonth(firstDaysEnd(start)) })}
          contents={groups.week}
          today={today}
        />
      ) : null}
      {start && own.phase ? (
        <OwnGroup
          id="later"
          title={mine.later}
          note={interpolate(mine.laterUntil, { date: dayMonth(ninetyDaysEnd(start)) })}
          contents={groups.later}
          today={today}
        >
          {own.conversations.length > 0 ? <Conversations own={own} /> : null}
        </OwnGroup>
      ) : null}
      <OwnGroup id="done" title={mine.done} contents={groups.done} today={today} />
    </>
  )
}

function OwnAgenda({ agenda }: { agenda: OwnJourney['agenda'] }) {
  if (agenda.length === 0) return null
  return (
    <section>
      <h3>{mine.agenda}</h3>
      <ul className="jo-agenda">
        {agenda.map((meeting) => (
          <li key={meeting.key}>
            <b>{meeting.title}</b>
            <span>
              {dayLabel(localDate(meeting.startsAt))}, {clock(meeting.startsAt)}
              {meeting.host ? `, ${interpolate(mine.with, { name: meeting.host })}` : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function JourneyScreen({
  journey,
  own = null,
  today = localDate(new Date()),
  links = null,
  profile = null,
  pending = [],
  onChanged,
  sent = false,
  fetcher,
}: {
  journey: JourneyView
  own?: OwnJourney | null
  today?: string
  links?: OwnLinks | null
  profile?: Profile | null
  pending?: readonly PendingTrack[]
  onChanged: () => void
  sent?: boolean
  fetcher?: typeof fetch
}) {
  const hasLinks = linksIn(links, 'journey').length > 0
  const hasOwn = own !== null && (own.phase !== null || own.contents.length > 0)
  const settled = own?.phase == null ? profile : null
  const waiting = settled ? pending : []
  const hasSide = hasLinks || waiting.length > 0 || (own?.agenda.length ?? 0) > 0
  const hasMain =
    sent || hasOwn || settled !== null || journey.checkins.length > 0 || journey.messages.length > 0
  if (!hasMain && !hasSide) {
    return <EmptyState icon={Handshake} title={text.empty.title} text={text.empty.text} />
  }
  if (!hasMain) {
    return (
      <div className="jo-only">
        <OwnLinksGroup own={links} place="journey" />
        {own ? <OwnAgenda agenda={own.agenda} /> : null}
      </div>
    )
  }
  const columns = (
    <div className={hasSide ? 'jo-columns' : undefined}>
      <div className="jo-main">
        {sent ? (
          <p className="jr-sent" role="status">
            {text.checkin.sent}
          </p>
        ) : null}
        {journey.checkins.map((checkin) => (
          <CheckinForm
            key={`${checkin.requestId}-${checkin.key}`}
            checkin={checkin}
            questions={journey.questions}
            onSent={onChanged}
            fetcher={fetcher}
          />
        ))}
        {settled ? <OwnHistory profile={settled} /> : null}
        {own && hasOwn ? <OwnContents own={own} today={today} leads={journey.checkins.length === 0} /> : null}
        {journey.messages.length > 0 ? (
          <section aria-labelledby="jr-messages" className="jr-messages">
            <h2 className="jr-h" id="jr-messages">
              {text.messagesTitle}
            </h2>
            <ol className="jr-list">
              {[...journey.messages].reverse().map((message) => (
                <li key={message.key} className="e-card jr-message">
                  <div className="jr-message-head">
                    <b>{message.name}</b>
                    <span className="e-muted e-num">
                      {text.sentOn.replace('{date}', formatCalendarDate(message.sentAt.slice(0, 10)))}
                    </span>
                  </div>
                  <p className="jr-message-text">{message.text}</p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
      {hasSide ? (
        <aside className="jo-side">
          <OwnPending tracks={waiting} />
          <OwnLinksGroup own={links} place="journey" />
          {own ? <OwnAgenda agenda={own.agenda} /> : null}
        </aside>
      ) : null}
    </div>
  )
  if (!settled) return columns
  return (
    <div className="jo-main">
      <OwnFacts profile={settled} today={today} />
      {columns}
    </div>
  )
}

async function loadBoth(signal: AbortSignal): Promise<{ journey: JourneyView; own: OwnJourney }> {
  const [journey, own] = await Promise.all([loadJourney(signal), loadOwnJourney(signal)])
  return { journey, own }
}

export function JourneyPage() {
  const session = useSession()
  const { resource, reload } = useReloadable(() => loadBoth)
  const links = useResource(loadOwnLinks)
  const loadSelf = useCallback(
    (signal: AbortSignal) => loadPerson(session.person.id, session, signal),
    [session],
  )
  const profile = useResource(loadSelf)
  const learning = useResource(loadMine)
  const [sent, setSent] = useState(false)
  const own = resource.status === 'ready' ? resource.data.own : null
  const today = localDate(new Date())
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <div className="e-model">
          <ModelHead
            title={own ? ownTitle(own, today) : text.title}
            summary={own && (own.phase || own.contents.length > 0) ? ownSummary(own) : undefined}
            pending={resource.status === 'loading'}
          />
          <ResourceView
            resource={profile.status === 'loading' && resource.status === 'ready' ? profile : resource}
            loading={text.loading}
            shape="groups"
            aside
            error={text.failure}
          >
            {(data) => (
              <JourneyScreen
                journey={data.journey}
                own={data.own}
                today={today}
                links={links.status === 'ready' ? links.data : null}
                profile={profile.status === 'ready' ? profile.data : null}
                pending={learning.status === 'ready' ? pendingTracks(learning.data.tracks) : []}
                sent={sent}
                onChanged={() => {
                  setSent(true)
                  reload()
                }}
              />
            )}
          </ResourceView>
        </div>
      </div>
    </>
  )
}
