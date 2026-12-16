import { ArrowsInLineVertical, ArrowsOutLineVertical, MagnifyingGlass } from '@phosphor-icons/react'
import { useState } from 'react'
import type { OrgChart } from '../../../../src/org/chart.js'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { allAreaIds, areasToReveal, topAreaIds } from './chart-tree.js'
import { ChartView } from './chart-view.js'
import { ChartViewport } from './chart-viewport.js'
import { ListView } from './list-view.js'
import { loadOrgChart } from './load-org-chart.js'
import { messages } from './messages.js'
import { countMatches } from './search.js'

const text = messages.orgChart

export type OrgView = 'areas' | 'list'

function narrowScreen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)').matches === true
}

export function orgChartMeta(chart: Pick<OrgChart, 'headcount' | 'arriving'>): string {
  const parts = [plural(chart.headcount, text.people)]
  if (chart.arriving > 0) parts.push(plural(chart.arriving, text.arriving))
  return parts.join(' · ')
}

export function OrgChartContent({ chart, initialView }: { chart: OrgChart; initialView?: OrgView }) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState<OrgView>(initialView ?? (narrowScreen() ? 'list' : 'areas'))
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => topAreaIds(chart))
  const searching = query.trim().length > 0
  const empty = chart.areas.length === 0 && !chart.top

  const search = (value: string) => {
    setQuery(value)
    const reveal = areasToReveal(chart, value)
    if (reveal.size > 0) setExpanded((open) => new Set([...open, ...reveal]))
  }

  const toggle = (areaId: string) =>
    setExpanded((open) => {
      const next = new Set(open)
      if (next.has(areaId)) next.delete(areaId)
      else next.add(areaId)
      return next
    })

  return (
    <>
      <PageHeader
        title={text.title}
        meta={orgChartMeta(chart)}
        actions={
          <>
            <label className="org-search">
              <MagnifyingGlass aria-hidden="true" />
              <span className="e-visually-hidden">{text.search}</span>
              <input
                type="search"
                placeholder={text.search}
                value={query}
                onChange={(event) => search(event.target.value)}
              />
            </label>
            <fieldset className="e-seg">
              <legend className="e-visually-hidden">{text.views.label}</legend>
              {(['areas', 'list'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={option === view ? 'on' : undefined}
                  aria-pressed={option === view}
                  onClick={() => setView(option)}
                >
                  {text.views[option]}
                </button>
              ))}
            </fieldset>
          </>
        }
      />
      <p className="e-visually-hidden" role="status">
        {searching ? plural(countMatches(chart.areas, chart.people, query), text.results) : ''}
      </p>
      {empty ? (
        <div className="e-body">
          <EmptyState icon={MagnifyingGlass} title={text.empty.title} text={text.empty.text} />
        </div>
      ) : view === 'areas' ? (
        <ChartViewport
          label={text.tree.label}
          revealKey={query}
          tools={
            <div className="org-branch-tools">
              <button type="button" onClick={() => setExpanded(allAreaIds(chart))}>
                <ArrowsOutLineVertical aria-hidden="true" />
                {text.tree.expandAll}
              </button>
              <button type="button" onClick={() => setExpanded(new Set())}>
                <ArrowsInLineVertical aria-hidden="true" />
                {text.tree.collapseAll}
              </button>
            </div>
          }
        >
          <ChartView chart={chart} query={query} expanded={expanded} onToggle={toggle} />
        </ChartViewport>
      ) : (
        <div className="e-body">
          <ListView chart={chart} query={query} />
        </div>
      )}
    </>
  )
}

export function OrgChartPage() {
  const chart = useResource(loadOrgChart)
  if (chart.status === 'ready') return <OrgChartContent chart={chart.data} />
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <ResourceView resource={chart} loading={text.loading} shape="chart" error={text.error}>
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
