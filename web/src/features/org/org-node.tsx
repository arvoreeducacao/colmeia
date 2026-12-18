import { Link } from 'react-router'
import type { ChartArea, ChartPerson } from '../../../../src/org/chart.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { messages } from './messages.js'
import { areaMatches, personMatches, shortName } from './search.js'

const text = messages.orgChart

function matchClass(query: string, matches: boolean): string {
  if (!query.trim()) return ''
  return matches ? ' is-match' : ' is-dim'
}

export function arrivalLabel(person: ChartPerson): string {
  if (!person.startDate) return text.arrivingSoon
  return interpolate(text.arrivingOn, { date: formatCalendarDate(person.startDate) })
}

export function PersonNode({
  person,
  query,
  arriving = false,
}: {
  person: ChartPerson
  query: string
  arriving?: boolean
}) {
  return (
    <Link
      to={`/people/${person.id}`}
      className={`org-node org-link${arriving ? ' org-arriving' : ''}${matchClass(query, personMatches(person, query))}`}
    >
      {arriving ? <span className="org-badge">{arrivalLabel(person)}</span> : null}
      <Avatar name={person.name} personId={person.id} />
      <span className="org-node-text">
        <b>{person.name}</b>
        {person.positionTitle ? <small title={person.positionTitle}>{person.positionTitle}</small> : null}
      </span>
    </Link>
  )
}

export function AreaNode({
  area,
  query,
  top,
  picked = false,
  onOpen,
}: {
  area: ChartArea
  query: string
  top: boolean
  picked?: boolean
  onOpen?: () => void
}) {
  const count = plural(area.headcount, text.headcount)
  const leadName = area.lead ? (top ? shortName(area.lead) : area.lead.name) : text.noLead
  const className = `org-node${onOpen ? ' org-area-card' : ''}${top ? ' org-area' : ''}${picked ? ' is-picked' : ''}${matchClass(query, areaMatches(area, query))}`
  const name = <b title={area.name}>{area.name}</b>
  return (
    <div className={className}>
      {area.lead ? (
        <Avatar name={area.lead.name} personId={area.lead.id} />
      ) : (
        <span className="e-ini" aria-hidden="true" />
      )}
      <span className="org-node-text">
        {onOpen ? (
          <button
            type="button"
            className="org-area-open"
            aria-current={picked ? 'true' : undefined}
            onClick={onOpen}
          >
            {name}
          </button>
        ) : (
          name
        )}
        <small>
          {area.lead ? (
            <Link className="org-lead-link" to={`/people/${area.lead.id}`}>
              {leadName}
            </Link>
          ) : (
            leadName
          )}
          {top ? null : (
            <>
              {' · '}
              <span aria-hidden="true">{area.headcount}</span>
              <span className="e-visually-hidden">{count}</span>
            </>
          )}
        </small>
      </span>
      {top ? (
        <span className="org-count e-num">
          <span aria-hidden="true">{area.headcount}</span>
          <span className="e-visually-hidden">{count}</span>
        </span>
      ) : null}
    </div>
  )
}
