import { ArrowSquareOut, ChatsCircle, Check, LockSimple, WarningCircle, X } from '@phosphor-icons/react'
import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { leadsSomeone } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { useOpensInPeopleOps } from '../../shell/nav-context.js'
import { AiMark } from '../../ui/ai.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Conversation, loadConversation, loadLeaders, loadMine, type Mine } from './api.js'
import { messages } from './messages.js'
import { CriterionChip, PeriodSwitch, TopBar, usePeriod } from './parts.js'
import {
  clock,
  conversationTitle,
  firstName,
  hourOf,
  joinNames,
  longDay,
  relativeDay,
  scoreText,
} from './view.js'

const m = messages.mine
const c = messages.conversation

export function ConversationsTable({ data }: { data: Mine }) {
  if (data.conversations.length === 0) {
    return <EmptyState icon={ChatsCircle} title={m.empty.title} text={m.empty.text} />
  }
  return (
    <div className="ld-tbl-wrap">
      <table className="e-tbl">
        <caption className="e-visually-hidden">{m.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{m.columns.conversation}</th>
            <th scope="col">{m.columns.when}</th>
            <th scope="col" className="ld-num">
              {m.columns.minutes}
            </th>
            <th scope="col" className="ld-num">
              {m.columns.score}
            </th>
          </tr>
        </thead>
        <tbody>
          {data.conversations.map((item) => (
            <tr key={item.id}>
              <td>
                <Link className="ld-meeting-link" to={`/me/conversations/${item.id}`}>
                  {conversationTitle(item.kind, item.with)}
                </Link>
                {item.role === 'led' ? <span className="e-muted"> · {m.led}</span> : null}
              </td>
              <td className="e-num">{`${relativeDay(item.heldAt)} · ${hourOf(item.heldAt)}`}</td>
              <td className="e-num ld-num">
                {item.minutes === null ? '—' : interpolate(m.minutes, { count: item.minutes })}
              </td>
              <td className="e-num ld-num">
                {scoreText(item.score) ?? <span className="e-muted">{m.noScore}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function FollowedLeaders() {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadLeaders('15d', signal, 'team'), [])
  const resource = useResource(load)
  const away = useOpensInPeopleOps('/leadership')
  const count = resource.status === 'ready' ? resource.data.leaders.length : 0
  return <LeadersLinks leads={leadsSomeone(session)} count={count} away={away} />
}

export function LeadersLinks({ leads, count, away }: { leads: boolean; count: number; away: boolean }) {
  if (!leads && count === 0) return null
  return (
    <p className="ld-follow">
      {leads ? (
        <Link className="ld-foot-link" to="/me/leadership">
          {m.leaders.self}
        </Link>
      ) : null}
      {count === 0 ? null : away ? (
        <span>
          {plural(count, m.leaders.followed)}{' '}
          <Link className="ld-foot-link" to="/leadership">
            {shellMessages.seeInPeopleOps}
          </Link>
        </span>
      ) : (
        <Link className="ld-foot-link" to="/leadership">
          {plural(count, m.leaders.others)}
        </Link>
      )}
    </p>
  )
}

export function MyConversationsPage() {
  const [period, setPeriod] = usePeriod()
  const load = useCallback((signal: AbortSignal) => loadMine(period, signal), [period])
  const resource = useResource(load)
  return (
    <>
      <TopBar title={m.title} actions={<PeriodSwitch value={period} onChange={setPeriod} />} />
      <div className="e-body ld-body">
        <ModelHead eyebrow={shellMessages.modes.me} title={m.title} summary={m.sealed} />
        <FollowedLeaders />
        <ResourceView resource={resource} loading={m.loading} shape="table" error={messages.failure}>
          {(data) => <ConversationsTable data={data} />}
        </ResourceView>
      </div>
    </>
  )
}

export function ConversationBody({
  conversation,
  viewerId,
}: {
  conversation: Conversation
  viewerId: string
}) {
  const others = conversation.participants.filter((person) => person.id !== viewerId)
  const names = [
    ...(conversation.participants.some((person) => person.id === viewerId) ? [c.participants.you] : []),
    ...others.map(firstName),
  ]
  return (
    <div className="ld-conversation">
      <div className="ld-conversation-main">
        <p className="ld-conversation-meta e-muted">
          <span>
            {interpolate(c.when, { date: longDay(conversation.heldAt), time: hourOf(conversation.heldAt) })}
          </span>
          {conversation.minutes === null ? null : (
            <span>{interpolate(c.minutes, { count: conversation.minutes })}</span>
          )}
          <span>{joinNames(names)}</span>
          {conversation.link ? (
            <a className="ld-original" href={conversation.link} target="_blank" rel="noreferrer noopener">
              <ArrowSquareOut aria-hidden="true" />
              {c.original}
            </a>
          ) : null}
        </p>
        <section className="ld-section" aria-labelledby="ld-agreements-title">
          <h2 id="ld-agreements-title" className="ld-section-title">
            {c.agreementsTitle}
          </h2>
          {conversation.agreements.length === 0 ? (
            <p className="e-muted">{c.noAgreements}</p>
          ) : (
            <ul className="ld-agreements">
              {conversation.agreements.map((agreement) => (
                <li key={agreement}>{agreement}</li>
              ))}
            </ul>
          )}
        </section>
        {conversation.feedbacks.length > 0 ? (
          <section className="ld-section" aria-labelledby="ld-conv-feedbacks-title">
            <h2 id="ld-conv-feedbacks-title" className="ld-section-title">
              {c.feedbacksTitle}
            </h2>
            <ul className="ld-feedbacks">
              {conversation.feedbacks.map((feedback) => (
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
                    {feedback.giver.id === viewerId
                      ? interpolate(c.feedbackToOther, { receiver: feedback.receiver.name })
                      : feedback.receiver.id === viewerId
                        ? interpolate(c.feedbackToYou, { giver: feedback.giver.name })
                        : interpolate(c.feedbackFrom, {
                            giver: feedback.giver.name,
                            receiver: feedback.receiver.name,
                          })}
                    {feedback.at === null ? '' : ` · ${interpolate(c.at, { time: clock(feedback.at) })}`}
                  </p>
                  {feedback.suggestion ? (
                    <p className="ld-suggestion">
                      <AiMark />
                      <b>{c.suggestion}</b> {feedback.suggestion}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      <aside className="ld-conversation-side" aria-labelledby="ld-rubric-title">
        <div className="ld-side-head">
          <h2 id="ld-rubric-title" className="e-h2">
            {c.rubricTitle[conversation.kind]}
          </h2>
          {conversation.score === null ? null : (
            <span className="ld-score-badge e-num">{scoreText(conversation.score)}</span>
          )}
        </div>
        {conversation.criteria.length === 0 ? (
          <p className="e-muted">{c.noRubric}</p>
        ) : (
          <ul className="ld-checks">
            {conversation.criteria.map((criterion) => (
              <li key={criterion.key}>
                {criterion.met ? (
                  <Check className="ld-met" weight="bold" role="img" aria-label={messages.leader.met} />
                ) : (
                  <X className="ld-missed" weight="bold" role="img" aria-label={messages.leader.missed} />
                )}
                <div>
                  <span>{criterion.name}</span>
                  {criterion.note ? <span className="e-muted ld-check-note">{criterion.note}</span> : null}
                </div>
                {criterion.at === null ? null : <span className="ld-at e-num">{clock(criterion.at)}</span>}
              </li>
            ))}
          </ul>
        )}
        {conversation.rubricVersion === null ? null : (
          <p className="e-muted ld-version">
            {interpolate(c.rubricVersion, { version: conversation.rubricVersion })}
          </p>
        )}
      </aside>
    </div>
  )
}

export function ConversationPage() {
  const { conversationId = '' } = useParams()
  const session = useSession()
  const load = useCallback(
    (signal: AbortSignal) => loadConversation(conversationId, signal),
    [conversationId],
  )
  const resource = useResource(load)
  const status =
    resource.status === 'error' && resource.error instanceof ApiError ? resource.error.status : null
  const title =
    resource.status === 'ready'
      ? conversationTitle(
          resource.data.kind,
          resource.data.participants.filter((person) => person.id !== session.person.id),
        )
      : c.crumb
  return (
    <>
      <TopBar
        title={title}
        crumb={{ label: c.crumb, to: '/me/conversations' }}
        meta={
          <span className="ld-lock">
            <LockSimple aria-hidden="true" />
            {c.sealed}
          </span>
        }
      />
      <div className="e-body ld-body">
        {status === 403 ? (
          <EmptyState icon={LockSimple} title={c.forbidden.title} text={c.forbidden.text} />
        ) : status === 404 ? (
          <EmptyState icon={WarningCircle} title={c.missing.title} text={c.missing.text} />
        ) : (
          <ResourceView resource={resource} loading={c.loading} shape="detail" error={messages.failure}>
            {(conversation) => <ConversationBody conversation={conversation} viewerId={session.person.id} />}
          </ResourceView>
        )}
      </div>
    </>
  )
}
