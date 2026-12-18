import { Link } from 'react-router'
import type { ChartArea, ChartPerson, OrgChart } from '../../../../src/org/chart.js'
import { plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { messages } from './messages.js'
import { arrivalLabel } from './org-node.js'
import { areaMatches, normalize, personMatches } from './search.js'

const text = messages.orgChart

function PersonRow({ person, lead }: { person: ChartPerson; lead: boolean }) {
  return (
    <div className="org-row">
      <Avatar name={person.name} personId={person.id} size="sm" />
      <Link className="org-row-name" to={`/people/${person.id}`}>
        {person.name}
      </Link>
      {person.positionTitle ? <span className="e-muted">{person.positionTitle}</span> : null}
      {lead ? <span className="e-chip">{text.leads}</span> : null}
      {person.arriving ? <span className="e-chip">{arrivalLabel(person)}</span> : null}
    </div>
  )
}

type Branch = { area: ChartArea; members: ChartPerson[]; children: Branch[] }

export function filterBranches(
  areas: readonly ChartArea[],
  peopleByTeam: ReadonlyMap<string, ChartPerson[]>,
  query: string,
): Branch[] {
  const searching = normalize(query).length > 0
  return areas.flatMap((area) => {
    const members = (peopleByTeam.get(area.id) ?? []).filter((person) => person.id !== area.lead?.id)
    const children = filterBranches(area.areas, peopleByTeam, query)
    if (!searching) return [{ area, members, children }]
    const matchingMembers = members.filter((person) => personMatches(person, query))
    const areaHit = normalize(area.name).includes(normalize(query))
    if (areaHit) return [{ area, members, children: filterBranches(area.areas, peopleByTeam, '') }]
    if (matchingMembers.length > 0 || children.length > 0 || areaMatches(area, query)) {
      return [{ area, members: matchingMembers, children }]
    }
    return []
  })
}

function BranchItem({ branch }: { branch: Branch }) {
  const { area } = branch
  return (
    <li>
      <h3 className="org-list-area">
        {area.name}
        <span className="e-muted e-num">{plural(area.headcount, text.headcount)}</span>
      </h3>
      <ul>
        {area.lead ? (
          <li>
            <PersonRow person={area.lead} lead />
          </li>
        ) : null}
        {branch.members.map((person) => (
          <li key={person.id}>
            <PersonRow person={person} lead={false} />
          </li>
        ))}
        {branch.children.map((child) => (
          <BranchItem key={child.area.id} branch={child} />
        ))}
      </ul>
    </li>
  )
}

export function ListView({ chart, query }: { chart: OrgChart; query: string }) {
  const peopleByTeam = new Map<string, ChartPerson[]>()
  for (const person of chart.people) {
    if (person.teamId) peopleByTeam.set(person.teamId, [...(peopleByTeam.get(person.teamId) ?? []), person])
  }
  const branches = filterBranches(chart.areas, peopleByTeam, query)
  const showTop = chart.top && (!normalize(query) || personMatches(chart.top, query))
  return (
    <div className="org-list">
      {showTop && chart.top ? <PersonRow person={chart.top} lead={false} /> : null}
      <ul>
        {branches.map((branch) => (
          <BranchItem key={branch.area.id} branch={branch} />
        ))}
      </ul>
    </div>
  )
}
