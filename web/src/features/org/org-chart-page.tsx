import { CornersOut, MagnifyingGlass, Minus, Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import type { OrgChart } from '../../../../src/org/chart.js'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { ChartView } from './chart-view.js'
import { ListView } from './list-view.js'
import { loadOrgChart } from './load-org-chart.js'
import { messages } from './messages.js'
import { countMatches } from './search.js'

const text = messages.orgChart

export type OrgView = 'areas' | 'list'

const zoomSteps = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25] as const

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
  const [zoomIndex, setZoomIndex] = useState(zoomSteps.indexOf(1))
  const zoom = zoomSteps[zoomIndex] ?? 1
  const searching = query.trim().length > 0
  const empty = chart.areas.length === 0 && !chart.top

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
                onChange={(event) => setQuery(event.target.value)}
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
        <div className="org-stage">
          <ChartView chart={chart} query={query} zoom={zoom} />
          <fieldset className="org-zoom">
            <legend className="e-visually-hidden">{text.zoom.label}</legend>
            <button
              type="button"
              aria-label={text.zoom.out}
              title={text.zoom.out}
              disabled={zoomIndex === 0}
              onClick={() => setZoomIndex((index) => Math.max(0, index - 1))}
            >
              <Minus aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={text.zoom.in}
              title={text.zoom.in}
              disabled={zoomIndex === zoomSteps.length - 1}
              onClick={() => setZoomIndex((index) => Math.min(zoomSteps.length - 1, index + 1))}
            >
              <Plus aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={text.zoom.reset}
              title={text.zoom.reset}
              onClick={() => setZoomIndex(zoomSteps.indexOf(1))}
            >
              <CornersOut aria-hidden="true" />
            </button>
          </fieldset>
        </div>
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
