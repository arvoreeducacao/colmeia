import { CaretRight } from '@phosphor-icons/react'
import type { ChartArea, OrgChart } from '../../../../src/org/chart.js'
import { interpolate } from '../../i18n/format.js'
import { branchContents, directMembers } from './chart-tree.js'
import { messages } from './messages.js'
import { AreaNode, PersonNode } from './org-node.js'

const text = messages.orgChart.tree

type BranchProps = {
  area: ChartArea
  chart: OrgChart
  query: string
  expanded: ReadonlySet<string>
  onToggle: (areaId: string) => void
  top: boolean
}

function AreaBranch({ area, chart, query, expanded, onToggle, top }: BranchProps) {
  const members = directMembers(area, chart.people, chart.top)
  const contents = branchContents(area.areas.length, members.length)
  const open = contents !== '' && expanded.has(area.id)
  const listId = `org-branch-${area.id}`
  return (
    <>
      <AreaNode area={area} query={query} top={top} />
      {contents ? (
        <button
          type="button"
          className="org-toggle"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={interpolate(text.toggle, { area: area.name, contents })}
          onClick={() => onToggle(area.id)}
        >
          <CaretRight aria-hidden="true" />
          <span>{contents}</span>
        </button>
      ) : null}
      {open ? (
        <ul className="org-kids" id={listId}>
          {area.areas.map((child) => (
            <li key={child.id}>
              <AreaBranch
                area={child}
                chart={chart}
                query={query}
                expanded={expanded}
                onToggle={onToggle}
                top={false}
              />
            </li>
          ))}
          {members.map((person) => (
            <li key={person.id} className={person.arriving ? 'org-kid-arriving' : undefined}>
              <PersonNode person={person} query={query} arriving={person.arriving} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

export function ChartView({
  chart,
  query,
  expanded,
  onToggle,
}: {
  chart: OrgChart
  query: string
  expanded: ReadonlySet<string>
  onToggle: (areaId: string) => void
}) {
  return (
    <>
      {chart.top ? (
        <div className="org-top">
          <PersonNode person={chart.top} query={query} />
        </div>
      ) : null}
      <ul className={chart.top ? 'org-cols org-cols-linked' : 'org-cols'} aria-label={text.branches}>
        {chart.areas.map((area) => (
          <li key={area.id} className="org-col">
            <AreaBranch area={area} chart={chart} query={query} expanded={expanded} onToggle={onToggle} top />
          </li>
        ))}
      </ul>
    </>
  )
}
