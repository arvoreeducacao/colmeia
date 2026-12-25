import { CaretRight } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { waitingSteps } from '../../../../src/flows/model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { localToday } from '../../ui/date.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { OpenRequest } from '../admission/api.js'
import { nameInTitle } from '../admission/view.js'
import { loadOpenPromotions, promotionRoute } from './api.js'
import { messages } from './messages.js'
import { type RequestState, requestState } from './view.js'

const t = messages.team

export function teamPromotions(
  requests: readonly OpenRequest[],
  viewerId: string,
  names: Readonly<Record<string, string>>,
): OpenRequest[] {
  return requests.filter(
    (request) =>
      request.kind === 'position_change' &&
      (request.requestedBy === viewerId || (request.personId !== null && request.personId in names)),
  )
}

export function teamState(
  request: OpenRequest,
  viewerId: string,
  today: string,
): RequestState & { mine: boolean } {
  const deciding = request.steps.find(
    (step) =>
      step.definition.action === 'ask_leadership' && step.status === 'awaiting_approval' && step.canDecide,
  )
  if (deciding && request.requestedBy !== viewerId) return { status: 'warn', text: t.waits, mine: true }
  const telling = request.steps.find(
    (step) =>
      step.owner === 'leader' &&
      step.definition.action === null &&
      step.status === 'waiting' &&
      step.assigneeId === viewerId,
  )
  if (telling)
    return {
      status: 'warn',
      text: request.anchorDate
        ? interpolate(t.tell, { date: formatCalendarDate(request.anchorDate) })
        : t.tellNoDate,
      mine: true,
    }
  return {
    ...requestState({ ...request, waitingSteps: waitingSteps(request.steps) }, today),
    mine: false,
  }
}

export function TeamPromotionsList({
  requests,
  viewerId,
  names,
  today,
}: {
  requests: readonly OpenRequest[]
  viewerId: string
  names: Readonly<Record<string, string>>
  today: string
}) {
  const rows = teamPromotions(requests, viewerId, names)
    .map((request) => ({ request, state: teamState(request, viewerId, today) }))
    .sort((a, b) => Number(b.state.mine) - Number(a.state.mine))
  if (rows.length === 0) return null
  return (
    <section className="pr-team" aria-labelledby="pr-team">
      <h2 className="pp-h" id="pr-team">
        {t.title}
      </h2>
      <ul className="pr-team-list">
        {rows.map(({ request, state }) => {
          const name = nameInTitle(request.title)
          return (
            <li key={request.id}>
              <Link className="pr-team-row" to={promotionRoute(request.id)}>
                <Avatar name={name} personId={request.personId} />
                <b>{name}</b>
                <span className="pr-team-state">
                  <StatusDot status={state.status} />
                  {state.text}
                </span>
                <CaretRight aria-hidden="true" />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function TeamPromotions({
  viewerId,
  names,
}: {
  viewerId: string
  names: Readonly<Record<string, string>>
}) {
  const resource = useResource(loadOpenPromotions)
  if (resource.status !== 'ready') return null
  return (
    <TeamPromotionsList requests={resource.data} viewerId={viewerId} names={names} today={localToday()} />
  )
}
