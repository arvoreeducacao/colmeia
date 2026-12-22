import { useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import { type HistoryJobDetail, loadJob, loadJobPeople, type ResultFilter, resultFilters } from './api.js'
import { jobSummary, reasonLabel, textBlocks, withKeys } from './format.js'
import { messages } from './messages.js'
import { HistoryFailure, HistoryHeader, useSettled } from './parts.js'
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
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<ResultFilter | typeof anyResult>(anyResult)
  const [page, setPage] = useState(1)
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
        onClear={() => {
          setQuery('')
          setResult(anyResult)
          setPage(1)
        }}
      >
        <SearchField
          label={f.searchPerson}
          value={query}
          onChange={(next) => {
            setQuery(next)
            setPage(1)
          }}
        />
        <Select
          aria-label={f.result}
          size="sm"
          options={[
            { value: anyResult, label: f.allResults },
            ...resultFilters.map((value) => ({ value, label: messages.results[value] })),
          ]}
          value={result}
          onChange={(next) => {
            setResult(next)
            setPage(1)
          }}
        />
      </FilterBar>
      <ResourceView
        resource={resource}
        loading={messages.loading}
        shape="table"
        rows={8}
        error={messages.error}
      >
        {(data) => <PeopleTable data={data} empty={messages.empty.noPeople} onPage={setPage} />}
      </ResourceView>
    </>
  )
}

const tabs = ['people', 'text', 'summary'] as const
type Tab = (typeof tabs)[number]

export function HistoryJobPage() {
  const { jobId = '' } = useParams()
  const load = useMemo(() => loadJob(jobId), [jobId])
  const resource = useResource(load)
  const [params, setParams] = useSearchParams()
  const tab: Tab = tabs.find((value) => value === params.get('tab')) ?? 'people'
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
          <Skeleton shape="table" label={messages.loading} rows={8} />
        </div>
      </>
    )
  const job = resource.data
  return (
    <>
      <HistoryHeader job={job.name} />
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
              onChange={(next) => setParams(next === 'people' ? {} : { tab: next }, { replace: true })}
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
