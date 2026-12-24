import { useMemo } from 'react'
import { useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { pageOf, useListSearch, useUrlChoice, useUrlFilters } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import { type HistoryJobDetail, loadJob, loadJobPeople, resultFilters } from './api.js'
import { jobSummary, reasonLabel, textBlocks, withKeys } from './format.js'
import { messages } from './messages.js'
import { HistoryFailure, HistoryHeader, historyPath, useSettled } from './parts.js'
import { PeopleTable } from './people-table.js'

const f = messages.filters
const anyResult = 'all'

function PlainText({ text }: { text: string }) {
  return withKeys(textBlocks(text), (block) => (block.kind === 'list' ? 'list' : block.text)).map(
    ({ key, item: block }) =>
      block.kind === 'list' ? (
        <ul key={key}>
          {withKeys(block.items, (item) => item).map(({ key: line, item }) => (
            <li key={line}>{item}</li>
          ))}
        </ul>
      ) : (
        <p key={key}>{block.text}</p>
      ),
  )
}

export function JobText({ text }: { text: HistoryJobDetail['text'] }) {
  const sections = (['responsibilities', 'prerequisites', 'additionalInformation'] as const).flatMap((key) =>
    text[key] ? [{ key, title: messages.text[key], body: text[key] }] : [],
  )
  if (!text.description && !sections.length) return <p className="e-muted hh-doc">{messages.text.empty}</p>
  return (
    <article className="hh-doc">
      {text.description ? <PlainText text={text.description} /> : null}
      {sections.map((section) => (
        <section key={section.key}>
          <h3>{section.title}</h3>
          <PlainText text={section.body} />
        </section>
      ))}
    </article>
  )
}

function Bars({ rows }: { rows: { key: string; label: string; count: number }[] }) {
  const most = Math.max(1, ...rows.map((row) => row.count))
  return (
    <ul className="hh-bars">
      {rows.map((row) => (
        <li key={row.key}>
          <p>
            <span>{row.label}</span>
            <span className="e-muted e-num">{row.count.toLocaleString('pt-BR')}</span>
          </p>
          <span className="e-bar" aria-hidden="true">
            <i style={{ width: `${Math.max(1, (row.count / most) * 100)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  )
}

const shownSteps = 6

export function JobRail({ job }: { job: Pick<HistoryJobDetail, 'reasons' | 'steps'> }) {
  const hidden = job.steps.length - shownSteps
  return (
    <aside className="hh-rail">
      <section>
        <h3>{messages.rail.reasons}</h3>
        {job.reasons.length ? (
          <Bars
            rows={job.reasons.map((entry) => ({
              key: entry.reason ?? 'none',
              label: reasonLabel(entry.reason),
              count: entry.count,
            }))}
          />
        ) : (
          <p className="e-muted">{messages.rail.noReasons}</p>
        )}
      </section>
      {job.steps.length ? (
        <section>
          <h3>{messages.rail.steps}</h3>
          <Bars
            rows={job.steps
              .slice(0, shownSteps)
              .map((entry) => ({ key: entry.step, label: entry.step, count: entry.count }))}
          />
          {hidden > 0 ? <p className="e-muted hh-more">{plural(hidden, messages.rail.more)}</p> : null}
        </section>
      ) : null}
    </aside>
  )
}

function JobPeople({ jobId }: { jobId: string }) {
  const [filters, change] = useUrlFilters({ q: '', result: anyResult, page: '1' })
  const query = filters.q
  const result = resultFilters.find((value) => value === filters.result) ?? anyResult
  const page = pageOf(filters.page)
  const settled = useSettled(query.trim())
  const load = useMemo(
    () => loadJobPeople(jobId, settled, result === anyResult ? null : result, page),
    [jobId, settled, result, page],
  )
  const resource = useResource(load)
  const total = resource.status === 'ready' ? plural(resource.data.total, messages.count.people) : ''
  return (
    <>
      <FilterBar
        label={f.people}
        count={total}
        filtering={Boolean(query) || result !== anyResult}
        onClear={() => change({ q: '', result: anyResult, page: '1' })}
      >
        <SearchField label={f.searchPerson} value={query} onChange={(q) => change({ q, page: '1' })} />
        <Select
          aria-label={f.result}
          size="sm"
          options={[
            { value: anyResult, label: f.allResults },
            ...resultFilters.map((value) => ({ value, label: messages.results[value] })),
          ]}
          value={result}
          onChange={(next) => change({ result: next, page: '1' })}
        />
      </FilterBar>
      <ResourceView
        resource={resource}
        loading={messages.loading}
        shape="table"
        rows={8}
        error={messages.error}
      >
        {(data) => (
          <PeopleTable
            data={data}
            empty={messages.empty.noPeople}
            onPage={(next) => change({ page: String(next) })}
          />
        )}
      </ResourceView>
    </>
  )
}

const tabs = ['people', 'text', 'summary'] as const

export function HistoryJobPage() {
  const { jobId = '' } = useParams()
  const load = useMemo(() => loadJob(jobId), [jobId])
  const resource = useResource(load)
  const [tab, setTab] = useUrlChoice('tab', tabs, 'people')
  const backTo = `${historyPath}${useListSearch()}`
  if (resource.status === 'error')
    return (
      <>
        <HistoryHeader />
        <div className="e-body">
          <HistoryFailure error={resource.error} retry={resource.retry} />
        </div>
      </>
    )
  if (resource.status === 'loading')
    return (
      <>
        <HistoryHeader />
        <div className="e-body">
          <Skeleton shape="table" heading tabs filters rows={8} label={messages.loading} />
        </div>
      </>
    )
  const job = resource.data
  return (
    <>
      <HistoryHeader backTo={backTo} trail={[{ label: job.name }]} />
      <div className="e-body">
        <ModelHead eyebrow={job.area} title={job.name} summary={jobSummary(job)} />
        <div className={`hh-detail is-${tab}`}>
          <div className="hh-main">
            <FilterTabs
              label={messages.tabs.label}
              tabs={[
                { id: 'people', label: messages.tabs.people, count: job.applications },
                { id: 'text', label: messages.tabs.text },
                { id: 'summary', label: messages.tabs.summary },
              ]}
              value={tab}
              onChange={setTab}
            />
            <div className="hh-panel">
              {tab === 'text' ? <JobText text={job.text} /> : <JobPeople jobId={jobId} />}
            </div>
          </div>
          <JobRail job={job} />
        </div>
      </div>
    </>
  )
}
