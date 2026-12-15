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
    <div
      className={`org-node${arriving ? ' org-arriving' : ''}${matchClass(query, personMatches(person, query))}`}
    >
      {arriving ? <span className="org-badge">{arrivalLabel(person)}</span> : null}
      <Avatar name={person.name} />
      <div className="org-node-text">
        <b>{person.name}</b>
        {person.positionTitle ? <small title={person.positionTitle}>{person.positionTitle}</small> : null}
      </div>
    </div>
  )
}

export function AreaNode({ area, query, top }: { area: ChartArea; query: string; top: boolean }) {
  const count = plural(area.headcount, text.headcount)
  const lead = area.lead ? (top ? shortName(area.lead) : area.lead.name) : text.noLead
  return (
    <div className={`org-node${top ? ' org-area' : ''}${matchClass(query, areaMatches(area, query))}`}>
      {area.lead ? <Avatar name={area.lead.name} /> : <span className="e-ini" aria-hidden="true" />}
      <div className="org-node-text">
        <b>{area.name}</b>
        <small>
          {lead}
          {top ? null : (
            <>
              {' · '}
              <span aria-hidden="true">{area.headcount}</span>
              <span className="e-visually-hidden">{count}</span>
            </>
          )}
        </small>
      </div>
      {top ? (
        <span className="org-count e-num">
          <span aria-hidden="true">{area.headcount}</span>
          <span className="e-visually-hidden">{count}</span>
        </span>
      ) : null}
    </div>
  )
}
