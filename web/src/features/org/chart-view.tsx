import type { OrgChart } from '../../../../src/org/chart.js'
import { AreaNode, PersonNode } from './org-node.js'

export function ChartView({ chart, query, zoom }: { chart: OrgChart; query: string; zoom: number }) {
  return (
    <div className="org-canvas">
      <div className="org-tree" style={{ zoom }}>
        {chart.top ? (
          <div className="org-top">
            <PersonNode person={chart.top} query={query} />
          </div>
        ) : null}
        <ul className={chart.top ? 'org-cols org-cols-linked' : 'org-cols'}>
          {chart.areas.map((area) => (
            <li key={area.id} className="org-col">
              <AreaNode area={area} query={query} top />
              {area.areas.length + area.arriving.length > 0 ? (
                <ul className="org-kids">
                  {area.areas.map((child) => (
                    <li key={child.id}>
                      <AreaNode area={child} query={query} top={false} />
                    </li>
                  ))}
                  {area.arriving.map((person) => (
                    <li key={person.id}>
                      <PersonNode person={person} query={query} arriving />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
